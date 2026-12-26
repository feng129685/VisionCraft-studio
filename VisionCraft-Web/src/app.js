import {
  createBatchJob,
  createJob,
  getConfig,
  getJob,
  getMe,
  getWorkerStatus,
  listJobs,
  loginAccount,
  logoutAccount,
  registerAccount,
  setAuthToken,
  uploadImage
} from "./api.js";
import {
  appendBatchUploads,
  createInitialState,
  failJob,
  finishBatchJob,
  finishJob,
  removeBatchUpload,
  selectStyle,
  setTargetPrompt,
  setUpload,
  setWorker,
  signIn,
  signOut,
  startJob
} from "./app-state.js";
import {
  backgroundStyles,
  batchUploadLimit,
  betaGuide,
  caseStudies,
  createSampleUpload,
  findWorkflow
} from "./product-data.js";
import {
  describeJobStatus,
  describeWorkerStatus,
  featuredCase,
  jobTimeline,
  normalizeBatchPayload,
  normalizeJobPayload,
  readStoredJobId,
  readStoredSession,
  shouldPollJob,
  writeStoredJobId,
  writeStoredSession
} from "./processing-logic.js";
import {
  AUTH_MIN_PASSWORD_LENGTH,
  isAuthPasswordValid,
  isValidAuthEmail
} from "./auth-flow.js";
import { authIcon, renderAuthConfetti, renderAuthPage } from "./auth-page.js";
const featured = featuredCase(caseStudies);

let state = createInitialState();
const app = document.querySelector("#app");
let workerPoll = null;
let jobPoll = null;
let authMode = "login";
let authStep = "email";
let authDraft = { email: "", password: "", confirmPassword: "" };
let authPasswordVisible = false;
let authConfirmPasswordVisible = false;
let authModal = { status: "closed", message: "" };
let authFocusTarget = "";

boot();

async function boot() {
  await restoreSession();
  render();
  refreshWorkerStatus();
  getConfig().catch(() => {});
  if (!workerPoll) {
    workerPoll = window.setInterval(refreshWorkerStatus, 10_000);
  }
}

function isSignedIn() {
  return Boolean(state.session?.token && state.session?.type === "email" && state.session?.email);
}

function sessionLabel() {
  return state.session?.email || "";
}

function render() {
  if (state.view === "worker") return renderWorker();
  if (state.view === "auth" || (state.view === "workbench" && !isSignedIn())) return renderAuth();
  if (state.view === "cases") return renderHome();
  return renderWorkbench();
}

function renderShell(content, options = {}) {
  const active = options.active || "案例";
  const worker = describeWorkerStatus(state.worker);
  const bare = options.bare === true;
  app.innerHTML = `
    <main class="app-shell ${options.shellClass || ""}">
      <a class="skip-link" href="#main-content">跳到主要内容</a>
      ${bare ? "" : `<nav class="site-nav" aria-label="主导航">
        <button class="brand-lockup" data-action="home" type="button" aria-label="返回首页">
          <span class="brand-mark">V</span>
          <span class="brand-text"><strong>VisionCraft</strong><small>指出目标，复原背景</small></span>
        </button>
        <div class="nav-links" aria-label="页面位置">
          ${betaGuide.navItems.map((item) => `<button class="nav-item ${item === active ? "is-active" : ""}" data-nav="${item}" type="button">${item}</button>`).join("")}
        </div>
        <div class="nav-side">
          <span class="service-pill ${worker.online ? "is-online" : "is-offline"}"><span></span>${worker.label}</span>
          ${isSignedIn() ? `<span class="user-chip">${escapeHtml(sessionLabel())}</span><button class="text-button" data-action="logout" type="button">退出</button>` : ""}
        </div>
      </nav>`}
      <div id="main-content">
        ${content}
      </div>
    </main>
  `;
  app.querySelector('[data-action="home"]')?.addEventListener("click", () => {
    state = { ...state, view: "cases" };
    render();
  });
  app.querySelectorAll("[data-nav]").forEach((button) => {
    button.addEventListener("click", () => handleNav(button.dataset.nav));
  });
  app.querySelector('[data-action="logout"]')?.addEventListener("click", handleLogout);
}

function renderAuth() {
  renderShell(renderAuthPage({
    mode: authMode,
    step: authStep,
    draft: authDraft,
    error: state.error,
    modal: authModal,
    passwordVisible: authPasswordVisible,
    confirmPasswordVisible: authConfirmPasswordVisible,
    escapeHtml
  }), { bare: true, active: "开始处理", shellClass: "auth-shell auth-bare-shell authv2-shell" });

  bindAuthEvents();
  if (authFocusTarget) {
    const target = app.querySelector(`#${authFocusTarget}`);
    target?.focus();
    authFocusTarget = "";
  }
  if (authModal.status === "success") {
    renderAuthConfetti(app.querySelector("[data-auth-confetti]"));
  }
}

