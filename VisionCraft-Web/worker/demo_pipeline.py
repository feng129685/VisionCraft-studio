"""Run the Studio models once, publishing the actual outputs at each stage."""

import os
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


SCENES = {
    "mountain": "photograph, paved road in a scenic alpine valley, green meadows, mountains in the distance, blue sky, white clouds, sunlight",
    "coast": "coastal road, sandy beach and ocean in the distance, pastel evening sky, golden hour photography",
    "studio": "minimalist pale grey photographic studio backdrop, light grey floor, soft studio lighting, contact shadows",
    "forest": "sunlit woodland clearing surrounded by tall trees, lush green leaves, dappled light, realistic outdoor photography",
}
TERMS = {
    "公交车": "bus", "公共汽车": "bus", "巴士": "bus", "校车": "school bus", "汽车": "car",
    "火车": "train", "列车": "train", "高铁": "train", "远处的建筑": "building", "建筑物": "building",
    "建筑": "building", "房子": "house", "玻璃杯": "glass", "牙刷": "toothbrush", "人物": "person",
    "玩偶": "teddy bear", "玩具熊": "teddy bear", "泰迪熊": "teddy bear", "女孩": "girl", "男孩": "boy",
    "男人": "man", "女人": "woman", "行李箱": "suitcase", "摩托车": "motorcycle", "路灯": "street lamp",
    "树木": "tree", "树": "tree", "花朵": "flower", "天空": "sky", "船": "boat", "飞机": "airplane",
    "书本": "book", "背包": "backpack", "水瓶": "water bottle", "瓶子": "bottle", "电脑": "computer",
    "笔记本电脑": "laptop", "黄色": "yellow", "橙色": "orange", "紫色": "purple", "粉色": "pink",
    "海边": "a quiet beach and blue ocean", "草地": "green meadow", "树林": "forest", "森林": "forest",
    "街道": "empty street", "夜景": "city skyline at night", "雪山": "snowy mountains", "公路": "road",
}


def local_prompt(text, vocabulary):
    text = re.sub(r"[、，,。；;]|和|以及", " . ", text.strip())
    for phrase, word in sorted(vocabulary.items(), key=lambda item: -len(item[0])):
        text = text.replace(phrase, f" {word} ")
    text = " ".join(text.split()).strip(" .")
    if not text or re.search(r"[\u3400-\u9fff]", text):
        raise ValueError("本地词库未收录该描述，请改用简短英文词组。")
    return text


def load_engine(root):
    sys.path.insert(0, str(root))
    import gradio_app as engine

    engine.ensure_cuda_available()
    engine.torch.ones(1, device="cuda").cpu()
    if not Path(engine.SAM_CHECKPOINT).is_file():
        raise FileNotFoundError("未找到 SAM 权重，请检查模型目录。")
    return engine


def detection_image(image, boxes, labels, scores):
    marked = image.copy()
    pen = ImageDraw.Draw(marked)
    scale = max(image.size) / 640
    font_path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / "segoeuib.ttf"
    font = ImageFont.truetype(str(font_path), max(13, round(14 * scale))) if font_path.exists() else ImageFont.load_default()
    for box, name, score in zip(boxes.tolist(), labels, scores.tolist()):
        x, y, right, bottom = map(round, box)
        label = f"{name[:32]}   {score:.0%}"
        pad = max(4, round(5 * scale))
        width = int(pen.textlength(label, font=font)) + pad * 2
        height = pen.textbbox((0, 0), label, font=font)[3] + pad * 2
        top = y - height if y >= height else y
        left = max(0, min(x, image.width - width))
        pen.rectangle((x, y, right, bottom), outline="#0a2926", width=max(3, round(scale * 4)))
        pen.rectangle((x, y, right, bottom), outline="#59ffbe", width=max(2, round(scale * 2)))
        pen.rectangle((left, top, left + width, top + height), fill="#59ffbe")
        pen.text((left + pad, top + pad // 2), label, font=font, fill="#07281f")
    return marked


def fill_target(image, binary):
    import cv2
    import numpy as np
    from scipy.ndimage import binary_fill_holes

    # Remove the target's color and outline before diffusion samples the region.
    radius = max(2, round(max(image.size) * 0.009))
    brush = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1,) * 2)
    area = cv2.dilate(binary_fill_holes(binary).astype(np.uint8), brush)
    if area.mean() > 0.92:
        raise ValueError("目标几乎覆盖整张图，缺少可参考的背景，请选择更小的目标。")
    filled = cv2.inpaint(np.asarray(image), area, 4, cv2.INPAINT_NS)
    return Image.fromarray(filled)


def process(engine, job, image, update, publish):
    import numpy as np

    torch = engine.torch
    torch.cuda.reset_peak_memory_stats()
    vocabulary = {**engine.LOCAL_TRANSLATION_PHRASES, **TERMS}
    if job["target"]:
        prompt = local_prompt(job["target"], vocabulary)
    else:
        update(stage="caption")
        with engine.offload_primary_to_cpu():
            prompt = engine.generate_caption(image)
    update(stage="detect", prompt=prompt)
    backend = engine.ensure_grounding_backend()
    engine.move_grounding_backend_to(engine.DEVICE)
    boxes, scores, labels, name, _ = engine.run_grounding_detection(backend, image, prompt, 0.30, 0.25)
    boxes = engine.rescale_boxes_to_image(boxes, image.size, name == "groundingdino-local")
    boxes, scores, labels, _ = engine.sanitize_detection_results(boxes, scores, labels, image.size, 0.5)
    if not len(boxes):
        raise ValueError("没有检测到目标，请换一个具体的目标词或使用自动识别。")
    if len(boxes) > 32:
        raise ValueError("检测到的目标过多，请缩小目标范围。")
    publish("detect", detection_image(image, boxes, labels, scores), stage="mask",
            detections=[{"label": label, "score": round(score, 4), "box": box}
                        for label, score, box in zip(labels, scores.tolist(), boxes.tolist())])
    predictor, _ = engine.ensure_sam_components_on_gpu(offload_grounding=True)
    masks = engine.predict_masks_from_boxes(predictor, np.array(image), boxes)
    binary = engine.binary_mask_from_sam(masks, first_only=False)
    if not binary.any():
        raise ValueError("分割掩膜为空，请更换目标描述。")
    mask = Image.fromarray(binary.astype(np.uint8) * 255)
    publish("mask", mask, stage="cutout", coverage=round(float(binary.mean()), 4))
    cutout = image.copy()
    cutout.putalpha(mask)
    publish("cutout", cutout)
    if job["mode"] != "extract":
        update(stage="restore")
        replace = job["mode"] == "replace"
        description = SCENES[job["scene"]] if replace else "unobstructed empty space, distant scenery, continuous surface and natural background textures"
        if job["description"]:
            description = local_prompt(job["description"], vocabulary)
        source = image if replace else fill_target(image, binary)
        update(method="sd-inpaint" if replace else "opencv-ns+sd-inpaint", scenePrompt=description)
        steps = int(engine.DEFAULT_INPAINT_STEPS * engine.INPAINT_STRENGTH)

        def progress(fraction, **_):
            update(step=min(round(fraction * engine.DEFAULT_INPAINT_STEPS), steps), steps=steps)

        torch.manual_seed(43)
        result, _ = engine.run_inpainting_task(
            source, masks, f"{description}, {engine.INPAINT_PROMPT_SUFFIX}",
            "background" if replace else "merge", job["id"], progress=progress,
        )
        publish("restore", result)
    update(peakMB=round(engine.current_peak_vram_mb()))
