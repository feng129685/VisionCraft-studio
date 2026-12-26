import json
import os
import re
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional


LOCAL_CONFIG_FILENAME = ".visioncraft.local.json"


def load_local_config(project_root: Path) -> Dict[str, Any]:
    """Load private machine-local settings without exposing them in tracked code."""
    configured = os.environ.get("VISIONCRAFT_LOCAL_CONFIG", "").strip()
    config_path = Path(configured) if configured else project_root / LOCAL_CONFIG_FILENAME
    if not config_path.exists():
        return {}

    try:
        data = json.loads(config_path.read_text(encoding="utf-8"))
    except Exception:
        return {}

    return data if isinstance(data, dict) else {}


def _iter_values(value: Any) -> Iterable[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [part.strip() for part in value.split(os.pathsep) if part.strip()]
    if isinstance(value, list):
        return [str(part).strip() for part in value if str(part).strip()]
    return [str(value).strip()] if str(value).strip() else []


def configured_project_roots(project_root: Path) -> List[Path]:
    roots: List[Path] = [project_root]
    config = load_local_config(project_root)
    roots.extend(Path(value) for value in _iter_values(os.environ.get("VISIONCRAFT_LEGACY_ROOT")))
    roots.extend(Path(value) for value in _iter_values(config.get("legacy_roots")))

    deduped: List[Path] = []
    seen = set()
    for root in roots:
        try:
            key = str(root.resolve()).lower()
        except Exception:
            key = str(root).lower()
        if key in seen:
            continue
        seen.add(key)
        deduped.append(root)
    return deduped


def resolve_existing_file(
    project_root: Path,
    relative_or_absolute: str,
    env_var: Optional[str] = None,
    alternatives: Optional[List[str]] = None,
) -> Path:
    if env_var:
        configured = os.environ.get(env_var, "").strip()
        if configured:
            configured_path = Path(configured)
            if configured_path.exists():
                return configured_path

    candidates = [relative_or_absolute, *(alternatives or [])]
    for candidate_value in candidates:
        candidate = Path(candidate_value)
        if candidate.is_absolute() and candidate.exists():
            return candidate

    for root in configured_project_roots(project_root):
        for candidate_value in candidates:
            resolved = root / candidate_value
            if resolved.exists():
                return resolved

    return project_root / relative_or_absolute


def safe_filename_part(value: str, fallback: str = "visioncraft") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "-", (value or "").strip()).strip(".-")
    return (cleaned[:48] or fallback).lower()


def create_output_bundle_dir(output_dir: Path, prefix: str, task_type: str = "task") -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    bundle_name = f"{timestamp}_{safe_filename_part(prefix)}_{safe_filename_part(task_type)}_{uuid.uuid4().hex[:6]}"
    bundle_dir = output_dir / bundle_name
    bundle_dir.mkdir(parents=True, exist_ok=False)
    return bundle_dir


def save_image_artifact(image: Optional[Any], path: Path) -> None:
    if image is None:
        return
    image.save(path)


def is_cancelled_status(status: str) -> bool:
    return "操作已取消" in (status or "")


def read_css_file(path: Path, fallback: str = "") -> str:
    try:
        return path.read_text(encoding="utf-8")
    except Exception:
        return fallback


def list_recent_output_bundles(output_dir: Path, limit: int = 3) -> List[Dict[str, str]]:
    if not output_dir.exists():
        return []

    bundles = [path for path in output_dir.iterdir() if path.is_dir()]
    bundles.sort(key=lambda path: path.stat().st_mtime, reverse=True)

    results: List[Dict[str, str]] = []
    for bundle in bundles[:limit]:
        report = bundle / "commercial_report.png"
        result = bundle / "result.png"
        mask = bundle / "mask.png"
        manifest = bundle / "manifest.md"
        results.append(
            {
                "name": bundle.name,
                "path": str(bundle),
                "mtime": datetime.fromtimestamp(bundle.stat().st_mtime).strftime("%m-%d %H:%M"),
                "type": "商业报告" if report.exists() else "处理结果",
                "report": str(report) if report.exists() else "",
                "result": str(result) if result.exists() else "",
                "mask": str(mask) if mask.exists() else "",
                "manifest": str(manifest) if manifest.exists() else "",
            }
        )
    return results