function bindAuthEvents() {
  const form = app.querySelector("[data-auth-form]");
  form?.addEventListener("submit", handleAuthSubmit);
  form?.addEventListener("input", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.name === "email") authDraft.email = input.value;
    if (input.name === "password") authDraft.password = input.value;
    if (input.name === "confirmPassword") authDraft.confirmPassword = input.value;
    const ready = input.name === "email"
      ? isValidAuthEmail(input.value)
      : isAuthPasswordValid(input.value);
    form.querySelector(".authv2-step-button")?.classList.toggle("is-ready", ready);
  });
  app.querySelector("[data-auth-switch]")?.addEventListener("click", () => {
    authMode = authMode === "register" ? "login" : "register";
    authStep = "email";
    authDraft = { email: authDraft.email, password: "", confirmPassword: "" };
    authModal = { status: "closed", message: "" };
    state = { ...state, error: "" };
    authFocusTarget = "auth-email";
    render();
  });
  app.querySelector("[data-auth-home]")?.addEventListener("click", () => {
    resetAuthFlow();
    state = { ...state, view: "cases" };
    render();
  });
  app.querySelector("[data-auth-edit-email]")?.addEventListener("click", () => {
    authStep = "email";
    authDraft = { ...authDraft, password: "", confirmPassword: "" };
    authModal = { status: "closed", message: "" };
    state = { ...state, error: "" };
    authFocusTarget = "auth-email";
    render();
  });
  app.querySelectorAll("[data-auth-back]").forEach((button) => {
    button.addEventListener("click", () => {
      authStep = authStep === "confirmPassword" ? "password" : "email";
      authModal = { status: "closed", message: "" };
      state = { ...state, error: "" };
      authFocusTarget = authStep === "password" ? "auth-password" : "auth-email";
      render();
    });
  });
  bindPasswordToggle("[data-auth-password-toggle]", "[data-auth-password]", "password");
  bindPasswordToggle("[data-auth-confirm-password-toggle]", "[data-auth-confirm-password]", "confirm");
  app.querySelector("[data-auth-modal-close]")?.addEventListener("click", () => {
    authModal = { status: "closed", message: "" };
    authFocusTarget = authStep === "password" ? "auth-password" : "auth-email";
    render();
  });
}

function bindPasswordToggle(toggleSelector, inputSelector, target) {
  const toggle = app.querySelector(toggleSelector);
  const input = app.querySelector(inputSelector);
  if (!toggle || !input) return;
  toggle.addEventListener("click", () => {
    const visible = target === "password" ? !authPasswordVisible : !authConfirmPasswordVisible;
    if (target === "password") authPasswordVisible = visible;
    else authConfirmPasswordVisible = visible;
    input.type = visible ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.setAttribute("aria-label", `${visible ? "隐藏" : "显示"}${target === "password" ? "密码" : "确认密码"}`);
    toggle.innerHTML = authIcon(visible ? "eyeOff" : "eye");
  });
}

function resetAuthFlow() {
  authMode = "login";
  authStep = "email";
  authDraft = { email: "", password: "", confirmPassword: "" };
  authPasswordVisible = false;
  authConfirmPasswordVisible = false;
  authModal = { status: "closed", message: "" };
  state = { ...state, error: "" };
}

function renderHome() {
  const worker = describeWorkerStatus(state.worker);
  const heroVideo = "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260405_170732_8a9ccda6-5cff-4628-b164-059c500a2b41.mp4";
  renderShell(`
    <section class="prisma-hero" aria-labelledby="hero-title">
      <div class="prisma-stage">
        <video class="prisma-media" autoplay loop muted playsinline preload="metadata" aria-hidden="true">
          <source src="${heroVideo}" type="video/mp4">
        </video>
        <div class="prisma-scrim" aria-hidden="true"></div>
        <nav class="prisma-nav" aria-label="首页导航">
          <button class="prisma-nav-link" data-nav="案例" type="button">案例</button>
          <button class="prisma-nav-link" data-nav="开始处理" type="button">开始处理</button>
          <button class="prisma-nav-link" data-nav="节点" type="button">节点状态</button>
        </nav>
        <div class="prisma-bottom">
          <h1 class="prisma-wordmark" id="hero-title"><span>VisionCraft</span><sup aria-hidden="true">*</sup></h1>
          <div class="prisma-aside">
            <p>指出要留下的目标，再在家用显卡上把周围背景复原。处理留在本机，不会上传到云端推理。</p>
            <p class="prisma-status ${worker.tone}">${escapeHtml(worker.label)}。${escapeHtml(worker.detail)}</p>
            <button class="prisma-cta" data-action="start" type="button">
              <span>开始本机处理</span>
              <span class="prisma-cta-mark" aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  `, { bare: true, shellClass: "home-shell" });

  app.querySelector('[data-action="start"]')?.addEventListener("click", startWorkbench);
}

function renderWorker() {
  const worker = describeWorkerStatus(state.worker);
  renderShell(`
    <header class="page-heading">
      <div>
        <p class="eyebrow">节点</p>
        <h1>${escapeHtml(worker.label)}</h1>
        <p>${escapeHtml(worker.detail)}</p>
      </div>
    </header>
    <section class="worker-board" aria-label="处理节点">
      <article><span>状态</span><strong>${worker.online ? "在线" : "离线"}</strong></article>
      <article><span>桥接</span><strong>${state.worker?.bridgeReady ? "已连接" : "未连接"}</strong></article>
      <article><span>排队</span><strong>${Number(state.worker?.queuedCount || 0)}</strong></article>
      <article><span>处理中</span><strong>${Number(state.worker?.processingCount || 0)}</strong></article>
    </section>
    <p class="worker-explain">网站只负责任务和结果页。真正的目标提取与背景复原在家用电脑上运行。没有心跳时，新任务会保存下来，等 worker 启动后再处理。</p>
  `, { active: "节点", shellClass: "worker-shell" });
}

function renderCompareReveal({
  title,
  beforeUrl,
  afterUrl,
  beforeLabel = "原图",
  afterLabel = "处理后",
  extraClass = "",
  start = 52
}) {
  const beforeName = `${title} ${beforeLabel}`;
  const afterName = `${title} ${afterLabel}`;
  return `
    <div class="compare-shell ${extraClass}" style="--split: ${start}%">
      <div class="compare-toolbar" role="toolbar" aria-label="${escapeHtml(title)} 对比工具">
        <strong>左右拖动看前后</strong>
        <span class="compare-toolbar-ends"><span>左：${escapeHtml(beforeLabel)}</span><span>右：${escapeHtml(afterLabel)}</span></span>
      </div>
      <div class="compare ${extraClass.includes("case") || extraClass.includes("home") ? "case-compare" : ""}" style="--split: ${start}%">
        <img class="after-image" src="${afterUrl}" alt="${escapeHtml(afterName)}">
        <div class="before-strip">
          <img src="${beforeUrl}" alt="${escapeHtml(beforeName)}">
        </div>
        <input class="compare-range compare-overlay-range" type="range" min="0" max="100" value="${start}" aria-label="${escapeHtml(title)} 图片内前后对比" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${start}" aria-valuetext="${start}% 原图，其余为处理后">
        <div class="compare-handle" aria-hidden="true"><span class="compare-grip">左右</span></div>
        <span class="compare-label before-label">${escapeHtml(beforeLabel)}</span>
        <span class="compare-label after-label">${escapeHtml(afterLabel)}</span>
      </div>
      <div class="compare-slider" aria-label="${escapeHtml(title)} 前后对比滑条">
        <span>原图</span>
        <input class="compare-range compare-bottom-range" type="range" min="0" max="100" value="${start}" aria-label="${escapeHtml(title)} 前后对比位置" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${start}" aria-valuetext="${start}% 原图，其余为处理后">
        <output class="compare-value" aria-live="polite">${start}%</output>
        <span>处理后</span>
      </div>
    </div>
  `;
}

