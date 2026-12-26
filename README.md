# VisionCraft 本地网页演示源码 | 2026-12-13

这是工作区源码快照，不是免安装程序。解压后请保持以下两个目录同级：

- `VisionCraft-Web/`：本地演示界面、静态资源、Python 服务与任务队列、测试及原网站源码。当前演示入口是 `demo.html`，请通过启动器访问，不要直接打开 HTML。
- `VisionCraft-Studio/`：模型推理源码、GroundingDINO、Segment Anything、依赖清单及模型配置说明。

## Windows 首次运行

1. 准备 Node.js 20+、Python 3.10 和支持 CUDA 的 NVIDIA 显卡。在 `VisionCraft-Studio` 下建 `.venv310-gpu` 或 `.venv`，按 [Studio 安装指南](VisionCraft-Studio/docs/setup.md) 配置对应显卡的 PyTorch 和 `requirements.txt` 依赖。已有环境可通过 `VISIONCRAFT_PYTHON` 指向其 `python.exe`。
2. 按安装指南准备 `VisionCraft-Studio/weights/` 下的 SAM 和 GroundingDINO 权重。Web 演示离线运行，需预先备好 `IDEA-Research/grounding-dino-base`、`Salesforce/blip-image-captioning-base`、`stable-diffusion-v1-5/stable-diffusion-inpainting` 的模型缓存。在 `VisionCraft-Studio/.visioncraft.local.json` 中用 `hf_home` 指定缓存根目录，格式见同目录 `.visioncraft.local.example.json`。不要将个人配置提交到仓库。
3. 在 `VisionCraft-Web` 目录执行 `npm ci`，随后双击 `start_demo.bat` 或执行 `npm start`。默认地址 `http://127.0.0.1:5178/`，以终端输出为准。无需另开 Gradio 服务。若另一版演示正在 5178 运行，可先在 PowerShell 设置 `$env:VISIONCRAFT_DEMO_PORT = '5188'` 再执行 `npm start`。
4. 等待右上角显示 GPU 就绪。点击「开始创作」，选择薄荷机车、窗边蓝瓶、珊瑚背包、复古相机之一或上传自己的图片。确认设置后手动点击「开始处理」，完成后点击「查看结果」，可拖动对比滑条或导出。以本说明为准，子目录旧文档中的校车等示例属于早期版本。

只检查前端构建时，在 `VisionCraft-Web` 目录运行 `npm ci` 和 `npm run build:demo`，不需要显卡。`npm test` 运行网站与服务测试。

本包未包含模型权重、虚拟环境、依赖安装目录、编译产物、个人配置、账号数据、日志、历史任务或截图。原有许可及第三方说明随源码保留。
