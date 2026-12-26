# Troubleshooting

## CUDA is unavailable

Check the installed PyTorch build:

```powershell
python -c "import torch; print(torch.__version__); print(torch.cuda.is_available())"
```

If this prints `False`, install a PyTorch build that matches your NVIDIA driver and CUDA runtime.

## Required checkpoints are missing

Confirm these files exist:

```text
weights\groundingdino_swint_ogc.pth
weights\sam_vit_h_4b8939.pth
```

Or set:

```powershell
$env:VISIONCRAFT_GROUNDING_CHECKPOINT="D:\models\groundingdino_swint_ogc.pth"
$env:VISIONCRAFT_SAM_CHECKPOINT="D:\models\sam_vit_h_4b8939.pth"
```

## The startup script cannot find Python

Create `.venv` or `.venv310-gpu` in the repository root, set `VISIONCRAFT_LEGACY_ROOT`, or add a valid `legacy_roots` entry to `.visioncraft.local.json`.

## Port is already in use

Run on another port:

```powershell
.\start_server.ps1 -LocalOnly -Port 7590
```

## Translation requests time out

Retry later, or use English prompts directly.

## GPU memory is insufficient

- Start with detection-only mode to validate prompts.
- Use smaller input images when possible.
- Keep queue processing sequential.
- Restart the service for a clean runtime state.
- Lower `VISIONCRAFT_MAX_INPAINT_SIZE` when using inpainting.

## The UI does not show recent CSS changes

Restart the local server and hard-refresh the browser:

```text
Ctrl+F5
```

Browser caching can make recently edited CSS appear stale during local development.
