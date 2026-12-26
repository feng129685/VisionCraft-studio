import argparse
import base64
import copy
import gc
import hashlib
import html
import inspect
import io
import os
import random
import re
import sys
import threading
import traceback
import uuid
import warnings
from contextlib import contextmanager, nullcontext
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from queue import Empty, Queue
import textwrap
from typing import Any, Dict, List, Optional, Tuple

import gradio as gr
import numpy as np
import torch
import torchvision
from deep_translator import GoogleTranslator
from deep_translator.exceptions import RequestError as DeepTranslatorRequestError
from deep_translator.exceptions import TooManyRequests, TranslationNotFound
from diffusers import StableDiffusionInpaintPipeline
from PIL import Image, ImageDraw, ImageFont, ImageOps
from scipy import ndimage
try:
    from segment_anything import SamAutomaticMaskGenerator, SamPredictor, build_sam
except ImportError:
    from segment_anything.segment_anything import SamAutomaticMaskGenerator, SamPredictor, build_sam
from transformers import (
    AutoModelForZeroShotObjectDetection,
    AutoProcessor,
    BlipForConditionalGeneration,
    BlipProcessor,
)
from visioncraft_utils import (
    configured_project_roots,
    create_output_bundle_dir as create_bundle_dir,
    is_cancelled_status,
    list_recent_output_bundles,
    read_css_file,
    resolve_existing_file as resolve_project_file,
    safe_filename_part,
    save_image_artifact,
)

try:
    from transformers import GroundingDinoProcessor
except ImportError:
    GroundingDinoProcessor = AutoProcessor

try:
    import GroundingDINO.groundingdino.datasets.transforms as T
    from GroundingDINO.groundingdino.models import build_model
    from GroundingDINO.groundingdino.util.slconfig import SLConfig
    from GroundingDINO.groundingdino.util.utils import clean_state_dict, get_phrases_from_posmap

    LOCAL_GROUNDING_IMPORT_ERROR = None
except Exception as exc:
    T = None
    build_model = None
    SLConfig = None
    clean_state_dict = None
    get_phrases_from_posmap = None
    LOCAL_GROUNDING_IMPORT_ERROR = exc

REPO_ROOT = Path(__file__).resolve().parent
CSS_FILE = REPO_ROOT / "assets" / "visioncraft.css"


def iter_project_roots() -> List[Path]:
    return configured_project_roots(REPO_ROOT)


def resolve_existing_file(
    relative_or_absolute: str,
    env_var: Optional[str] = None,
    alternatives: Optional[List[str]] = None,
) -> Path:
    return resolve_project_file(REPO_ROOT, relative_or_absolute, env_var, alternatives)


def read_env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    value = os.environ.get(name, "").strip()
    if not value:
        return default
    try:
        parsed = int(value)
    except ValueError:
        return default
    return max(minimum, min(maximum, parsed))


def read_env_float(name: str, default: float, minimum: float, maximum: float) -> float:
    value = os.environ.get(name, "").strip()
    if not value:
        return default
    try:
        parsed = float(value)
    except ValueError:
        return default
    return max(minimum, min(maximum, parsed))


CONFIG_FILE = str(
    resolve_existing_file(
        "GroundingDINO/groundingdino/config/GroundingDINO_SwinT_OGC.py",
        env_var="VISIONCRAFT_GROUNDING_CONFIG",
    )
)
LOCAL_GROUNDING_CHECKPOINT = str(
    resolve_existing_file(
        "groundingdino_swint_ogc.pth",
        env_var="VISIONCRAFT_GROUNDING_CHECKPOINT",
        alternatives=["weights/groundingdino_swint_ogc.pth"],
    )
)
SAM_CHECKPOINT = str(
    resolve_existing_file(
        "sam_vit_h_4b8939.pth",
        env_var="VISIONCRAFT_SAM_CHECKPOINT",
        alternatives=["weights/sam_vit_h_4b8939.pth"],
    )
)
HF_GROUNDING_MODEL_ID = "IDEA-Research/grounding-dino-base"
BLIP_MODEL_ID = "Salesforce/blip-image-captioning-base"
INPAINT_MODEL_ID = "stable-diffusion-v1-5/stable-diffusion-inpainting"
OUTPUT_DIR = str(REPO_ROOT / "outputs")
REPORT_WATERMARK = "feng-VisionCraft-Studio"
TASK_LABELS = {
    "seg": "目标提取",
    "inpainting": "背景复原",
    "det": "目标检测",
    "automatic": "自动识别",
    "scribble": "涂抹分割",
    "automask": "整图分割",
}
QUEUE_STATUS_PENDING = "排队中"
QUEUE_STATUS_PROCESSING = "处理中"
QUEUE_STATUS_DONE = "已完成"
QUEUE_STATUS_FAILED = "失败"
QUEUE_STATUS_CANCELLED = "已取消"

DEVICE = "cuda"
MAIN_DTYPE = torch.float16
BLIP_DTYPE = torch.float16
SD_DTYPE = torch.float16
MAX_INPAINT_SIZE = read_env_int("VISIONCRAFT_MAX_INPAINT_SIZE", 768, 512, 1024)
DEFAULT_INPAINT_STEPS = read_env_int("VISIONCRAFT_INPAINT_STEPS", 32, 20, 50)
INPAINT_GUIDANCE_SCALE = read_env_float("VISIONCRAFT_INPAINT_GUIDANCE_SCALE", 7.5, 4.0, 12.0)
INPAINT_STRENGTH = read_env_float("VISIONCRAFT_INPAINT_STRENGTH", 0.92, 0.65, 1.0)
INPAINT_MASK_PADDING_RATIO = read_env_float("VISIONCRAFT_INPAINT_MASK_PADDING_RATIO", 0.012, 0.0, 0.05)
INPAINT_MASK_BLUR_RATIO = read_env_float("VISIONCRAFT_INPAINT_MASK_BLUR_RATIO", 0.004, 0.0, 0.03)
INPAINT_PROMPT_SUFFIX = (
    "seamless inpainting, photorealistic, natural lighting, coherent texture, "
    "clean edges, preserve original perspective, preserve original color tone"
)
INPAINT_NEGATIVE_PROMPT = (
    "blurry, low quality, distorted, warped, deformed, duplicate objects, "
    "extra limbs, watermark, text, logo, harsh edge, artifacts, mismatched lighting, "
    "overexposed, underexposed, low resolution"
)
LOCAL_TRANSLATION_PHRASES = {
    "高级电商摄影背景": "premium e-commerce photography background",
    "高质感大理石台面": "premium marble tabletop",
    "纯色浅灰摄影棚背景": "plain light gray studio background",
    "干净自然的背景": "clean natural background",
    "自然街景背景": "natural street background",
    "整洁的桌面": "clean tabletop",
    "柔和棚拍光线": "soft studio lighting",
    "柔和光线": "soft lighting",
    "背景中的路人": "pedestrian in the background",
    "背景中的人": "person in the background",
    "桌上的杂物": "clutter on the table",
    "桌子上的手机": "phone on the table",
    "桌面的杯子": "cup on the table",
    "模特手中的包": "bag in the model's hand",
    "前景商品": "foreground product",
    "白色马克杯": "white mug",
    "白色杯子": "white cup",
    "黑色鞋子": "black shoes",
    "白色": "white",
    "黑色": "black",
    "红色": "red",
    "蓝色": "blue",
    "绿色": "green",
    "灰色": "gray",
    "旧路牌": "old road sign",
    "自行车": "bicycle",
    "手机": "phone",
    "键盘": "keyboard",
    "鼠标": "mouse",
    "杯子": "cup",
    "鞋子": "shoes",
    "衣服": "clothes",
    "包": "bag",
    "人像": "portrait person",
    "行人": "pedestrian",
    "路人": "pedestrian",
    "杂物": "clutter",
    "商品": "product",
    "玩具": "toy",
    "椅子": "chair",
    "桌子": "table",
    "猫": "cat",
    "狗": "dog",
    "人": "person",
    "车": "car",
}
MAX_GRADIO_CONCURRENCY = 1
TRANSLATION_TIMEOUT_SECONDS = 6.0
ZH_TEXT_PATTERN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")
GRADIO_BLOCKS_ACCEPTS_CSS = "css" in inspect.signature(gr.Blocks).parameters
GRADIO_LAUNCH_ACCEPTS_CSS = "css" in inspect.signature(gr.Blocks.launch).parameters
GRADIO_IMAGE_ACCEPTS_SOURCE = "source" in inspect.signature(gr.Image).parameters
GRADIO_IMAGE_ACCEPTS_TOOL = "tool" in inspect.signature(gr.Image).parameters
GRADIO_QUEUE_ACCEPTS_CONCURRENCY_COUNT = "concurrency_count" in inspect.signature(gr.Blocks.queue).parameters

if torch.cuda.is_available():
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True

APP_CSS = """
:root { color-scheme: dark; }
body, .gradio-container {
    background: #09090b !important;
    color: rgba(255, 255, 255, 0.86) !important;
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif !important;
}
"""

APP_CSS = read_css_file(CSS_FILE, APP_CSS)

MODEL_STATE: Dict[str, Any] = {
    "grounding_backend": None,
    "sam_model": None,
    "sam_predictor": None,
    "sam_automask_generator": None,
    "blip_processor": None,
    "blip_model": None,
    "inpaint_pipeline": None,
}
CANCEL_FLAGS: Dict[str, bool] = {}
CANCEL_FLAGS_LOCK = threading.Lock()

def ensure_cuda_available() -> None:
    if DEVICE != "cuda" or not torch.cuda.is_available():
        raise RuntimeError(
            "当前策略要求 GPU 运行，但本环境未检测到可用 CUDA。"
            "请改用 Python 3.10 的 GPU 环境启动，例如 "
            "`\\.venv310-gpu\\Scripts\\python.exe gradio_app.py`，"
            "并先运行 `scripts/model_health_check.py` 或 `scripts/check_project_health.py` 完成环境自检。"
        )


MAX_INPUT_DIMENSION = read_env_int("VISIONCRAFT_MAX_INPUT_DIMENSION", 2000, 512, 4096)


def validate_and_resize_image(image_pil: Image.Image) -> Tuple[Image.Image, Optional[str]]:
    width, height = image_pil.size
    max_dim = max(width, height)
    if max_dim <= MAX_INPUT_DIMENSION:
        return image_pil, None
    ratio = MAX_INPUT_DIMENSION / max_dim
    new_width = max(32, int(width * ratio))
    new_height = max(32, int(height * ratio))
    image_resized = image_pil.resize((new_width, new_height), Image.Resampling.LANCZOS)
    note = f"输入图片尺寸 {width}\u00d7{height} 超过限制 {MAX_INPUT_DIMENSION}px\uff0c已自动缩放至 {new_width}\u00d7{new_height}\u3002"
    return image_resized, note


def autocast_context():
    if DEVICE == "cuda" and torch.cuda.is_available():
        return torch.autocast(device_type="cuda", dtype=MAIN_DTYPE)
    return nullcontext()


def cleanup_cuda_memory() -> None:
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.ipc_collect()


def validate_runtime_environment() -> None:
    if sys.version_info[:2] != (3, 10):
        raise RuntimeError(
            "当前启动环境不是 Python 3.10。"
            f"检测到的是 Python {sys.version_info.major}.{sys.version_info.minor}，"
            "而这套 Grounded-SAM GPU 依赖与当前项目自检通过的环境是 Python 3.10。"
            "请改用 `\\.venv310-gpu\\Scripts\\python.exe gradio_app.py` 启动。"
        )
    ensure_cuda_available()


