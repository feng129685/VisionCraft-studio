# Configuration

VisionCraft-Studio can run with all local assets inside the repository, or with checkpoints and cache folders stored elsewhere.

## Local config file

Copy the example file when you need private machine-specific settings:

```powershell
Copy-Item .visioncraft.local.example.json .visioncraft.local.json
```

Example:

```json
{
  "legacy_roots": ["D:\\path\\to\\existing\\VisionCraft-or-Grounded-SAM-environment"],
  "public_hostname": "your-public-hostname.example.com",
  "hf_home": "D:\\hf-cache"
}
```

`.visioncraft.local.json` is ignored by Git and should stay local.

## Checkpoint paths

Use environment variables when checkpoints live outside `weights/`:

```powershell
$env:VISIONCRAFT_GROUNDING_CHECKPOINT="D:\models\groundingdino_swint_ogc.pth"
$env:VISIONCRAFT_SAM_CHECKPOINT="D:\models\sam_vit_h_4b8939.pth"
```

Optional GroundingDINO config override:

```powershell
$env:VISIONCRAFT_GROUNDING_CONFIG="D:\configs\GroundingDINO_SwinT_OGC.py"
```

## Hugging Face cache

```powershell
$env:HF_HOME="D:\hf-cache"
$env:HUGGINGFACE_HUB_CACHE="D:\hf-cache\hub"
```

Or pass the cache location during startup:

```powershell
.\start_server.ps1 -LocalOnly -Port 7589 -HfHome "D:\hf-cache"
```

## Inpainting controls

These optional environment variables tune Stable Diffusion inpainting behavior:

| Variable | Default | Purpose |
| --- | --- | --- |
| `VISIONCRAFT_MAX_INPAINT_SIZE` | `768` | Resize limit for inpainting |
| `VISIONCRAFT_INPAINT_STEPS` | `32` | Diffusion sampling steps |
| `VISIONCRAFT_INPAINT_GUIDANCE_SCALE` | `7.5` | Prompt guidance strength |
| `VISIONCRAFT_INPAINT_STRENGTH` | `0.92` | Repaint strength |
| `VISIONCRAFT_INPAINT_MASK_PADDING_RATIO` | `0.012` | Mask expansion ratio |
| `VISIONCRAFT_INPAINT_MASK_BLUR_RATIO` | `0.004` | Mask feathering ratio |

## Optional public tunnel

```powershell
$env:CLOUDFLARE_TUNNEL_TOKEN="your-token"
$env:VISIONCRAFT_PUBLIC_HOSTNAME="your-public-hostname.example.com"
.\start_server.ps1 -Port 7589
```

For local-only development, use:

```powershell
.\start_server.ps1 -LocalOnly -Port 7589
```
