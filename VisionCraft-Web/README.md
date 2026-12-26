# VisionCraft Web

## 本机答辩演示

双击 `start_demo.bat` 或执行 `npm start`，等待页面右上角显示本地 GPU。默认地址为 `http://127.0.0.1:5178/`。演示期间保持启动窗口开启。端口被别的程序占用时，以启动窗口中的地址为准。演示版只监听本机，免登录，不需要另开网站服务、桥接或队列进程。

1. 点击第一张示例图，使用预填的「校车」和「林间空地」，点击「开始处理」。若启动时已展示本机上一次校车换景结果，可以直接点击「重新处理」。首次加载模型比后续推理慢。
2. 在下方依次选择原图、检测框、分割掩膜、透明目标和背景替换。选择「对比」后可用图下的滑条或图中手柄比较当前阶段与原图。
3. 第二张示例图演示移除远处建筑，第三张演示 BLIP 自动识别与提取。手动目标支持本地常用中文词和英文词组，自定义场景建议使用英文。遮挡范围大时，生成式复原可能产生残影或新物体。
4. 自选图片支持分次拖入，最多 20 张。所有待处理图片共用当前设置，按顺序在本机 GPU 上运行。目标留空则逐图自动识别。文件限 JPG、PNG、WebP，每张不超过 12 MB，短边至少 32 像素且不超过 3200 万像素。长边超过 1600 像素时会先缩放。
5. 可下载当前图片或导出单次任务全部阶段和 JSON 记录。图片及记录保存在 `.local-demo/runs/`，不会自动删除。历史窗口显示最近的任务，服务重启后仅恢复已保存的完成记录。

首次在其他电脑运行时，请准备 Node.js 20+、`npm ci`、VisionCraft-Studio 的 CUDA Python 环境及完整本地模型缓存。默认查找相邻的 `VisionCraft-Studio` 或本机项目布局中的 `.venv310-gpu` 和 `.venv`。可用 `VISIONCRAFT_PROJECT_ROOT` 指定模型项目目录，`VISIONCRAFT_PYTHON` 指定 Python 可执行文件，`VISIONCRAFT_DEMO_PORT` 指定端口。模型缓存使用 Studio 的 `.visioncraft.local.json` 中的 `hf_home`。启动器使用离线推理，不下载权重。

关键功能的实际截图和说明见 `docs/demo-screenshots/`。可运行 `python scripts/capture-demo.py` 重新执行网页流程并截图。后端隔离测试使用模型环境执行 `python -m unittest discover -s tests -p demo_server_test.py -v`，测试使用临时目录，不加载模型。

## 原网站

公开网站入口，对应 `https://visioncraft.feng.xx.kg/`。图像推理仍在家用电脑上跑，不租 GPU 云主机。

## 本地运行

```powershell
npm install
npm test
node server/server.mjs
npm run start:site
```

浏览器打开 `http://127.0.0.1:5178`。

## 本机处理节点

先启动 VisionCraft-Studio / Seller Studio 桥接（默认 `127.0.0.1:7591`），再启动 worker：

```powershell
python worker/local_worker.py
```

节点在线时，网站会把排队任务交给桥接做目标提取和背景复原。节点离线时，任务保持排队，不返回演示图。
