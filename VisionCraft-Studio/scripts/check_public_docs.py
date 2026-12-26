from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
REQUIRED_PATHS = [
    "README.md",
    "CONTRIBUTING.md",
    "THIRD_PARTY.md",
    "docs/setup.md",
    "docs/configuration.md",
    "docs/architecture.md",
    "docs/troubleshooting.md",
    ".github/pull_request_template.md",
    ".github/ISSUE_TEMPLATE/bug_report.md",
    ".github/ISSUE_TEMPLATE/feature_request.md",
    ".github/workflows/repository-hygiene.yml",
]

BANNED_PUBLIC_PATTERNS = [
    "C:" + "\\Users\\",
    "Len" + "ovo",
    "旧目录",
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


def check_required_paths() -> bool:
    missing = [path for path in REQUIRED_PATHS if not (REPO_ROOT / path).exists()]
    return print_result(not missing, "Required public repository files", f"missing={missing}")


def check_public_text() -> bool:
    ok = True
    public_files = [
        REPO_ROOT / "README.md",
        REPO_ROOT / "CONTRIBUTING.md",
        REPO_ROOT / "THIRD_PARTY.md",
        *sorted((REPO_ROOT / "docs").glob("*.md")),
        *sorted((REPO_ROOT / ".github").rglob("*.md")),
        *sorted((REPO_ROOT / ".github").rglob("*.yml")),
    ]
    for path in public_files:
        if not path.exists():
            continue
        text = path.read_text(encoding="utf-8")
        found = [pattern for pattern in BANNED_PUBLIC_PATTERNS if pattern in text]
        label = str(path.relative_to(REPO_ROOT)).replace("\\", "/")
        ok = print_result(not found, f"{label} public text", f"banned={found}") and ok
    return ok


def check_readme_links_key_docs() -> bool:
    text = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    required_links = [
        "docs/setup.md",
        "docs/configuration.md",
        "docs/architecture.md",
        "docs/troubleshooting.md",
        "THIRD_PARTY.md",
        "CONTRIBUTING.md",
    ]
    missing = [link for link in required_links if link not in text]
    return print_result(not missing, "README links key docs", f"missing={missing}")


def main() -> int:
    checks = [
        check_required_paths(),
        check_public_text(),
        check_readme_links_key_docs(),
    ]
    if all(checks):
        print("\nPublic repository documentation check passed.")
        return 0
    print("\nPublic repository documentation check failed.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
