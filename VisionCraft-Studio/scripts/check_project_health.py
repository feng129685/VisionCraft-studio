import importlib
import subprocess
import sys
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
BANNED_PUBLIC_PATTERNS = [
    "C:" + "\\Users\\",
    "Len" + "ovo",
    "旧目录",
    "fallback",
    "大创",
    "答辩",
    "评委",
    "路演",
    "讲稿",
    "涓",
    "鈹",
    "鎺",
    "澶",
    "鍩",
]


def print_result(ok: bool, label: str, detail: str = "") -> bool:
    prefix = "PASS" if ok else "FAIL"
    message = f"[{prefix}] {label}"
    if detail:
        message += f" - {detail}"
    print(message)
    return ok


def check_python() -> bool:
    version = sys.version_info
    ok = version.major == 3 and version.minor == 10
    return print_result(ok, "Python 3.10", f"current={version.major}.{version.minor}.{version.micro}")


def check_cuda() -> bool:
    try:
        import torch

        ok = torch.cuda.is_available()
        detail = f"torch={torch.__version__}, cuda_available={ok}"
    except Exception as exc:
        ok = False
        detail = f"{exc.__class__.__name__}: {exc}"
    return print_result(ok, "CUDA availability", detail)


def check_public_docs() -> bool:
    ok = True
    for filename in ["README.md", "CONTRIBUTING.md"]:
        path = REPO_ROOT / filename
        text = path.read_text(encoding="utf-8")
        found = [pattern for pattern in BANNED_PUBLIC_PATTERNS if pattern in text]
        ok = print_result(not found, f"{filename} public text", f"banned={found}") and ok
    return ok


def check_gitignore() -> bool:
    text = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
    required = ["outputs/", ".visioncraft.local.json", "*.stdout.log", "*.stderr.log", "*.pth", ".venv*/"]
    missing = [item for item in required if item not in text]
    return print_result(not missing, "Git ignore guardrails", f"missing={missing}")


def check_weights_and_app() -> bool:
    try:
        sys.path.insert(0, str(REPO_ROOT))
        app_module = importlib.import_module("gradio_app")
        grounding_exists = Path(app_module.LOCAL_GROUNDING_CHECKPOINT).exists()
        sam_exists = Path(app_module.SAM_CHECKPOINT).exists()
        css_exists = Path(app_module.CSS_FILE).exists()
        app = app_module.build_app()
        ok = grounding_exists and sam_exists and css_exists and app.__class__.__name__ == "Blocks"
        detail = (
            f"grounding={grounding_exists}, sam={sam_exists}, "
            f"css={css_exists}, app={app.__class__.__name__}"
        )
    except Exception as exc:
        ok = False
        detail = f"{exc.__class__.__name__}: {exc}"
    return print_result(ok, "Weights and Gradio app build", detail)


def check_outputs_ignored_by_git() -> bool:
    try:
        completed = subprocess.run(
            ["git", "check-ignore", "-q", "outputs/healthcheck.tmp"],
            cwd=REPO_ROOT,
            check=False,
        )
        ok = completed.returncode == 0
    except Exception:
        ok = False
    return print_result(ok, "outputs/ ignored by Git")


def main() -> int:
    checks = [
        check_python(),
        check_cuda(),
        check_public_docs(),
        check_gitignore(),
        check_outputs_ignored_by_git(),
        check_weights_and_app(),
    ]
    if all(checks):
        print("\nVisionCraft-Studio health check passed.")
        return 0
    print("\nVisionCraft-Studio health check failed. Fix the failed items before a live demo.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
