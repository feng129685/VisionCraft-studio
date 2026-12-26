import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';
const firstPort = Number(process.env.VISIONCRAFT_DEMO_PORT || 5178);
const url = port => `http://${host}:${port}/`;
const noOpen = process.argv.includes('--no-open');

async function isDemo(port) {
  try {
    const response = await fetch(`${url(port)}api/status`, { signal: AbortSignal.timeout(1800) });
    return response.ok && (await response.json()).service === 'visioncraft-local';
  } catch {
    return false;
  }
}

function available(port) {
  return new Promise(resolve => {
    const socket = createServer();
    socket.once('error', () => resolve(false));
    socket.listen(port, host, () => socket.close(() => resolve(true)));
  });
}

function show(port) {
  console.log(`VisionCraft 本地演示  ${url(port)}`);
  if (!noOpen && process.platform === 'win32') {
    const browser = spawn('explorer.exe', [url(port)], { windowsHide: true, stdio: 'ignore' });
    browser.on('error', () => console.log('请使用浏览器访问上面的地址。'));
    browser.unref();
  }
}

async function start() {
  process.chdir(root);
  if (!Number.isInteger(firstPort) || firstPort < 1 || firstPort > 65535) throw new Error('端口设置无效。');
  let port = firstPort;
  while (!(await available(port))) {
    if (await isDemo(port)) return show(port);
    if (port >= Math.min(firstPort + 9, 65535)) throw new Error('本地端口被占用，请设置 VISIONCRAFT_DEMO_PORT。');
    port++;
  }
  const studio = process.env.VISIONCRAFT_PROJECT_ROOT || [
    resolve(root, '../VisionCraft-Studio'), resolve(root, '../../github相关项目/VisionCraft-Studio'),
    resolve(root, '../../VisionCraft-Studio'),
  ].find(path => existsSync(join(path, 'gradio_app.py')));
  if (!studio || !existsSync(join(studio, 'gradio_app.py'))) throw new Error('请将 VISIONCRAFT_PROJECT_ROOT 指向 VisionCraft-Studio 目录。');
  const python = process.env.VISIONCRAFT_PYTHON || ['.venv310-gpu', '.venv']
    .map(name => join(studio, name, 'Scripts', 'python.exe')).find(path => existsSync(path));
  if (!python || !existsSync(python)) throw new Error('未找到模型环境，请设置 VISIONCRAFT_PYTHON 为 GPU 环境的 python.exe 路径。');
  if (!existsSync(join(root, 'node_modules/vite')) || !existsSync(join(root, 'node_modules/lucide'))) {
    throw new Error('请在 VisionCraft-Web 目录先执行 npm ci 安装前端依赖。');
  }
  const { build } = await import('vite');
  await build({ configFile: join(root, 'vite.demo.config.js'), logLevel: 'warn' });
  const server = spawn(python, ['-u', '-X', 'utf8', 'worker/demo_server.py'], {
    stdio: 'inherit', windowsHide: true,
    env: { ...process.env, VISIONCRAFT_PROJECT_ROOT: studio, VISIONCRAFT_DEMO_PORT: String(port) },
  });
  server.on('error', error => console.error(error.message));
  const stopped = new Promise(resolve => server.once('close', code => resolve(code ?? 1)));
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null || !server.pid) break;
    if (await isDemo(port)) {
      show(port);
      console.log('演示期间请保持此窗口开启。按 Ctrl+C 结束服务。');
      process.exitCode = await stopped;
      return;
    }
    await delay(300);
  }
  if (server.exitCode === null && server.pid) server.kill();
  throw new Error('本地服务启动失败，请检查上方的 Python 日志。');
}

start().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
