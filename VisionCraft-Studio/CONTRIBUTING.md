# Contributing to VisionCraft-Studio

Thanks for your interest in improving VisionCraft-Studio. This repository is maintained as a public open-source project, so contributions should prioritize clarity, reproducibility, and a clean developer experience.

## Before You Change Anything

- Read `README.md` and make sure you can start the project locally.
- Prefer small, focused pull requests over broad mixed changes.
- Open an issue first for architecture changes, dependency upgrades, or workflow changes that affect startup, model loading, or runtime behavior.

## Repository Areas

These paths are the most important parts of the project:

- `gradio_app.py`: main Gradio application and workflow wiring
- `visioncraft_utils.py`: path resolution, local config, asset management helpers
- `assets/visioncraft.css`: UI styling
- `start_server.ps1` and `stop_server.ps1`: Windows startup and shutdown flow
- `scripts/check_project_health.py`: public repository health checks
- `scripts/model_health_check.py`: deeper environment and model validation
- `tests/test_visioncraft_core.py`: core regression coverage

## Local Development

Create a virtual environment, install dependencies, and download the required model weights as described in the README.

Recommended validation commands before submitting changes:

```powershell
python -m py_compile gradio_app.py visioncraft_utils.py scripts\check_project_health.py scripts\model_health_check.py scripts\check_public_docs.py tests\test_visioncraft_core.py
python -m unittest tests.test_visioncraft_core
python scripts\check_public_docs.py
python scripts\check_project_health.py
```

If your change affects startup or UI behavior, also run:

```powershell
.\start_server.ps1 -LocalOnly -Port 7589
```

## Pull Request Guidelines

- Describe what changed and why.
- Include validation steps you actually ran.
- Attach screenshots for UI changes when useful.
- Keep public-facing copy neutral and developer-oriented.
- Do not mix unrelated cleanup, refactoring, and feature work in a single PR unless they are tightly coupled.

## Do Not Commit

Do not commit the following:

- model weights
- virtual environments
- local cache directories
- runtime logs
- local output bundles
- private local config files
- machine-specific absolute paths
- internal-only notes, presentation materials, or temporary planning artifacts

Relevant ignored paths already include:

- `outputs/`
- `.runtime/`
- `.visioncraft.local.json`
- `*.stdout.log`
- `*.stderr.log`

## Commit Style

Conventional commit prefixes are recommended:

```text
feat: add new workspace export option
fix: improve startup path detection
docs: clarify external weight setup
test: cover queue cancellation behavior
refactor: simplify output bundle helpers
```

## Documentation Standard

This repository is public. Documentation should be written for:

- open-source contributors
- developers trying to run the project
- users evaluating the project structure and capabilities

Avoid repository content that is only meaningful for internal presentations, classroom reporting, competition preparation, or local personal workflow notes.