@dataclass
class PipelineState:
    """Serializable state for invalidating dependent pipeline outputs."""

    image_id: str = ""
    detections: List[Any] = field(default_factory=list)
    masks: List[Any] = field(default_factory=list)
    result_image: Optional[Any] = None
    timings: Dict[str, float] = field(default_factory=dict)
    warnings: List[str] = field(default_factory=list)

    def with_image(self, image_id: str) -> "PipelineState":
        if image_id == self.image_id:
            return self
        return PipelineState(image_id=image_id)


class PipelineError(RuntimeError):
    """A classified pipeline failure with an actionable recovery message."""

    def __init__(self, code: str, message: str, recovery: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.recovery = recovery

    @property
    def user_message(self) -> str:
        if not self.recovery:
            return self.message
        return f"{self.message} {self.recovery}"


class SamEmbeddingCache:
    """Avoid recomputing SAM embeddings for unchanged image content."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._predictor_id: Optional[int] = None
        self._image_key: Optional[str] = None

    @staticmethod
    def image_key(image: Any) -> str:
        if isinstance(image, Image.Image):
            image_array = np.asarray(image.convert("RGB"))
        else:
            image_array = np.asarray(image)
        contiguous = np.ascontiguousarray(image_array)
        digest = hashlib.blake2b(contiguous.tobytes(), digest_size=16)
        digest.update(str(contiguous.shape).encode("ascii"))
        digest.update(str(contiguous.dtype).encode("ascii"))
        return digest.hexdigest()

    def ensure_image(self, predictor: Any, image: Any) -> bool:
        key = self.image_key(image)
        predictor_id = id(predictor)
        with self._lock:
            if self._predictor_id == predictor_id and self._image_key == key:
                return True
            image_array = np.asarray(image.convert("RGB") if isinstance(image, Image.Image) else image)
            predictor.set_image(np.ascontiguousarray(image_array))
            self._predictor_id = predictor_id
            self._image_key = key
            return False

    def clear(self) -> None:
        with self._lock:
            self._predictor_id = None
            self._image_key = None


SAM_EMBEDDING_CACHE = SamEmbeddingCache()


class CancelledByUser(Exception):
    pass


class PromptTranslationError(RuntimeError):
    pass


class PromptTranslationTimeoutError(PromptTranslationError):
    pass


def set_cancel_flag(session_id: str, value: bool) -> None:
    if not session_id:
        return
    with CANCEL_FLAGS_LOCK:
        CANCEL_FLAGS[session_id] = value


def clear_cancel_flag(session_id: str) -> None:
    if not session_id:
        return
    with CANCEL_FLAGS_LOCK:
        CANCEL_FLAGS.pop(session_id, None)


def check_cancelled(session_id: str) -> None:
    if not session_id:
        return
    with CANCEL_FLAGS_LOCK:
        cancelled = CANCEL_FLAGS.get(session_id, False)
    if cancelled:
        raise CancelledByUser("用户已取消本次操作。")


def normalize_caption(caption: str) -> str:
    normalized = caption.lower().strip()
    if normalized and not normalized.endswith("."):
        normalized += "."
    return normalized


def contains_chinese(text: str) -> bool:
    return bool(ZH_TEXT_PATTERN.search(text))


def run_with_timeout(func, timeout_seconds: float) -> Any:
    result_queue: Queue[Tuple[bool, Any]] = Queue(maxsize=1)

    def worker() -> None:
        try:
            result_queue.put((True, func()))
        except Exception as exc:
            result_queue.put((False, exc))

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    try:
        success, value = result_queue.get(timeout=timeout_seconds)
    except Empty as exc:
        raise PromptTranslationTimeoutError("翻译服务超时，请直接输入英文。") from exc

    if success:
        return value
    raise value


def translate_text_with_google(text: str) -> str:
    translator = GoogleTranslator(source="auto", target="en")
    translated = translator.translate(text)
    if not translated:
        raise PromptTranslationError("翻译服务暂时不可用，请稍后重试或直接输入英文。")
    return translated.strip()


def translate_text_locally(text: str) -> Optional[str]:
    translated = text.strip()
    changed = False
    for zh, en in sorted(LOCAL_TRANSLATION_PHRASES.items(), key=lambda item: len(item[0]), reverse=True):
        if zh in translated:
            translated = translated.replace(zh, f" {en} ")
            changed = True

    if not changed:
        return None

    translated = re.sub(r"[，。、“”‘’（）()；;：:、/]+", " ", translated)
    translated = re.sub(r"\s+", " ", translated).strip(" ,")
    return translated or None


def translate_prompt_if_needed(prompt: str, field_label: str) -> Tuple[str, Optional[str]]:
    raw_prompt = prompt.strip()
    if not raw_prompt:
        return raw_prompt, None

    if not contains_chinese(raw_prompt):
        return raw_prompt, None

    try:
        translated_prompt = run_with_timeout(
            lambda: translate_text_with_google(raw_prompt),
            TRANSLATION_TIMEOUT_SECONDS,
        )
    except (DeepTranslatorRequestError, TranslationNotFound, TooManyRequests) as exc:
        fallback_prompt = translate_text_locally(raw_prompt)
        if fallback_prompt:
            note = f"{field_label}在线翻译不可用，已启用本地词典兜底：[{fallback_prompt}]"
            return fallback_prompt, note
        raise PromptTranslationError("翻译服务暂时不可用，请稍后重试或直接输入英文。") from exc
    except PromptTranslationError:
        fallback_prompt = translate_text_locally(raw_prompt)
        if fallback_prompt:
            note = f"{field_label}在线翻译不可用，已启用本地词典兜底：[{fallback_prompt}]"
            return fallback_prompt, note
        raise
    except Exception as exc:
        fallback_prompt = translate_text_locally(raw_prompt)
        if fallback_prompt:
            note = f"{field_label}在线翻译不可用，已启用本地词典兜底：[{fallback_prompt}]"
            return fallback_prompt, note
        raise PromptTranslationError("翻译服务暂时不可用，请稍后重试或直接输入英文。") from exc

    if not translated_prompt:
        fallback_prompt = translate_text_locally(raw_prompt)
        if fallback_prompt:
            note = f"{field_label}在线翻译返回为空，已启用本地词典兜底：[{fallback_prompt}]"
            return fallback_prompt, note
        raise PromptTranslationError("翻译服务暂时不可用，请稍后重试或直接输入英文。")

    note = f"{field_label}识别到中文输入，已自动转译为：[{translated_prompt}]"
    return translated_prompt, note


def prepare_detection_prompt(prompt: str, task_type: str) -> Tuple[str, Optional[str]]:
    raw_prompt = prompt.strip()
    if task_type == "automatic" or not raw_prompt:
        return raw_prompt, None
    return translate_prompt_if_needed(raw_prompt, "目标检测提示词")


def prepare_inpaint_prompt(prompt: str) -> Tuple[str, Optional[str]]:
    translated_prompt, note = translate_prompt_if_needed(prompt, "背景复原提示词")
    if not translated_prompt.strip():
        return translated_prompt, note

    enhanced_prompt = translated_prompt.strip()
    lower_prompt = enhanced_prompt.lower()
    if "seamless inpainting" not in lower_prompt:
        enhanced_prompt = f"{enhanced_prompt}, {INPAINT_PROMPT_SUFFIX}"

    notes = [note] if note else []
    notes.append("已自动追加写实修复、边缘融合和光照一致性提示词，降低重绘突兀感。")
    return enhanced_prompt, "；".join(notes)


def move_tensor_batch_to_device(batch: Dict[str, Any], device: str, dtype: Optional[torch.dtype] = None) -> Dict[str, Any]:
    moved: Dict[str, Any] = {}
    for key, value in batch.items():
        if isinstance(value, torch.Tensor):
            if dtype is not None and torch.is_floating_point(value):
                moved[key] = value.to(device=device, dtype=dtype)
            else:
                moved[key] = value.to(device=device)
        else:
            moved[key] = value
    return moved


def show_anns(anns: List[Dict[str, Any]]) -> Tuple[Optional[Image.Image], Optional[np.ndarray]]:
    if not anns:
        return None, None

    sorted_anns = sorted(anns, key=lambda item: item["area"], reverse=True)
    full_img = None
    encoded_map = None

    for index, ann in enumerate(sorted_anns):
        mask = ann["segmentation"]
        if full_img is None:
            full_img = np.zeros((mask.shape[0], mask.shape[1], 3))
            encoded_map = np.zeros((mask.shape[0], mask.shape[1]), dtype=np.uint16)
        encoded_map[mask != 0] = index + 1
        full_img[mask != 0] = np.random.random((1, 3)).tolist()[0]

    full_img = Image.fromarray(np.uint8(full_img * 255))
    encoded = np.zeros((encoded_map.shape[0], encoded_map.shape[1], 3))
    encoded[:, :, 0] = encoded_map % 256
    encoded[:, :, 1] = encoded_map // 256
    return full_img, encoded


def draw_mask(mask: np.ndarray, draw: ImageDraw.ImageDraw, random_color: bool = False) -> None:
    if random_color:
        color = (
            random.randint(0, 255),
            random.randint(0, 255),
            random.randint(0, 255),
            150,
        )
    else:
        color = (30, 144, 255, 150)

    for coord in np.transpose(np.nonzero(mask)):
        draw.point(coord[::-1], fill=color)


def draw_box(box: torch.Tensor, draw: ImageDraw.ImageDraw, label: str) -> None:
    color = tuple(np.random.randint(0, 255, size=3).tolist())
    draw.rectangle(((box[0], box[1]), (box[2], box[3])), outline=color, width=3)

    if not label:
        return

    font = ImageFont.load_default()
    if hasattr(draw, "textbbox"):
        bbox = draw.textbbox((box[0], box[1]), label, font=font)
    else:
        width, height = draw.textsize(label, font=font)
        bbox = (box[0], box[1], box[0] + width, box[1] + height)
    draw.rectangle(bbox, fill=color)
    draw.text((box[0], box[1]), label, fill="white", font=font)


def transform_image(image_pil: Image.Image) -> torch.Tensor:
    transform = T.Compose(
        [
            T.RandomResize([800], max_size=1333),
            T.ToTensor(),
            T.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
        ]
    )
    image, _ = transform(image_pil, None)
    return image


def format_labels(labels: List[str], scores: torch.Tensor) -> List[str]:
    return [f"{label} ({score:.2f})" for label, score in zip(labels, scores.tolist())]


def build_status_markdown(
    task_type: str,
    backend_name: str,
    prompt_used: str,
    inpaint_prompt_used: Optional[str] = None,
    labels: Optional[List[str]] = None,
    note: Optional[str] = None,
    vram_mb: Optional[float] = None,
) -> str:
    lines = [
        "### 运行状态",
        f"- 任务模式: `{task_type}`",
        f"- 检测后端: `{backend_name}`",
        f"- 设备策略: `{DEVICE}` / `{MAIN_DTYPE}`",
        "- 本地隐私模式: 图片、Mask、结果图与报告仅归档到本机 `outputs/`，不会自动进入 Git 仓库。",
    ]
    if prompt_used:
        lines.append(f"- 生效提示词: `{prompt_used}`")
    if inpaint_prompt_used:
        lines.append(f"- 背景复原提示词: `{inpaint_prompt_used}`")
    if labels:
        lines.append(f"- 检测结果: `{', '.join(labels[:8])}`")
    if vram_mb is not None:
        lines.append(f"- 峰值显存: `{vram_mb:.1f} MiB`")
    if note:
        lines.append(f"- 备注: {note}")
    return "\n".join(lines)


def build_error_markdown(message: str, detail: Optional[str] = None) -> str:
    lines = [
        "### 运行失败",
        f"- 错误原因: `{message}`",
    ]
    if detail:
        lines.append(f"- 详细信息: `{detail}`")
    lines.append("- 建议: 检查提示词、模型缓存与依赖版本，或查看终端日志中的完整 traceback。")
    return "\n".join(lines)


def build_idle_markdown() -> str:
    return (
        "### 待命中\n"
        "- 当前没有正在执行的任务。\n"
        "- 你可以继续修改模式、提示词或图片后重新提交。\n"
        "- 本地隐私模式已开启：处理产物会保存到 `outputs/`，该目录已被 Git 忽略。"
    )


def build_cancelled_markdown() -> str:
    return (
        "### 操作已取消\n"
        "- 当前任务已停止，系统已触发显存清理。\n"
        "- 已保留上一次成功结果；如果正在处理队列，将跳过当前图片并继续后续任务。"
    )


def build_cancel_requested_markdown() -> str:
    return (
        "### 正在取消当前任务\n"
        "- 已收到停止指令，正在等待模型安全退出当前推理步骤。\n"
        "- 页面会保留上一次成功结果，队列模式下后续图片会继续处理。"
    )


def pil_to_data_uri(image: Optional[Image.Image], max_size: int = 1280) -> str:
    if image is None:
        return ""
    preview = image.convert("RGB")
    preview.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    preview.save(buffer, format="PNG", optimize=True)
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def build_compare_slider_html(before: Optional[Image.Image], after: Optional[Image.Image]) -> str:
    if before is None or after is None:
        return """
        <div class="compare-shell">
            <h3 class="compare-title">Before / After 对比滑块</h3>
            <div class="compare-empty">上传图片并点击“一键处理”后，这里会生成可拖拽的前后对比视图。</div>
        </div>
        """

    component_id = f"compare-{uuid.uuid4().hex}"
    before_src = pil_to_data_uri(before)
    after_src = pil_to_data_uri(after)
    sync_script = (
        "const root=this.closest('.vc-compare'); "
        "const value=this.value; "
        "root.querySelector('.vc-compare-before-img').style.clipPath='inset(0 '+(100-value)+'% 0 0)'; "
        "root.style.setProperty('--vc-compare-pos', value); "
        "root.querySelectorAll('.vc-compare-range').forEach((el)=>{ if(el!==this) el.value=value; });"
    )
    set_before_script = (
        "const root=this.closest('.vc-compare'); "
        "const value=100; "
        "root.querySelectorAll('.vc-compare-range').forEach((el)=>{ el.value=value; }); "
        "root.querySelector('.vc-compare-before-img').style.clipPath='inset(0 '+(100-value)+'% 0 0)'; "
        "root.style.setProperty('--vc-compare-pos', value);"
    )
    set_after_script = (
        "const root=this.closest('.vc-compare'); "
        "const value=0; "
        "root.querySelectorAll('.vc-compare-range').forEach((el)=>{ el.value=value; }); "
        "root.querySelector('.vc-compare-before-img').style.clipPath='inset(0 '+(100-value)+'% 0 0)'; "
        "root.style.setProperty('--vc-compare-pos', value);"
    )
    return f"""
    <div class="compare-shell">
        <h3 class="compare-title">Before / After 对比滑块</h3>
        <div id="{component_id}" class="vc-compare" style="--vc-compare-pos: 50;">
            <div class="vc-compare-stage">
                <img class="vc-compare-after" src="{after_src}" alt="after" />
                <img class="vc-compare-before-img" src="{before_src}" alt="before" style="clip-path: inset(0 50% 0 0);" />
                <div class="vc-compare-divider" aria-hidden="true">
                    <span class="vc-compare-handle"></span>
                </div>
                <span class="vc-compare-pill before" role="button" tabindex="0"
                    onclick="{set_before_script}"
                    onkeydown="if(event.key==='Enter'||event.key===' '){{event.preventDefault();this.click();}}">Before</span>
                <span class="vc-compare-pill after" role="button" tabindex="0"
                    onclick="{set_after_script}"
                    onkeydown="if(event.key==='Enter'||event.key===' '){{event.preventDefault();this.click();}}">After</span>
                <input class="vc-compare-range vc-compare-range-overlay" type="range" min="0" max="100" value="50" aria-label="Before after comparison slider overlay"
                    oninput="{sync_script}" />
            </div>
            <div class="vc-compare-bottom-slider">
                <div class="vc-compare-bottom-track" aria-hidden="true">
                    <span class="vc-compare-bottom-progress"></span>
                    <span class="vc-compare-bottom-knob"></span>
                </div>
                <input class="vc-compare-range vc-compare-range-bottom" type="range" min="0" max="100" value="50" aria-label="Before after comparison slider"
                    oninput="{sync_script}" />
            </div>
        </div>
    </div>
    """


def build_queue_dashboard(queue_items: Optional[List[Dict[str, Any]]]) -> str:
    items = queue_items or []
    if not items:
        return """
        <div class="queue-card">
            <h3 class="queue-title">单线程任务看板</h3>
            <p class="panel-text">当前没有排队任务。批量上传图片后，系统会保持单图串行处理，保护 8GB 显存不被打爆。</p>
        </div>
        """

    summary = {
        QUEUE_STATUS_DONE: 0,
        QUEUE_STATUS_CANCELLED: 0,
        QUEUE_STATUS_FAILED: 0,
        QUEUE_STATUS_PROCESSING: 0,
        QUEUE_STATUS_PENDING: 0,
    }
    for item in items:
        status_value = item.get("status", QUEUE_STATUS_PENDING)
        if status_value in summary:
            summary[status_value] += 1

    rows = []
    for index, item in enumerate(items, start=1):
        raw_status = item.get("status", QUEUE_STATUS_PENDING)
        status = html.escape(raw_status)
        status_class = {
            QUEUE_STATUS_PROCESSING: "processing",
            QUEUE_STATUS_FAILED: "failed",
            QUEUE_STATUS_CANCELLED: "cancelled",
        }.get(raw_status, "")
        name = html.escape(item.get("name", f"任务 {index}"))
        rows.append(
            f"""
            <div class="queue-item">
                <span>#{index:02d} {name}</span>
                <span class="queue-status {status_class}">{status}</span>
            </div>
            """
        )
    return f"""
    <div class="queue-card">
        <h3 class="queue-title">单线程任务看板</h3>
        <p class="panel-text">前端可连续加入多图，后端仍严格单图串行，避免显存峰值叠加。</p>
        <div class="queue-summary">
            <span>总数 {len(items)}</span>
            <span>完成 {summary[QUEUE_STATUS_DONE]}</span>
            <span>取消 {summary[QUEUE_STATUS_CANCELLED]}</span>
            <span>失败 {summary[QUEUE_STATUS_FAILED]}</span>
        </div>
        {''.join(rows)}
    </div>
    """


def build_history_dashboard(history_items: Optional[List[Dict[str, Any]]]) -> str:
    items = history_items or []
    if not items:
        return """
        <div class="history-card">
            <h3 class="history-title">最近 3 步历史</h3>
            <p class="panel-text">完成处理后会自动记录最近 3 次结果，可一键回退到上一版。</p>
        </div>
        """

    rows = []
    for index, item in enumerate(items, start=1):
        task = html.escape(item.get("task_label", "图像处理"))
        timestamp = html.escape(item.get("timestamp", ""))
        rows.append(
            f"""
            <div class="history-item">
                <span>#{index} {task}</span>
                <span class="history-time">{timestamp}</span>
            </div>
            """
        )
    return f"""
    <div class="history-card">
        <h3 class="history-title">最近 3 步历史</h3>
        {''.join(rows)}
    </div>
    """


def build_recent_assets_dashboard() -> str:
    items = list_recent_output_bundles(Path(OUTPUT_DIR), limit=3)
    if not items:
        return """
        <div class="history-card">
            <h3 class="history-title">最近导出资产</h3>
            <p class="panel-text">完成处理或导出商业报告后，这里会显示最近 3 个本地归档目录。</p>
        </div>
        """

    rows = []
    for item in items:
        name = html.escape(item["name"])
        bundle_type = html.escape(item["type"])
        mtime = html.escape(item["mtime"])
        report = item.get("report") or item.get("result") or item.get("path")
        path_text = html.escape(report)
        rows.append(
            f"""
            <div class="history-item">
                <span class="asset-name">{name}</span>
                <span class="history-time">{mtime}</span>
            </div>
            <div class="asset-meta">
                <span>{bundle_type}</span>
                <span>本地 outputs</span>
            </div>
            <div class="asset-path">{path_text}</div>
            """
        )

    return f"""
    <div class="history-card">
        <h3 class="history-title">最近导出资产</h3>
        {''.join(rows)}
    </div>
    """


def append_history(
    history_items: Optional[List[Dict[str, Any]]],
    before: Optional[Image.Image],
    result: Optional[Image.Image],
    mask: Optional[Image.Image],
    status: str,
    task_type: str,
) -> List[Dict[str, Any]]:
    if before is None or result is None:
        return history_items or []

    entry = {
        "timestamp": datetime.now().strftime("%H:%M:%S"),
        "task_type": task_type,
        "task_label": TASK_LABELS.get(task_type, task_type),
        "before": before.copy(),
        "result": result.copy(),
        "mask": mask.copy() if mask is not None else None,
        "status": status,
    }
    return [entry] + list(history_items or [])[:2]


def get_file_path(file_obj: Any) -> Optional[str]:
    if file_obj is None:
        return None
    if isinstance(file_obj, str):
        return file_obj
    if isinstance(file_obj, dict):
        return file_obj.get("name") or file_obj.get("path")
    return getattr(file_obj, "name", None)


def create_report_panel(image: Optional[Image.Image], title: str, size: Tuple[int, int]) -> Image.Image:
    panel = Image.new("RGB", size, color=(9, 18, 32))
    draw = ImageDraw.Draw(panel)
    draw.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=24, outline=(38, 198, 218), width=2)
    draw.text((24, 22), title, fill=(214, 244, 255), font=ImageFont.load_default())

    if image is None:
        draw.text((24, size[1] // 2), "No image", fill=(130, 150, 170), font=ImageFont.load_default())
        return panel

    image_box = (24, 58, size[0] - 24, size[1] - 24)
    contained = ImageOps.contain(image.convert("RGB"), (image_box[2] - image_box[0], image_box[3] - image_box[1]))
    x = image_box[0] + (image_box[2] - image_box[0] - contained.size[0]) // 2
    y = image_box[1] + (image_box[3] - image_box[1] - contained.size[1]) // 2
    panel.paste(contained, (x, y))
    return panel


def create_output_bundle_dir(prefix: str, task_type: str = "task") -> Path:
    return create_bundle_dir(Path(OUTPUT_DIR), prefix, task_type)


def save_processing_artifacts(
    before: Optional[Image.Image],
    result: Optional[Image.Image],
    mask: Optional[Image.Image],
    status: str,
    task_type: str,
    source_name: str = "",
) -> Optional[str]:
    if before is None or result is None:
        return None

    bundle_dir = create_output_bundle_dir("task", task_type)
    save_image_artifact(before.convert("RGB"), bundle_dir / "original.png")
    save_image_artifact(result.convert("RGB"), bundle_dir / "result.png")
    if mask is not None:
        save_image_artifact(mask.convert("RGB"), bundle_dir / "mask.png")

    manifest = [
        "# VisionCraft-Studio Output Bundle",
        "",
        f"- Created At: {datetime.now().isoformat(timespec='seconds')}",
        f"- Task Type: {task_type}",
    ]
    if source_name:
        manifest.append(f"- Source: {source_name}")
    manifest.extend(["", "## Status", "", status or ""])
    (bundle_dir / "manifest.md").write_text("\n".join(manifest), encoding="utf-8")
    return str(bundle_dir)


def append_local_output_note(status: str, output_path: Optional[str], title: str = "本地归档") -> str:
    if not output_path:
        return status
    return f"{status}\n\n### {title}\n- 文件已保存到本地 `outputs` 目录：`{output_path}`"


def export_commercial_report(
    before: Optional[Image.Image],
    result: Optional[Image.Image],
    mask: Optional[Image.Image],
    status: str,
) -> Tuple[Optional[str], str, str]:
    if before is None or result is None:
        return None, build_error_markdown("请先完成一次图像处理，再导出商业报告。"), build_recent_assets_dashboard()

    bundle_dir = create_output_bundle_dir("report", "commercial")
    canvas = Image.new("RGB", (1680, 980), color=(3, 7, 18))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, 1680, 980), fill=(3, 7, 18))
    draw.text((52, 42), "VisionCraft-Studio 商业效果报告", fill=(230, 250, 255), font=ImageFont.load_default())
    draw.text((52, 70), "GroundingDINO + SAM + Stable Diffusion SaaS Workflow", fill=(99, 214, 236), font=ImageFont.load_default())

    panel_size = (500, 680)
    panels = [
        create_report_panel(before, "Original", panel_size),
        create_report_panel(mask.convert("RGB") if mask else None, "Mask", panel_size),
        create_report_panel(result, "Result", panel_size),
    ]
    for x, panel in zip((52, 590, 1128), panels):
        canvas.paste(panel, (x, 132))

    wrapped_status = textwrap.wrap(status.replace("\n", " | "), width=150)[:4]
    y = 838
    for line in wrapped_status:
        draw.text((52, y), line, fill=(145, 164, 184), font=ImageFont.load_default())
        y += 22

    watermark_text = REPORT_WATERMARK
    bbox = draw.textbbox((0, 0), watermark_text, font=ImageFont.load_default())
    draw.text((1628 - (bbox[2] - bbox[0]), 930), watermark_text, fill=(163, 230, 53), font=ImageFont.load_default())

    save_image_artifact(before.convert("RGB"), bundle_dir / "original.png")
    save_image_artifact(result.convert("RGB"), bundle_dir / "result.png")
    if mask is not None:
        save_image_artifact(mask.convert("RGB"), bundle_dir / "mask.png")
    (bundle_dir / "manifest.md").write_text(status or "", encoding="utf-8")

    path = bundle_dir / "commercial_report.png"
    canvas.save(path)
    return str(path), status + (
        "\n\n### 商业报告导出完成\n"
        f"- 展示报告：`{path}`\n"
        f"- 完整归档目录：`{bundle_dir}`\n"
        f"- 报告右下角已添加水印：`{REPORT_WATERMARK}`"
    ), build_recent_assets_dashboard()


def parse_image_editor_input(input_image: Any) -> Tuple[Image.Image, Optional[Image.Image]]:
    def to_pil_image(value: Any) -> Optional[Image.Image]:
        if value is None:
            return None
        if isinstance(value, Image.Image):
            return value
        return Image.fromarray(np.array(value))

    if isinstance(input_image, dict):
        if "image" in input_image or "mask" in input_image:
            image = input_image.get("image")
            mask = input_image.get("mask")
        else:
            background = to_pil_image(input_image.get("background"))
            composite = to_pil_image(input_image.get("composite"))
            layers = [to_pil_image(layer) for layer in input_image.get("layers", []) if layer is not None]
            image = background or composite
            mask = None
            if layers:
                mask = Image.new("L", layers[0].size, color=0)
                mask_np = np.zeros((layers[0].size[1], layers[0].size[0]), dtype=np.uint8)
                for layer in layers:
                    alpha = np.array(layer.convert("RGBA").getchannel("A"), dtype=np.uint8)
                    mask_np = np.maximum(mask_np, alpha)
                mask = Image.fromarray(mask_np, mode="L")
    else:
        image = input_image
        mask = None

    if image is None:
        raise ValueError("请先上传一张待处理图片。")

    image = to_pil_image(image)
    mask = to_pil_image(mask)

    return image.convert("RGB"), mask


def build_input_image_component() -> gr.components.Component:
    common_kwargs = {
        "type": "pil",
        "value": "assets/demo1.jpg",
        "label": "上传商品图片（支持直接在图上涂抹）",
    }

    if GRADIO_IMAGE_ACCEPTS_TOOL:
        image_kwargs = dict(common_kwargs)
        image_kwargs["tool"] = "sketch"
        if GRADIO_IMAGE_ACCEPTS_SOURCE:
            image_kwargs["source"] = "upload"
        else:
            image_kwargs["sources"] = "upload"
        return gr.Image(**image_kwargs)

    if hasattr(gr, "ImageEditor"):
        return gr.ImageEditor(
            **common_kwargs,
            sources="upload",
            brush=gr.Brush(colors=["#ffffff"], color_mode="fixed"),
            eraser=gr.Eraser(),
            transforms=(),
            layers=True,
        )

    image_kwargs = dict(common_kwargs)
    if GRADIO_IMAGE_ACCEPTS_SOURCE:
        image_kwargs["source"] = "upload"
    else:
        image_kwargs["sources"] = "upload"
    return gr.Image(**image_kwargs)


def current_peak_vram_mb() -> Optional[float]:
    if not torch.cuda.is_available():
        return None
    return torch.cuda.max_memory_allocated() / 1024 ** 2


class LocalGroundingBackend:
    name = "groundingdino-local"
    note = "本地 GroundingDINO 自定义算子 smoke test 通过"

    def __init__(self) -> None:
        self.model = None

    @staticmethod
    def custom_ops_available() -> bool:
        try:
            import groundingdino._C  # type: ignore

            return True
        except Exception:
            return False

    def load(self) -> None:
        if LOCAL_GROUNDING_IMPORT_ERROR is not None:
            raise RuntimeError(f"本地 GroundingDINO 导入失败: {LOCAL_GROUNDING_IMPORT_ERROR}")

        args = SLConfig.fromfile(CONFIG_FILE)
        args.device = DEVICE
        model = build_model(args)
        checkpoint = torch.load(LOCAL_GROUNDING_CHECKPOINT, map_location="cpu")
        model.load_state_dict(clean_state_dict(checkpoint["model"]), strict=False)
        model.eval()
        model.to(device=DEVICE)
        if DEVICE == "cuda":
            model.half()
        self.model = model
        self._smoke_test()

    def _smoke_test(self) -> None:
        dummy = Image.new("RGB", (64, 64), color="white")
        image = transform_image(dummy).to(device=DEVICE, dtype=MAIN_DTYPE)
        with torch.inference_mode(), autocast_context():
            _ = self.model(image[None], captions=["object."])

    def predict(
        self,
        image_pil: Image.Image,
        caption: str,
        box_threshold: float,
        text_threshold: float,
    ) -> Tuple[torch.Tensor, torch.Tensor, List[str]]:
        caption = normalize_caption(caption)
        image = transform_image(image_pil).to(device=DEVICE, dtype=MAIN_DTYPE)

        with torch.inference_mode(), autocast_context():
            outputs = self.model(image[None], captions=[caption])

        logits = outputs["pred_logits"].cpu().sigmoid()[0]
        boxes = outputs["pred_boxes"].cpu()[0]
        logits_filt = logits.clone()
        boxes_filt = boxes.clone()
        filt_mask = logits_filt.max(dim=1)[0] > box_threshold
        logits_filt = logits_filt[filt_mask]
        boxes_filt = boxes_filt[filt_mask]

        tokenizer = self.model.tokenizer
        tokenized = tokenizer(caption)
        pred_phrases = []
        scores = []
        for logit, _ in zip(logits_filt, boxes_filt):
            pred_phrase = get_phrases_from_posmap(logit > text_threshold, tokenized, tokenizer)
            pred_phrases.append(pred_phrase)
            scores.append(logit.max().item())
        return boxes_filt, torch.tensor(scores), pred_phrases

    def to(self, device: str) -> None:
        if self.model is not None:
            self.model.to(device=device)


class HFGroundingBackend:
    name = "groundingdino-hf"
    note = "使用 Hugging Face Grounding DINO，已禁用自定义 kernels"

    def __init__(self) -> None:
        self.processor = None
        self.model = None

    def load(self) -> None:
        processor_cls = GroundingDinoProcessor or AutoProcessor
        self.processor = processor_cls.from_pretrained(HF_GROUNDING_MODEL_ID)

        load_kwargs = {
            "torch_dtype": MAIN_DTYPE,
            "low_cpu_mem_usage": True,
        }
        try:
            self.model = AutoModelForZeroShotObjectDetection.from_pretrained(
                HF_GROUNDING_MODEL_ID,
                disable_custom_kernels=True,
                **load_kwargs,
            )
        except TypeError:
            self.model = AutoModelForZeroShotObjectDetection.from_pretrained(
                HF_GROUNDING_MODEL_ID,
                **load_kwargs,
            )
            if hasattr(self.model, "config") and hasattr(self.model.config, "disable_custom_kernels"):
                self.model.config.disable_custom_kernels = True

        self.model.eval()
        self.model.to(device=DEVICE)

    def predict(
        self,
        image_pil: Image.Image,
        caption: str,
        box_threshold: float,
        text_threshold: float,
    ) -> Tuple[torch.Tensor, torch.Tensor, List[str]]:
        caption = normalize_caption(caption)
        batch = self.processor(images=image_pil, text=caption, return_tensors="pt")
        batch = move_tensor_batch_to_device(batch, DEVICE, dtype=MAIN_DTYPE)

        with torch.inference_mode(), autocast_context():
            outputs = self.model(**batch)

        results = self.processor.post_process_grounded_object_detection(
            outputs,
            batch["input_ids"],
            box_threshold=box_threshold,
            text_threshold=text_threshold,
            target_sizes=[image_pil.size[::-1]],
        )
        result = results[0]
        boxes = result["boxes"].detach().cpu() if len(result["boxes"]) else torch.zeros((0, 4))
        scores = result["scores"].detach().cpu() if len(result["scores"]) else torch.zeros((0,))
        labels = list(result.get("text_labels", result["labels"]))
        return boxes, scores, labels

    def to(self, device: str) -> None:
        if self.model is not None:
            self.model.to(device=device)


def ensure_grounding_backend() -> Any:
    backend = MODEL_STATE["grounding_backend"]
    if backend is not None:
        return backend

    if LocalGroundingBackend.custom_ops_available():
        try:
            backend = LocalGroundingBackend()
            backend.load()
            MODEL_STATE["grounding_backend"] = backend
            return backend
        except Exception as exc:
            warnings.warn(f"本地 GroundingDINO backend 启动失败，切换到 HF fallback: {exc}")
            cleanup_cuda_memory()

    backend = HFGroundingBackend()
    backend.load()
    MODEL_STATE["grounding_backend"] = backend
    return backend


def reset_grounding_backend() -> None:
    backend = MODEL_STATE["grounding_backend"]
    if backend is not None and hasattr(backend, "to"):
        backend.to("cpu")
    MODEL_STATE["grounding_backend"] = None
    cleanup_cuda_memory()


def ensure_sam_components() -> Tuple[Any, SamPredictor, SamAutomaticMaskGenerator]:
    if MODEL_STATE["sam_predictor"] is not None:
        return (
            MODEL_STATE["sam_model"],
            MODEL_STATE["sam_predictor"],
            MODEL_STATE["sam_automask_generator"],
        )

    if not os.path.exists(SAM_CHECKPOINT):
        raise FileNotFoundError(f"未找到 SAM 权重: {SAM_CHECKPOINT}")

    sam_model = build_sam(checkpoint=SAM_CHECKPOINT)
    sam_model.to(device=DEVICE)

    predictor = SamPredictor(sam_model)
    automask_generator = SamAutomaticMaskGenerator(sam_model)
    MODEL_STATE["sam_model"] = sam_model
    MODEL_STATE["sam_predictor"] = predictor
    MODEL_STATE["sam_automask_generator"] = automask_generator
    return sam_model, predictor, automask_generator


def move_grounding_backend_to(device: str) -> None:
    backend = MODEL_STATE["grounding_backend"]
    if backend is not None:
        backend.to(device)


def move_sam_model_to(device: str) -> None:
    sam_model = MODEL_STATE["sam_model"]
    if sam_model is not None:
        sam_model.to(device=device)


def move_primary_models_to(device: str) -> None:
    move_grounding_backend_to(device)
    move_sam_model_to(device)


@contextmanager
def offload_primary_to_cpu():
    move_primary_models_to("cpu")
    cleanup_cuda_memory()
    try:
        yield
    finally:
        move_primary_models_to(DEVICE)


def ensure_primary_models_on_gpu() -> Tuple[Any, SamPredictor, SamAutomaticMaskGenerator]:
    ensure_cuda_available()
    backend = ensure_grounding_backend()
    _, predictor, automask_generator = ensure_sam_components()
    move_primary_models_to(DEVICE)
    return backend, predictor, automask_generator


def ensure_sam_components_on_gpu(offload_grounding: bool = False) -> Tuple[SamPredictor, SamAutomaticMaskGenerator]:
    ensure_cuda_available()
    _, predictor, automask_generator = ensure_sam_components()
    if offload_grounding:
        move_grounding_backend_to("cpu")
        cleanup_cuda_memory()
    move_sam_model_to(DEVICE)
    return predictor, automask_generator


def ensure_blip_components() -> Tuple[BlipProcessor, BlipForConditionalGeneration]:
    processor = MODEL_STATE["blip_processor"]
    model = MODEL_STATE["blip_model"]
    if processor is None:
        processor = BlipProcessor.from_pretrained(BLIP_MODEL_ID)
        MODEL_STATE["blip_processor"] = processor
    if model is None:
        model = BlipForConditionalGeneration.from_pretrained(
            BLIP_MODEL_ID,
            torch_dtype=BLIP_DTYPE,
        )
        model.eval()
        model.to(device=DEVICE)
        MODEL_STATE["blip_model"] = model
    return processor, model


def release_blip_model() -> None:
    model = MODEL_STATE["blip_model"]
    if model is not None:
        model.to("cpu")
    MODEL_STATE["blip_model"] = None
    cleanup_cuda_memory()


def generate_caption(raw_image: Image.Image) -> str:
    ensure_cuda_available()
    try:
        processor, blip_model = ensure_blip_components()
        batch = processor(images=raw_image, return_tensors="pt")
        batch = move_tensor_batch_to_device(batch, DEVICE, dtype=BLIP_DTYPE)

        with torch.inference_mode(), autocast_context():
            output = blip_model.generate(**batch, max_new_tokens=32)

        caption = re.sub(r"\s+", " ", processor.decode(output[0], skip_special_tokens=True)).strip()
        if len(caption) < 3:
            raise RuntimeError("BLIP 生成的图片描述为空或过短。")
        return caption
    finally:
        release_blip_model()


def ensure_inpaint_pipeline() -> StableDiffusionInpaintPipeline:
    pipeline = MODEL_STATE["inpaint_pipeline"]
    if pipeline is not None:
        return pipeline

    ensure_cuda_available()
    pipeline = StableDiffusionInpaintPipeline.from_pretrained(
        INPAINT_MODEL_ID,
        torch_dtype=SD_DTYPE,
        low_cpu_mem_usage=True,
    )
    pipeline.enable_attention_slicing("auto")
    pipeline.enable_vae_slicing()
    if hasattr(pipeline, "safety_checker"):
        pipeline.safety_checker = None
    if hasattr(pipeline, "requires_safety_checker"):
        pipeline.requires_safety_checker = False
    pipeline.enable_model_cpu_offload()
    MODEL_STATE["inpaint_pipeline"] = pipeline
    return pipeline


def run_grounding_detection(
    backend: Any,
    image_pil: Image.Image,
    text_prompt: str,
    box_threshold: float,
    text_threshold: float,
) -> Tuple[torch.Tensor, torch.Tensor, List[str], str, str]:
    try:
        boxes_filt, scores, labels = backend.predict(image_pil, text_prompt, box_threshold, text_threshold)
        return boxes_filt, scores, labels, backend.name, backend.note
    except Exception as exc:
        if backend.name == "groundingdino-local":
            warnings.warn(f"本地 GroundingDINO 推理失败，自动回退到 HF backend: {exc}")
            reset_grounding_backend()
            fallback = ensure_grounding_backend()
            boxes_filt, scores, labels = fallback.predict(image_pil, text_prompt, box_threshold, text_threshold)
            return boxes_filt, scores, labels, fallback.name, fallback.note
        raise


def rescale_boxes_to_image(boxes: torch.Tensor, size: Tuple[int, int], normalized: bool) -> torch.Tensor:
    if boxes.numel() == 0:
        return boxes.reshape(0, 4)

    if not normalized:
        return boxes.float().cpu()

    height, width = size[1], size[0]
    scaled_boxes = boxes.clone()
    for index in range(scaled_boxes.size(0)):
        scaled_boxes[index] = scaled_boxes[index] * torch.tensor([width, height, width, height])
        scaled_boxes[index][:2] -= scaled_boxes[index][2:] / 2
        scaled_boxes[index][2:] += scaled_boxes[index][:2]
    return scaled_boxes.float().cpu()


def clamp_boxes_to_image(boxes: torch.Tensor, size: Tuple[int, int]) -> torch.Tensor:
    if boxes.numel() == 0:
        return boxes.reshape(0, 4).float().cpu()
    width, height = size
    clamped = boxes.float().cpu().clone()
    clamped[:, 0::2] = clamped[:, 0::2].clamp(0, width - 1)
    clamped[:, 1::2] = clamped[:, 1::2].clamp(0, height - 1)
    return clamped


def sanitize_detection_results(
    boxes: torch.Tensor,
    scores: torch.Tensor,
    labels: List[str],
    image_size: Tuple[int, int],
    iou_threshold: float,
) -> Tuple[torch.Tensor, torch.Tensor, List[str], int]:
    boxes = clamp_boxes_to_image(boxes, image_size)
    if boxes.numel() == 0:
        return boxes.reshape(0, 4), scores.reshape(0), [], 0

    widths = boxes[:, 2] - boxes[:, 0]
    heights = boxes[:, 3] - boxes[:, 1]
    valid = (widths >= 2) & (heights >= 2)
    dropped = int((~valid).sum().item())
    boxes = boxes[valid]
    scores = scores.float().cpu()[valid] if scores.numel() else torch.zeros((boxes.size(0),))
    labels = [label for label, keep in zip(labels, valid.tolist()) if keep]

    if boxes.size(0) <= 1:
        return boxes, scores, labels, dropped

    keep = torchvision.ops.nms(boxes, scores, iou_threshold)
    dropped += boxes.size(0) - keep.numel()
    return boxes[keep], scores[keep], [labels[index] for index in keep.tolist()], dropped


def predict_masks_from_boxes(
    predictor: SamPredictor,
    image_np: np.ndarray,
    boxes_filt: torch.Tensor,
) -> torch.Tensor:
    SAM_EMBEDDING_CACHE.ensure_image(predictor, image_np)
    transformed_boxes = predictor.transform.apply_boxes_torch(boxes_filt, image_np.shape[:2]).to(DEVICE)
    with torch.inference_mode(), autocast_context():
        masks, _, _ = predictor.predict_torch(
            point_coords=None,
            point_labels=None,
            boxes=transformed_boxes,
            multimask_output=False,
        )
    return masks


def build_mask_outputs(size: Tuple[int, int], masks: torch.Tensor) -> Tuple[Image.Image, Image.Image]:
    overlay = Image.new("RGBA", size, color=(0, 0, 0, 0))
    overlay_draw = ImageDraw.Draw(overlay)
    binary_union = np.zeros((size[1], size[0]), dtype=np.uint8)

    for mask in masks:
        mask_np = mask[0].detach().cpu().numpy().astype(bool)
        draw_mask(mask_np, overlay_draw, random_color=True)
        binary_union = np.maximum(binary_union, mask_np.astype(np.uint8) * 255)

    mask_preview = Image.fromarray(binary_union, mode="L")
    return overlay, mask_preview


def render_segmentation_result(
    image_pil: Image.Image,
    boxes_filt: torch.Tensor,
    labels: List[str],
    masks: torch.Tensor,
    caption: Optional[str] = None,
) -> Tuple[Image.Image, Image.Image]:
    overlay, mask_preview = build_mask_outputs(image_pil.size, masks)
    annotated = image_pil.copy()
    draw = ImageDraw.Draw(annotated)
    for box, label in zip(boxes_filt, labels):
        draw_box(box, draw, label)
    if caption:
        draw.text((12, 12), caption, fill="black", font=ImageFont.load_default())

    composited = annotated.convert("RGBA")
    composited.alpha_composite(overlay)
    return composited, mask_preview


def normalize_scribble_mask(scribble: Image.Image, image_size: Tuple[int, int]) -> np.ndarray:
    scribble_l = scribble.convert("L")
    if scribble_l.size != image_size:
        scribble_l = scribble_l.resize(image_size, resample=Image.Resampling.NEAREST)
    return np.array(scribble_l) > 0


def center_points_yx_to_xy(centers: List[Tuple[float, float]]) -> torch.Tensor:
    valid_points = []
    for center_y, center_x in centers:
        if np.isfinite(center_x) and np.isfinite(center_y):
            valid_points.append((float(center_x), float(center_y)))
    if not valid_points:
        raise ValueError("未能从涂抹区域计算出有效提示点，请重新涂抹更明确的区域。")
    return torch.tensor(valid_points, dtype=torch.float32)


def run_scribble_task(
    image_pil: Image.Image,
    scribble: Optional[Image.Image],
    predictor: SamPredictor,
    scribble_mode: str,
) -> Tuple[Image.Image, Image.Image]:
    if scribble is None:
        raise ValueError("涂抹模式需要在图片上用鼠标勾画目标区域。")

    image_np = np.array(image_pil)
    SAM_EMBEDDING_CACHE.ensure_image(predictor, image_np)
    scribble_mask = normalize_scribble_mask(scribble, image_pil.size)
    labeled_array, num_features = ndimage.label(scribble_mask)
    if num_features == 0:
        raise ValueError("请先在图片上画出至少一个涂抹点。")

    centers = ndimage.center_of_mass(scribble_mask, labeled_array, range(1, num_features + 1))
    point_coords = center_points_yx_to_xy(centers)
    point_coords = predictor.transform.apply_coords_torch(point_coords, image_np.shape[:2]).to(DEVICE)
    if scribble_mode == "split":
        point_coords = point_coords.unsqueeze(1)
        point_labels = torch.ones((len(centers), 1), dtype=torch.int64, device=DEVICE)
    else:
        point_coords = point_coords.unsqueeze(0)
        point_labels = torch.ones((1, len(centers)), dtype=torch.int64, device=DEVICE)

    with torch.inference_mode(), autocast_context():
        masks, _, _ = predictor.predict_torch(
            point_coords=point_coords,
            point_labels=point_labels,
            mask_input=None,
            boxes=None,
            multimask_output=False,
        )

    overlay, mask_preview = build_mask_outputs(image_pil.size, masks)
    composited = image_pil.convert("RGBA")
    composited.alpha_composite(overlay)
    return composited, mask_preview


def run_automask_task(
    image_pil: Image.Image,
    automask_generator: SamAutomaticMaskGenerator,
) -> Tuple[Image.Image, Optional[Image.Image], int]:
    masks = automask_generator.generate(np.array(image_pil))
    result, encoded_map = show_anns(masks)
    if result is None:
        raise ValueError("自动分割未生成任何掩码。")
    mask_preview = None
    if encoded_map is not None:
        binary_mask = (np.any(encoded_map > 0, axis=2).astype(np.uint8) * 255)
        mask_preview = Image.fromarray(binary_mask, mode="L")
    return result, mask_preview, len(masks)


def binary_mask_from_sam(masks: torch.Tensor, first_only: bool) -> np.ndarray:
    selected_masks = masks[:1] if first_only else masks
    combined = torch.sum(selected_masks, dim=0).unsqueeze(0)
    combined = torch.where(combined > 0, True, False)
    return combined[0][0].detach().cpu().numpy().astype(bool)


def mask_pixels_from_ratio(image_size: Tuple[int, int], ratio: float, minimum: int, maximum: int) -> int:
    pixels = int(round(max(image_size) * ratio))
    return max(minimum, min(maximum, pixels))


def dilate_binary_mask(mask: np.ndarray, pixels: int) -> np.ndarray:
    if pixels <= 0:
        return mask
    return ndimage.binary_dilation(mask, iterations=pixels)


def soften_binary_mask(
    mask: np.ndarray,
    image_size: Tuple[int, int],
    padding_px: int,
    blur_px: int,
    fill_holes: bool = True,
) -> Image.Image:
    cleaned = ndimage.binary_fill_holes(mask) if fill_holes else mask
    expanded = dilate_binary_mask(cleaned, padding_px)
    mask_float = expanded.astype(np.float32) * 255.0
    if blur_px > 0:
        mask_float = ndimage.gaussian_filter(mask_float, sigma=blur_px)
    mask_uint8 = np.clip(mask_float, 0, 255).astype(np.uint8)
    return Image.fromarray(mask_uint8, mode="L").resize(image_size, resample=Image.Resampling.LANCZOS)


def build_inpaint_mask(masks: torch.Tensor, inpaint_mode: str, image_size: Tuple[int, int]) -> Tuple[Image.Image, str]:
    first_only = inpaint_mode in {"first", "background_first"}
    repaint_background = inpaint_mode in {"background", "background_first"}
    target_mask = binary_mask_from_sam(masks, first_only=first_only)

    padding_px = mask_pixels_from_ratio(image_size, INPAINT_MASK_PADDING_RATIO, minimum=4, maximum=32)
    blur_px = mask_pixels_from_ratio(image_size, INPAINT_MASK_BLUR_RATIO, minimum=2, maximum=18)

    if repaint_background:
        # Protect the detected subject with a small margin, then repaint only the outside background.
        protected_subject = dilate_binary_mask(ndimage.binary_fill_holes(target_mask), padding_px)
        repaint_mask = np.logical_not(protected_subject)
        scope_label = "保留目标并重绘背景"
        return soften_binary_mask(repaint_mask, image_size, padding_px=0, blur_px=blur_px, fill_holes=False), scope_label

    scope_label = "重绘首个目标区域" if first_only else "重绘全部目标区域"
    return soften_binary_mask(target_mask, image_size, padding_px=padding_px, blur_px=blur_px), scope_label


def describe_inpaint_mode(inpaint_mode: str) -> str:
    return {
        "merge": "去除/重绘全部目标区域",
        "first": "仅去除/重绘首个目标",
        "background": "保留目标，重绘外部背景",
        "background_first": "保留首个目标，重绘外部背景",
    }.get(inpaint_mode, inpaint_mode)


def resize_for_inpainting(image_size: Tuple[int, int]) -> Tuple[int, int]:
    max_dimension = max(image_size)
    resize_ratio = min(MAX_INPAINT_SIZE / max_dimension, 1.0)
    resized_width = max(8, (int(image_size[0] * resize_ratio) // 8) * 8)
    resized_height = max(8, (int(image_size[1] * resize_ratio) // 8) * 8)
    return resized_width, resized_height


def run_inpainting_task(
    image_pil: Image.Image,
    masks: torch.Tensor,
    inpaint_prompt: str,
    inpaint_mode: str,
    session_id: str,
    progress: Any = None,
) -> Tuple[Image.Image, Image.Image]:
    if not inpaint_prompt.strip():
        raise ValueError("背景复原模式需要填写\u201c背景复原提示词\u201d\u3002")

    mask_pil, _ = build_inpaint_mask(masks, inpaint_mode, image_pil.size)

    resized_size = resize_for_inpainting(image_pil.size)
    resized_image = image_pil.resize(resized_size, resample=Image.Resampling.LANCZOS)
    resized_mask = mask_pil.resize(resized_size, resample=Image.Resampling.LANCZOS)

    def cancel_and_progress_callback(_pipeline, step_index, _timestep, callback_kwargs):
        check_cancelled(session_id)
        if progress is not None:
            progress((step_index + 1) / DEFAULT_INPAINT_STEPS, desc="背景复原中...")
        return callback_kwargs

    with offload_primary_to_cpu():
        pipeline = ensure_inpaint_pipeline()
        with torch.inference_mode():
            output = pipeline(
                prompt=inpaint_prompt,
                negative_prompt=INPAINT_NEGATIVE_PROMPT,
                image=resized_image,
                mask_image=resized_mask,
                num_inference_steps=DEFAULT_INPAINT_STEPS,
                guidance_scale=INPAINT_GUIDANCE_SCALE,
                strength=INPAINT_STRENGTH,
                callback_on_step_end=cancel_and_progress_callback,
            ).images[0]
        cleanup_cuda_memory()

    restored = output.resize(image_pil.size, resample=Image.Resampling.LANCZOS).convert("RGB")
    composited = Image.composite(restored, image_pil.convert("RGB"), mask_pil)
    return composited, mask_pil


def run_grounded_sam(
    input_image: Any,
    text_prompt: str,
    task_type: str,
    inpaint_prompt: str,
    box_threshold: float,
    text_threshold: float,
    iou_threshold: float,
    inpaint_mode: str,
    scribble_mode: str,
    session_id: str,
    progress: Any = None,
) -> Tuple[Image.Image, Optional[Image.Image], str]:
    ensure_cuda_available()
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    torch.cuda.reset_peak_memory_stats()
    set_cancel_flag(session_id, False)
    prompt_notes: List[str] = []

    try:
        image_pil, scribble = parse_image_editor_input(input_image)
        image_pil, resize_note = validate_and_resize_image(image_pil)
        if resize_note:
            prompt_notes.append(resize_note)
        image_np = np.array(image_pil)
        check_cancelled(session_id)
        if task_type == "automask":
            _, automask_generator = ensure_sam_components_on_gpu(offload_grounding=True)
            check_cancelled(session_id)
            result_image, mask_preview, mask_count = run_automask_task(image_pil, automask_generator)
            check_cancelled(session_id)
            status = build_status_markdown(
                task_type,
                "sam-automask",
                "",
                note=f"整图自动分割不依赖 GroundingDINO；本次生成 {mask_count} 个候选 Mask。",
                vram_mb=current_peak_vram_mb(),
            )
            return result_image, mask_preview, status

        if task_type == "scribble":
            predictor, _ = ensure_sam_components_on_gpu(offload_grounding=True)
            check_cancelled(session_id)
            result_image, mask_preview = run_scribble_task(image_pil, scribble, predictor, scribble_mode)
            check_cancelled(session_id)
            scribble_mode_label = "按点拆分" if scribble_mode == "split" else "单一目标"
            status = build_status_markdown(
                task_type,
                "sam-scribble",
                "",
                note=f"已基于你的手绘点位完成交互式分割，当前策略为“{scribble_mode_label}”。",
                vram_mb=current_peak_vram_mb(),
            )
            return result_image, mask_preview, status

        backend, predictor, _ = ensure_primary_models_on_gpu()
        prompt_used = text_prompt.strip()
        inpaint_prompt_used = inpaint_prompt.strip()
        if task_type == "automatic":
            try:
                prompt_used = generate_caption(image_pil)
                prompt_notes.append(f"BLIP 自动识别结果: {prompt_used}")
            except Exception as exc:
                traceback.print_exc()
                prompt_used = "main object"
                prompt_notes.append(f"BLIP 自动识别失败，已降级使用通用目标词 `main object`: {exc}")
        else:
            prompt_used, prompt_note = prepare_detection_prompt(prompt_used, task_type)
            if prompt_note:
                prompt_notes.append(prompt_note)
        if not prompt_used:
            raise ValueError("请填写“商品目标描述”，或者切换到 automatic 自动识别模式。")

        if task_type == "inpainting":
            inpaint_prompt_used, inpaint_prompt_note = prepare_inpaint_prompt(inpaint_prompt_used)
            if inpaint_prompt_note:
                prompt_notes.append(inpaint_prompt_note)

        check_cancelled(session_id)
        boxes_filt, scores, raw_labels, backend_name, backend_note = run_grounding_detection(
            backend,
            image_pil,
            prompt_used,
            box_threshold,
            text_threshold,
        )
        check_cancelled(session_id)

        normalized_boxes = backend_name == "groundingdino-local"
        boxes_filt = rescale_boxes_to_image(boxes_filt, image_pil.size, normalized=normalized_boxes)
        boxes_filt, scores, raw_labels, dropped_boxes = sanitize_detection_results(
            boxes_filt,
            scores,
            raw_labels,
            image_pil.size,
            iou_threshold,
        )
        if dropped_boxes:
            prompt_notes.append(f"已自动过滤 {dropped_boxes} 个越界、零面积或重复检测框。")
        if boxes_filt.size(0) == 0:
            status = build_status_markdown(
                task_type,
                backend_name,
                prompt_used,
                note="；".join(part for part in [backend_note, *prompt_notes, "当前阈值下未检测到目标。"] if part),
                vram_mb=current_peak_vram_mb(),
            )
            return image_pil, None, status

        formatted_labels = format_labels(raw_labels, scores)

        if task_type == "det":
            annotated = image_pil.copy()
            draw = ImageDraw.Draw(annotated)
            for box, label in zip(boxes_filt, formatted_labels):
                draw_box(box, draw, label)
            status = build_status_markdown(
                task_type,
                backend_name,
                prompt_used,
                labels=formatted_labels,
                note="；".join(part for part in [backend_note, *prompt_notes] if part),
                vram_mb=current_peak_vram_mb(),
            )
            return annotated, None, status

        check_cancelled(session_id)
        masks = predict_masks_from_boxes(predictor, image_np, boxes_filt)
        check_cancelled(session_id)
        if task_type in {"seg", "automatic"}:
            result_image, mask_preview = render_segmentation_result(
                image_pil,
                boxes_filt,
                formatted_labels,
                masks,
                caption=prompt_used if task_type == "automatic" else None,
            )
            status = build_status_markdown(
                task_type,
                backend_name,
                prompt_used,
                labels=formatted_labels,
                note="；".join(part for part in [backend_note, *prompt_notes] if part),
                vram_mb=current_peak_vram_mb(),
            )
            return result_image, mask_preview, status

        if task_type == "inpainting":
            result_image, mask_preview = run_inpainting_task(
                image_pil=image_pil,
                masks=masks,
                inpaint_prompt=inpaint_prompt_used,
                inpaint_mode=inpaint_mode,
                session_id=session_id,
                progress=progress,
            )
            check_cancelled(session_id)
            status = build_status_markdown(
                task_type,
                backend_name,
                prompt_used,
                inpaint_prompt_used=inpaint_prompt_used,
                labels=formatted_labels,
                note="；".join(
                    part
                    for part in [
                        backend_note,
                        *prompt_notes,
                        "Stable Diffusion 已开启 CPU offload 与 attention slicing。",
                        f"掩码策略: {describe_inpaint_mode(inpaint_mode)}。",
                        "已启用 Mask 填洞、边缘扩张与羽化，减少边缘脏线和硬切痕迹。",
                        "仅将重绘区域合成回原图，未遮罩区域保持原始像素，降低整体漂色。",
                        f"重绘尺寸上限: {MAX_INPAINT_SIZE}px；采样步数: {DEFAULT_INPAINT_STEPS}；CFG: {INPAINT_GUIDANCE_SCALE:g}。",
                    ]
                    if part
                ),
                vram_mb=current_peak_vram_mb(),
            )
            return result_image, mask_preview, status

        raise ValueError(f"不支持的任务模式: {task_type}")
    except CancelledByUser:
        cleanup_cuda_memory()
        return None, None, build_cancelled_markdown()
    except Exception:
        cleanup_cuda_memory()
        raise
    finally:
        clear_cancel_flag(session_id)


def run_grounded_sam_ui(
    input_image: Any,
    text_prompt: str,
    task_type: str,
    inpaint_prompt: str,
    box_threshold: float,
    text_threshold: float,
    iou_threshold: float,
    inpaint_mode: str,
    scribble_mode: str,
    session_id: str,
    progress: Any = None,
) -> Tuple[Optional[Image.Image], Optional[Image.Image], str]:
    try:
        return run_grounded_sam(
            input_image=input_image,
            text_prompt=text_prompt,
            task_type=task_type,
            inpaint_prompt=inpaint_prompt,
            box_threshold=box_threshold,
            text_threshold=text_threshold,
            iou_threshold=iou_threshold,
            inpaint_mode=inpaint_mode,
            scribble_mode=scribble_mode,
            session_id=session_id,
            progress=progress,
        )
    except PromptTranslationTimeoutError as exc:
        fallback_image = None
        try:
            fallback_image, _ = parse_image_editor_input(input_image)
        except Exception:
            fallback_image = None
        return fallback_image, None, build_error_markdown(message=str(exc))
    except PromptTranslationError as exc:
        fallback_image = None
        try:
            fallback_image, _ = parse_image_editor_input(input_image)
        except Exception:
            fallback_image = None
        return fallback_image, None, build_error_markdown(message=str(exc))
    except torch.cuda.OutOfMemoryError as exc:
        traceback.print_exc()
        cleanup_cuda_memory()
        return None, None, build_error_markdown(
            message="GPU 显存不足 (CUDA OOM)",
            detail="请降低图片分辨率或重启服务释放显存。如使用背景复原模式，可尝试设置环境变量 VISIONCRAFT_MAX_INPAINT_SIZE=512。",
        )
    except Exception as exc:
        traceback.print_exc()
        fallback_image = None
        try:
            fallback_image, _ = parse_image_editor_input(input_image)
        except Exception:
            fallback_image = None
        message = f"{exc.__class__.__name__}: {exc}"
        return fallback_image, None, build_error_markdown(
            message=message,
            detail="错误已透传到界面状态区，同时完整 traceback 已写入终端日志。",
        )


def cancel_current_run(session_id: str) -> Tuple[None, None, str]:
    set_cancel_flag(session_id, True)
    return None, None, build_cancelled_markdown()


def cancel_current_run_ui(
    session_id: str,
    queue_items: Optional[List[Dict[str, Any]]],
    history_items: Optional[List[Dict[str, Any]]],
    current_before: Optional[Image.Image],
    current_result: Optional[Image.Image],
    current_mask: Optional[Image.Image],
):
    set_cancel_flag(session_id, True)
    return (
        current_result,
        current_mask,
        build_compare_slider_html(current_before, current_result),
        build_cancel_requested_markdown(),
        build_queue_dashboard(queue_items),
        queue_items or [],
        build_history_dashboard(history_items),
        history_items or [],
        current_before,
        current_result,
        current_mask,
        None,
        build_recent_assets_dashboard(),
    )


def run_workspace_task(
    input_image: Any,
    text_prompt: str,
    task_type: str,
    inpaint_prompt: str,
    box_threshold: float,
    text_threshold: float,
    iou_threshold: float,
    inpaint_mode: str,
    scribble_mode: str,
    session_id: str,
    queue_items: Optional[List[Dict[str, Any]]],
    history_items: Optional[List[Dict[str, Any]]],
    current_before: Optional[Image.Image],
    current_result: Optional[Image.Image],
    current_mask: Optional[Image.Image],
    progress=gr.Progress(track_tqdm=True),
) -> Tuple[
    Optional[Image.Image],
    Optional[Image.Image],
    str,
    str,
    str,
    List[Dict[str, Any]],
    str,
    List[Dict[str, Any]],
    Optional[Image.Image],
    Optional[Image.Image],
    Optional[Image.Image],
    Optional[str],
    str,
]:
    before_image = None
    try:
        before_image, _ = parse_image_editor_input(input_image)
    except Exception:
        before_image = None

    result_image, mask_image, status = run_grounded_sam_ui(
        input_image=input_image,
        text_prompt=text_prompt,
        task_type=task_type,
        inpaint_prompt=inpaint_prompt,
        box_threshold=box_threshold,
        text_threshold=text_threshold,
        iou_threshold=iou_threshold,
        inpaint_mode=inpaint_mode,
        scribble_mode=scribble_mode,
        session_id=session_id,
        progress=progress,
    )

    if is_cancelled_status(status):
        return (
            current_result,
            current_mask,
            build_compare_slider_html(current_before, current_result),
            status,
            build_queue_dashboard(queue_items),
            queue_items or [],
            build_history_dashboard(history_items),
            history_items or [],
            current_before,
            current_result,
            current_mask,
            None,
            build_recent_assets_dashboard(),
        )

    artifact_dir = save_processing_artifacts(before_image, result_image, mask_image, status, task_type)
    status = append_local_output_note(status, artifact_dir)
    updated_history = append_history(history_items, before_image, result_image, mask_image, status, task_type)
    return (
        result_image,
        mask_image,
        build_compare_slider_html(before_image, result_image),
        status,
        build_queue_dashboard(queue_items),
        queue_items or [],
        build_history_dashboard(updated_history),
        updated_history,
        before_image,
        result_image,
        mask_image,
        None,
        build_recent_assets_dashboard(),
    )


def add_files_to_queue(
    files: Optional[List[Any]],
    queue_items: Optional[List[Dict[str, Any]]],
) -> Tuple[List[Dict[str, Any]], str, None]:
    updated_queue = list(queue_items or [])
    for file_obj in files or []:
        path = get_file_path(file_obj)
        if not path:
            continue
        updated_queue.append(
            {
                "id": uuid.uuid4().hex[:8],
                "name": Path(path).name,
                "path": path,
                "status": QUEUE_STATUS_PENDING,
            }
        )
    return updated_queue, build_queue_dashboard(updated_queue), None


def clear_task_queue() -> Tuple[List[Dict[str, Any]], str, None]:
    return [], build_queue_dashboard([]), None


def clear_current_session():
    return (
        None,
        None,
        build_compare_slider_html(None, None),
        build_idle_markdown() + "\n\n### 会话已清空\n- 已清空当前页面状态、队列和最近 3 步历史。\n- 硬盘中的 `outputs/` 归档不会被删除。",
        build_queue_dashboard([]),
        [],
        build_history_dashboard([]),
        [],
        None,
        None,
        None,
        None,
        build_recent_assets_dashboard(),
    )


def run_queued_tasks(
    queue_items: Optional[List[Dict[str, Any]]],
    text_prompt: str,
    task_type: str,
    inpaint_prompt: str,
    box_threshold: float,
    text_threshold: float,
    iou_threshold: float,
    inpaint_mode: str,
    scribble_mode: str,
    session_id: str,
    history_items: Optional[List[Dict[str, Any]]],
):
    queue_state = copy.deepcopy(queue_items or [])
    history_state = list(history_items or [])

    if not queue_state:
        yield (
            None,
            None,
            build_compare_slider_html(None, None),
            build_error_markdown("当前队列为空，请先批量上传图片并加入队列。"),
            build_queue_dashboard(queue_state),
            queue_state,
            build_history_dashboard(history_state),
            history_state,
            None,
            None,
            None,
            None,
            build_recent_assets_dashboard(),
        )
        return

    last_before = None
    last_result = None
    last_mask = None
    last_status = ""

    for index, item in enumerate(queue_state):
        item["status"] = QUEUE_STATUS_PROCESSING
        yield (
            last_result,
            last_mask,
            build_compare_slider_html(last_before, last_result),
            f"### 队列处理中\n- 当前任务: `{item.get('name', index + 1)}`\n- 队列策略: 单图串行，保护 8GB 显存。",
            build_queue_dashboard(queue_state),
            queue_state,
            build_history_dashboard(history_state),
            history_state,
            last_before,
            last_result,
            last_mask,
            None,
            build_recent_assets_dashboard(),
        )

        try:
            image = Image.open(item["path"]).convert("RGB")
            result_image, mask_image, status = run_grounded_sam_ui(
                input_image=image,
                text_prompt=text_prompt,
                task_type=task_type,
                inpaint_prompt=inpaint_prompt,
                box_threshold=box_threshold,
                text_threshold=text_threshold,
                iou_threshold=iou_threshold,
                inpaint_mode=inpaint_mode,
                scribble_mode=scribble_mode,
                session_id=session_id,
            )
            if is_cancelled_status(status):
                item["status"] = QUEUE_STATUS_CANCELLED
                cleanup_cuda_memory()
                last_status = (
                    f"{status}\n\n### 队列恢复\n"
                    "- 当前图片已标记为“已取消”。\n"
                    "- 已释放显存并保留上一次成功结果，队列会继续处理下一张图片。"
                )
            else:
                item["status"] = QUEUE_STATUS_DONE if result_image is not None else QUEUE_STATUS_FAILED
                artifact_dir = save_processing_artifacts(
                    image,
                    result_image,
                    mask_image,
                    status,
                    task_type,
                    source_name=item.get("name", ""),
                )
                status = append_local_output_note(status, artifact_dir)
                item["artifact_dir"] = artifact_dir
                history_state = append_history(history_state, image, result_image, mask_image, status, task_type)
                last_before = image
                last_result = result_image
                last_mask = mask_image
                last_status = status
        except Exception as exc:
            traceback.print_exc()
            item["status"] = QUEUE_STATUS_FAILED
            cleanup_cuda_memory()
            last_status = build_error_markdown(f"{exc.__class__.__name__}: {exc}")

        yield (
            last_result,
            last_mask,
            build_compare_slider_html(last_before, last_result),
            last_status,
            build_queue_dashboard(queue_state),
            queue_state,
            build_history_dashboard(history_state),
            history_state,
            last_before,
            last_result,
            last_mask,
            None,
            build_recent_assets_dashboard(),
        )


def undo_history(
    history_items: Optional[List[Dict[str, Any]]],
) -> Tuple[
    Optional[Image.Image],
    Optional[Image.Image],
    str,
    str,
    str,
    List[Dict[str, Any]],
    Optional[Image.Image],
    Optional[Image.Image],
    Optional[Image.Image],
    Optional[str],
]:
    history_state = list(history_items or [])
    if not history_state:
        return (
            None,
            None,
            build_compare_slider_html(None, None),
            build_error_markdown("暂无可回退的历史记录。"),
            build_history_dashboard(history_state),
            history_state,
            None,
            None,
            None,
            None,
        )

    if len(history_state) > 1:
        history_state = history_state[1:]
        suffix = "\n\n### 历史回退\n- 已恢复到上一版结果。"
    else:
        suffix = "\n\n### 历史回退\n- 当前只有一条历史记录，已保持该结果。"

    active = history_state[0]
    before = active.get("before")
    result = active.get("result")
    mask = active.get("mask")
    status = active.get("status", "") + suffix
    return (
        result,
        mask,
        build_compare_slider_html(before, result),
        status,
        build_history_dashboard(history_state),
        history_state,
        before,
        result,
        mask,
        None,
    )


def build_mode_hint(task_type: str) -> str:
    hints = {
        "seg": "主流程推荐。输入商品主体描述，输出检测框叠加后的精细分割结果。",
        "inpainting": "面向背景复原。先锁定目标，再用 Stable Diffusion 对目标区域重绘或替换。",
        "det": "只做目标检测，适合快速校准提示词是否命中。",
        "automatic": "自动识别模式。使用 BLIP 先生成 caption，再联动 GroundingDINO + SAM。",
        "scribble": "交互式涂抹分割。支持“单一目标”和“按点拆分”两种点位策略，无需文字提示词。",
        "automask": "整图一次性分割全部区域，适合素材预分析。",
    }
    return f"**模式说明**：{hints.get(task_type, '')}"


def build_mode_controls(task_type: str) -> Tuple[str, Dict[str, Any], Dict[str, Any], Dict[str, Any], Dict[str, Any]]:
    prompt_visible = task_type in {"seg", "inpainting", "det"}
    inpaint_visible = task_type == "inpainting"
    scribble_visible = task_type == "scribble"

    prompt_placeholder = {
        "seg": "例如：白色马克杯 / 模特手中的包 / 画面中的支架",
        "inpainting": "例如：前景商品 / 桌面的杯子 / 人像中的旧路牌",
        "det": "例如：手表 / 鞋盒 / 画面中的猫",
    }.get(task_type, "当前模式无需填写目标描述")

    return (
        build_mode_hint(task_type),
        gr.update(visible=prompt_visible, placeholder=prompt_placeholder),
        gr.update(visible=inpaint_visible),
        gr.update(visible=inpaint_visible),
        gr.update(visible=scribble_visible),
    )


def build_app() -> gr.Blocks:
    block_kwargs = {"title": "基于多模态大模型的特定目标提取与背景复原"}
    if GRADIO_BLOCKS_ACCEPTS_CSS:
        block_kwargs["css"] = APP_CSS
    block = gr.Blocks(**block_kwargs)

    with block:
        gr.HTML(
            """
            <div class="hero-card">
                <span class="hero-badge">本地图像工作台</span>
                <h1 class="hero-title">基于多模态大模型的特定目标提取与背景复原</h1>
                <p class="hero-text">
                    用中文描述要保留的主体，系统会依次完成定位、分割和背景复原。
                    适合电商主图、白底图、营销素材和旧图翻新。左侧配置任务，右侧对照结果。
                </p>
                <ol class="hero-pipeline" aria-label="处理链路">
                    <li><strong>定位</strong><span>GroundingDINO</span></li>
                    <li><strong>分割</strong><span>SAM</span></li>
                    <li><strong>复原</strong><span>Stable Diffusion</span></li>
                    <li><strong>对照</strong><span>Before / After</span></li>
                </ol>
            </div>
            """
        )

        with gr.Row(equal_height=False):
            with gr.Column(scale=1, min_width=340):
                session_id_state = gr.State(value=lambda: str(uuid.uuid4()))
                queue_state = gr.State(value=[])
                history_state = gr.State(value=[])
                current_before_state = gr.State(value=None)
                current_result_state = gr.State(value=None)
                current_mask_state = gr.State(value=None)
                gr.HTML(
                    """
                    <div class="panel-card">
                        <h2 class="panel-title">智能处理台</h2>
                        <p class="panel-text">
                            先选图片和处理模式，再把目标描述写清楚。检测、分割、重绘和自动识别都在这里进入同一条流程。
                        </p>
                    </div>
                    """
                )
                input_image = build_input_image_component()
                task_type = gr.Dropdown(
                    choices=[
                        ("目标提取（分割）", "seg"),
                        ("背景复原（重绘）", "inpainting"),
                        ("目标检测", "det"),
                        ("自动识别", "automatic"),
                        ("交互式涂抹分割", "scribble"),
                        ("整图自动分割", "automask"),
                    ],
                    value="seg",
                    label="处理模式",
                    info="推荐先用“目标提取（分割）”验证检测与分割链路。",
                )
                mode_hint = gr.Markdown(build_mode_hint("seg"))
                text_prompt = gr.Textbox(
                    label="商品目标描述",
                    placeholder="例如：白色马克杯 / 模特手中的包 / 画面中的支架",
                    lines=2,
                )
                inpaint_prompt = gr.Textbox(
                    label="背景复原提示词",
                    placeholder="例如：高质感大理石台面，柔和棚拍光线，适合电商主图",
                    lines=2,
                    visible=False,
                )
                with gr.Row():
                    run_button = gr.Button("一键处理", elem_id="run-btn", variant="primary")
                    stop_button = gr.Button("停止处理", elem_id="stop-btn", variant="stop")

                with gr.Accordion("高级参数", open=False):
                    box_threshold = gr.Slider(
                        label="检测阈值",
                        minimum=0.0,
                        maximum=1.0,
                        value=0.3,
                        step=0.05,
                    )
                    text_threshold = gr.Slider(
                        label="文本阈值",
                        minimum=0.0,
                        maximum=1.0,
                        value=0.25,
                        step=0.05,
                    )
                    iou_threshold = gr.Slider(
                        label="NMS IOU 阈值",
                        minimum=0.0,
                        maximum=1.0,
                        value=0.5,
                        step=0.05,
                    )
                    inpaint_mode = gr.Dropdown(
                        choices=[
                            ("去除/重绘全部目标区域", "merge"),
                            ("仅去除/重绘首个目标", "first"),
                            ("保留目标，重绘外部背景", "background"),
                            ("保留首个目标，重绘外部背景", "background_first"),
                        ],
                        value="merge",
                        label="背景复原掩码策略",
                        visible=False,
                    )
                    scribble_mode = gr.Dropdown(
                        choices=[("单一目标", "merge"), ("按点拆分", "split")],
                        value="split",
                        label="涂抹点分组策略",
                        visible=False,
                    )

            with gr.Column(scale=2, min_width=560):
                gr.HTML(
                    """
                    <div class="panel-card">
                        <h2 class="panel-title">处理结果总览</h2>
                        <p class="panel-text">
                            主视图保留 Before / After 对比，下面放结果图、Mask 和运行状态，方便边看效果边核对模型输出。
                        </p>
                    </div>
                    """
                )
                comparison_html = gr.HTML(
                    value=build_compare_slider_html(None, None),
                    label="Before / After 对比",
                )
                with gr.Accordion("技术输出与运行状态", open=True):
                    result_image = gr.Image(
                        type="pil",
                        label="最终处理结果",
                        elem_id="result-image",
                        height=420,
                    )
                    mask_image = gr.Image(
                        type="pil",
                        label="辅助掩码 / 参考图",
                        elem_id="mask-image",
                        height=240,
                    )
                    status_box = gr.Markdown(
                        value=build_idle_markdown(),
                        elem_classes="status-card",
                    )

            with gr.Column(scale=1, min_width=320):
                queue_dashboard = gr.HTML(value=build_queue_dashboard([]))
                batch_files = gr.Files(
                    label="批量上传队列图片",
                    file_count="multiple",
                    type="file",
                )
                with gr.Row():
                    add_queue_button = gr.Button("加入队列", elem_id="add-queue-btn", variant="secondary")
                    run_queue_button = gr.Button("处理队列", elem_id="run-queue-btn", variant="secondary")
                clear_queue_button = gr.Button("清空队列", elem_id="clear-queue-btn", variant="secondary")
                history_dashboard = gr.HTML(value=build_history_dashboard([]))
                undo_button = gr.Button("回退上一步", variant="secondary")
                clear_session_button = gr.Button("清空当前会话", elem_id="clear-session-btn", variant="secondary")
                gr.HTML(
                    """
                    <div class="export-card">
                        <h3 class="export-title">商业报告导出</h3>
                        <p class="panel-text">将原图、Mask、成品图拼成展示长图，并自动添加 feng-VisionCraft-Studio 水印。</p>
                    </div>
                    """
                )
                export_button = gr.Button("生成商业报告", elem_id="export-report-btn", variant="secondary")
                report_file = gr.File(label="报告文件", interactive=False)
                recent_assets_dashboard = gr.HTML(value=build_recent_assets_dashboard())

        task_type.change(
            fn=build_mode_controls,
            inputs=task_type,
            outputs=[mode_hint, text_prompt, inpaint_prompt, inpaint_mode, scribble_mode],
        )
        workspace_outputs = [
            result_image,
            mask_image,
            comparison_html,
            status_box,
            queue_dashboard,
            queue_state,
            history_dashboard,
            history_state,
            current_before_state,
            current_result_state,
            current_mask_state,
            report_file,
            recent_assets_dashboard,
        ]
        run_event = run_button.click(
            fn=run_workspace_task,
            inputs=[
                input_image,
                text_prompt,
                task_type,
                inpaint_prompt,
                box_threshold,
                text_threshold,
                iou_threshold,
                inpaint_mode,
                scribble_mode,
                session_id_state,
                queue_state,
                history_state,
                current_before_state,
                current_result_state,
                current_mask_state,
            ],
            outputs=workspace_outputs,
        )
        add_queue_button.click(
            fn=add_files_to_queue,
            inputs=[batch_files, queue_state],
            outputs=[queue_state, queue_dashboard, batch_files],
            queue=False,
        )
        batch_files.upload(
            fn=add_files_to_queue,
            inputs=[batch_files, queue_state],
            outputs=[queue_state, queue_dashboard, batch_files],
            queue=False,
        )
        clear_queue_button.click(
            fn=clear_task_queue,
            inputs=[],
            outputs=[queue_state, queue_dashboard, batch_files],
            queue=False,
        )
        run_queue_event = run_queue_button.click(
            fn=run_queued_tasks,
            inputs=[
                queue_state,
                text_prompt,
                task_type,
                inpaint_prompt,
                box_threshold,
                text_threshold,
                iou_threshold,
                inpaint_mode,
                scribble_mode,
                session_id_state,
                history_state,
            ],
            outputs=workspace_outputs,
        )
        undo_button.click(
            fn=undo_history,
            inputs=[history_state],
            outputs=[
                result_image,
                mask_image,
                comparison_html,
                status_box,
                history_dashboard,
                history_state,
                current_before_state,
                current_result_state,
                current_mask_state,
                report_file,
            ],
            queue=False,
        )
        clear_session_button.click(
            fn=clear_current_session,
            inputs=[],
            outputs=workspace_outputs,
            queue=False,
        )
        export_button.click(
            fn=export_commercial_report,
            inputs=[current_before_state, current_result_state, current_mask_state, status_box],
            outputs=[report_file, status_box, recent_assets_dashboard],
            queue=False,
        )
        stop_button.click(
            fn=cancel_current_run_ui,
            inputs=[
                session_id_state,
                queue_state,
                history_state,
                current_before_state,
                current_result_state,
                current_mask_state,
            ],
            outputs=workspace_outputs,
            queue=False,
        )

    if GRADIO_QUEUE_ACCEPTS_CONCURRENCY_COUNT:
        return block.queue(concurrency_count=MAX_GRADIO_CONCURRENCY, max_size=4)
    return block.queue(default_concurrency_limit=MAX_GRADIO_CONCURRENCY, max_size=4)


if __name__ == "__main__":
    parser = argparse.ArgumentParser("Grounded SAM GPU demo", add_help=True)
    parser.add_argument("--debug", action="store_true", help="使用 Gradio debug 模式")
    parser.add_argument("--share", action="store_true", help="开启外部分享")
    parser.add_argument("--port", type=int, default=7589, help="服务端口")
    args = parser.parse_args()

    validate_runtime_environment()
    print(args)
    print(f"Python device target: {DEVICE}")
    print(f"Main dtype: {MAIN_DTYPE}")
    print(f"Grounding fallback model: {HF_GROUNDING_MODEL_ID}")
    print(f"BLIP model: {BLIP_MODEL_ID}")
    print(f"Inpaint model: {INPAINT_MODEL_ID}")

    app = build_app()
    launch_kwargs = {
        "server_name": "127.0.0.1",
        "server_port": args.port,
        "debug": args.debug,
        "share": args.share,
    }
    if GRADIO_LAUNCH_ACCEPTS_CSS and not GRADIO_BLOCKS_ACCEPTS_CSS:
        launch_kwargs["css"] = APP_CSS
    app.launch(**launch_kwargs)
