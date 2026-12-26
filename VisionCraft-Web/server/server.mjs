import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  findUserByEmail,
  hashPassword,
  makeSessionToken,
  normalizeEmail,
  parseBearerToken,
  publicUser,
  resolveSession,
  verifyPassword
} from "./auth.mjs";

const DEFAULT_PORT = Number(process.env.PORT || 3060);
const SERVICE_VERSION = "0.5.1";
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const WORKER_ONLINE_MS = 45_000;
const ROOT = dirname(fileURLToPath(import.meta.url));

function jsonResponse(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Worker-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
  });
  res.end(body);
}

function notFound(res, message = "File was not found.") {
  jsonResponse(res, 404, { ok: false, message });
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

async function readJsonFile(path, fallback) {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJsonFile(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function readBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error("请求内容过大。"), { status: 413 });
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isWorkerOnline(worker, now = Date.now()) {
  const seen = Date.parse(worker?.lastSeenAt || "");
  return Number.isFinite(seen) && now - seen <= WORKER_ONLINE_MS;
}

function queuedJobsOldestFirst(jobs = []) {
  return jobs
    .filter((job) => job?.status === "queued")
    .slice()
    .sort((left, right) => Date.parse(left.createdAt || 0) - Date.parse(right.createdAt || 0));
}

function isBatchJob(job) {
  return Array.isArray(job?.items);
}

function nextQueuedItem(job) {
  if (!isBatchJob(job)) return null;
  return job.items.find((item) => item?.status === "queued") || null;
}

function oldestOpenBatch(jobs = []) {
  return jobs
    .filter((job) => isBatchJob(job) && (job.status === "queued" || job.status === "processing") && nextQueuedItem(job))
    .slice()
    .sort((left, right) => Date.parse(left.createdAt || 0) - Date.parse(right.createdAt || 0))[0] || null;
}

function publicItems(items = []) {
  return items.map((item) => {
    const view = { uploadId: item.uploadId, status: item.status };
    if (item.status === "ready" && item.result) view.result = item.result;
    if (item.status === "failed") view.error = item.error || "处理失败。";
    return view;
  });
}

function resolveBatchItem(job, body) {
  if (!isBatchJob(job)) return { error: "not-batch" };
  const hasUpload = typeof body.uploadId === "string" && body.uploadId;
  const hasIndex = Number.isInteger(body.itemIndex);
  if (hasUpload === hasIndex) {
    return { error: "missing", message: "完成批量任务时必须指定一张图片或一个序号。" };
  }
  if (hasIndex && (body.itemIndex < 0 || body.itemIndex >= job.items.length)) {
    return { error: "missing", message: "找不到这张批量图片。" };
  }
  const item = hasUpload
    ? job.items.find((entry) => entry.uploadId === body.uploadId)
    : job.items[body.itemIndex];
  if (!item) return { error: "missing", message: "找不到这张批量图片。" };
  return { item };
}

function queuePositionFor(jobs, jobId) {
  const index = queuedJobsOldestFirst(jobs).findIndex((job) => job.id === jobId);
  return index < 0 ? 0 : index + 1;
}

function publicJob(job, jobs = []) {
  return {
    id: job.id,
    uploadId: job.uploadId,
    uploadIds: job.uploadIds || [],
    workflowId: job.workflowId,
    presetId: job.presetId,
    styleId: job.styleId,
    targetPrompt: job.targetPrompt,
    status: job.status,
    error: job.error || "",
    queuePosition: job.status === "queued" ? queuePositionFor(jobs, job.id) : 0,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  };
}

export function createVisionCraftWebServer({ dataDir, env = process.env } = {}) {
  const storeDir = resolve(dataDir || env.DATA_DIR || join(ROOT, "..", "server-data"));
  const paths = {
    uploads: join(storeDir, "uploads.json"),
    jobs: join(storeDir, "jobs.json"),
    projects: join(storeDir, "projects.json"),
    templates: join(storeDir, "store-templates.json"),
    worker: join(storeDir, "worker.json"),
    users: join(storeDir, "users.json"),
    sessions: join(storeDir, "sessions.json")
  };

  async function loadStore() {
    const [uploads, jobs, projects, templates, worker, users, sessions] = await Promise.all([
      readJsonFile(paths.uploads, []),
      readJsonFile(paths.jobs, []),
      readJsonFile(paths.projects, []),
      readJsonFile(paths.templates, []),
      readJsonFile(paths.worker, { lastSeenAt: null, device: "", message: "", bridgeReady: false }),
      readJsonFile(paths.users, []),
      readJsonFile(paths.sessions, [])
    ]);
    return { uploads, jobs, projects, templates, worker, users, sessions };
  }

  async function savePart(name, value) {
    await writeJsonFile(paths[name], value);
  }

  function workerPayload(worker) {
    const online = isWorkerOnline(worker);
    return {
      ok: true,
      worker: {
        ...worker,
        online,
        queuedCount: Number(worker.queuedCount || 0),
        processingCount: Number(worker.processingCount || 0),
        message: online
          ? worker.message || "处理节点在线，可真实提取目标并复原背景。"
          : "处理节点离线。新任务会排队，不会生成演示图。"
      }
    };
  }

  function decorateWorker(worker, jobs) {
    return {
      ...worker,
      queuedCount: jobs.filter((job) => job.status === "queued").length,
      processingCount: jobs.filter((job) => job.status === "processing").length
    };
  }

  function currentAuth(req, store) {
    return resolveSession(store, parseBearerToken(req.headers.authorization));
  }

  function requireUser(req, res, store) {
    const auth = currentAuth(req, store);
    if (!auth) {
      jsonResponse(res, 401, { ok: false, message: "请先登录。" });
      return null;
    }
    return auth.user;
  }

  async function issueSession(store, user) {
    const token = makeSessionToken();
    store.sessions.unshift({
      token,
      userId: user.id,
      createdAt: new Date().toISOString()
    });
    await savePart("sessions", store.sessions);
    return token;
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "OPTIONS") {
        jsonResponse(res, 200, { ok: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/health") {
        jsonResponse(res, 200, {
          ok: true,
          service: "visioncraft-web-platform",
          version: SERVICE_VERSION
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/config") {
        jsonResponse(res, 200, {
          ok: true,
          features: {
            emailLogin: true,
            wechatLogin: false,
            demoProcessing: false,
            localWorker: true
          },
          limits: { maxUploadBytes: 8 * 1024 * 1024 },
          processing: {
            mode: "local-worker",
            note: "图像处理只在家用电脑的 VisionCraft worker 上运行。"
          }
        });
        return;
      }

      const store = await loadStore();

      if (req.method === "POST" && url.pathname === "/auth/register") {
        const body = await readBody(req);
        const email = normalizeEmail(body.email);
        const password = String(body.password || "");
        if (!email || !password) {
          jsonResponse(res, 400, { ok: false, message: "请填写邮箱和密码。" });
          return;
        }
        if (password.length < 8) {
          jsonResponse(res, 400, { ok: false, message: "密码至少 8 位。" });
          return;
        }
        if (findUserByEmail(store.users, email)) {
          jsonResponse(res, 409, { ok: false, message: "这个邮箱已经注册过了。" });
          return;
        }
        const now = new Date().toISOString();
        const user = {
          id: makeId("user"),
          email,
          passwordHash: await hashPassword(password),
          createdAt: now
        };
        store.users.unshift(user);
        await savePart("users", store.users);
        const token = await issueSession(store, user);
        jsonResponse(res, 200, { ok: true, user: publicUser(user), token });
        return;
      }

      if (req.method === "POST" && url.pathname === "/auth/login") {
        const body = await readBody(req);
        const email = normalizeEmail(body.email);
        const password = String(body.password || "");
        if (!email || !password) {
          jsonResponse(res, 400, { ok: false, message: "请填写邮箱和密码。" });
          return;
        }
        const user = findUserByEmail(store.users, email);
        if (!user || !(await verifyPassword(password, user.passwordHash))) {
          jsonResponse(res, 401, { ok: false, message: "邮箱或密码不正确。" });
          return;
        }
        const token = await issueSession(store, user);
        jsonResponse(res, 200, { ok: true, user: publicUser(user), token });
        return;
      }

      if (req.method === "GET" && url.pathname === "/auth/me") {
        const user = requireUser(req, res, store);
        if (!user) return;
        jsonResponse(res, 200, { ok: true, user: publicUser(user) });
        return;
      }

      if (req.method === "POST" && url.pathname === "/auth/logout") {
        const token = parseBearerToken(req.headers.authorization);
        const auth = resolveSession(store, token);
        if (!auth) {
          jsonResponse(res, 401, { ok: false, message: "请先登录。" });
          return;
        }
        store.sessions = store.sessions.filter((item) => item.token !== token);
        await savePart("sessions", store.sessions);
        jsonResponse(res, 200, { ok: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/worker/status") {
        jsonResponse(res, 200, workerPayload(decorateWorker(store.worker, store.jobs)));
        return;
      }

      if (req.method === "POST" && url.pathname === "/worker/heartbeat") {
        const body = await readBody(req);
        const worker = {
          lastSeenAt: new Date().toISOString(),
          device: body.device || store.worker.device || "",
          message: body.message || "处理节点心跳正常。",
          bridgeReady: Boolean(body.bridgeReady)
        };
        await savePart("worker", worker);
        jsonResponse(res, 200, workerPayload(worker));
        return;
      }

      if (req.method === "POST" && url.pathname === "/uploads") {
        const user = requireUser(req, res, store);
        if (!user) return;
        const body = await readBody(req);
        if (!body.dataUrl) {
          jsonResponse(res, 400, { ok: false, message: "缺少图片数据。" });
          return;
        }
        const upload = {
          id: makeId("upload"),
          userId: user.id,
          filename: body.filename || "upload.png",
          dataUrl: body.dataUrl,
          createdAt: new Date().toISOString()
        };
        store.uploads.unshift(upload);
        await savePart("uploads", store.uploads.slice(0, 80));
        jsonResponse(res, 200, { ok: true, upload: { id: upload.id, filename: upload.filename } });
        return;
      }

      if (req.method === "POST" && url.pathname === "/jobs") {
        const user = requireUser(req, res, store);
        if (!user) return;
        const body = await readBody(req);
        const upload = store.uploads.find((item) => item.id === body.uploadId && item.userId === user.id);
        if (!upload) {
          jsonResponse(res, 400, { ok: false, message: "找不到属于当前账号的上传文件，请重新选择图片。" });
          return;
        }
        const now = new Date().toISOString();
        const job = {
          id: makeId("job"),
          userId: user.id,
          uploadId: upload.id,
          workflowId: body.workflowId || "product-background",
          presetId: body.presetId || "square",
          styleId: body.styleId || "clean-studio",
          targetPrompt: body.targetPrompt || "前景主体",
          status: "queued",
          error: "",
          result: null,
          createdAt: now,
          updatedAt: now
        };
        store.jobs.unshift(job);
        await savePart("jobs", store.jobs.slice(0, 120));
        jsonResponse(res, 200, { ok: true, job: publicJob(job, store.jobs), result: null });
        return;
      }

      if (req.method === "POST" && url.pathname === "/batch-jobs") {
        const user = requireUser(req, res, store);
        if (!user) return;
        const body = await readBody(req);
        const uploadIds = Array.isArray(body.uploadIds) ? body.uploadIds.filter((id) => typeof id === "string" && id) : [];
        if (uploadIds.length < 1 || uploadIds.length > 20 || uploadIds.length !== (Array.isArray(body.uploadIds) ? body.uploadIds.length : 0)) {
          jsonResponse(res, 400, { ok: false, message: "请提交 1 到 20 张已上传图片。" });
          return;
        }
        if (new Set(uploadIds).size !== uploadIds.length) {
          jsonResponse(res, 400, { ok: false, message: "同一张图片不能重复加入批量任务。" });
          return;
        }
        const owned = uploadIds.map((id) => store.uploads.find((item) => item.id === id && item.userId === user.id));
        if (owned.some((item) => !item)) {
          jsonResponse(res, 400, { ok: false, message: "只能提交你自己已上传的图片。" });
          return;
        }
        const now = new Date().toISOString();
        const items = uploadIds.map((uploadId) => ({ uploadId, status: "queued" }));
        const job = {
          id: makeId("batch"),
          userId: user.id,
          uploadIds,
          items,
          workflowId: body.workflowId || "batch-listing",
          presetId: body.presetId || "square",
          styleId: body.styleId || "clean-studio",
          targetPrompt: body.targetPrompt || "前景主体",
          status: "queued",
          error: "",
          result: null,
          createdAt: now,
          updatedAt: now
        };
        store.jobs.unshift(job);
        await savePart("jobs", store.jobs.slice(0, 120));
        jsonResponse(res, 200, {
          ok: true,
          job: publicJob(job, store.jobs),
          batch: publicJob(job, store.jobs),
          items,
          result: null
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/jobs") {
        const user = requireUser(req, res, store);
        if (!user) return;
        const jobs = store.jobs
          .filter((job) => job.userId === user.id)
          .slice()
          .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0))
          .map((job) => publicJob(job, store.jobs));
        jsonResponse(res, 200, { ok: true, jobs });
        return;
      }

      const jobMatch = url.pathname.match(/^\/jobs\/([^/]+)$/);
      if (req.method === "GET" && jobMatch) {
        const user = requireUser(req, res, store);
        if (!user) return;
        const job = store.jobs.find((item) => item.id === decodeURIComponent(jobMatch[1]));
        if (!job || job.userId !== user.id) {
          notFound(res, "找不到这个任务。");
          return;
        }
        jsonResponse(res, 200, {
          ok: true,
          job: publicJob(job, store.jobs),
          ...(isBatchJob(job) ? { items: publicItems(job.items) } : {}),
          result: job.status === "ready" ? job.result : null,
          error: job.error || ""
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/worker/jobs/claim") {
        const openBatch = oldestOpenBatch(store.jobs);
        const oldestQueued = queuedJobsOldestFirst(store.jobs)[0];
        const job = openBatch && (!oldestQueued || Date.parse(openBatch.createdAt || 0) <= Date.parse(oldestQueued.createdAt || 0))
          ? openBatch
          : oldestQueued;
        if (!job) {
          jsonResponse(res, 200, { ok: true, job: null });
          return;
        }
        const now = new Date().toISOString();
        if (isBatchJob(job)) {
          const item = nextQueuedItem(job);
          if (!item) {
            jsonResponse(res, 200, { ok: true, job: null });
            return;
          }
          item.status = "processing";
          job.status = "processing";
          job.updatedAt = now;
          await savePart("jobs", store.jobs);
          const upload = store.uploads.find((entry) => entry.id === item.uploadId) || null;
          jsonResponse(res, 200, {
            ok: true,
            job,
            item: { uploadId: item.uploadId, index: job.items.indexOf(item), status: item.status },
            uploads: upload ? [upload] : []
          });
          return;
        }
        job.status = "processing";
        job.updatedAt = now;
        await savePart("jobs", store.jobs);
        const uploads = store.uploads.filter((item) => item.id === job.uploadId);
        jsonResponse(res, 200, { ok: true, job, uploads });
        return;
      }

      const completeMatch = url.pathname.match(/^\/worker\/jobs\/([^/]+)\/complete$/);
      if (req.method === "POST" && completeMatch) {
        const body = await readBody(req);
        const job = store.jobs.find((item) => item.id === decodeURIComponent(completeMatch[1]));
        if (!job) {
          notFound(res, "找不到这个任务。");
          return;
        }
        if (isBatchJob(job)) {
          const resolved = resolveBatchItem(job, body);
          if (resolved.error === "missing") {
            jsonResponse(res, 400, { ok: false, message: resolved.message });
            return;
          }
          const item = resolved.item;
          if (item.status !== "processing") {
            jsonResponse(res, 409, { ok: false, message: "这张图片不能重复完成。" });
            return;
          }
          if (body.status === "failed" || body.error) {
            item.status = "failed";
            item.error = body.error || "处理失败。";
            delete item.result;
            job.status = "failed";
            job.error = item.error;
            job.result = null;
          } else if (!body.result?.afterUrl) {
            jsonResponse(res, 400, { ok: false, message: "完成任务时必须提供真实结果图。" });
            return;
          } else {
            item.status = "ready";
            item.result = body.result;
            delete item.error;
            if (job.items.every((entry) => entry.status === "ready" && entry.result?.afterUrl)) {
              job.status = "ready";
              job.error = "";
              job.result = {
                id: `result_${job.id}`,
                items: job.items.map((entry) => ({
                  uploadId: entry.uploadId,
                  result: entry.result
                }))
              };
            } else {
              job.status = "processing";
              job.result = null;
            }
          }
          job.updatedAt = new Date().toISOString();
          await savePart("jobs", store.jobs);
          jsonResponse(res, 200, {
            ok: true,
            job: publicJob(job, store.jobs),
            items: publicItems(job.items),
            result: job.status === "ready" ? job.result : null
          });
          return;
        }
        if (job.status !== "processing") {
          jsonResponse(res, 409, { ok: false, message: "这个任务不能重复完成。" });
          return;
        }
        if (body.status === "failed" || body.error) {
          job.status = "failed";
          job.error = body.error || "处理失败。";
          job.result = null;
        } else if (!body.result?.afterUrl) {
          jsonResponse(res, 400, { ok: false, message: "完成任务时必须提供真实结果图。" });
          return;
        } else {
          job.status = "ready";
          job.error = "";
          job.result = body.result;
        }
        job.updatedAt = new Date().toISOString();
        await savePart("jobs", store.jobs);
        jsonResponse(res, 200, { ok: true, job: publicJob(job, store.jobs), result: job.result });
        return;
      }

      if (req.method === "GET" && url.pathname === "/projects") {
        jsonResponse(res, 200, { ok: true, projects: store.projects });
        return;
      }

      if (req.method === "POST" && url.pathname === "/projects") {
        const body = await readBody(req);
        const project = { ...body, id: body.id || makeId("project"), createdAt: body.createdAt || new Date().toISOString() };
        store.projects = [project, ...store.projects.filter((item) => item.id !== project.id)].slice(0, 40);
        await savePart("projects", store.projects);
        jsonResponse(res, 200, { ok: true, project });
        return;
      }

      const downloadMatch = url.pathname.match(/^\/projects\/([^/]+)\/downloads$/);
      if (req.method === "POST" && downloadMatch) {
        const project = store.projects.find((item) => item.id === decodeURIComponent(downloadMatch[1]));
        if (!project) {
          notFound(res, "找不到这个项目。");
          return;
        }
        project.downloads = [{ targetId: (await readBody(req)).targetId, createdAt: new Date().toISOString() }, ...(project.downloads || [])].slice(0, 12);
        await savePart("projects", store.projects);
        jsonResponse(res, 200, { ok: true, project });
        return;
      }

      if (req.method === "GET" && url.pathname === "/store-templates") {
        jsonResponse(res, 200, { ok: true, templates: store.templates });
        return;
      }

      if (req.method === "POST" && url.pathname === "/store-templates") {
        const body = await readBody(req);
        const template = { ...body, id: body.id || makeId("template"), custom: true };
        store.templates = [template, ...store.templates.filter((item) => item.id !== template.id)].slice(0, 24);
        await savePart("templates", store.templates);
        jsonResponse(res, 200, { ok: true, template });
        return;
      }

      if (req.method === "GET" && url.pathname === "/insights") {
        jsonResponse(res, 200, {
          ok: true,
          insights: {
            totals: {
              projects: store.projects.length,
              templates: store.templates.length,
              downloads: store.projects.reduce((sum, item) => sum + (item.downloads?.length || 0), 0),
              averageQuality: 0
            },
            topStyles: [],
            topDownloads: [],
            topTemplates: [],
            watchIssues: [],
            recommendations: [
              "先查看案例墙，再决定是否提交真实处理任务。",
              "处理节点离线时任务会排队，不会生成演示图。"
            ]
          }
        });
        return;
      }

      notFound(res);
    } catch (error) {
      jsonResponse(res, error.status || 500, { ok: false, message: error.message || "服务暂时不可用。" });
    }
  });

  return server;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const server = createVisionCraftWebServer();
  server.listen(DEFAULT_PORT, "127.0.0.1", () => {
    process.stdout.write(`VisionCraft web platform listening on http://127.0.0.1:${DEFAULT_PORT}\n`);
  });
}
