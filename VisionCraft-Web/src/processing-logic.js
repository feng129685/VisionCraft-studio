export const WORKER_ONLINE_MS = 45_000;

export function parseTimestamp(value, now = Date.now()) {
  if (!value) return NaN;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? NaN : parsed;
}

export function isWorkerOnline(worker, now = Date.now()) {
  const seen = parseTimestamp(worker?.lastSeenAt, now);
  if (Number.isNaN(seen)) return false;
  return now - seen <= WORKER_ONLINE_MS;
}

export function describeWorkerStatus(worker, now = Date.now()) {
  if (isWorkerOnline(worker, now)) {
    const device = worker?.device ? `，设备 ${worker.device}` : "";
    return {
      online: true,
      label: "处理节点在线",
      detail: `家用电脑已连接${device}。提交后会真实提取目标并复原背景，通常需要一两分钟。`,
      tone: "online"
    };
  }

  return {
    online: false,
    label: "处理节点离线",
    detail: "当前为展示模式。可以查看案例；新任务会进入排队，等家用电脑开机并启动 worker 后再处理。",
    tone: "offline"
  };
}

export function jobTimeline(job, worker, now = Date.now()) {
  const status = job?.status || "idle";
  const online = isWorkerOnline(worker, now);
  const steps = [
    { id: "queue", label: "排队" },
    { id: "extract", label: "提取目标" },
    { id: "restore", label: "复原背景" }
  ];
  let active = "queue";
  if (status === "generating" || status === "processing") active = "extract";
  if (status === "failed") active = "extract";
  if (status === "ready") active = "restore";
  return {
    steps,
    active,
    paused: status === "queued" && !online
  };
}

export function describeJobStatus(job, worker, now = Date.now()) {
  const status = job?.status || "idle";
  const online = isWorkerOnline(worker, now);

  if (status === "generating" || status === "processing") {
    return {
      title: "正在提取目标",
      body: "本机模型正在提取目标并复原背景，通常需要一两分钟，完成后会自动显示对比。",
      tone: "busy"
    };
  }

  if (status === "queued") {
    const place = Number(job?.queuePosition || 0);
    const placeText = place > 0 ? `当前排在第 ${place} 位。` : "任务已保存。";
    if (online) {
      return {
        title: "已排队，等待本机处理",
        body: `${placeText}完成后会显示真实结果，不会生成演示图。`,
        tone: "queued"
      };
    }
    return {
      title: "已排队，处理节点离线",
      body: `${placeText}当前停在第一格。家用电脑开机并启动 worker 后才会提取目标。`,
      tone: "offline"
    };
  }

  if (status === "failed") {
    const errorText = String(job?.error || "");
    const bridgeIssue = /桥接|bridge/i.test(errorText);
    return {
      title: "处理失败",
      body: bridgeIssue
        ? "桥接未连接。家用电脑上的 VisionCraft 桥接没有启动，任务无法完成。"
        : "请稍后重试，或先查看案例墙了解能力边界。",
      tone: "failed"
    };
  }

  if (status === "ready") {
    return {
      title: "处理完成",
      body: "可拖动对比原图与结果。这是处理节点返回的真实输出。",
      tone: "ready"
    };
  }

  return {
    title: "等待上传",
    body: "先上传一张图片，指出要留下的目标，或先看案例。",
    tone: "idle"
  };
}

export function canStartRealtimeJob(worker, now = Date.now()) {
  return isWorkerOnline(worker, now);
}

export function shouldPollJob(job) {
  return job?.status === "queued" || job?.status === "processing" || job?.status === "generating";
}

export const JOB_STORAGE_KEY = "visioncraft.currentJobId";
export const SESSION_STORAGE_KEY = "visioncraft.session";

export function readStoredJobId(storage) {
  try {
    return String(storage?.getItem?.(JOB_STORAGE_KEY) || "");
  } catch {
    return "";
  }
}

export function writeStoredJobId(storage, jobId) {
  try {
    if (!jobId) storage?.removeItem?.(JOB_STORAGE_KEY);
    else storage?.setItem?.(JOB_STORAGE_KEY, String(jobId));
  } catch {
    // Ignore quota or private-mode failures.
  }
}

