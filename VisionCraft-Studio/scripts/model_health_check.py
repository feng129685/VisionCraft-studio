import argparse
import importlib
import sys
from pathlib import Path
from typing import Callable, List, Tuple


REPO_ROOT = Path(__file__).resolve().parents[1]


def print_result(ok: bool, label: str, detail: str = "") -> bool:
    prefix = "PASS" if ok else "FAIL"
    message = f"[{prefix}] {label}"
    if detail:
        message += f" - {detail}"
    print(message)
    return ok


def run_check(label: str, func: Callable[[], Tuple[bool, str]]) -> bool:
    try:
        ok, detail = func()
    except Exception as exc:
        ok = False
        detail = f"{exc.__class__.__name__}: {exc}"
    return print_result(ok, label, detail)


def check_python() -> Tuple[bool, str]:
    version = sys.version_info
    ok = version.major == 3 and version.minor == 10
    return ok, f"current={version.major}.{version.minor}.{version.micro}"


def check_cuda() -> Tuple[bool, str]:
    import torch

    ok = torch.cuda.is_available()
    detail = f"torch={torch.__version__}, cuda_available={ok}"
    if ok:
        detail += f", device={torch.cuda.get_device_name(0)}"
    return ok, detail


def check_app_import_and_paths() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    app = importlib.import_module("gradio_app")
    paths = {
        "config": Path(app.CONFIG_FILE),
        "grounding": Path(app.LOCAL_GROUNDING_CHECKPOINT),
        "sam": Path(app.SAM_CHECKPOINT),
        "css": Path(app.CSS_FILE),
    }
    missing = [name for name, path in paths.items() if not path.exists()]
    detail = ", ".join(f"{name}={path.exists()}" for name, path in paths.items())
    return not missing, detail


def check_core_imports() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    modules = [
        "gradio",
        "torch",
        "torchvision",
        "transformers",
        "diffusers",
        "deep_translator",
    ]
    missing = []
    for module_name in modules:
        try:
            importlib.import_module(module_name)
        except Exception as exc:
            missing.append(f"{module_name}({exc.__class__.__name__})")
    try:
        importlib.import_module("segment_anything")
    except Exception:
        try:
            importlib.import_module("segment_anything.segment_anything")
        except Exception as exc:
            missing.append(f"segment_anything({exc.__class__.__name__})")
    return not missing, f"missing={missing}"


def check_grounding_backend_availability() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    app = importlib.import_module("gradio_app")
    local_ok = app.LOCAL_GROUNDING_IMPORT_ERROR is None and app.LocalGroundingBackend.custom_ops_available()
    hf_config = False
    try:
        from huggingface_hub import try_to_load_from_cache

        cached = try_to_load_from_cache(app.HF_GROUNDING_MODEL_ID, "config.json")
        hf_config = isinstance(cached, str) and Path(cached).exists()
    except Exception:
        hf_config = False
    detail = f"local_backend={local_ok}, hf_fallback_cache={hf_config}, local_import_error={app.LOCAL_GROUNDING_IMPORT_ERROR}"
    return local_ok or hf_config, detail


def check_hf_cache() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    app = importlib.import_module("gradio_app")
    try:
        from huggingface_hub import try_to_load_from_cache
    except Exception as exc:
        return False, f"huggingface_hub unavailable: {exc}"

    probes = {
        "blip_config": (app.BLIP_MODEL_ID, "config.json"),
        "inpaint_model_index": (app.INPAINT_MODEL_ID, "model_index.json"),
        "grounding_hf_config": (app.HF_GROUNDING_MODEL_ID, "config.json"),
    }
    states = []
    ok = True
    for label, (repo_id, filename) in probes.items():
        cached = try_to_load_from_cache(repo_id, filename)
        hit = isinstance(cached, str) and Path(cached).exists()
        ok = ok and hit
        states.append(f"{label}={hit}")
    return ok, ", ".join(states)


def check_gradio_build() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    app = importlib.import_module("gradio_app")
    block = app.build_app()
    return block.__class__.__name__ == "Blocks", f"app={block.__class__.__name__}"


def full_model_smoke() -> Tuple[bool, str]:
    sys.path.insert(0, str(REPO_ROOT))
    from PIL import Image

    app = importlib.import_module("gradio_app")
    app.validate_runtime_environment()
    backend = app.ensure_grounding_backend()
    _, predictor, automask_generator = app.ensure_sam_components()
    caption = app.generate_caption(Image.new("RGB", (128, 128), "white"))
    pipeline = app.ensure_inpaint_pipeline()
    app.move_primary_models_to("cpu")
    app.cleanup_cuda_memory()
    details = [
        f"grounding={backend.name}",
        f"sam_predictor={predictor.__class__.__name__}",
        f"automask={automask_generator.__class__.__name__}",
        f"blip_caption={caption[:40]!r}",
        f"inpaint={pipeline.__class__.__name__}",
    ]
    return True, ", ".join(details)


def main() -> int:
    parser = argparse.ArgumentParser("VisionCraft model health check")
    parser.add_argument(
        "--full",
        action="store_true",
        help="Load heavyweight models for a real smoke test. Default only checks paths, imports, caches, and UI build.",
    )
    args = parser.parse_args()

    checks: List[bool] = [
        run_check("Python 3.10", check_python),
        run_check("CUDA availability", check_cuda),
        run_check("Core imports", check_core_imports),
        run_check("Grounding backend availability", check_grounding_backend_availability),
        run_check("App import and local paths", check_app_import_and_paths),
        run_check("Hugging Face cache probes", check_hf_cache),
        run_check("Gradio app build", check_gradio_build),
    ]
    if args.full:
        checks.append(run_check("Full model smoke", full_model_smoke))

    if all(checks):
        print("\nVisionCraft model health check passed.")
        return 0
    print("\nVisionCraft model health check found issues.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
