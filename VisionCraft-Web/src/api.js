let authToken = "";

export function setAuthToken(token) {
  authToken = String(token || "");
}

export function getAuthToken() {
  return authToken;
}

export async function registerAccount({ email, password }) {
  return requestJson("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
}

export async function loginAccount({ email, password }) {
  return requestJson("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password })
  });
}

export async function getMe() {
  return requestJson("/auth/me");
}

export async function logoutAccount() {
  return requestJson("/auth/logout", { method: "POST", body: "{}" });
}

export async function listJobs() {
  return requestJson("/jobs");
}

export async function getConfig() {
  return requestJson("/config");
}

export async function getWorkerStatus() {
  return requestJson("/worker/status");
}

export async function getJob(jobId) {
  return requestJson(`/jobs/${encodeURIComponent(jobId)}`);
}

export async function uploadImage({ filename, dataUrl }) {
  return requestJson("/uploads", {
    method: "POST",
    body: JSON.stringify({ filename, dataUrl })
  });
}

export async function createJob({ uploadId, workflowId, presetId, styleId, targetPrompt }) {
  return requestJson("/jobs", {
    method: "POST",
    body: JSON.stringify({ uploadId, workflowId, presetId, styleId, targetPrompt })
  });
}

export async function createBatchJob({ uploadIds, workflowId, presetId, styleId, templateId, targetPrompt }) {
  return requestJson("/batch-jobs", {
    method: "POST",
    body: JSON.stringify({ uploadIds, workflowId, presetId, styleId, templateId, targetPrompt })
  });
}

export async function listProjects() {
  return requestJson("/projects");
}

export async function saveProject(project) {
  return requestJson("/projects", {
    method: "POST",
    body: JSON.stringify(project)
  });
}

export async function recordProjectDownload(projectId, targetId) {
  return requestJson(`/projects/${encodeURIComponent(projectId)}/downloads`, {
    method: "POST",
    body: JSON.stringify({ targetId })
  });
}

export async function listStoreTemplates() {
  return requestJson("/store-templates");
}

export async function saveStoreTemplate(template) {
  return requestJson("/store-templates", {
    method: "POST",
    body: JSON.stringify(template)
  });
}

export async function getInsights() {
  return requestJson("/insights");
}

async function requestJson(path, options = {}) {
  const { headers: extraHeaders, ...rest } = options;
  const headers = { "content-type": "application/json", ...(extraHeaders || {}) };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  const response = await fetch(path, {
    ...rest,
    headers
  });
  const payload = await response.json();
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.message || "Service temporarily unavailable.");
  }
  return payload;
}
