# Third-Party Notice

VisionCraft-Studio integrates several upstream open-source projects and model checkpoints. Review the corresponding upstream licenses and model terms before redistribution or commercial use.

## Included or integrated projects

| Project | Use in this repository | Upstream |
| --- | --- | --- |
| GroundingDINO | Text-guided object detection | https://github.com/IDEA-Research/GroundingDINO |
| Segment Anything | Interactive and automatic segmentation | https://github.com/facebookresearch/segment-anything |
| Stable Diffusion Inpainting | Background repainting | https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-inpainting |
| BLIP | Automatic image captioning | https://huggingface.co/Salesforce/blip-image-captioning-base |
| Hugging Face Transformers | Model loading and processors | https://github.com/huggingface/transformers |
| Diffusers | Inpainting pipeline | https://github.com/huggingface/diffusers |
| Gradio | Web UI framework | https://github.com/gradio-app/gradio |

## Checkpoints

The following checkpoints are expected locally but ignored by Git:

| File | Source |
| --- | --- |
| `weights\groundingdino_swint_ogc.pth` | https://github.com/IDEA-Research/GroundingDINO/releases/download/v0.1.0-alpha/groundingdino_swint_ogc.pth |
| `weights\sam_vit_h_4b8939.pth` | https://dl.fbaipublicfiles.com/segment_anything/sam_vit_h_4b8939.pth |

Do not commit model weights to the repository.

## Vendored source folders

The repository contains upstream source folders for practical local execution:

```text
GroundingDINO/
segment_anything/
```

Keep their license files intact when modifying or redistributing the project.
