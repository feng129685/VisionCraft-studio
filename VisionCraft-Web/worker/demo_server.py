"""Loopback-only workbench. The production site and its accounts stay separate."""

import io
import json
import os
import threading
import time
import traceback
import uuid
import zipfile
from contextlib import asynccontextmanager
from pathlib import Path
from queue import Queue

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.concurrency import run_in_threadpool

from demo_pipeline import SCENES, load_engine, process


WEB = Path(__file__).resolve().parents[1]
STUDIO = Path(os.environ.get("VISIONCRAFT_PROJECT_ROOT", WEB.parent.parent / "github相关项目" / "VisionCraft-Studio"))
OUTPUT = Path(os.environ.get("VISIONCRAFT_DEMO_OUTPUT", WEB / ".local-demo" / "runs"))
DIST = WEB / "dist-demo"
PORT = int(os.environ.get("VISIONCRAFT_DEMO_PORT", "5178"))
LIMIT = 12 * 1024 * 1024
ARTIFACTS = ("original", "detect", "mask", "cutout", "restore")

@asynccontextmanager
async def lifespan(app):
    start_worker()
    yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
state = {"status": "loading", "device": ""}
jobs = {}
lock = threading.Lock()
pending = Queue()


def configure_engine():
    config = STUDIO / ".visioncraft.local.json"
    if config.is_file():
        home = json.loads(config.read_text(encoding="utf-8-sig")).get("hf_home")
        if home:
            os.environ["HF_HOME"] = home
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", GRADIO_ANALYTICS_ENABLED="False",
                      HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
    os.environ.setdefault("VISIONCRAFT_INPAINT_STEPS", "24")
    os.environ.setdefault("VISIONCRAFT_MAX_INPAINT_SIZE", "640")


def save(job):
    path = OUTPUT / job["id"] / "result.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def run_job(engine, job):
    folder = OUTPUT / job["id"]
    start = time.monotonic()

    def update(**fields):
        with lock:
            job.update(**fields, elapsed=round(time.monotonic() - start, 2))

    def publish(key, image, **fields):
        image.save(folder / f"{key}.png", compress_level=2)
        update(files={**job["files"], key: f"/api/jobs/{job['id']}/{key}.png"}, **fields)

    update(status="processing", stage="detect")
    try:
        with Image.open(folder / "original.png") as image:
            process(engine, job, image.convert("RGB"), update, publish)
        update(status="ready", stage="done")
    except Exception as exc:
        traceback.print_exc()
        message = str(exc) if isinstance(exc, ValueError) else "模型运行异常，请查看启动日志并重试。"
        if "out of memory" in str(exc).lower():
            message = "显存不足，请关闭其他占用显存的程序后重试。"
        update(status="failed", error=message)
        engine.cleanup_cuda_memory()
    save(job)
    print(job["id"], job["status"], job["elapsed"], flush=True)


def worker():
    try:
        configure_engine()
        engine = load_engine(STUDIO)
        state.update(status="ready", device=engine.torch.cuda.get_device_name())
        print("GPU ready:", state["device"], flush=True)
    except Exception:
        traceback.print_exc()
        state.update(status="error", error="本机模型环境启动失败，请检查模型目录和 GPU 环境。")
        return
    while True:
        job = pending.get()
        try:
            run_job(engine, job)
        except Exception:
            traceback.print_exc()
            with lock:
                job.update(status="failed", error="处理结果未能保存，请检查磁盘空间。")
        finally:
            pending.task_done()


def start_worker():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for path in sorted(OUTPUT.glob("*/result.json"), key=lambda p: p.stat().st_mtime, reverse=True):
        if len(jobs) == 60:
            break
        try:
            job = json.loads(path.read_text(encoding="utf-8"))
            if job.get("id") == path.parent.name and job.get("status") == "ready":
                jobs[job["id"]] = job
        except (OSError, ValueError):
            continue
    restored = sorted(jobs.items(), key=lambda item: item[1]['created'])
    jobs.clear()
    jobs.update(restored)
    threading.Thread(target=worker, name="local-gpu", daemon=True).start()


@app.middleware("http")
async def local_only(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and origin != f"http://{request.headers.get('host')}":
        return Response(status_code=403)
    return await call_next(request)


@app.get("/api/status")
def status():
    with lock:
        history = list(jobs.values())
        return {"service": "visioncraft-local", **state, "jobs": [dict(job) for job in history[-60:][::-1]]}


def decode(raw):
    try:
        with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as source:
            if source.width * source.height > 32_000_000 or min(source.size) < 32:
                raise HTTPException(422, "图片短边需至少 32 像素，总像素不得超过 3200 万。")
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            return image
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, ValueError) as exc:
        raise HTTPException(422, "图片无法解码，请使用有效的 JPG、PNG 或 WebP 图片。") from exc


@app.post("/api/jobs", status_code=202)
async def submit(request: Request, mode: str, name: str = "image.png", target: str = "",
                 scene: str = "mountain", description: str = ""):
    if state["status"] != "ready":
        raise HTTPException(503, state.get("error", "模型环境正在启动，请稍后重试。"))
    if mode not in ("extract", "remove", "replace") or scene not in SCENES:
        raise HTTPException(422, "未知的处理模式或场景。")
    if len(target) > 100 or len(description) > 240:
        raise HTTPException(422, "目标或场景描述过长。")
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > LIMIT:
            raise HTTPException(413, "图片请控制在 12 MB 以内。")
        raw.extend(chunk)
    return await run_in_threadpool(enqueue, raw, mode, name, target, scene, description)


def enqueue(raw, mode, name, target, scene, description):
    image = decode(raw)
    encoded = io.BytesIO()
    image.save(encoded, format="PNG", compress_level=2)
    job_id = uuid.uuid4().hex
    folder = OUTPUT / job_id
    job = {"id": job_id, "name": name[:200], "target": target.strip(), "mode": mode, "scene": scene,
           "description": description.strip(), "width": image.width, "height": image.height,
           "created": int(time.time() * 1000), "status": "queued", "stage": "queue",
           "files": {"original": f"/api/jobs/{job_id}/original.png"}}
    with lock:
        if sum(item["status"] in ("queued", "processing") for item in jobs.values()) >= 20:
            raise HTTPException(429, "队列已有 20 张图片，请等待部分任务完成。")
        folder.mkdir()
        (folder / "original.png").write_bytes(encoded.getbuffer())
        jobs[job_id] = job
        pending.put(job)
        return dict(job)


@app.get("/api/jobs/{job_id}/{filename}")
def artifact(job_id: str, filename: str):
    with lock:
        job = jobs.get(job_id)
        if not job:
            raise HTTPException(404, "找不到任务。")
        names = [f"{name}.png" for name in ARTIFACTS if name in job["files"]]
    folder = OUTPUT / job_id
    if filename == "results.zip" and job["status"] == "ready":
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as bundle:
            for name in names:
                bundle.write(folder / name, name)
            bundle.writestr("result.json", json.dumps(job, ensure_ascii=False, indent=2))
        return Response(stream.getvalue(), media_type="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="VisionCraft-{job_id[:8]}.zip"'})
    if filename not in names or not (folder / filename).is_file():
        raise HTTPException(404, "暂无该阶段图片。")
    return FileResponse(folder / filename, media_type="image/png")


@app.get("/")
def home():
    return FileResponse(DIST / "demo.html", headers={"Cache-Control": "no-store"})


app.mount("/assets", StaticFiles(directory=DIST / "assets", check_dir=False), name="assets")
app.mount("/cases", StaticFiles(directory=WEB / "public" / "cases"), name="cases")

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=PORT, access_log=False)
