"""Exercise the local API with temporary output and without loading GPU models."""

import io
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from queue import Queue
from types import SimpleNamespace
from unittest.mock import patch

import httpx
import numpy as np
from fastapi import HTTPException
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "worker"))
import demo_server as server
from demo_pipeline import TERMS, fill_target, local_prompt


def picture(size=(80, 64)):
    output = io.BytesIO()
    Image.new("RGB", size, "#a0b0c0").save(output, format="PNG")
    return output.getvalue()


class LocalAPI(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=server.WEB / ".local-demo")
        self.output = patch.object(server, "OUTPUT", Path(self.temp.name))
        self.output.start()
        server.jobs.clear()
        server.pending = Queue()
        server.state.update(status="ready", device="test-device")
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app), base_url="http://testserver")

    async def asyncTearDown(self):
        await self.client.aclose()
        self.output.stop()
        self.temp.cleanup()

    async def submit(self, **params):
        return await self.client.post("/api/jobs", params={"mode": "extract", **params}, content=picture())

    async def test_status_and_queue(self):
        response = await self.submit(target="校车", name="example.png")
        self.assertEqual(response.status_code, 202)
        job = response.json()
        self.assertEqual(job["status"], "queued")
        self.assertEqual(job["width"], 80)
        self.assertEqual(server.pending.get_nowait()["id"], job["id"])
        status = (await self.client.get("/api/status")).json()
        self.assertEqual(status["jobs"][0]["id"], job["id"])
        self.assertEqual((await self.client.get(job["files"]["original"])).status_code, 200)
        self.assertEqual((await self.client.get(f'/api/jobs/{job["id"]}/mask.png')).status_code, 404)

    async def test_unavailable_and_invalid_options(self):
        for params in ({"mode": "unknown"}, {"scene": "unknown"}, {"target": "x" * 101}):
            self.assertEqual((await self.submit(**params)).status_code, 422)
        server.state["status"] = "loading"
        self.assertEqual((await self.submit()).status_code, 503)
        self.assertEqual(len(server.jobs), 0)

    async def test_bad_image_and_size_limits(self):
        for data in (b"not an image", picture((16, 64))):
            response = await self.client.post("/api/jobs?mode=extract", content=data)
            self.assertEqual(response.status_code, 422)
        response = await self.client.post("/api/jobs?mode=extract", content=b"0" * (server.LIMIT + 1))
        self.assertEqual(response.status_code, 413)
        self.assertEqual(len(server.jobs), 0)
        decoded = server.decode(picture((1800, 900)))
        self.assertEqual(decoded.size, (1600, 800))

    async def test_cross_origin_blocked(self):
        response = await self.client.post("/api/jobs?mode=extract", content=picture(), headers={"Origin": "https://unrelated.example"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(len(server.jobs), 0)

    async def test_append_and_queue_limit(self):
        for i in range(20):
            self.assertEqual((await self.submit(name=f"{i}.png")).status_code, 202)
        self.assertEqual((await self.submit()).status_code, 429)
        self.assertEqual(server.pending.qsize(), 20)

    async def test_zip_only_contains_real_outputs(self):
        job = (await self.submit()).json()
        zip_url = f'/api/jobs/{job["id"]}/results.zip'
        self.assertEqual((await self.client.get(zip_url)).status_code, 404)
        stored = server.jobs[job["id"]]
        folder = server.OUTPUT / job["id"]
        stored.update(status="ready", stage="done")
        cutout = Image.new("RGBA", (80, 64), (12, 30, 40, 0))
        cutout.save(folder / "cutout.png")
        stored["files"]["cutout"] = f'/api/jobs/{job["id"]}/cutout.png'
        server.save(stored)
        response = await self.client.get(zip_url)
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.content)) as bundle:
            self.assertEqual(set(bundle.namelist()), {"original.png", "cutout.png", "result.json"})
            with Image.open(io.BytesIO(bundle.read("cutout.png"))) as image:
                self.assertEqual(image.mode, "RGBA")

    async def test_failure_is_recorded_and_does_not_fabricate_results(self):
        job = server.jobs[(await self.submit()).json()["id"]]
        engine = SimpleNamespace(cleanup_cuda_memory=lambda: None)
        with patch.object(server, "process", side_effect=ValueError("没有检测到目标")):
            server.run_job(engine, job)
        self.assertEqual(job["status"], "failed")
        self.assertEqual(job["error"], "没有检测到目标")
        self.assertEqual(set(job["files"]), {"original"})
        self.assertTrue((server.OUTPUT / job["id"] / "result.json").is_file())


class ImageHelpers(unittest.TestCase):
    def test_local_prompt_and_unknown_chinese(self):
        self.assertEqual(local_prompt("校车和玻璃杯", TERMS), "school bus . glass")
        self.assertEqual(local_prompt("yellow bus", TERMS), "yellow bus")
        with self.assertRaisesRegex(ValueError, "英文"):
            local_prompt("未收录目标", TERMS)

    def test_prefill_preserves_outside_pixels(self):
        source = Image.new("RGB", (100, 100), "#99bbcc")
        pixels = np.array(source)
        pixels[40:60, 40:60] = (255, 0, 0)
        mask = np.zeros((100, 100), dtype=bool)
        mask[40:60, 40:60] = True
        result = np.array(fill_target(Image.fromarray(pixels), mask))
        self.assertTrue(np.array_equal(result[0:30], pixels[0:30]))
        self.assertLess(float(np.abs(result[45:55, 45:55].astype(float) - (153, 187, 204)).mean()), 5)
        with self.assertRaisesRegex(ValueError, "背景"):
            fill_target(source, np.ones((100, 100), dtype=bool))


if __name__ == "__main__":
    unittest.main()
