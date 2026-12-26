import {
  createElement, Aperture, History, ImageUp, SlidersHorizontal, Scan, Eraser,
  Images, Crosshair, X, Mountain, Play, Pause, Image, Columns2, Maximize, Minimize,
  Download, FileArchive, CircleCheck, LoaderCircle, TriangleAlert,
  Clock3, Layers, ScanLine, Sparkles, ImagePlus, Check, Cpu, HardDrive,
  House, PanelsTopLeft, ArrowLeft, ArrowRight, ArrowUpRight, Search, Plus, ChevronDown, ChevronLeft, ChevronRight,
} from 'lucide';
import { batchUploadLimit } from './product-data.js';
import { demoSamples as samples } from './demo-samples.js';
import { themedSelect } from './demo-select.js';
import { renderHero } from './demo-hero.js';
import { mountBackdrop } from './demo-backdrop.js';
import './assets/fonts/noto-sans-sc.css';
import './assets/fonts/fredoka.css';
import './demo.css';
import './demo-pages.css';
import './demo-typography.css';
import './demo-flow.css';
import './demo-theme.css';
import './demo-backdrop.css';
import './demo-glass.css';
import { createElement as reactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { FileUpload } from '@/components/ui/file-upload';
import ImageRevealSlider from '@/components/ui/motion-image-reveal-slider';

const $ = id => document.getElementById(id);
const uploadRoot = createRoot($('demo-upload'));
const revealRoot = createRoot($('reveal-control'));
const icons = {
  aperture: Aperture, history: History, 'image-up': ImageUp, 'sliders-horizontal': SlidersHorizontal,
  scan: Scan, eraser: Eraser, images: Images, crosshair: Crosshair, x: X, mountain: Mountain,
  play: Play, pause: Pause, image: Image, 'columns-2': Columns2, maximize: Maximize, minimize: Minimize,
  download: Download, 'file-archive': FileArchive,
  ready: CircleCheck, processing: LoaderCircle, failed: TriangleAlert, queued: Clock3,
  layers: Layers, detect: ScanLine, restore: Sparkles, cutout: ImagePlus, check: Check,
  cpu: Cpu, 'hard-drive': HardDrive,
  'chevron-left': ChevronLeft, 'chevron-right': ChevronRight,
  house: House, 'panels-top-left': PanelsTopLeft, 'arrow-left': ArrowLeft,
  'arrow-up-right': ArrowUpRight, 'arrow-right': ArrowRight, search: Search, plus: Plus, 'chevron-down': ChevronDown,
};
const icon = name => createElement(icons[name]).outerHTML;
document.querySelectorAll('[data-icon]').forEach(el => el.outerHTML = icon(el.dataset.icon));

// Delegate to include the task and stage buttons created during a job.
const sheenEnabled = matchMedia('(any-hover: hover) and (prefers-reduced-motion: no-preference) and (forced-colors: none)');
let sheenFrame = 0;
let pointer;
document.addEventListener('pointermove', event => {
  if (!sheenEnabled.matches || event.pointerType !== 'mouse') return;
  pointer = event;
  if (sheenFrame) return;
  sheenFrame = requestAnimationFrame(() => {
    sheenFrame = 0;
    const { target, clientX, clientY } = pointer;
    pointer = null;
    const control = target.closest('a[href], button:enabled');
    if (!control?.isConnected || control.matches('[aria-disabled=true]') || !control.matches(':hover')) return;
    if (!getComputedStyle(control, '::after').getPropertyValue('--glass-sheen')) return;
    const rect = control.getBoundingClientRect();
    control.style.setProperty('--glint', `${clientX - rect.left}px ${clientY - rect.top}px`);
  });
});

const sceneSelect = themedSelect($('scene'), icon);
themedSelect($('record-filter'), icon);
const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const modes = { extract: '提取目标', remove: '移除目标', replace: '更换背景' };
const statuses = { ready: '处理完成', processing: '处理中', queued: '排队中', failed: '处理失败' };
const stages = { queue: '等待处理', caption: '自动识别', detect: '目标检测', mask: '分割掩膜', cutout: '目标提取', restore: '背景复原' };
const active = job => ['processing', 'queued'].includes(job?.status);
const latest = job => Object.keys(job?.files || {}).at(-1) || 'original';
let history = [];
let items = [];
let current;
let mode = 'replace';
let stage = 'original';
let comparing = false;
let follow = true;
let submitting = false;
let initialized = false;
let service = 'loading';
let serviceError = '';
let warning = '';
let route = { name: 'home' };
let studioSnapshot;
let librarySignature = '';
let flow = 'upload';
let feedbackTimer;
let flowAnimation;
let sampleItem;
const flowOrder = ['upload', 'configure', 'process', 'result'];
const flowTitles = { upload: '选择图片', configure: '处理设置', process: '处理过程', result: '对比与导出' };

function feedback(message) {
  clearTimeout(feedbackTimer);
  $('feedback').textContent = message;
  $('feedback').hidden = false;
  feedbackTimer = setTimeout(() => { $('feedback').hidden = true; }, 3000);
}

function goFlow(next, focus = true) {
  if (next === 'configure' && !current) return;
  if (next === 'configure' && current.sample) sampleItem = current;
  const batch = sampleItem ? [sampleItem] : items;
  if (next === 'process' && !batch.some(item => item.job || item.error) && !submitting) return;
  if (next === 'result' && !batch.some(item => item.job?.status === 'ready' && !item.error)) return;
  const direction = flowOrder.indexOf(next) >= flowOrder.indexOf($('studio-page').dataset.flow) ? 1 : -1;
  if (next === 'upload') sampleItem = undefined;
  sceneSelect.close();
  flow = next;
  if (route.name === 'upload' && next !== 'upload') {
    window.history.pushState(null, '', '#/studio');
    applyRoute(false);
  }
  if (document.body.classList.contains('expanded')) $('expand').click();
  if (next === 'upload' || next === 'configure') {
    stage = 'original';
    comparing = false;
  } else if (next === 'result') {
    if (!batch.includes(current) || current?.job?.status !== 'ready' || current?.error) current = batch.find(item => item.job?.status === 'ready' && !item.error);
    stage = latest(current?.job);
    comparing = stage !== 'original';
  }
  render();
  if (!focus || !['studio', 'upload'].includes(route.name)) return;
  flowAnimation?.cancel();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const surface = document.querySelector('.studio-surface');
    flowAnimation = surface.animate([
      { opacity: .35, transform: `translateX(${direction * 10}px)` },
      { opacity: 1, transform: 'translateX(0)' },
    ], { duration: 200, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  const heading = $({ upload: 'input-heading', configure: 'config-heading', process: 'progress-heading', result: 'result-heading' }[flow]);
  heading.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function taskList(entries) {
  return entries.map(item => {
    const index = items.indexOf(item);
    const status = item.error ? 'failed' : item.job?.status;
    return `<button data-task="${index}" aria-pressed="${current === item}"><img src="${escapeHTML(item.src)}" alt="" />
      <span><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.error || (item.job?.status === 'processing' ? `${stages[item.job.stage] || '图像'}中` : statuses[status] || '待提交'))}</small></span>${icon(status || 'image')}</button>`;
  }).join('');
}

function renderFlow(step = route.name === 'upload' ? 'upload' : flow) {
  const inStudio = ['studio', 'upload'].includes(route.name);
  const batch = (sampleItem ? [sampleItem] : items).filter(item => item.job || item.error);
  const jobs = batch.filter(item => item.job);
  const pending = submitting || jobs.some(item => active(item.job));
  const complete = jobs.filter(item => item.job.status === 'ready' && !item.error);
  const failed = batch.filter(item => item.error || item.job?.status === 'failed');
  const hasJob = jobs.length > 0 || failed.length > 0;
  $('studio-page').dataset.flow = inStudio ? step : 'result';
  if (inStudio) {
    $('page-title').firstChild.textContent = flowTitles[step];
    document.title = `${flowTitles[step]} · VisionCraft`;
  }
  $('flow-nav').hidden = $('flow-footer').hidden = !inStudio;
  for (const [name, panel] of [['upload', 'input-panel'], ['configure', 'config-panel'], ['process', 'progress-panel'], ['result', 'result-panel']]) {
    $(panel).hidden = !inStudio || step !== name;
  }
  $('flow-panels').hidden = !inStudio;
  $('workspace').hidden = inStudio && ['upload', 'configure'].includes(step);
  $('flow-position').textContent = `第 ${flowOrder.indexOf(step) + 1} 步，共 4 步`;
  $('flow-nav').querySelectorAll('[data-flow]').forEach(button => {
    const name = button.dataset.flow;
    button.disabled = submitting || (name === 'configure' && !current) || (name === 'process' && !hasJob) || (name === 'result' && !complete.length);
    if (name === step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
    button.dataset.complete = flowOrder.indexOf(name) < flowOrder.indexOf(step);
  });
  $('views').hidden = $('expand').hidden = $('download').hidden = $('bundle').hidden = inStudio && step !== 'result';
  $('flow-back').hidden = step === 'upload';
  $('flow-back').disabled = submitting;
  $('flow-back').querySelector('span').textContent = step === 'result' ? '修改设置' : '上一步';
  $('flow-next').hidden = step === 'configure' || (step === 'process' && !complete.length);
  $('flow-next').disabled = submitting || (step === 'upload' && !current);
  $('flow-next').querySelector('span').textContent = step === 'upload' ? '下一步：处理设置' : step === 'process' ? `查看结果（${complete.length} 张）` : '再处理一组图片';
  $('run').hidden = step !== 'configure' && !(step === 'process' && failed.length && !pending);
  $('flow-hint').textContent = step === 'upload' ? (current?.sample ? `示例 · ${current.sample.label}` : current ? `已选择 ${items.filter(item => item.file).length} 张图片` : '') :
    step === 'configure' ? `${sampleItem ? 1 : tasksToRun().length || items.length} 张图片 · ${modes[mode]}` :
    step === 'process' ? (pending ? '本机 GPU 正在处理' : failed.length ? '可重试失败任务，或返回修改设置' : '处理完成，可以查看并导出结果') : '结果和阶段图已保存在本机';
  if (current && step === 'configure') {
    if ($('config-image').getAttribute('src') !== current.src) $('config-image').src = current.src;
    $('config-name').textContent = current.sample?.label || current.name;
    $('config-source-label').textContent = current.sample ? '示例图片' : tasksToRun().length > 1 ? `共 ${tasksToRun().length} 张待处理` : '当前图片';
  }
  $('batch-note').hidden = tasksToRun().length < 2;
  $('batch-note').textContent = `这次 ${tasksToRun().length} 张图片使用同一套设置。`;
  const job = current?.job;
  $('progress-heading').textContent = pending ? '正在处理图像' : failed.length && !complete.length ? '有任务未完成' : '处理已结束';
  $('progress-message').textContent = submitting ? '正在将图片加入本机队列…' : active(job) ?
    job.status === 'queued' ? '图片已加入队列，等待本机 GPU。' : `${stages[job.stage] || '图像处理'}进行中，阶段图会随实际处理更新。` :
    current?.error || job?.status === 'failed' ? '这张图片未能完成，可重试或返回调整设置。' : pending ? '当前图片已完成，其余图片仍在处理中。' : '每个阶段的图像都可以单独查看。';
  $('task-summary').textContent = `${modes[job?.mode || mode]} · ${job?.target || $('target').value.trim() || '自动识别主体'}`;
  $('task-progress').setAttribute('aria-valuemin', 0);
  const taskCount = submitting && !sampleItem ? Math.max(items.length, 1) : Math.max(batch.length, 1);
  $('task-progress').setAttribute('aria-valuemax', taskCount);
  $('task-progress').setAttribute('aria-valuenow', complete.length + failed.length);
  $('task-progress').querySelector('span').style.transform = `scaleX(${(complete.length + failed.length) / taskCount})`;
  $('task-count').textContent = `${complete.length} 张完成${failed.length ? ` · ${failed.length} 张失败` : ''} / 共 ${taskCount} 张`;
  for (const [id, entries] of [['processing-list', batch], ['result-list', complete]]) {
    const list = taskList(entries);
    if ($(id).innerHTML !== list) $(id).innerHTML = list;
  }
  $('result-list').hidden = complete.length < 2;
  $('follow-progress').hidden = !active(job) || follow;
  $('progress-symbol').innerHTML = icon(pending ? 'processing' : failed.length && !complete.length ? 'failed' : 'ready');
  $('result-summary').textContent = `${complete.length} 张图片已完成${pending ? '，其余图片继续处理' : failed.length ? `，${failed.length} 张未成功` : ''}。`;
  if (job?.status === 'ready') $('open-result').href = `#/result/${job.id}`;
  else $('open-result').removeAttribute('href');
}

renderHero($('hero-gallery'));
mountBackdrop(document.querySelector('.morph-backdrop'), $('background-motion'), icon);

$('home-sample-grid').innerHTML = samples.map((sample, i) => `<button type="button" class="quiet entry-sample" data-home-example="${i}" aria-label="${sample.label} · ${modes[sample.mode]}">
  <img src="${sample.src}" alt="" width="240" height="160" /><span><span><strong>${sample.label}</strong><small>${modes[sample.mode]}</small></span>${icon('arrow-right')}</span></button>`).join('');

const scenes = [['forest', '林间空地'], ['mountain', '雪山公路'], ['coast', '海岸日落'], ['studio', '摄影棚']];
$('scene-options').innerHTML = scenes.map(([key, label]) => `<button data-scene="${key}" title="${label} · 场景示意" aria-label="${label}"><span class="scene-image ${key}" aria-hidden="true"></span><span>${label}</span>${icon('check')}</button>`).join('');

function setSettings(config) {
  mode = config.mode;
  $('target').value = config.target;
  $('scene').value = config.description ? 'custom' : config.scene;
  $('description').value = config.description || '';
}

function settings() {
  const custom = mode === 'replace' && $('scene').value === 'custom';
  return { mode, target: $('target').value.trim(), scene: $('scene').value === 'custom' ? 'forest' : $('scene').value,
    description: custom ? $('description').value.trim() : '' };
}

function selectItem(item) {
  current = item;
  warning = '';
  if (item?.job) setSettings(item.job);
  stage = route.name !== 'result' && ['upload', 'configure'].includes(flow) ? 'original' : latest(item?.job);
  comparing = stage !== 'original' && item?.job?.status === 'ready';
  follow = true;
  $('split').value = 50;
  render();
}

function replaceItems(next, selected = next[0]) {
  for (const old of items) if (old.file && !next.includes(old)) URL.revokeObjectURL(old.src);
  items = next;
  selectItem(selected);
}

function useSample(sample) {
  if (submitting) return false;
  if (items.some(item => item.file || active(item.job))) {
    const existing = items.find(item => item.sample === sample);
    if (existing) {
      selectItem(existing);
      setSettings(sample);
      return true;
    }
    setSettings(sample);
    const item = { name: sample.name, src: sample.src, sample };
    items = [...items.filter(entry => !entry.sample || active(entry.job)), item];
    selectItem(item);
    feedback('示例已添加，原有图片继续保留');
    return true;
  }
  setSettings(sample);
  replaceItems([{ name: sample.name, src: sample.src, sample }]);
  return true;
}

function fromHistory(job) {
  return { job, name: job.name, src: job.files.original };
}

function addFiles(files) {
  if (submitting) return 0;
  const existing = items.filter(item => item.file || active(item.job));
  const uploadCount = existing.filter(item => item.file).length;
  const added = [];
  let message = '';
  for (const file of files) {
    if (uploadCount + added.length >= batchUploadLimit) {
      message = `一次最多保留 ${batchUploadLimit} 张图片。`;
      break;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 12 * 1024 * 1024) {
      message = '已跳过不支持的图片，请使用 12 MB 以内的 JPG、PNG 或 WebP。';
      continue;
    }
    added.push({ name: file.name, file, src: URL.createObjectURL(file) });
  }
  if (added.length) {
    if (!existing.length) $('target').value = '';
    items = [...existing, ...added];
    flow = 'upload';
    selectItem(added[0]);
  }
  warning = message;
  render();
  return added.length;
}

function acceptUpload(files) {
  if (submitting) return;
  if (!['studio', 'upload'].includes(route.name)) {
    window.history.pushState(null, '', '#/upload');
    applyRoute();
  }
  if (addFiles(files)) goFlow('upload', false);
}

function tasksToRun() {
  if (sampleItem) {
    const item = sampleItem;
    return active(item.job) || (flow === 'process' && !item.error && item.job?.status !== 'failed') ? [] : [item];
  }
  if (flow === 'process') return items.filter(item => item.error || item.job?.status === 'failed');
  const drafts = items.filter(item => !item.job && !item.sample);
  if (drafts.length) return drafts;
  return items.filter(item => !item.sample && !active(item.job));
}

async function run() {
  const tasks = tasksToRun();
  if (!tasks.length || submitting || service !== 'ready') return;
  const config = settings();
  if (mode === 'replace' && $('scene').value === 'custom' && !config.description) {
    warning = '请填写自定义场景描述。';
    $('description-error').hidden = false;
    $('description').setAttribute('aria-invalid', 'true');
    $('description').focus();
    return renderControls();
  }
  submitting = true;
  goFlow('process');
  selectItem(tasks[0]);
  setSettings(config);
  for (const item of tasks) {
    try {
      const blob = item.file || await fetch(item.src).then(response => {
        if (!response.ok) throw new Error('无法读取示例图片');
        return response.blob();
      });
      const query = new URLSearchParams({ ...config, name: item.name });
      const response = await fetch(`/api/jobs?${query}`, { method: 'POST', body: blob });
      const job = await response.json();
      if (!response.ok) throw new Error(job.detail || '无法添加任务');
      item.job = job;
      item.error = '';
      if (current === item) selectItem(item);
      else renderControls();
    } catch (error) {
      item.error = `${item.name} · ${error.message}`;
    }
  }
  submitting = false;
  const message = tasks.find(item => item.error)?.error || '';
  if (studioSnapshot) studioSnapshot.warning = message;
  else warning = message;
  render();
  schedulePoll(100);
}

function renderControls() {
  const job = current?.job;
  const tasks = tasksToRun();
  uploadRoot.render(reactElement(FileUpload, {
    files: items.filter(item => item.file), selected: current, disabled: submitting, statuses,
    onChange: acceptUpload, onSelect: selectUpload, onRemove: removeUpload,
  }));
  $('home-resume').hidden = route.name !== 'upload' || flow === 'upload' || !current;
  $('home-resume').querySelector('span').textContent = items.some(item => active(item.job)) ? '返回处理进度' : '继续创作';
  document.querySelectorAll('[data-home-example]').forEach(button => {
    button.setAttribute('aria-pressed', current?.sample === samples[button.dataset.homeExample]);
    button.disabled = submitting;
  });
  document.querySelectorAll('[data-mode]').forEach(button => button.setAttribute('aria-pressed', mode === button.dataset.mode));
  $('clear-target').hidden = !$('target').value;
  sceneSelect.sync();
  $('background').hidden = mode !== 'replace';
  $('scene-options').hidden = $('scene').value === 'custom';
  $('scene-name').textContent = $('scene').selectedOptions[0]?.textContent || '';
  document.querySelectorAll('[data-scene]').forEach(button => button.setAttribute('aria-pressed', button.dataset.scene === $('scene').value));
  $('custom').hidden = mode !== 'replace' || $('scene').value !== 'custom';
  $('notice').textContent = serviceError || warning || current?.error || job?.error || '';
  $('notice').hidden = !$('notice').textContent;
  $('run').disabled = submitting || service !== 'ready' || !tasks.length;
  $('run').querySelector('span').textContent = submitting ? '正在提交' : service === 'loading' ? '正在连接本机' :
    flow === 'process' && tasks.length ? `重试失败任务${tasks.length > 1 ? `（${tasks.length} 张）` : ''}` :
    !tasks.length && active(job) ? statuses[job.status] : tasks.length > 1 ? `批量处理 ${tasks.length} 张` :
    tasks[0]?.job ? (tasks[0].job.status === 'failed' ? '重试失败任务' : '重新处理') : '开始处理';
  renderFlow();
}

function stepsFor(kind) {
  const steps = [
    ['original', '原始图像', '输入图像', 'image'], ['detect', '目标检测', 'Grounding DINO', 'detect'],
    ['mask', '分割掩膜', 'SAM', 'layers'], ['cutout', '目标提取', '透明 PNG', 'cutout'],
  ];
  if (kind !== 'extract') steps.push(['restore', kind === 'replace' ? '背景替换' : '背景复原', 'Stable Diffusion', 'restore']);
  return steps;
}

function renderPipeline(job, steps, files) {
  $('steps').innerHTML = steps.map(([key, title, model, symbol], index) => {
    const image = files[key];
    const live = job?.status === 'processing' && job.stage === key;
    const modelName = key === 'restore' && job?.method === 'opencv-ns+sd-inpaint' ? 'OpenCV + SD Inpaint' : model;
    return `<button data-stage="${key}" aria-pressed="${key === stage}" ${image ? '' : 'disabled'}>
      <span class="preview ${key}">${image ? `<img src="${escapeHTML(image)}" alt="" />` : icon(live ? 'processing' : symbol)}</span>
      <span><strong><b>0${index + 1}</b> ${title}</strong><small>${modelName}</small></span></button>`;
  }).join('');
  const metrics = [];
  if (job?.detections?.length) {
    metrics.push(['检测目标', `${job.detections.length} 个`], ['最高置信度', `${(Math.max(...job.detections.map(det => det.score)) * 100).toFixed(1)}%`]);
  }
  if (job?.coverage != null) metrics.push(['掩膜占比', `${(job.coverage * 100).toFixed(1)}%`]);
  if (job?.peakMB) metrics.push(['峰值显存', `${(job.peakMB / 1024).toFixed(2)} GB`]);
  if (job?.status === 'ready') metrics.push(['耗时', `${job.elapsed.toFixed(2)} s`]);
  $('metrics').innerHTML = metrics.map(([key, value]) => `<span>${key} <b>${value}</b></span>`).join('');
}

function sizeImage() {
  const image = $('output');
  if (!image.naturalWidth || $('frame').hidden || $('studio-page').hidden) return;
  const ratio = image.naturalWidth / image.naturalHeight;
  const width = Math.max(0, Math.min($('board').clientWidth - 56, ($('board').clientHeight - 32) * ratio));
  $('frame').style.width = `${width}px`;
  $('frame').style.height = `${width / ratio}px`;
  split();
}

function split() {
  const value = $('split').value;
  $('workspace').style.setProperty('--split', `${value}%`);
  const width = $('frame').clientWidth;
  $('frame').querySelector('.left').hidden = width * value / 100 < 78;
  $('after-label').hidden = width * (100 - value) / 100 < 100;
  $('percent').value = `${value}%`;
}

function render() {
  renderControls();
  const job = current?.job;
  const files = job?.files || { original: current?.src };
  const steps = stepsFor(job?.mode || mode);
  const [, title, model] = steps.find(([key]) => key === stage);
  const canCompare = Boolean(files.original && files[latest(job)] && latest(job) !== 'original');
  const paired = comparing && canCompare && stage !== 'original' && (route.name === 'result' || flow === 'result');
  $('title').textContent = paired ? '前后对比' : title;
  $('state').dataset.status = job?.status || '';
  const stepCount = job?.steps ? ` ${job.step}/${job.steps}` : '';
  $('state').textContent = job?.status === 'processing' ? `${stages[job.stage]}中${stepCount}` :
    statuses[job?.status] || (current ? '待处理' : '');
  $('single').setAttribute('aria-pressed', !paired);
  $('compare').setAttribute('aria-pressed', paired);
  $('compare').disabled = !canCompare;
  $('bundle').toggleAttribute('aria-disabled', job?.status !== 'ready');
  if (job?.status === 'ready') $('bundle').href = `/api/jobs/${job.id}/results.zip`;
  else $('bundle').removeAttribute('href');
  if (files[stage]) {
    $('download').href = files[stage];
    $('download').download = !job && stage === 'original' ? current.name : `${current.name.replace(/\.[^.]+$/, '')}-${stage}.png`;
    $('download').title = stage === 'original' ? '下载原图' : `下载${title} PNG`;
  } else $('download').removeAttribute('href');
  $('frame').hidden = !files[stage];
  $('empty').hidden = Boolean(files[stage]);
  $('frame').classList.toggle('paired', paired);
  $('frame').classList.toggle('transparent', stage === 'cutout');
  if (files[stage] && $('output').getAttribute('src') !== files[stage]) $('output').src = files[stage];
  revealRoot.render(paired ? reactElement(ImageRevealSlider, { src: files.original, range: $('split'), onChange: split }) : null);
  $('after-label').textContent = title;
  $('result-name').textContent = title;
  $('split-row').hidden = !paired;
  $('details').hidden = paired;
  $('details').textContent = current ? [current.name, job ? `${job.width} × ${job.height}` : '',
    job?.prompt && stage === 'detect' ? `${job.target ? '目标' : 'BLIP'} · ${job.prompt}` : model].filter(Boolean).join('   /   ') : '';
  split();
  renderPipeline(job, steps, files);
  $('board').setAttribute('aria-busy', active(job) || submitting);
  sizeImage();
}

function recordDate(job) {
  return new Date(job.created).toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

function showRecords() {
  const term = $('record-search').value.trim().toLocaleLowerCase();
  const filter = $('record-filter').value;
  const matches = history.filter(job => (filter === 'all' || job.mode === filter) &&
    `${job.name} ${job.target} ${job.prompt || ''}`.toLocaleLowerCase().includes(term));
  $('record-count').textContent = `${matches.length} 条记录`;
  $('record-list').innerHTML = matches.map(job => `<a class="record-row" href="#/result/${job.id}" data-record="${job.id}">
    <span class="record-picture"><img src="${job.files[latest(job)]}" alt="" loading="lazy" /><span><strong>${escapeHTML(job.name)}</strong><small>${escapeHTML(job.target || '自动识别')} · ${job.width} × ${job.height}</small></span></span>
    <span class="record-kind">${modes[job.mode]}</span><time datetime="${new Date(job.created).toISOString()}">${recordDate(job)}</time>
    <span class="record-status" data-status="${job.status}">${icon(job.status)}${statuses[job.status]}</span>${icon('arrow-up-right')}
  </a>`).join('') || `<div class="empty-records">${!initialized ? '正在读取本机记录…' : history.length ? '没有找到符合条件的记录。' : '还没有处理记录。<a href="#/studio">开始第一个任务</a>'}</div>`;
  $('records-notice').textContent = serviceError;
  $('records-notice').hidden = !serviceError;
}

function renderLibrary() {
  const signature = JSON.stringify([history, serviceError, initialized]);
  if (signature === librarySignature) return;
  librarySignature = signature;
  showRecords();
}

function applyRoute(focus = true) {
  document.dispatchEvent(new Event('close-selects'));
  const url = new URL((location.hash.slice(1) || '/'), location.origin);
  const path = url.pathname;
  const result = path.match(/^\/result\/([a-f0-9]{32})$/);
  const next = { name: path === '/' ? 'home' : path === '/upload' ? 'upload' : path === '/studio' ? 'studio' : path === '/history' ? 'history' : result ? 'result' : 'missing', id: result?.[1] };
  if (route.name === 'result' && next.name !== 'result' && studioSnapshot) {
    ({ items, current, stage, comparing, follow, warning, flow, sampleItem } = studioSnapshot);
    setSettings(studioSnapshot.settings);
    $('split').value = studioSnapshot.split;
    studioSnapshot = undefined;
    if (initialized && !current) restoreWorkspace();
    else render();
  }
  if (next.name === 'result' && route.name !== 'result') {
    studioSnapshot = { items, current, stage, comparing, follow, warning, flow, sampleItem, split: $('split').value,
      settings: { mode, target: $('target').value, scene: $('scene').value, description: $('description').value } };
    items = [];
    current = undefined;
    sampleItem = undefined;
  }
  route = next;
  if (document.body.classList.contains('expanded')) $('expand').click();
  document.body.dataset.page = route.name;
  $('home-page').hidden = route.name !== 'home';
  document.querySelector('.workspace-heading').hidden = route.name === 'home';
  $('studio-page').hidden = !['studio', 'upload', 'result'].includes(route.name);
  $('records').hidden = route.name !== 'history';
  $('route-error').hidden = route.name !== 'missing';
  $('back-records').hidden = route.name !== 'result';
  $('workspace-caption').hidden = route.name === 'result';
  const headings = { home: ['目标提取 · 背景复原 · 场景更换', 'VisionCraft', ''], upload: ['VisionCraft Studio', '选择图片', ''], studio: ['VisionCraft Studio', '选择图片', ''],
    history: ['VisionCraft Library', '处理记录', ' / 保存在本机'], result: ['VisionCraft Result', '处理结果', ' / 阶段回放'], missing: ['VisionCraft', '页面不存在', ''] };
  const [kicker, title, suffix] = headings[route.name];
  $('page-kicker').textContent = kicker;
  $('page-title').firstChild.textContent = title;
  $('page-suffix').textContent = suffix;
  document.title = route.name === 'home' ? 'VisionCraft · 目标提取与背景复原' : `${title} · VisionCraft`;
  document.querySelectorAll('[data-nav]').forEach(link => {
    const selected = link.dataset.nav === (route.name === 'result' ? 'history' : route.name === 'upload' ? 'studio' : route.name);
    if (selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (route.name === 'studio' && modes[url.searchParams.get('mode')]) {
    const selected = url.searchParams.get('mode');
    if (!submitting && !items.some(item => item.file || active(item.job))) {
      sampleItem = undefined;
      useSample(samples.find(sample => sample.mode === selected));
    }
    mode = selected;
    flow = 'upload';
    window.history.replaceState(null, '', '#/studio');
    render();
  }
  if (route.name === 'history') showRecords();
  if (route.name === 'result') showResult();
  if (route.name === 'missing') $('route-message').textContent = '这个地址没有对应的页面。';
  render();
  if (focus) {
    window.scrollTo(0, 0);
    $(route.name === 'home' ? 'hero-title' : 'page-title').focus({ preventScroll: true });
  }
  requestAnimationFrame(sizeImage);
}

function showResult() {
  const job = history.find(item => item.id === route.id);
  $('studio-page').hidden = !job;
  $('route-error').hidden = Boolean(job);
  if (!job) {
    $('route-message').textContent = !initialized && service !== 'offline' ? '正在读取这条记录…' : service === 'offline' ? '本地服务未连接，暂时无法读取这条记录。' : '这条记录不存在，或已从这台电脑移除。';
    return;
  }
  $('page-kicker').textContent = `${job.name} · ${modes[job.mode]}`;
  if (current?.job?.id !== job.id) {
    const item = fromHistory(job);
    items = [item];
    selectItem(item);
  }
}

function restoreWorkspace() {
  const running = history.filter(active).reverse();
  if (running.length) {
    flow = 'process';
    return replaceItems(running.map(fromHistory));
  }
}

let pollTimer;
function schedulePoll(delay) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, delay);
}

async function poll() {
  let changed = false;
  try {
    const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const data = await response.json();
    if (data.service !== 'visioncraft-local') throw new Error('未连接本地演示服务');
    service = data.status;
    serviceError = data.error || '';
    history = data.jobs;
    if (!initialized) {
      initialized = true;
      if (route.name !== 'result' && !current) restoreWorkspace();
    }
    for (const item of items) {
      if (!active(item.job)) continue;
      const updated = history.find(job => job.id === item.job.id);
      if (!updated) continue;
      item.job = updated;
      if (current === item && follow && (route.name === 'result' || ['process', 'result'].includes(flow))) {
        stage = latest(updated);
        comparing = updated.status === 'ready' && stage !== 'original';
      }
      changed = true;
    }
    $('device').textContent = data.device ? `本地 GPU · ${data.device.replace('NVIDIA GeForce ', '').replace(' Laptop GPU', '')}` :
      service === 'loading' ? '正在初始化 GPU' : 'GPU 不可用';
  } catch {
    service = 'offline';
    serviceError = '本地服务已断开，正在重新连接。';
    $('device').textContent = '本地服务离线';
  }
  if (changed) render();
  else if ($('device').dataset.status !== service) renderControls();
  $('device').dataset.status = service;
  renderLibrary();
  if (route.name === 'result') showResult();
  schedulePoll(history.some(active) || service === 'loading' ? 450 : 3000);
}

$('empty').onclick = () => $('file').click();
$('home-sample-grid').onclick = event => {
  const button = event.target.closest('[data-home-example]');
  if (!button || !useSample(samples[button.dataset.homeExample])) return;
  goFlow('configure');
};
document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
});
document.addEventListener('drop', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if ($('demo-upload').contains(event.target) || !event.dataTransfer.files.length) return;
  acceptUpload(event.dataTransfer.files);
});
function selectUpload(item) {
  sampleItem = undefined;
  selectItem(item);
}
function removeUpload(removed) {
  items = items.filter(item => item !== removed);
  URL.revokeObjectURL(removed.src);
  if (current === removed) {
    if (!items.length) flow = 'upload';
    selectItem(items[0]);
  }
  else render();
}
$('modes').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  mode = button.dataset.mode;
  warning = '';
  render();
};
$('target').oninput = () => { $('clear-target').hidden = !$('target').value; };
$('description').oninput = () => {
  $('description-error').hidden = true;
  $('description').removeAttribute('aria-invalid');
  warning = '';
  renderControls();
};
$('clear-target').onclick = () => {
  $('target').value = '';
  $('clear-target').hidden = true;
  $('target').focus();
  renderControls();
};
$('scene').onchange = renderControls;
$('scene-options').onclick = event => {
  const button = event.target.closest('[data-scene]');
  if (!button) return;
  $('scene').value = button.dataset.scene;
  renderControls();
};
$('run').onclick = run;
$('flow-nav').onclick = event => {
  const button = event.target.closest('[data-flow]');
  if (button && !button.disabled) goFlow(button.dataset.flow);
};
$('flow-back').onclick = () => goFlow(flow === 'configure' ? 'upload' : 'configure');
$('flow-next').onclick = () => {
  if ($('studio-page').dataset.flow === 'upload') return goFlow('configure');
  if (flow === 'process') return goFlow('result');
  replaceItems(items.filter(item => !item.job || active(item.job)));
  if (!items.length) $('target').value = '';
  goFlow('upload');
};
for (const id of ['processing-list', 'result-list']) $(id).onclick = event => {
  const button = event.target.closest('[data-task]');
  if (!button) return;
  selectItem(items[button.dataset.task]);
  if (flow === 'result' && current.job?.status !== 'ready') goFlow('process');
};
$('follow-progress').onclick = () => {
  follow = true;
  stage = latest(current?.job);
  render();
};
for (const id of ['download', 'bundle']) $(id).addEventListener('click', () => {
  if ($(id).hasAttribute('href')) feedback(id === 'bundle' ? '正在下载全部阶段图与处理记录' : '正在下载当前图像');
});
$('steps').onclick = event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  stage = button.dataset.stage;
  comparing = false;
  follow = false;
  render();
};
$('single').onclick = () => { comparing = false; follow = false; render(); };
$('compare').onclick = () => {
  if (stage === 'original') stage = latest(current.job);
  comparing = true;
  follow = false;
  render();
};
$('output').onload = sizeImage;
new ResizeObserver(sizeImage).observe($('board'));
$('expand').onclick = () => {
  const expanded = document.body.classList.toggle('expanded');
  $('expand').innerHTML = icon(expanded ? 'minimize' : 'maximize');
  $('expand').title = expanded ? '退出全屏' : '全屏预览';
  $('expand').setAttribute('aria-label', $('expand').title);
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('expanded')) $('expand').click();
});
$('record-search').oninput = showRecords;
$('record-filter').onchange = showRecords;
window.addEventListener('hashchange', () => applyRoute());
applyRoute(false);
poll();