function renderCaseCompare(item, extraClass = "") {
  if (!item) return "";
  return renderCompareReveal({
    title: item.title,
    beforeUrl: item.beforeImage,
    afterUrl: item.afterImage,
    beforeLabel: item.beforeLabel || "原图",
    afterLabel: item.afterLabel || "处理后",
    extraClass,
    start: 52
  });
}

const shellWorkflows = [
  {
    id: "product-background",
    label: "单张复原",
    detail: "上传一张图，指出要留下的目标。",
    availability: "ready",
    reason: "当前可提交"
  },
  {
    id: "batch-listing",
    label: "批量排队",
    detail: "多张照片共用一条串行队列。",
    availability: "ready",
    reason: "一次最多 20 张，按顺序串行处理"
  },
  {
    id: "secondhand-cleanup",
    label: "杂物清理",
    detail: "同一条单张复原路径，强调清掉周围杂物。",
    availability: "ready",
    reason: "走当前单张任务"
  },
  {
    id: "clothing-tryon",
    label: "试衣预览",
    detail: "需要人物照和服装图。",
    availability: "disabled",
    reason: "试衣模型尚未接入，不能提交"
  }
];

function shellWorkflowItems() {
  const known = shellWorkflows.some((item) => item.id === state.selectedWorkflowId);
  const activeId = known ? state.selectedWorkflowId : "product-background";
  return shellWorkflows.map((item) => ({ ...item, active: item.id === activeId }));
}

function isBatchWorkflow(workflowId = state.selectedWorkflowId) {
  return workflowId === "batch-listing";
}