export function readStoredSession(storage) {
  try {
    const raw = storage?.getItem?.(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const token = String(parsed.token || "");
    const email = String(parsed.email || "");
    if (!token && !email) return null;
    const session = { token, email };
    if (parsed.id) session.id = parsed.id;
    return session;
  } catch {
    return null;
  }
}

export function writeStoredSession(storage, session) {
  try {
    if (!session || (typeof session === "object" && !session.token && !session.email)) {
      storage?.removeItem?.(SESSION_STORAGE_KEY);
      return;
    }
    storage?.setItem?.(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota or private-mode failures.
  }
}

export function queuedJobsOldestFirst(jobs = []) {
  return jobs
    .filter((job) => job?.status === "queued")
    .slice()
    .sort((left, right) => Date.parse(left.createdAt || 0) - Date.parse(right.createdAt || 0));
}

export function queuePosition(jobs, jobId) {
  const index = queuedJobsOldestFirst(jobs).findIndex((job) => job.id === jobId);
  return index < 0 ? 0 : index + 1;
}

export function featuredCase(cases = []) {
  return cases.find((item) => item.featured) || cases[0] || null;
}

export function hasDistinctPair(item) {
  return Boolean(item?.beforeImage && item?.afterImage && item.beforeImage !== item.afterImage);
}

export function normalizeJobPayload(payload = {}) {
  const job = payload.job || payload;
  const status = job.status || (payload.result ? "ready" : "queued");
  return {
    job: {
      id: job.id || payload.id || "",
      status,
      error: job.error || payload.error || "",
      workflowId: job.workflowId || "",
      styleId: job.styleId || "",
      presetId: job.presetId || "",
      targetPrompt: job.targetPrompt || "",
      queuePosition: Number(job.queuePosition || payload.queuePosition || 0),
      createdAt: job.createdAt || "",
      updatedAt: job.updatedAt || ""
    },
    result: status === "ready" ? payload.result || job.result || null : null
  };
}

function normalizeBatchItem(item = {}, index = 0) {
  const status = item.status || "queued";
  const result = item.result && typeof item.result === "object" ? item.result : null;
  const normalized = {
    uploadId: item.uploadId || "",
    status,
    index: Number.isInteger(item.index) ? item.index : index
  };
  if (status === "ready" && result) {
    normalized.result = {
      beforeUrl: result.beforeUrl || "",
      afterUrl: result.afterUrl || ""
    };
    if (result.id) normalized.result.id = result.id;
  }
  if (status === "failed") normalized.error = item.error || "处理失败。";
  return normalized;
}

export function normalizeBatchPayload(payload = {}, uploads = []) {
  const normalized = normalizeJobPayload(payload);
  const sourceItems = Array.isArray(payload.items) ? payload.items : [];
  const readyItems = Array.isArray(payload.result?.items) ? payload.result.items : [];
  const length = Math.max(sourceItems.length, readyItems.length, uploads.length);
  const items = Array.from({ length }, (_, index) => {
    const upload = uploads[index] || {};
    const source = sourceItems[index]
      || sourceItems.find((entry) => upload.id && entry?.uploadId === upload.id)
      || {};
    const ready = readyItems.find((entry) => entry?.uploadId && entry.uploadId === (source.uploadId || upload.id))
      || readyItems[index]
      || {};
    const merged = {
      ...ready,
      ...source,
      uploadId: source.uploadId || ready.uploadId || upload.id || "",
      result: source.result || ready.result || null,
      index
    };
    const item = normalizeBatchItem(merged, index);
    if (upload.name) item.name = upload.name;
    if (upload.dataUrl && !item.result?.beforeUrl) item.localBeforeUrl = upload.dataUrl;
    return item;
  });
  const parentFailed = normalized.job.status === "failed";
  return {
    ...normalized,
    items,
    batchResult: parentFailed || normalized.job.status === "ready" || items.some((item) => item.result || item.status === "failed")
      ? {
          id: payload.result?.id || normalized.job.id,
          items,
          selectedStyleId: normalized.job.styleId,
          selectedPresetId: normalized.job.presetId,
          parentFailed,
          error: normalized.job.error || ""
        }
      : null
  };
}
