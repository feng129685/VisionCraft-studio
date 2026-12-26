export const AUTH_MIN_PASSWORD_LENGTH = 8;

export function isValidAuthEmail(value) {
  const email = String(value || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isAuthPasswordValid(value) {
  return String(value || "").length >= AUTH_MIN_PASSWORD_LENGTH;
}

export function getAuthStepAfter(mode, step, draft = {}) {
  if (step === "email") {
    return isValidAuthEmail(draft.email) ? "password" : "email";
  }

  if (step === "password") {
    if (!isAuthPasswordValid(draft.password)) return "password";
    return mode === "register" ? "confirmPassword" : "submit";
  }

  if (step === "confirmPassword") {
    return isAuthPasswordValid(draft.confirmPassword) ? "submit" : "confirmPassword";
  }

  return "email";
}

export function authStepContent(mode, step) {
  const isRegister = mode === "register";

  if (step === "password") {
    return {
      eyebrow: isRegister ? "本地账号 · 设置密码" : "本地账号 · 验证身份",
      title: isRegister ? "设置你的密码" : "输入你的密码",
      description: isRegister
        ? "密码至少 8 位。创建完成后，任务会交给你自己的本地处理节点。"
        : "密码至少 8 位。验证通过后即可回到你的本机工作台。"
    };
  }

  if (step === "confirmPassword") {
    return {
      eyebrow: "本地账号 · 最后一步",
      title: "最后一步",
      description: "再次输入密码，确认后即可创建你的本机工作台账号。"
    };
  }

  return {
    eyebrow: isRegister ? "本地账号 · 注册" : "本地账号 · 登录",
    title: isRegister ? "开始你的创作" : "继续你的创作",
    description: isRegister
      ? "创建账号后即可提交真实的本地 GPU 处理任务。"
      : "登录后提交图片，任务会交给你自己的本地处理节点。"
  };
}