function renderWorkbench() {
  const activeShell = shellWorkflowItems().find((item) => item.active) || shellWorkflows[0];
  const batchMode = isBatchWorkflow(activeShell.id);
  const workflow = findWorkflow(activeShell.id);
  const selectedStyle = findBackgroundStyle(state.selectedStyleId);
  const isGenerating = shouldPollJob(state.job);
  const uploadedCount = batchMode ? state.batchUploads.length : (state.upload ? 1 : 0);
  renderShell(`
    <header class="page-heading workbench-heading">
      <div>
        <p class="eyebrow">统一工作台</p>
        <h1>${batchMode ? "一组图排进同一条队列" : "留下要保留的目标"}</h1>
        <p>${batchMode ? "先选一张，之后可以继续追加。提交后按列表顺序逐张处理。" : "上传一张图，写下要留下的东西，提交后即可排队或处理。"}</p>
      </div>
    </header>
    <section class="workspace-grid is-unified" aria-label="统一工作台">
      ${renderWorkflowRail(activeShell)}
      <section class="workspace-center" aria-label="图片处理工作区">
        <form class="control-panel">
          <div class="panel-title"><strong>${batchMode ? "这一组图" : "这一张图"}</strong><span>${escapeHtml(activeShell.label)} · ${batchMode ? "按顺序串行" : "只处理当前任务"}</span></div>
          <label class="field-label" for="target-prompt">要留下的目标</label>
          <input id="target-prompt" name="target-prompt" data-target-prompt value="${escapeHtml(state.targetPrompt || "前景主体")}" placeholder="例如：杯子、路人、旧照片中的人" ${isGenerating ? "disabled" : ""}>
          <label class="dropzone ${uploadedCount ? "has-file" : ""} ${state.uploadStatus === "reading" ? "is-reading" : ""} ${state.error ? "is-error" : ""}" data-dropzone>
            <input class="file-input" type="file" name="product-image" accept="image/*" ${batchMode ? "multiple" : ""} data-upload ${isGenerating || state.uploadStatus === "reading" ? "disabled" : ""} aria-describedby="upload-summary">
            <span>${renderUploadLabel(workflow, batchMode)}</span>
            <small id="upload-summary">${escapeHtml(renderUploadHint(batchMode, isGenerating))}</small>
          </label>
          ${batchMode ? renderBatchUploadList(isGenerating) : ""}
          <div class="control-group">
            <div class="section-label"><strong>背景意向</strong><span>${selectedStyle.label}</span></div>
            <div class="style-grid" aria-label="背景风格">
              ${backgroundStyles.map((style) => `
                <button
                  class="style-option ${style.id === state.selectedStyleId ? "is-active" : ""}"
                  type="button"
                  data-style="${style.id}"
                  ${isGenerating ? "disabled" : ""}
                  aria-pressed="${style.id === state.selectedStyleId}"
                >
                  <span>${style.label}</span>
                  <small>${style.description}</small>
                </button>
              `).join("")}
            </div>
          </div>
          <button class="primary-action" type="submit" ${canGenerate() && !isGenerating ? "" : "disabled"}>${submitLabel(isGenerating)}</button>
          ${batchMode ? "" : `<button class="secondary-action" type="button" data-action="sample" ${isGenerating ? "disabled" : ""}>使用案例原图</button>`}
          ${state.error ? `<p class="error" role="alert">${escapeHtml(state.error)}</p>` : ""}
        </form>
        <section class="result-panel" aria-label="结果预览">
          ${renderResultPanel()}
        </section>
      </section>
      ${renderStatusRail()}
    </section>
  `, { active: "开始处理", shellClass: "workbench-shell" });

  app.querySelectorAll("[data-shell-workflow]").forEach((button) => {
    button.addEventListener("click", () => selectShellWorkflow(button.dataset.shellWorkflow));
  });
  const uploadInput = app.querySelector("[data-upload]");
  const dropzone = app.querySelector("[data-dropzone]");
  uploadInput?.addEventListener("change", (event) => {
    if (isBatchWorkflow()) handleBatchUpload(event);
    else handleUpload(event);
  });
  if (dropzone && uploadInput && !uploadInput.disabled) {
    ["dragenter", "dragover"].forEach((name) => {
      dropzone.addEventListener(name, (event) => {
        event.preventDefault();
        dropzone.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((name) => {
      dropzone.addEventListener(name, (event) => {
        event.preventDefault();
        if (name === "dragleave" && dropzone.contains(event.relatedTarget)) return;
        dropzone.classList.remove("is-dragover");
      });
    });
    dropzone.addEventListener("drop", (event) => {
      const files = event.dataTransfer?.files;
      if (!files?.length) return;
      const transfer = new DataTransfer();
      Array.from(files).forEach((file) => transfer.items.add(file));
      uploadInput.files = transfer.files;
      uploadInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  app.querySelectorAll("[data-remove-upload]").forEach((button) => {
    button.addEventListener("click", () => {
      if (shouldPollJob(state.job)) return;
      state = removeBatchUpload(state, Number(button.dataset.removeUpload));
      render();
    });
  });
  app.querySelector("[data-target-prompt]")?.addEventListener("input", (event) => {
    state = setTargetPrompt(state, event.target.value);
  });
  app.querySelectorAll("[data-style]").forEach((button) => {
    button.addEventListener("click", () => {
      state = selectStyle(state, button.dataset.style);
      render();
    });
  });
  app.querySelector('[data-action="sample"]')?.addEventListener("click", () => {
    useFeaturedSample();
  });
  app.querySelector(".control-panel")?.addEventListener("submit", handleGenerate);
  bindCompareSlider();
}

function renderWorkflowRail(activeShell) {
  return `
    <aside class="workflow-rail" aria-label="工作流">
      <div class="panel-title"><strong>工作流</strong><span>本机一条链路</span></div>
      <div class="workflow-list" role="list">
        ${shellWorkflowItems().map((item) => {
          const blocked = item.availability !== "ready";
          return `
            <button
              class="workflow-item is-${item.availability} ${item.active ? "is-active" : ""}"
              type="button"
              data-shell-workflow="${item.id}"
              aria-pressed="${item.active ? "true" : "false"}"
              aria-disabled="${blocked ? "true" : "false"}"
              ${blocked ? "disabled" : ""}
            >
              <span class="workflow-item-top">
                <strong>${item.label}</strong>
                <em class="workflow-mark">${workflowMark(item)}</em>
              </span>
              <small>${item.detail}</small>
              <small class="workflow-reason">${item.reason}</small>
            </button>
          `;
        }).join("")}
      </div>
      <p class="rail-note">当前打开的是${escapeHtml(activeShell.label)}。试衣预览只展示状态，不会代为提交。</p>
    </aside>
  `;
}

function workflowMark(item) {
  if (item.availability === "disabled") return "停用";
  if (item.availability === "pending") return "待接入";
  if (item.active) return "当前";
  return "可切换";
}

function selectShellWorkflow(workflowId) {
  const item = shellWorkflows.find((entry) => entry.id === workflowId);
  if (!item || item.availability !== "ready" || shouldPollJob(state.job)) return;
  if (item.id === state.selectedWorkflowId) return;
  const leavingBatch = isBatchWorkflow() && item.id !== "batch-listing";
  state = {
    ...state,
    selectedWorkflowId: item.id,
    view: "workbench",
    ...(leavingBatch && !shouldPollJob(state.job) ? { batchUploads: [], batchResult: null, upload: null, result: null } : {})
  };
  render();
}

function renderStatusRail() {
  const worker = describeWorkerStatus(state.worker);
  const queuedCount = Number(state.worker?.queuedCount || 0);
  const processingCount = Number(state.worker?.processingCount || 0);
  const bridgeReady = Boolean(state.worker?.bridgeReady);
  const hasJob = Boolean(state.job);
  const status = hasJob ? describeJobStatus(state.job, state.worker) : null;
  const timeline = hasJob ? jobTimeline(state.job, state.worker) : null;
  return `
    <aside class="status-rail" aria-label="节点与任务">
      <div class="panel-title"><strong>节点与任务</strong><span>同一台机器</span></div>
      <p class="status-worker ${worker.tone}">
        <span class="status-glyph" aria-hidden="true">${worker.online ? "●" : "○"}</span>
        <strong>${escapeHtml(worker.label)}</strong>
        <small>${escapeHtml(worker.detail)}</small>
      </p>
      <dl class="status-counts">
        <div>
          <dt>排队</dt>
          <dd>${queuedCount}</dd>
        </div>
        <div>
          <dt>处理中</dt>
          <dd>${processingCount}</dd>
        </div>
        <div>
          <dt>桥接</dt>
          <dd>${bridgeReady ? "已连接" : "未连接"}</dd>
        </div>
      </dl>
      ${timeline ? `
        <ol class="job-timeline rail-timeline" aria-label="当前任务时间线">
          ${timeline.steps.map((step) => `
            <li class="${step.id === timeline.active ? "is-active" : ""} ${timeline.paused && step.id === "queue" ? "is-paused" : ""}">
              <span class="timeline-mark" aria-hidden="true">${step.id === timeline.active ? "▸" : "·"}</span>
              ${escapeHtml(step.label)}
            </li>
          `).join("")}
        </ol>
        <p class="status-job ${status.tone === "failed" ? "is-failed" : ""}"><strong>${escapeHtml(status.title)}</strong><span>${escapeHtml(status.body)}</span></p>
        ${renderTaskList()}
      ` : `<p class="status-job is-idle"><strong>还没有进行中的任务</strong><span>${isBatchWorkflow() ? "提交这组图片后，进度会出现在这里。" : "提交单张复原后，进度会出现在这里。"}</span></p>`}
      ${renderModelSummary()}
    </aside>
  `;
}

function renderTaskList() {
  if (!isBatchWorkflow()) return "";
  const items = state.batchResult?.items?.length ? state.batchResult.items : (state.job?.items || []);
  if (!items.length) return "";
  return `
    <ol class="task-list" aria-label="这组图片的处理状态">
      ${items.map((item, index) => {
        const status = item.status || "queued";
        const place = status === "queued" ? `队列第 ${index + 1} 张` : batchItemLabel(status);
        return `
          <li class="task-item is-${status === "processing" || status === "generating" ? "processing" : status}">
            <span>${index + 1}. ${escapeHtml(item.name || `第 ${index + 1} 张`)}</span>
            <strong>${escapeHtml(place)}</strong>
            ${item.error ? `<small class="task-error">${escapeHtml(item.error)}</small>` : ""}
          </li>
        `;
      }).join("")}
    </ol>
  `;
}

function renderModelSummary() {
  const device = state.worker?.device ? `设备 ${state.worker.device}` : "设备未上报";
  const bridge = state.worker?.bridgeReady ? "桥接已连接" : "桥接未连接";
  return `
    <section class="model-summary" aria-label="当前处理链路">
      <div class="panel-title"><strong>当前处理链路</strong><span>只读</span></div>
      <p>本机固定链路：提取目标，再复原背景。${escapeHtml(device)}，${bridge}。</p>
      <p class="model-future">换模型是以后的事。这里不能选择或切换模型。</p>
    </section>
  `;
}

function renderResultPanel() {
  if (isBatchWorkflow()) {
    if (state.batchResult?.items?.length || (shouldPollJob(state.job) && state.job?.items?.length)) {
      return renderBatchResultPanel();
    }
    const worker = describeWorkerStatus(state.worker);
    return `
      <div class="empty-state">
        <div class="empty-illustration" aria-hidden="true"></div>
        <h2>这组图片的结果会按顺序出现</h2>
        <p>${escapeHtml(worker.detail)}</p>
      </div>
    `;
  }
  if (state.result) {
    const afterUrl = state.result.afterUrl;
    const downloadUrl = state.result.downloadUrl || afterUrl;
    return `
      <div class="result-header">
        <span>${escapeHtml(state.result.styleLabel || findBackgroundStyle(state.result.selectedStyleId).label)}</span>
        <strong>拖动中线对比变化</strong>
      </div>
      ${renderCompareReveal({
        title: "处理结果",
        beforeUrl: state.result.beforeUrl,
        afterUrl,
        start: 50
      })}
      <a class="primary-action download-link" href="${downloadUrl}" download="visioncraft-result.png">下载当前结果</a>
    `;
  }
  if (shouldPollJob(state.job)) {
    const status = describeJobStatus(state.job, state.worker);
    const timeline = jobTimeline(state.job, state.worker);
    return `
      <div class="empty-state is-loading ${status.tone}">
        <ol class="job-timeline" aria-label="处理进度">
          ${timeline.steps.map((step) => `
            <li class="${step.id === timeline.active ? "is-active" : ""} ${timeline.paused && step.id === "queue" ? "is-paused" : ""}">${escapeHtml(step.label)}</li>
          `).join("")}
        </ol>
        <h2>${escapeHtml(status.title)}</h2>
        <p>${escapeHtml(status.body)}</p>
      </div>
    `;
  }
  const worker = describeWorkerStatus(state.worker);
  return `
    <div class="empty-state">
      <div class="empty-illustration" aria-hidden="true"></div>
      <h2>结果会显示在这里</h2>
      <p>${escapeHtml(worker.detail)}</p>
    </div>
  `;
}

function renderUploadLabel(workflow, batchMode = false) {
  if (state.uploadStatus === "reading") return "正在读取图片";
  if (batchMode) {
    const count = state.batchUploads.length;
    return count ? `已加入 ${count} 张，还可以继续追加` : workflow.uploadLabel;
  }
  return state.upload ? escapeHtml(state.upload.name) : workflow.uploadLabel;
}

function renderUploadHint(batchMode = false, isGenerating = false) {
  if (state.uploadStatus === "reading") return "正在读取所选图片，读完后会更新这份摘要。";
  if (isGenerating) return "任务进行中，暂时不能更换图片。";
  if (batchMode) {
    const count = state.batchUploads.length;
    if (!count) return "把图片拖到这里，或点击选择。可以分多次追加，已选图片会保留。";
    return `已选 ${count} / ${batchUploadLimit} 张。再次选择或拖入会追加到列表末尾。`;
  }
  if (!state.upload) return "把一张图片拖到这里，或点击选择。";
  return "图片已就绪，可以生成处理后预览。再次选择会替换这一张。";
}

function renderBatchUploadList(isGenerating) {
  if (!state.batchUploads.length) return "";
  return `
    <ol class="batch-upload-list" aria-label="待处理图片">
      ${state.batchUploads.map((upload, index) => `
        <li>
          <span>${index + 1}. ${escapeHtml(upload.name)}</span>
          <button type="button" data-remove-upload="${index}" aria-label="移除第 ${index + 1} 张 ${escapeHtml(upload.name)}" ${isGenerating ? "disabled" : ""}>移除</button>
        </li>
      `).join("")}
    </ol>
  `;
}

function batchItemLabel(status) {
  if (status === "queued") return "排队";
  if (status === "processing" || status === "generating") return "处理中";
  if (status === "failed") return "失败";
  if (status === "ready") return "完成";
  return "排队";
}

function renderBatchResultPanel() {
  const items = state.batchResult?.items?.length ? state.batchResult.items : (state.job?.items || []);
  const readyCount = items.filter((item) => item.status === "ready" && item.result?.afterUrl).length;
  const failedCount = items.filter((item) => item.status === "failed").length;
  const waitingCount = items.length - readyCount - failedCount;
  return `
    <div class="batch-result-header">
      <span>${escapeHtml(findBackgroundStyle(state.selectedStyleId).label)}</span>
      <strong>${state.batchResult?.parentFailed || state.job?.status === "failed" ? "队列已停止，已完成的图片仍保留" : "按提交顺序逐张处理"}</strong>
    </div>
    <div class="batch-summary">
      <div><span>完成</span><strong>${readyCount}</strong></div>
      <div><span>等待</span><strong>${waitingCount}</strong></div>
      <div><span>失败</span><strong>${failedCount}</strong></div>
    </div>
    <ol class="batch-result-grid">
      ${items.map((item, index) => renderBatchResultCard(item, index)).join("")}
    </ol>
  `;
}

function renderBatchResultCard(item, index) {
  const status = item.status || "queued";
  const label = batchItemLabel(status);
  const name = item.name || `第 ${index + 1} 张`;
  const beforeUrl = item.result?.beforeUrl || item.localBeforeUrl || "";
  const afterUrl = item.result?.afterUrl || "";
  const previewUrl = afterUrl || beforeUrl;
  const statusClass = status === "ready" ? "is-ready" : (status === "failed" ? "is-failed" : "is-watch");
  return `
    <li class="batch-result-card">
      <div class="batch-thumb">
        ${previewUrl ? `<img src="${previewUrl}" alt="${escapeHtml(name)} ${afterUrl ? "处理后" : "原图"}">` : `<span class="batch-thumb-empty">${escapeHtml(label)}</span>`}
      </div>
      <div class="batch-card-body">
        <h3>${index + 1}. ${escapeHtml(name)}</h3>
        <p class="batch-status ${statusClass}">${escapeHtml(label)}${status === "queued" ? ` · 队列第 ${index + 1} 张` : ""}</p>
        ${item.error ? `<p class="batch-error" role="alert">${escapeHtml(item.error)}</p>` : ""}
        ${afterUrl ? `<a href="${afterUrl}" download="visioncraft-batch-${index + 1}.png">下载第 ${index + 1} 张结果</a>` : ""}
      </div>
    </li>
  `;
}

function canGenerate() {
  if (isBatchWorkflow()) return state.batchUploads.length > 0;
  return Boolean(state.upload);
}

function findBackgroundStyle(styleId) {
  return backgroundStyles.find((style) => style.id === styleId) || backgroundStyles[0];
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function bindCompareSlider(root = app) {
  root.querySelectorAll(".compare-shell").forEach((shell) => {
    const compare = shell.querySelector(".compare");
    const ranges = [...shell.querySelectorAll(".compare-range")];
    const output = shell.querySelector(".compare-value");
    if (!compare || !ranges.length) return;
    const update = (source) => {
      const value = String(source.value);
      const text = `${value}% 原图，其余为处理后`;
      compare.style.setProperty("--split", `${value}%`);
      shell.style.setProperty("--split", `${value}%`);
      ranges.forEach((range) => {
        if (range !== source) range.value = value;
        range.setAttribute("aria-valuenow", value);
        range.setAttribute("aria-valuetext", text);
      });
      if (output) output.value = `${value}%`;
      if (output) output.textContent = `${value}%`;
    };
    ranges.forEach((range) => range.addEventListener("input", () => {
      update(range);
    }));
    update(ranges.find((range) => range.classList.contains("compare-bottom-range")) || ranges[0]);
  });
}

async function useFeaturedSample() {
  const sample = featured || caseStudies[0];
  if (!sample?.beforeImage) {
    state = setUpload(state, createSampleUpload(state.selectedWorkflowId));
    render();
    return;
  }
  try {
    const response = await fetch(sample.beforeImage);
    const blob = await response.blob();
    const file = new File([blob], `${sample.id}-before.png`, { type: blob.type || "image/png" });
    const upload = await readFileAsUpload(file);
    state = setUpload(state, upload);
    if (sample.targetPrompt) state = setTargetPrompt(state, sample.targetPrompt);
  } catch (error) {
    state = failJob(state, error.message || "案例原图读取失败。");
  }
  render();
}

function handleUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  const file = files[0];
  state = { ...state, uploadStatus: "reading", error: "" };
  render();
  readFileAsUpload(file).then((upload) => {
    state = { ...setUpload(state, upload), uploadStatus: "idle" };
    render();
  }).catch((error) => {
    state = { ...failJob(state, error.message || "图片读取失败，请重新选择。"), uploadStatus: "idle" };
    render();
  });
}

async function handleBatchUpload(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  const room = batchUploadLimit - state.batchUploads.length;
  const accepted = files.slice(0, Math.max(room, 0));
  state = { ...state, uploadStatus: "reading", error: "" };
  render();
  try {
    const uploads = [];
    for (const file of accepted) {
      uploads.push(await readFileAsUpload(file));
    }
    state = { ...appendBatchUploads(state, uploads), uploadStatus: "idle" };
    if (!accepted.length || files.length > accepted.length) {
      state = { ...state, error: `一次最多 ${batchUploadLimit} 张。超出的图片没有加入。` };
    }
  } catch (error) {
    state = { ...failJob(state, error.message || "图片读取失败，请重新选择。"), uploadStatus: "idle" };
  }
  render();
}

function readFileAsUpload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      resolve({ name: file.name, dataUrl: reader.result });
    });
    reader.addEventListener("error", () => {
      reject(new Error("图片读取失败，请重新选择。"));
    });
    reader.readAsDataURL(file);
  });
}

async function handleGenerate(event) {
  event.preventDefault();
  if (!canGenerate()) return;
  if (isBatchWorkflow()) return handleBatchGenerate();
  return handleSingleGenerate();
}

async function handleBatchGenerate() {
  if (!state.batchUploads.length) return;
  const requestState = {
    uploads: state.batchUploads.map((upload) => ({ ...upload })),
    workflowId: "batch-listing",
    presetId: state.selectedPresetId || "square",
    styleId: state.selectedStyleId,
    jobId: createClientJobId()
  };
  try {
    const queuedItems = requestState.uploads.map((upload, index) => ({
      name: upload.name,
      status: "queued",
      index,
      localBeforeUrl: upload.dataUrl
    }));
    state = startJob(state, { id: requestState.jobId, clientId: requestState.jobId, status: "queued", items: queuedItems });
    state = { ...state, batchResult: { id: requestState.jobId, items: queuedItems, parentFailed: false } };
    render();
    const uploadIds = [];
    for (const upload of requestState.uploads) {
      const uploaded = await uploadImage({ filename: upload.name, dataUrl: upload.dataUrl });
      uploadIds.push(uploaded.upload.id);
    }
    const jobPayload = await createBatchJob({
      uploadIds,
      workflowId: requestState.workflowId,
      presetId: requestState.presetId,
      styleId: requestState.styleId,
      targetPrompt: state.targetPrompt
    });
    if (!isCurrentJob(requestState.jobId) && !isTrackedJob(requestState.jobId)) return;
    applyBatchPayload(jobPayload, requestState.jobId, requestState.uploads);
  } catch (error) {
    if (!isCurrentJob(requestState.jobId) && !isTrackedJob(requestState.jobId)) return;
    state = failJob(state, error.message || "服务暂时不可用，请稍后重试。", state.batchResult);
  }
  render();
}

async function handleSingleGenerate() {
  if (!state.upload) return;
  const requestState = {
    upload: state.upload,
    workflowId: state.selectedWorkflowId,
    presetId: state.selectedPresetId || "square",
    styleId: state.selectedStyleId,
    jobId: createClientJobId()
  };
  try {
    state = startJob(state, { id: requestState.jobId, status: "queued" });
    render();
    const uploaded = await uploadImage({ filename: requestState.upload.name, dataUrl: requestState.upload.dataUrl });
    const jobPayload = await createJob({
      uploadId: uploaded.upload.id,
      workflowId: requestState.workflowId,
      presetId: requestState.presetId,
      styleId: requestState.styleId,
      targetPrompt: state.targetPrompt
    });
    if (!isCurrentJob(requestState.jobId) && !isTrackedJob(requestState.jobId)) return;
    applyJobPayload(jobPayload, requestState.jobId);
  } catch (error) {
    if (!isCurrentJob(requestState.jobId) && !isTrackedJob(requestState.jobId)) return;
    state = failJob(state, error.message || "服务暂时不可用，请稍后重试。");
  }
  render();
}

function createClientJobId() {
  return `client_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isCurrentJob(jobId) {
  return state.view === "workbench" && (state.job?.id === jobId || state.job?.clientId === jobId) && shouldPollJob(state.job);
}

function isTrackedJob(jobId) {
  return state.job?.id === jobId || state.job?.clientId === jobId;
}

function applyJobPayload(payload, fallbackId) {
  if (Array.isArray(payload.items) || payload.job?.workflowId === "batch-listing" || isBatchWorkflow()) {
    if (Array.isArray(payload.items) || payload.job?.workflowId === "batch-listing") {
      applyBatchPayload(payload, fallbackId, state.batchUploads);
      return;
    }
  }
  const normalized = normalizeJobPayload({
    ...payload,
    job: { ...(payload.job || {}), id: payload.job?.id || fallbackId }
  });
  if (normalized.job.status === "ready" && normalized.result) {
    state = finishJob(state, normalized.result);
    writeStoredJobId(window.localStorage, normalized.job.id);
    stopJobPoll();
    return;
  }
  if (normalized.job.status === "failed") {
    state = failJob(state, normalized.job.error || "处理失败，请稍后重试。");
    writeStoredJobId(window.localStorage, normalized.job.id);
    stopJobPoll();
    return;
  }
  state = startJob(state, normalized.job);
  writeStoredJobId(window.localStorage, normalized.job.id);
  startJobPoll(normalized.job.id);
}

function applyBatchPayload(payload, fallbackId, uploads = state.batchUploads) {
  const normalized = normalizeBatchPayload({
    ...payload,
    job: { ...(payload.job || {}), id: payload.job?.id || fallbackId }
  }, uploads);
  const namedItems = normalized.items.map((item, index) => ({
    ...item,
    name: item.name || uploads[index]?.name || ""
  }));
  if (normalized.job.status === "failed") {
    state = failJob(
      { ...state, job: { ...normalized.job, items: namedItems } },
      normalized.job.error || "处理失败，请稍后重试。",
      { ...(normalized.batchResult || {}), items: namedItems }
    );
    writeStoredJobId(window.localStorage, normalized.job.id);
    stopJobPoll();
    return;
  }
  if (normalized.job.status === "ready" && normalized.batchResult) {
    state = finishBatchJob(state, { ...normalized.batchResult, items: namedItems });
    state = { ...state, job: { ...state.job, items: namedItems } };
    writeStoredJobId(window.localStorage, normalized.job.id);
    stopJobPoll();
    return;
  }
  state = startJob(state, { ...normalized.job, clientId: fallbackId, items: namedItems });
  if (normalized.batchResult) {
    state = { ...state, batchResult: { ...normalized.batchResult, items: namedItems } };
  }
  writeStoredJobId(window.localStorage, normalized.job.id);
  startJobPoll(normalized.job.id);
}

function submitLabel(isGenerating) {
  if (isGenerating) {
    return state.job?.status === "queued" ? "已排队…" : "正在处理…";
  }
  return "提交处理任务";
}

function handleNav(item) {
  if (item === "节点") {
    state = { ...state, view: "worker" };
  } else if (item === "开始处理") {
    startWorkbench();
    return;
  } else {
    state = { ...state, view: "cases" };
  }
  render();
}

function startWorkbench() {
  if (!isSignedIn()) {
    state = { ...state, view: "auth", error: "" };
    render();
    return;
  }
  state = { ...state, view: "workbench", selectedWorkflowId: "product-background" };
  render();
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (authModal.status !== "closed") return;

  const form = event.currentTarget;
  const emailInput = form.querySelector('input[name="email"]');
  const passwordInput = form.querySelector('input[name="password"]');
  const confirmInput = form.querySelector('input[name="confirmPassword"]');
  if (emailInput) authDraft.email = emailInput.value;
  if (passwordInput) authDraft.password = passwordInput.value;
  if (confirmInput) authDraft.confirmPassword = confirmInput.value;

  if (authStep === "email") {
    if (!isValidAuthEmail(authDraft.email)) {
      state = { ...state, error: "请输入有效的邮箱地址。" };
      render();
      return;
    }
    authStep = "password";
    authModal = { status: "closed", message: "" };
    state = { ...state, error: "" };
    authFocusTarget = "auth-password";
    render();
    return;
  }

  if (!isAuthPasswordValid(authDraft.password)) {
    state = { ...state, error: `密码至少需要 ${AUTH_MIN_PASSWORD_LENGTH} 位。` };
    render();
    return;
  }

  if (authMode === "register" && authStep === "password") {
    authStep = "confirmPassword";
    authModal = { status: "closed", message: "" };
    state = { ...state, error: "" };
    authFocusTarget = "auth-confirm-password";
    render();
    return;
  }

  if (authMode === "register" && authDraft.password !== authDraft.confirmPassword) {
    authModal = { status: "error", message: "两次输入的密码不一致，请重新确认。" };
    render();
    return;
  }

  authModal = { status: "loading", message: "" };
  state = { ...state, error: "" };
  render();

  try {
    const payload = authMode === "register"
      ? await registerAccount({ email: authDraft.email.trim(), password: authDraft.password })
      : await loginAccount({ email: authDraft.email.trim(), password: authDraft.password });
    authModal = { status: "success", message: authMode === "register" ? "账号创建成功" : "登录成功" };
    render();
    await new Promise((resolve) => window.setTimeout(resolve, 650));
    await completeSignIn(payload);
    resetAuthFlow();
  } catch (error) {
    authModal = {
      status: "error",
      message: error.message || (authMode === "register" ? "注册失败，请稍后重试。" : "登录失败，请稍后重试。")
    };
    state = { ...state, error: "" };
    render();
  }
}

async function completeSignIn(payload) {
  const token = payload.token || "";
  const user = payload.user || {};
  setAuthToken(token);
  state = signIn(state, { user, token });
  writeStoredSession(window.localStorage, {
    token,
    email: user.email || "",
    id: user.id || ""
  });
  await restoreLatestJob();
  render();
}

async function handleLogout() {
  try {
    await logoutAccount();
  } catch {
    // Best-effort logout; local session still clears.
  }
  setAuthToken("");
  writeStoredSession(window.localStorage, null);
  writeStoredJobId(window.localStorage, "");
  stopJobPoll();
  state = signOut({ ...state, worker: state.worker });
  resetAuthFlow();
  render();
}

async function restoreSession() {
  const stored = readStoredSession(window.localStorage);
  if (!stored?.token) {
    if (state.view === "auth" && !isSignedIn()) {
      state = { ...state, view: "cases" };
    }
    return;
  }
  setAuthToken(stored.token);
  try {
    const me = await getMe();
    state = signIn(state, { user: me.user || stored, token: stored.token });
    writeStoredSession(window.localStorage, {
      token: stored.token,
      email: me.user?.email || stored.email || "",
      id: me.user?.id || stored.id || ""
    });
    await restoreLatestJob();
  } catch {
    setAuthToken("");
    writeStoredSession(window.localStorage, null);
    writeStoredJobId(window.localStorage, "");
    state = signOut(state);
  }
}

async function restoreLatestJob() {
  try {
    const listed = await listJobs();
    const newest = (listed.jobs || [])[0];
    if (!newest?.id) {
      const storedId = readStoredJobId(window.localStorage);
      if (!storedId) return;
      const payload = await getJob(storedId);
      applyJobPayload(payload, storedId);
      return;
    }
    const payload = await getJob(newest.id);
    applyJobPayload(payload, newest.id);
  } catch {
    writeStoredJobId(window.localStorage, "");
  }
}

function workerSignature(worker) {
  return `${worker?.lastSeenAt || ""}|${worker?.device || ""}|${worker?.bridgeReady ? 1 : 0}|${worker?.queuedCount || 0}|${worker?.processingCount || 0}|${worker?.message || ""}`;
}

async function refreshWorkerStatus() {
  const previous = workerSignature(state.worker);
  try {
    const payload = await getWorkerStatus();
    state = setWorker(state, payload.worker || payload);
  } catch {
    state = setWorker(state, { lastSeenAt: null, message: "无法读取处理节点状态。" });
  }
  if (workerSignature(state.worker) !== previous && document.body.contains(app)) render();
}

function startJobPoll(jobId) {
  stopJobPoll();
  if (!jobId) return;
  jobPoll = window.setInterval(() => pollJob(jobId), 4000);
}

function stopJobPoll() {
  if (jobPoll) {
    window.clearInterval(jobPoll);
    jobPoll = null;
  }
}

async function pollJob(jobId) {
  if (!shouldPollJob(state.job) || state.job?.id !== jobId) {
    stopJobPoll();
    return;
  }
  try {
    const payload = await getJob(jobId);
    applyJobPayload(payload, jobId);
    render();
  } catch {
    // Keep queued copy visible; the next poll will retry.
  }
}
