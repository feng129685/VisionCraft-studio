# Setup Guide

This guide assumes Windows PowerShell, Python 3.10, an NVIDIA GPU, and a CUDA-capable PyTorch build.

## 1. Clone the repository

```powershell
git clone https://github.com/feng129685/VisionCraft-Studio.git
cd VisionCraft-Studio
```

## 2. Create a virtual environment

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
```

If PowerShell blocks activation scripts, run this once in an elevated terminal:

```powershell
Set-ExecutionPolicy RemoteSigned
```

## 3. Install PyTorch

Install a PyTorch build that matches your GPU driver and CUDA runtime. One example for recent NVIDIA setups is:

```powershell
pip install --pre torch torchvision torchaudio --index-url https://download.pytorch.org/whl/nightly/cu128
```

If your driver or CUDA runtime differs, choose the matching install command from the official PyTorch installation page.

## 4. Install project dependencies

```powershell
pip install -r requirements.txt
```

`requirements.txt` intentionally does not install PyTorch because GPU builds are hardware-specific.

## 5. Download model weights

Create a local weights directory:

```powershell
New-Item -ItemType Directory -Force weights
```

Place the following files inside it:

| Model | Download | Expected path |
| --- | --- | --- |
| GroundingDINO SwinT OGC | https://github.com/IDEA-Research/GroundingDINO/releases/download/v0.1.0-alpha/groundingdino_swint_ogc.pth | `weights\groundingdino_swint_ogc.pth` |
| SAM ViT-H | https://dl.fbaipublicfiles.com/segment_anything/sam_vit_h_4b8939.pth | `weights\sam_vit_h_4b8939.pth` |

You can store checkpoints outside the repository by setting `VISIONCRAFT_GROUNDING_CHECKPOINT` and `VISIONCRAFT_SAM_CHECKPOINT`. See [Configuration](configuration.md).

## 6. Start the app

```powershell
.\start_server.ps1 -LocalOnly -Port 7589
```

Open:

```text
http://127.0.0.1:7589
```

Stop the service:

```powershell
.\stop_server.ps1
```

Optional Windows launcher shortcuts:

```text
start_server.bat
stop_server.bat
```

## 7. Validate the environment

```powershell
python -m unittest tests.test_visioncraft_core
python scripts/check_project_health.py
python scripts/model_health_check.py
```

Use `scripts/model_health_check.py --full` only when you want to load heavyweight models for a deeper smoke test.
