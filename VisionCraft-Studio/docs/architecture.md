# Architecture

VisionCraft-Studio is a single Gradio application with local model orchestration, queue handling, and output archiving.

## Main components

| Area | Path | Role |
| --- | --- | --- |
| Gradio workspace | `gradio_app.py` | UI layout, event wiring, model orchestration, task modes |
| Utility layer | `visioncraft_utils.py` | Local config, path resolution, output bundle helpers |
| Styling | `assets/visioncraft.css` | Dark workbench UI, cards, queues, comparison slider |
| Startup | `start_server.ps1`, `stop_server.ps1` | Windows service manager, logs, process state |
| Validation | `scripts/` | Health checks, model checks, tunnel helpers |
| Regression tests | `tests/test_visioncraft_core.py` | Queue behavior, export, UI HTML, runtime helpers |

## Runtime flow

1. The user uploads or queues images in the Gradio UI.
2. `gradio_app.py` normalizes the input image and task settings.
3. The selected mode loads the required model path:
   - GroundingDINO or Hugging Face Grounding DINO for text-guided boxes.
   - Segment Anything for masks, scribbles, and full-image mask generation.
   - BLIP for automatic image captioning.
   - Stable Diffusion Inpainting for background repainting.
4. Results are returned to the UI and written into `outputs/`.
5. The history panel, queue board, Before / After comparison, and export card update together.

## Task modes

| Mode | Uses |
| --- | --- |
| Detection | Grounding model only |
| Segmentation | Grounding model + SAM |
| Scribble | SAM |
| Automatic recognition | BLIP + grounding model + SAM |
| Full-image auto mask | SAM automatic mask generator |
| Inpainting | Grounding model + SAM + Stable Diffusion Inpainting |

## Local output policy

Generated results are written under `outputs/`. Runtime logs and process state are written under `.runtime/`. Both directories are ignored by Git, so local processing artifacts do not enter the public repository by default.

## Design notes

- The UI keeps queue processing sequential to reduce GPU memory pressure.
- Startup scripts prefer explicit local paths and local config over hidden global assumptions.
- Model-heavy checks are separated from lightweight repository checks so contributors can validate documentation and structure without downloading checkpoints.
