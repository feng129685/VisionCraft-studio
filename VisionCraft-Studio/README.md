# VisionCraft-Studio

<p align="center">
  <strong>A GPU-first Gradio workbench for detection, segmentation, inpainting, batch queues, and local image workflow reports.</strong>
</p>

<p align="center">
  <a href="https://www.python.org/downloads/release/python-3100/"><img alt="Python 3.10" src="https://img.shields.io/badge/Python-3.10-3776AB?logo=python&logoColor=white"></a>
  <a href="https://www.gradio.app/"><img alt="Gradio" src="https://img.shields.io/badge/UI-Gradio-F97316?logo=gradio&logoColor=white"></a>
  <img alt="GPU" src="https://img.shields.io/badge/GPU-CUDA%20recommended-76B900?logo=nvidia&logoColor=white">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/License-Apache--2.0-blue"></a>
  <a href="docs/setup.md"><img alt="Windows" src="https://img.shields.io/badge/Launch-Windows%20PowerShell-5391FE?logo=powershell&logoColor=white"></a>
</p>

<p align="center">
  <img src="assets/demo1.jpg" alt="VisionCraft sample image" width="820">
</p>

VisionCraft-Studio brings together GroundingDINO, Segment Anything, Stable Diffusion Inpainting, BLIP, Hugging Face Transformers, Diffusers, and Gradio into one practical local image editing workspace. It is designed for product-image cleanup, object extraction, visual review, queue-based batch processing, and local result archiving.

## What It Does

| Workflow | Input | Output |
| --- | --- | --- |
| Text-guided detection | Image + target prompt | Annotated boxes and labels |
| Object segmentation | Image + target prompt | Mask preview and composited result |
| Scribble segmentation | Image + rough brush marks | Interactive SAM mask |
| Automatic recognition | Image only | BLIP caption + detection + segmentation |
| Full-image mask generation | Image only | SAM-generated candidate masks |
| Background inpainting | Image + target + background prompt | Repainted image and mask |
| Batch queue | Multiple images | Sequential GPU-safe processing |
| Report export | Result set | Local commercial report bundle |

## Highlights

- Dark Gradio workbench with Before / After comparison, queue board, recent-history panel, and export area.
- Local-first asset handling: originals, masks, outputs, and reports are written to `outputs/`, which is ignored by Git.
- Windows-friendly startup scripts for local testing and optional public tunnel workflows.
- Prompt translation support for text-guided workflows.
- Focused health checks and regression tests for startup, queue behavior, UI state, and model-path validation.

## Quick Start

The shortest path is:

```powershell
git clone https://github.com/feng129685/VisionCraft-Studio.git
cd VisionCraft-Studio
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
.\start_server.ps1 -LocalOnly -Port 7589
```

You also need a CUDA-capable PyTorch install and the required model checkpoints. See [Setup Guide](docs/setup.md) for the full Windows setup, weight download links, and startup notes.

## Documentation

| Guide | Purpose |
| --- | --- |
| [Setup Guide](docs/setup.md) | Create the environment, install dependencies, download weights, and start the app |
| [Configuration](docs/configuration.md) | Environment variables, local config, cache paths, and tunnel options |
| [Architecture](docs/architecture.md) | How the Gradio app, models, queues, outputs, and scripts fit together |
| [Troubleshooting](docs/troubleshooting.md) | CUDA, checkpoint, port, memory, translation, and startup fixes |
| [Third-Party Notice](THIRD_PARTY.md) | Upstream projects, checkpoints, and license notes |
| [Contributing](CONTRIBUTING.md) | Development workflow, validation commands, and repository guardrails |

## Repository Layout

```text
VisionCraft-Studio/
|-- gradio_app.py                 # Main Gradio application
|-- visioncraft_utils.py           # Path, config, and output-bundle helpers
|-- assets/                        # UI CSS and sample image assets
|-- scripts/                       # Startup, validation, and tunnel utilities
|-- tests/                         # Core regression tests
|-- GroundingDINO/                 # Vendored GroundingDINO code
|-- segment_anything/              # Vendored Segment Anything code
|-- start_server.ps1               # Windows server manager
|-- stop_server.ps1                # Windows stop helper
|-- requirements.txt               # Python package requirements except PyTorch
|-- docs/                          # Longer setup, config, architecture, and support docs
`-- .github/                       # Issue, PR, and automation templates
```

Local-only runtime folders such as `.venv*/`, `.runtime/`, `outputs/`, `weights/`, and machine-specific config files are intentionally ignored by Git.

## Development Checks

Run the focused regression suite:

```powershell
python -m unittest tests.test_visioncraft_core
```

Run a lightweight project health check:

```powershell
python scripts/check_project_health.py
```

Run the model and environment check:

```powershell
python scripts/model_health_check.py
```

For repository-page and documentation hygiene, run:

```powershell
python scripts/check_public_docs.py
```

## Contributing

Contributions are welcome. Please keep changes focused, include the validation commands you actually ran, and attach screenshots for UI-facing changes when useful. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full workflow.

## License

This repository is released under the license in [LICENSE](LICENSE). It also includes or integrates upstream open-source projects with their own licenses and model checkpoints. Review [THIRD_PARTY.md](THIRD_PARTY.md) before redistribution or commercial use.

## Acknowledgements

VisionCraft-Studio builds on the excellent work of the GroundingDINO, Segment Anything, Stable Diffusion, BLIP, Hugging Face Transformers, Diffusers, and Gradio communities.
