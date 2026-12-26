import {
  AUTH_MIN_PASSWORD_LENGTH,
  authStepContent,
  isAuthPasswordValid,
  isValidAuthEmail
} from "./auth-flow.js";

export function authIcon(name) {
  const paths = {
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>',
    eyeOff: '<path d="m3 3 18 18"></path><path d="M10.6 5.2A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 3.9"></path><path d="M6.2 6.4A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4.2-.9"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path>',
    arrowRight: '<path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path>',
    arrowLeft: '<path d="M19 12H5"></path><path d="m11 18-6-6 6-6"></path>',
    check: '<path d="m5 12 4 4L19 6"></path>',
    alert: '<circle cx="12" cy="12" r="9"></circle><path d="M12 8v5"></path><path d="M12 16h.01"></path>'
  };
  return `<svg class="authv2-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
}

export function renderAuthPage({ mode, step, draft, error, modal, passwordVisible, confirmPasswordVisible, escapeHtml }) {
  const isRegister = mode === "register";
  const content = authStepContent(mode, step);
  const progress = isRegister ? ["邮箱", "密码", "确认"] : ["邮箱", "密码"];
  const activeIndex = step === "email" ? 0 : step === "password" ? 1 : 2;
  const isModalOpen = modal.status !== "closed";
  const stepButtonReady = step === "email"
    ? isValidAuthEmail(draft.email)
    : step === "password"
      ? isAuthPasswordValid(draft.password)
      : isAuthPasswordValid(draft.confirmPassword);

  return `
    <section class="authv2-stage" aria-labelledby="auth-title">
      <div class="authv2-atmosphere" aria-hidden="true">
        <span class="authv2-orb authv2-orb-a"></span>
        <span class="authv2-orb authv2-orb-b"></span>
        <span class="authv2-orb authv2-orb-c"></span>
        <span class="authv2-grain"></span>
      </div>
      <header class="authv2-topbar">
        <button class="authv2-brand" type="button" data-auth-home aria-label="返回 VisionCraft 首页">
          <span class="authv2-brand-mark">V</span>
          <span><strong>VisionCraft</strong><small>本机目标提取与背景复原</small></span>
        </button>
        <span class="authv2-local-pill"><span class="authv2-local-dot"></span>本地工作台</span>
      </header>
      <div class="authv2-center" ${isModalOpen ? "inert" : ""}>
        <div class="authv2-progress" aria-label="账号流程步骤">
          ${progress.map((label, index) => `
            <span class="${index === activeIndex ? "is-active" : index < activeIndex ? "is-complete" : ""}">
              <b>0${index + 1}</b>${label}
            </span>
            ${index < progress.length - 1 ? '<i aria-hidden="true"></i>' : ""}
          `).join("")}
        </div>
        <div class="authv2-heading" aria-live="polite">
          <span class="authv2-eyebrow">${escapeHtml(content.eyebrow)}</span>
          <h1 id="auth-title">${escapeHtml(content.title)}</h1>
          <p>${escapeHtml(content.description)}</p>
        </div>
        <form class="authv2-form" data-auth-form novalidate>
          ${step === "email" ? `
            <div class="authv2-field">
              <span class="authv2-field-icon">${authIcon("mail")}</span>
              <label class="authv2-field-body" for="auth-email">
                <span class="authv2-field-label">邮箱</span>
                <input id="auth-email" name="email" type="email" autocomplete="email" inputmode="email" spellcheck="false" placeholder="you@example.com" value="${escapeHtml(draft.email)}">
              </label>
              <button class="authv2-step-button ${stepButtonReady ? "is-ready" : ""}" type="submit" aria-label="继续输入密码">${authIcon("arrowRight")}</button>
            </div>
            <p class="authv2-hint">账号只保存在这台部署机器上，不会同步到云端。</p>
          ` : ""}
          ${step === "password" ? `
            <div class="authv2-recipient">
              <span>${authIcon("mail")}<span>${escapeHtml(draft.email)}</span></span>
              <button type="button" data-auth-edit-email>更改</button>
            </div>
            <div class="authv2-field">
              <span class="authv2-field-icon">${authIcon("lock")}</span>
              <label class="authv2-field-body" for="auth-password">
                <span class="authv2-field-label">密码</span>
                <input id="auth-password" name="password" type="${passwordVisible ? "text" : "password"}" autocomplete="${isRegister ? "new-password" : "current-password"}" placeholder="至少 ${AUTH_MIN_PASSWORD_LENGTH} 位" value="${escapeHtml(draft.password)}" data-auth-password>
              </label>
              <button class="authv2-reveal" type="button" data-auth-password-toggle aria-label="${passwordVisible ? "隐藏密码" : "显示密码"}" aria-pressed="${passwordVisible}">
                ${authIcon(passwordVisible ? "eyeOff" : "eye")}
              </button>
              <button class="authv2-step-button ${stepButtonReady ? "is-ready" : ""}" type="submit" aria-label="${isRegister ? "继续确认密码" : "登录"}">${authIcon("arrowRight")}</button>
            </div>
            <p class="authv2-hint">密码至少 ${AUTH_MIN_PASSWORD_LENGTH} 位。图像推理始终留在部署者本机。</p>
            <button class="authv2-back" type="button" data-auth-back>${authIcon("arrowLeft")}返回邮箱</button>
          ` : ""}
          ${step === "confirmPassword" ? `
            <div class="authv2-recipient">
              <span>${authIcon("lock")}<span>确认注册密码</span></span>
              <button type="button" data-auth-back>返回</button>
            </div>
            <div class="authv2-field">
              <span class="authv2-field-icon">${authIcon("lock")}</span>
              <label class="authv2-field-body" for="auth-confirm-password">
                <span class="authv2-field-label">确认密码</span>
                <input id="auth-confirm-password" name="confirmPassword" type="${confirmPasswordVisible ? "text" : "password"}" autocomplete="new-password" placeholder="再次输入密码" value="${escapeHtml(draft.confirmPassword)}" data-auth-confirm-password>
              </label>
              <button class="authv2-reveal" type="button" data-auth-confirm-password-toggle aria-label="${confirmPasswordVisible ? "隐藏确认密码" : "显示确认密码"}" aria-pressed="${confirmPasswordVisible}">
                ${authIcon(confirmPasswordVisible ? "eyeOff" : "eye")}
              </button>
              <button class="authv2-step-button ${stepButtonReady ? "is-ready" : ""}" type="submit" aria-label="创建账号">${authIcon("arrowRight")}</button>
            </div>
            <p class="authv2-hint">再次输入密码，确认后即可创建你的本机工作台账号。</p>
          ` : ""}
          ${error ? `<p class="authv2-error" role="alert">${authIcon("alert")}<span>${escapeHtml(error)}</span></p>` : ""}
        </form>
        <div class="authv2-footer">
          <button class="authv2-switch" type="button" data-auth-switch>
            ${isRegister ? "已有账号？<strong>直接登录</strong>" : "还没有账号？<strong>创建本地账号</strong>"}
          </button>
          <p class="authv2-note">图像推理留在部署者本机，不会发送到云端 GPU。</p>
        </div>
      </div>
      ${renderAuthModal(modal, escapeHtml)}
      <canvas class="authv2-confetti" data-auth-confetti aria-hidden="true"></canvas>
    </section>
  `;
}

export function renderAuthModal(modal, escapeHtml) {
  if (modal.status === "closed") return "";
  const isError = modal.status === "error";
  const isSuccess = modal.status === "success";
  return `
    <div class="authv2-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div class="authv2-modal-card">
        ${modal.status === "loading" ? '<span class="authv2-spinner" aria-hidden="true"></span>' : ""}
        ${isSuccess ? `<span class="authv2-modal-icon is-success">${authIcon("check")}</span>` : ""}
        ${isError ? `<span class="authv2-modal-icon is-error">${authIcon("alert")}</span>` : ""}
        <h2 id="auth-modal-title">${isError ? "需要再确认一下" : isSuccess ? escapeHtml(modal.message) : "正在准备你的工作台"}</h2>
        <p>${isError ? escapeHtml(modal.message) : isSuccess ? "账号已验证，正在进入你的本机工作台。" : "正在验证账号并读取你的本机任务，请稍候。"}</p>
        ${isError ? '<button class="authv2-modal-action" type="button" data-auth-modal-close>重试</button>' : ""}
      </div>
    </div>
  `;
}

export function renderAuthConfetti(canvas) {
  if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = ["#e1e0cc", "#c97b63", "#7fb79b", "#b49a4e"];
  const particles = Array.from({ length: 90 }, (_, index) => {
    const left = index % 2 === 0;
    return {
      x: left ? width * 0.08 : width * 0.92,
      y: height * 0.88,
      vx: (left ? 1 : -1) * (2.4 + Math.random() * 3.6),
      vy: -(5.6 + Math.random() * 4.8),
      gravity: 0.12 + Math.random() * 0.04,
      size: 4 + Math.random() * 5,
      rotation: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.2,
      color: colors[index % colors.length]
    };
  });
  const startedAt = performance.now();
  function frame(now) {
    const elapsed = now - startedAt;
    context.clearRect(0, 0, width, height);
    particles.forEach((particle) => {
      particle.vy += particle.gravity;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.rotation += particle.spin;
      context.save();
      context.globalAlpha = Math.max(0, 1 - elapsed / 1900);
      context.translate(particle.x, particle.y);
      context.rotate(particle.rotation);
      context.fillStyle = particle.color;
      context.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
      context.restore();
    });
    if (elapsed < 1900) requestAnimationFrame(frame);
    else context.clearRect(0, 0, width, height);
  }
  requestAnimationFrame(frame);
}
