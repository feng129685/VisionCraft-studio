# Web-First MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a browser-first VisionCraft MVP with user-facing upload flow, mode selection, before/after result review, and a local Node job API scaffold that can later deploy to `57.158.25.133`.

**Architecture:** Add a separate `web/` product shell and `server/` API scaffold inside the current repository without changing the existing Gradio/model workflow. The frontend talks to the backend through a small API client; the backend stores jobs in memory and uses a demo processing adapter so the full user flow is testable without GPU or external image APIs.

**Tech Stack:** Vanilla HTML/CSS/JavaScript, Node.js built-in HTTP server, Node `node:test`, PowerShell-friendly npm scripts.

---

## File Structure

- Create `package.json`: root scripts for web/server tests, build checks, and local dev.
- Create `web/index.html`: browser entry point.
- Create `web/src/app.js`: frontend state machine, rendering, event handling, API calls.
- Create `web/src/api.js`: small backend client used by the frontend.
- Create `web/src/product-data.js`: mode and export preset data.
- Create `web/src/styles.css`: user-facing responsive interface.
- Create `web/tests/product-data.test.mjs`: pure product data tests.
- Create `web/tests/app-state.test.mjs`: frontend reducer/state tests.
- Create `server/server.mjs`: Node HTTP API for health, config, uploads, jobs, results, and events.
- Create `server/job-store.mjs`: in-memory job and upload store.
- Create `server/demo-adapter.mjs`: deterministic demo processing adapter.
- Create `server/tests/job-store.test.mjs`: job lifecycle tests.
- Create `server/tests/server.test.mjs`: API contract tests.
- Create `scripts/verify-web-platform.mjs`: verifies required files and public markers exist.
- Modify `README.md`: add web-first MVP run and verification commands.
- Modify `docs/architecture.md`: document the new web/server layer.

## Task 1: Root Project Scripts

**Files:**
- Create: `package.json`

- [ ] **Step 1: Write the package manifest**

Create `package.json` with:

```json
{
  "name": "visioncraft-studio",
  "version": "0.5.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start:web": "node server/server.mjs",
    "test:web": "node --test web/tests/*.test.mjs",
    "test:server": "node --test server/tests/*.test.mjs",
    "test": "npm run test:web && npm run test:server",
    "verify:web": "node scripts/verify-web-platform.mjs"
  }
}
```

- [ ] **Step 2: Run script discovery**

Run: `npm run`

Expected: output lists `start:web`, `test:web`, `test:server`, `test`, and `verify:web`.

- [ ] **Step 3: Commit**

```powershell
git add package.json
git commit -m "chore: add web platform scripts"
```

## Task 2: Product Data And State Tests

**Files:**
- Create: `web/src/product-data.js`
- Create: `web/src/app-state.js`
- Create: `web/tests/product-data.test.mjs`
- Create: `web/tests/app-state.test.mjs`

- [ ] **Step 1: Write failing product data tests**

Create `web/tests/product-data.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { exportPresets, workflows } from "../src/product-data.js";

test("workflows expose the four product modes with product background first", () => {
  assert.equal(workflows.length, 4);
  assert.equal(workflows[0].id, "product-background");
  assert.deepEqual(
    workflows.map((workflow) => workflow.id),
    ["product-background", "batch-listing", "secondhand-cleanup", "clothing-tryon"]
  );
});

test("only implemented or demo-ready workflows can run in the first web MVP", () => {
  const runnable = workflows.filter((workflow) => workflow.runnable).map((workflow) => workflow.id);
  assert.deepEqual(runnable, ["product-background", "batch-listing", "secondhand-cleanup"]);
});

test("export presets include ecommerce delivery targets", () => {
  assert.deepEqual(
    exportPresets.map((preset) => preset.id),
    ["square", "taobao", "jd", "pdd", "xianyu", "xiaohongshu"]
  );
});
```

- [ ] **Step 2: Write failing app state tests**

Create `web/tests/app-state.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import {
  createInitialState,
  enterAsGuest,
  selectWorkflow,
  setUpload,
  startJob,
  finishJob,
  failJob
} from "../src/app-state.js";

test("guest entry moves the user from auth to mode selection", () => {
  const state = enterAsGuest(createInitialState());
  assert.equal(state.view, "mode-select");
  assert.equal(state.session.type, "guest");
  assert.equal(state.session.displayName, "Guest");
});

test("selecting a workflow opens the workbench", () => {
  const state = selectWorkflow(enterAsGuest(createInitialState()), "secondhand-cleanup");
  assert.equal(state.view, "workbench");
  assert.equal(state.selectedWorkflowId, "secondhand-cleanup");
});

test("upload and job lifecycle produces a completed result", () => {
  const uploaded = setUpload(selectWorkflow(enterAsGuest(createInitialState()), "product-background"), {
    name: "shoe.jpg",
    dataUrl: "data:image/jpeg;base64,abc"
  });
  const running = startJob(uploaded, { id: "job_1" });
  const finished = finishJob(running, {
    id: "result_1",
    beforeUrl: "data:image/jpeg;base64,abc",
    afterUrl: "data:image/svg+xml;base64,xyz",
    downloadUrl: "/results/result_1/download"
  });
  assert.equal(finished.job.status, "ready");
  assert.equal(finished.result.id, "result_1");
});

test("failed jobs keep upload context for retry", () => {
  const uploaded = setUpload(selectWorkflow(enterAsGuest(createInitialState()), "product-background"), {
    name: "bag.jpg",
    dataUrl: "data:image/jpeg;base64,abc"
  });
  const failed = failJob(startJob(uploaded, { id: "job_2" }), "Service unavailable");
  assert.equal(failed.job.status, "failed");
  assert.equal(failed.upload.name, "bag.jpg");
  assert.equal(failed.error, "Service unavailable");
});
```

- [ ] **Step 3: Run tests and verify they fail**

Run: `npm run test:web`

Expected: FAIL because `web/src/product-data.js` and `web/src/app-state.js` do not exist yet.

- [ ] **Step 4: Implement product data**

Create `web/src/product-data.js`:

```js
export const workflows = [
  {
    id: "product-background",
    title: "Product Background",
    shortTitle: "Background",
    tagline: "Turn an ordinary product photo into a clean listing image.",
    uploadLabel: "Upload one product photo",
    outputLabel: "Clean product image",
    status: "Ready",
    runnable: true,
    recommended: true
  },
  {
    id: "batch-listing",
    title: "Batch Listing",
    shortTitle: "Batch",
    tagline: "Prepare a group of listing photos with one visual style.",
    uploadLabel: "Upload multiple product photos",
    outputLabel: "Consistent listing set",
    status: "Demo-ready",
    runnable: true,
    recommended: false
  },
  {
    id: "secondhand-cleanup",
    title: "Secondhand Cleanup",
    shortTitle: "Secondhand",
    tagline: "Clean distracting backgrounds while preserving honest item detail.",
    uploadLabel: "Upload one secondhand item photo",
    outputLabel: "Cleaner resale image",
    status: "Ready",
    runnable: true,
    recommended: false
  },
  {
    id: "clothing-tryon",
    title: "Clothing Try-On",
    shortTitle: "Try-on",
    tagline: "Preview clothing on a person from person and garment images.",
    uploadLabel: "Person photo and garment photo",
    outputLabel: "Try-on preview",
    status: "Planned",
    runnable: false,
    recommended: false
  }
];

export const exportPresets = [
  { id: "square", label: "General Square", ratio: "1:1" },
  { id: "taobao", label: "Taobao Main Image", ratio: "1:1" },
  { id: "jd", label: "JD Product Image", ratio: "1:1" },
  { id: "pdd", label: "PDD Listing", ratio: "1:1" },
  { id: "xianyu", label: "Xianyu Resale", ratio: "4:5" },
  { id: "xiaohongshu", label: "Xiaohongshu Cover", ratio: "3:4" }
];

export function findWorkflow(workflowId) {
  return workflows.find((workflow) => workflow.id === workflowId) ?? workflows[0];
}
```

- [ ] **Step 5: Implement app state helpers**

Create `web/src/app-state.js`:

```js
import { workflows } from "./product-data.js";

export function createInitialState() {
  return {
    view: "auth",
    session: null,
    selectedWorkflowId: workflows[0].id,
    upload: null,
    job: null,
    result: null,
    error: ""
  };
}

export function enterAsGuest(state) {
  return {
    ...state,
    view: "mode-select",
    session: {
      type: "guest",
      displayName: "Guest",
      createdAt: new Date().toISOString()
    },
    error: ""
  };
}

export function selectWorkflow(state, workflowId) {
  return {
    ...state,
    view: "workbench",
    selectedWorkflowId: workflowId,
    job: null,
    result: null,
    error: ""
  };
}

export function setUpload(state, upload) {
  return {
    ...state,
    upload,
    job: null,
    result: null,
    error: ""
  };
}

export function startJob(state, job) {
  return {
    ...state,
    job: { ...job, status: "generating" },
    result: null,
    error: ""
  };
}

export function finishJob(state, result) {
  return {
    ...state,
    job: state.job ? { ...state.job, status: "ready" } : { status: "ready" },
    result,
    error: ""
  };
}

export function failJob(state, message) {
  return {
    ...state,
    job: state.job ? { ...state.job, status: "failed" } : { status: "failed" },
    error: message
  };
}
```

- [ ] **Step 6: Run tests and verify they pass**

Run: `npm run test:web`

Expected: PASS with both test files passing.

- [ ] **Step 7: Commit**

```powershell
git add web/src/product-data.js web/src/app-state.js web/tests/product-data.test.mjs web/tests/app-state.test.mjs
git commit -m "feat: add web product state"
```

## Task 3: Server Job API

**Files:**
- Create: `server/job-store.mjs`
- Create: `server/demo-adapter.mjs`
- Create: `server/server.mjs`
- Create: `server/tests/job-store.test.mjs`
- Create: `server/tests/server.test.mjs`

- [ ] **Step 1: Write failing job store tests**

Create `server/tests/job-store.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createJobStore } from "../job-store.mjs";

test("job store creates upload and job records", () => {
  const store = createJobStore();
  const upload = store.createUpload({ filename: "shoe.jpg", dataUrl: "data:image/jpeg;base64,abc" });
  const job = store.createJob({ uploadId: upload.id, workflowId: "product-background", presetId: "square" });
  assert.match(upload.id, /^upload_/);
  assert.match(job.id, /^job_/);
  assert.equal(job.status, "queued");
  assert.equal(job.workflowId, "product-background");
});

test("job store marks jobs ready with result metadata", () => {
  const store = createJobStore();
  const upload = store.createUpload({ filename: "shoe.jpg", dataUrl: "data:image/jpeg;base64,abc" });
  const job = store.createJob({ uploadId: upload.id, workflowId: "product-background", presetId: "square" });
  const result = store.completeJob(job.id, {
    beforeUrl: upload.dataUrl,
    afterUrl: "data:image/svg+xml;base64,xyz",
    downloadUrl: "/results/result_1/download"
  });
  assert.equal(store.getJob(job.id).status, "ready");
  assert.match(result.id, /^result_/);
  assert.equal(result.beforeUrl, upload.dataUrl);
});

test("job store records failed jobs with safe message", () => {
  const store = createJobStore();
  const upload = store.createUpload({ filename: "shoe.jpg", dataUrl: "data:image/jpeg;base64,abc" });
  const job = store.createJob({ uploadId: upload.id, workflowId: "product-background", presetId: "square" });
  store.failJob(job.id, "Processing adapter unavailable");
  assert.equal(store.getJob(job.id).status, "failed");
  assert.equal(store.getJob(job.id).error, "Processing adapter unavailable");
});
```

- [ ] **Step 2: Write failing server API tests**

Create `server/tests/server.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../server.mjs";

async function withServer(assertions) {
  const app = createServer();
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  const { port } = app.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await assertions(baseUrl);
  } finally {
    await new Promise((resolve) => app.close(resolve));
  }
}

test("health and config endpoints expose public product state", async () => {
  await withServer(async (baseUrl) => {
    const health = await fetch(`${baseUrl}/health`).then((response) => response.json());
    const config = await fetch(`${baseUrl}/config`).then((response) => response.json());
    assert.equal(health.ok, true);
    assert.equal(health.service, "visioncraft-web-platform");
    assert.equal(config.features.emailLogin, true);
    assert.equal(config.features.wechatLogin, false);
  });
});

test("upload and job endpoints complete a demo processing job", async () => {
  await withServer(async (baseUrl) => {
    const upload = await fetch(`${baseUrl}/uploads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filename: "shoe.jpg", dataUrl: "data:image/jpeg;base64,abc" })
    }).then((response) => response.json());

    const job = await fetch(`${baseUrl}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ uploadId: upload.upload.id, workflowId: "product-background", presetId: "square" })
    }).then((response) => response.json());

    const fetched = await fetch(`${baseUrl}/jobs/${job.job.id}`).then((response) => response.json());
    assert.equal(job.job.status, "ready");
    assert.equal(fetched.job.status, "ready");
    assert.match(job.result.afterUrl, /^data:image\/svg\+xml;base64,/);
  });
});

test("upload endpoint rejects non-image data URLs", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/uploads`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filename: "bad.txt", dataUrl: "data:text/plain;base64,abc" })
    });
    const payload = await response.json();
    assert.equal(response.status, 400);
    assert.equal(payload.ok, false);
  });
});
```

- [ ] **Step 3: Run server tests and verify they fail**

Run: `npm run test:server`

Expected: FAIL because server files do not exist yet.

- [ ] **Step 4: Implement job store**

Create `server/job-store.mjs`:

```js
function createId(prefix) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createJobStore() {
  const uploads = new Map();
  const jobs = new Map();
  const results = new Map();

  return {
    createUpload({ filename, dataUrl }) {
      const upload = {
        id: createId("upload"),
        filename,
        dataUrl,
        createdAt: new Date().toISOString()
      };
      uploads.set(upload.id, upload);
      return upload;
    },
    getUpload(uploadId) {
      return uploads.get(uploadId) ?? null;
    },
    createJob({ uploadId, workflowId, presetId }) {
      const job = {
        id: createId("job"),
        uploadId,
        workflowId,
        presetId,
        status: "queued",
        error: "",
        resultId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      jobs.set(job.id, job);
      return job;
    },
    getJob(jobId) {
      return jobs.get(jobId) ?? null;
    },
    listJobs() {
      return Array.from(jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    markRunning(jobId) {
      const job = jobs.get(jobId);
      if (!job) return null;
      job.status = "generating";
      job.updatedAt = new Date().toISOString();
      return job;
    },
    completeJob(jobId, resultInput) {
      const job = jobs.get(jobId);
      if (!job) return null;
      const result = {
        id: createId("result"),
        jobId,
        createdAt: new Date().toISOString(),
        ...resultInput
      };
      results.set(result.id, result);
      job.status = "ready";
      job.resultId = result.id;
      job.updatedAt = new Date().toISOString();
      return result;
    },
    failJob(jobId, message) {
      const job = jobs.get(jobId);
      if (!job) return null;
      job.status = "failed";
      job.error = message;
      job.updatedAt = new Date().toISOString();
      return job;
    },
    getResult(resultId) {
      return results.get(resultId) ?? null;
    }
  };
}
```

- [ ] **Step 5: Implement demo adapter**

Create `server/demo-adapter.mjs`:

```js
export function createDemoResult({ upload, workflowId, presetId }) {
  const title = workflowId === "secondhand-cleanup" ? "Clean resale scene" : "Listing-ready scene";
  const subtitle = `${presetId || "square"} export`;
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <defs>
    <linearGradient id="bg" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#f8faf7"/>
      <stop offset="0.55" stop-color="#dde9df"/>
      <stop offset="1" stop-color="#f3d6bd"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="900" fill="url(#bg)"/>
  <ellipse cx="610" cy="705" rx="310" ry="54" fill="#7e8f7d" opacity="0.18"/>
  <rect x="370" y="250" width="460" height="390" rx="52" fill="#fffdf8" stroke="#26342d" stroke-width="10"/>
  <circle cx="510" cy="430" r="74" fill="#b7d4bd"/>
  <rect x="590" y="375" width="130" height="160" rx="32" fill="#e8b678"/>
  <text x="600" y="115" text-anchor="middle" font-family="Georgia, serif" font-size="54" fill="#26342d">${title}</text>
  <text x="600" y="175" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" fill="#65756a">${subtitle}</text>
  <text x="600" y="805" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" fill="#65756a">Demo output for ${escapeXml(upload.filename)}</text>
</svg>`;
  return {
    beforeUrl: upload.dataUrl,
    afterUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
    downloadUrl: ""
  };
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
```

- [ ] **Step 6: Implement HTTP server**

Create `server/server.mjs`:

```js
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { createDemoResult } from "./demo-adapter.mjs";
import { createJobStore } from "./job-store.mjs";

const rootDir = normalize(join(fileURLToPath(import.meta.url), "..", ".."));
const webDir = join(rootDir, "web");
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

export function createServer({ store = createJobStore() } = {}) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname === "/health" && request.method === "GET") {
        return sendJson(response, 200, { ok: true, service: "visioncraft-web-platform", version: "0.5.0" });
      }
      if (url.pathname === "/config" && request.method === "GET") {
        return sendJson(response, 200, {
          ok: true,
          features: { emailLogin: true, wechatLogin: false, demoProcessing: true },
          limits: { maxUploadBytes: 8 * 1024 * 1024 }
        });
      }
      if (url.pathname === "/auth/email/request-code" && request.method === "POST") {
        const body = await readJson(request);
        if (!String(body.email || "").includes("@")) {
          return sendJson(response, 400, { ok: false, message: "Enter a valid email address." });
        }
        return sendJson(response, 200, { ok: true, expiresIn: 600, debugCode: "123456" });
      }
      if (url.pathname === "/auth/email/verify" && request.method === "POST") {
        const body = await readJson(request);
        if (body.code !== "123456") {
          return sendJson(response, 400, { ok: false, message: "Verification code is incorrect." });
        }
        return sendJson(response, 200, {
          ok: true,
          session: { type: "email", displayName: body.email, email: body.email, token: "demo-token" }
        });
      }
      if (url.pathname === "/uploads" && request.method === "POST") {
        const body = await readJson(request);
        if (!isImageDataUrl(body.dataUrl)) {
          return sendJson(response, 400, { ok: false, message: "Upload an image file." });
        }
        const upload = store.createUpload({ filename: body.filename || "upload.png", dataUrl: body.dataUrl });
        return sendJson(response, 200, { ok: true, upload });
      }
      if (url.pathname === "/jobs" && request.method === "POST") {
        const body = await readJson(request);
        const upload = store.getUpload(body.uploadId);
        if (!upload) {
          return sendJson(response, 404, { ok: false, message: "Upload was not found." });
        }
        const job = store.createJob({
          uploadId: body.uploadId,
          workflowId: body.workflowId || "product-background",
          presetId: body.presetId || "square"
        });
        store.markRunning(job.id);
        const result = store.completeJob(job.id, createDemoResult({ upload, workflowId: job.workflowId, presetId: job.presetId }));
        result.downloadUrl = `/results/${result.id}`;
        return sendJson(response, 200, { ok: true, job: store.getJob(job.id), result });
      }
      if (url.pathname === "/jobs" && request.method === "GET") {
        return sendJson(response, 200, { ok: true, jobs: store.listJobs() });
      }
      const jobMatch = url.pathname.match(/^\/jobs\/([^/]+)$/);
      if (jobMatch && request.method === "GET") {
        const job = store.getJob(jobMatch[1]);
        if (!job) return sendJson(response, 404, { ok: false, message: "Job was not found." });
        const result = job.resultId ? store.getResult(job.resultId) : null;
        return sendJson(response, 200, { ok: true, job, result });
      }
      const resultMatch = url.pathname.match(/^\/results\/([^/]+)$/);
      if (resultMatch && request.method === "GET") {
        const result = store.getResult(resultMatch[1]);
        if (!result) return sendJson(response, 404, { ok: false, message: "Result was not found." });
        return sendJson(response, 200, { ok: true, result });
      }
      if (url.pathname === "/events" && request.method === "POST") {
        await readJson(request);
        return sendJson(response, 202, { ok: true });
      }
      if (request.method === "GET") {
        return serveStatic(url.pathname, response);
      }
      return sendJson(response, 404, { ok: false, message: "Route was not found." });
    } catch {
      return sendJson(response, 500, { ok: false, message: "Service temporarily unavailable." });
    }
  });
}

async function serveStatic(pathname, response) {
  const relativePath = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(webDir, relativePath));
  if (!filePath.startsWith(webDir)) {
    return sendJson(response, 403, { ok: false, message: "Forbidden." });
  }
  try {
    const body = await readFile(filePath);
    response.writeHead(200, { "content-type": mimeTypes[extname(filePath)] || "application/octet-stream" });
    response.end(body);
  } catch {
    sendJson(response, 404, { ok: false, message: "File was not found." });
  }
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function isImageDataUrl(value) {
  return typeof value === "string" && /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5177);
  createServer().listen(port, "127.0.0.1", () => {
    console.log(`VisionCraft web platform running at http://127.0.0.1:${port}`);
  });
}
```

- [ ] **Step 7: Run server tests and verify they pass**

Run: `npm run test:server`

Expected: PASS with job store and server API tests passing.

- [ ] **Step 8: Commit**

```powershell
git add server/job-store.mjs server/demo-adapter.mjs server/server.mjs server/tests/job-store.test.mjs server/tests/server.test.mjs
git commit -m "feat: add web job api"
```

## Task 4: Web App UI

**Files:**
- Create: `web/index.html`
- Create: `web/src/api.js`
- Create: `web/src/app.js`
- Create: `web/src/styles.css`

- [ ] **Step 1: Implement API client**

Create `web/src/api.js`:

```js
export async function getConfig() {
  return requestJson("/config");
}

export async function uploadImage({ filename, dataUrl }) {
  return requestJson("/uploads", {
    method: "POST",
    body: JSON.stringify({ filename, dataUrl })
  });
}

export async function createJob({ uploadId, workflowId, presetId }) {
  return requestJson("/jobs", {
    method: "POST",
    body: JSON.stringify({ uploadId, workflowId, presetId })
  });
}

async function requestJson(path, options = {}) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const payload = await response.json();
  if (!response.ok || payload.ok === false) {
    throw new Error(payload.message || "Service temporarily unavailable.");
  }
  return payload;
}
```

- [ ] **Step 2: Implement HTML entry**

Create `web/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>VisionCraft Studio</title>
    <link rel="stylesheet" href="/src/styles.css">
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/app.js"></script>
  </body>
</html>
```

- [ ] **Step 3: Implement frontend app**

Create `web/src/app.js`:

```js
import { createJob, getConfig, uploadImage } from "./api.js";
import {
  createInitialState,
  enterAsGuest,
  failJob,
  finishJob,
  selectWorkflow,
  setUpload,
  startJob
} from "./app-state.js";
import { exportPresets, findWorkflow, workflows } from "./product-data.js";

let state = createInitialState();
const app = document.querySelector("#app");

render();
getConfig().catch(() => {});

function render() {
  if (state.view === "auth") return renderAuth();
  if (state.view === "mode-select") return renderModeSelect();
  return renderWorkbench();
}

function renderAuth() {
  app.innerHTML = `
    <main class="auth-screen">
      <section class="brand-panel">
        <p class="eyebrow">VisionCraft Studio</p>
        <h1>Listing-ready product images in a browser.</h1>
        <p class="lead">Upload a product photo, choose a seller workflow, compare the result, and download a clean image without installing a desktop app.</p>
        <div class="trust-row">
          <span>Web-first MVP</span>
          <span>Demo processing</span>
          <span>Server-ready jobs</span>
        </div>
      </section>
      <section class="entry-panel" aria-label="Sign in">
        <h2>Start creating</h2>
        <button class="primary-action" data-action="guest">Continue as guest</button>
        <button class="secondary-action" data-action="email">QQ email login demo</button>
        <button class="secondary-action" disabled>WeChat login planned</button>
      </section>
    </main>
  `;
  app.querySelector('[data-action="guest"]').addEventListener("click", () => {
    state = enterAsGuest(state);
    render();
  });
  app.querySelector('[data-action="email"]').addEventListener("click", () => {
    state = enterAsGuest(state);
    state.session = { ...state.session, type: "email", displayName: "demo@qq.com" };
    render();
  });
}

function renderModeSelect() {
  app.innerHTML = `
    <main class="mode-screen">
      <header class="topbar">
        <div>
          <p class="eyebrow">Choose a workflow</p>
          <h1>What do you want to prepare today?</h1>
        </div>
        <button class="text-button" data-action="logout">Log out</button>
      </header>
      <section class="mode-grid">
        ${workflows.map((workflow) => `
          <button class="mode-card" data-workflow="${workflow.id}" ${workflow.runnable ? "" : "disabled"}>
            <span class="status">${workflow.status}</span>
            <h2>${workflow.title}</h2>
            <p>${workflow.tagline}</p>
            <small>${workflow.uploadLabel} -> ${workflow.outputLabel}</small>
          </button>
        `).join("")}
      </section>
    </main>
  `;
  app.querySelector('[data-action="logout"]').addEventListener("click", () => {
    state = createInitialState();
    render();
  });
  app.querySelectorAll("[data-workflow]").forEach((button) => {
    button.addEventListener("click", () => {
      state = selectWorkflow(state, button.dataset.workflow);
      render();
    });
  });
}

function renderWorkbench() {
  const workflow = findWorkflow(state.selectedWorkflowId);
  app.innerHTML = `
    <main class="workbench">
      <header class="topbar">
        <div>
          <p class="eyebrow">${workflow.shortTitle}</p>
          <h1>${workflow.title}</h1>
        </div>
        <div class="topbar-actions">
          <button class="text-button" data-action="modes">Modes</button>
          <button class="text-button" data-action="logout">Log out</button>
        </div>
      </header>
      <section class="workspace-grid">
        <form class="upload-panel">
          <label class="dropzone">
            <input type="file" accept="image/*" data-upload hidden>
            <span>${state.upload ? state.upload.name : workflow.uploadLabel}</span>
          </label>
          <label class="field-label">Export target</label>
          <select data-preset>
            ${exportPresets.map((preset) => `<option value="${preset.id}">${preset.label} (${preset.ratio})</option>`).join("")}
          </select>
          <button class="primary-action" type="submit" ${state.upload ? "" : "disabled"}>Generate result</button>
          ${state.error ? `<p class="error">${state.error}</p>` : ""}
        </form>
        <section class="result-panel">
          ${renderResultPanel()}
        </section>
      </section>
    </main>
  `;
  app.querySelector('[data-action="modes"]').addEventListener("click", () => {
    state = { ...state, view: "mode-select" };
    render();
  });
  app.querySelector('[data-action="logout"]').addEventListener("click", () => {
    state = createInitialState();
    render();
  });
  app.querySelector("[data-upload]").addEventListener("change", handleUpload);
  app.querySelector(".upload-panel").addEventListener("submit", handleGenerate);
}

function renderResultPanel() {
  if (state.result) {
    return `
      <div class="compare">
        <img src="${state.result.afterUrl}" alt="Generated result">
        <div class="before-strip">
          <img src="${state.result.beforeUrl}" alt="Original upload">
        </div>
      </div>
      <a class="primary-action download-link" href="${state.result.afterUrl}" download="visioncraft-result.svg">Download result</a>
    `;
  }
  if (state.job?.status === "generating") {
    return `<div class="empty-state"><h2>Generating...</h2><p>Your image is moving through the demo processing adapter.</p></div>`;
  }
  return `<div class="empty-state"><h2>Result preview</h2><p>Upload an image and generate a result to compare before and after.</p></div>`;
}

function handleUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    state = setUpload(state, { name: file.name, dataUrl: reader.result });
    render();
  });
  reader.readAsDataURL(file);
}

async function handleGenerate(event) {
  event.preventDefault();
  if (!state.upload) return;
  try {
    state = startJob(state, { id: "pending" });
    render();
    const upload = await uploadImage({ filename: state.upload.name, dataUrl: state.upload.dataUrl });
    const presetId = app.querySelector("[data-preset]")?.value || "square";
    const jobPayload = await createJob({
      uploadId: upload.upload.id,
      workflowId: state.selectedWorkflowId,
      presetId
    });
    state = finishJob(state, jobPayload.result);
  } catch (error) {
    state = failJob(state, error.message);
  }
  render();
}
```

- [ ] **Step 4: Implement frontend styles**

Create `web/src/styles.css` with a quiet, user-facing style:

```css
:root {
  color-scheme: light;
  --ink: #26342d;
  --muted: #66756b;
  --paper: #fffdf8;
  --wash: #f4f0e8;
  --sage: #a9c8ad;
  --clay: #d8a064;
  --line: rgba(38, 52, 45, 0.14);
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  background: linear-gradient(135deg, #f8faf7 0%, #f4f0e8 52%, #f1dfcf 100%);
  color: var(--ink);
  font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
}

button,
input,
select {
  font: inherit;
}

button {
  cursor: pointer;
}

button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.auth-screen,
.mode-screen,
.workbench {
  width: min(1180px, calc(100% - 40px));
  margin: 0 auto;
  padding: 40px 0;
}

.auth-screen {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) 420px;
  gap: 28px;
  align-items: center;
}

.brand-panel,
.entry-panel,
.upload-panel,
.result-panel,
.mode-card {
  background: rgba(255, 253, 248, 0.82);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 24px 70px rgba(38, 52, 45, 0.1);
}

.brand-panel {
  padding: clamp(32px, 6vw, 76px);
}

.entry-panel,
.upload-panel,
.result-panel {
  padding: 28px;
}

.eyebrow {
  margin: 0 0 12px;
  color: #7b5d3e;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0;
  text-transform: uppercase;
}

h1,
h2,
p {
  margin-top: 0;
}

h1 {
  max-width: 760px;
  font-family: Georgia, "Times New Roman", serif;
  font-size: clamp(2.25rem, 6vw, 5.6rem);
  line-height: 0.95;
  letter-spacing: 0;
}

.lead {
  max-width: 680px;
  color: var(--muted);
  font-size: 1.12rem;
  line-height: 1.8;
}

.trust-row,
.topbar-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.trust-row span,
.status {
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 7px 11px;
  background: rgba(255, 255, 255, 0.55);
  color: var(--muted);
  font-size: 0.85rem;
}

.primary-action,
.secondary-action,
.text-button {
  min-height: 44px;
  border-radius: 8px;
  border: 1px solid var(--line);
}

.primary-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  background: var(--ink);
  color: white;
  text-decoration: none;
  font-weight: 700;
}

.secondary-action,
.text-button {
  width: 100%;
  margin-top: 10px;
  background: white;
  color: var(--ink);
}

.text-button {
  width: auto;
  margin-top: 0;
  padding: 0 16px;
}

.topbar {
  display: flex;
  justify-content: space-between;
  gap: 18px;
  align-items: flex-start;
  margin-bottom: 24px;
}

.topbar h1 {
  font-size: clamp(2rem, 4vw, 4rem);
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.mode-card {
  min-height: 270px;
  padding: 22px;
  text-align: left;
}

.mode-card h2 {
  margin-top: 28px;
  font-family: Georgia, "Times New Roman", serif;
}

.mode-card p,
.mode-card small,
.empty-state p {
  color: var(--muted);
  line-height: 1.65;
}

.workspace-grid {
  display: grid;
  grid-template-columns: 380px minmax(0, 1fr);
  gap: 18px;
}

.dropzone {
  display: grid;
  place-items: center;
  min-height: 220px;
  margin-bottom: 18px;
  border: 1.5px dashed rgba(38, 52, 45, 0.28);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.56);
  color: var(--muted);
  text-align: center;
}

.field-label {
  display: block;
  margin-bottom: 8px;
  color: var(--muted);
  font-size: 0.9rem;
}

select {
  width: 100%;
  height: 44px;
  margin-bottom: 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: white;
  color: var(--ink);
  padding: 0 12px;
}

.result-panel {
  min-height: 520px;
}

.empty-state {
  display: grid;
  min-height: 460px;
  place-items: center;
  text-align: center;
}

.compare {
  position: relative;
  overflow: hidden;
  min-height: 470px;
  border-radius: 8px;
  background: #e8ece4;
}

.compare img {
  width: 100%;
  height: 100%;
  min-height: 470px;
  object-fit: cover;
  display: block;
}

.before-strip {
  position: absolute;
  inset: 0 auto 0 0;
  width: 42%;
  overflow: hidden;
  border-right: 3px solid white;
  box-shadow: 12px 0 24px rgba(38, 52, 45, 0.16);
}

.before-strip img {
  width: calc(100% / 0.42);
  max-width: none;
}

.download-link {
  margin-top: 16px;
}

.error {
  color: #a33f32;
  margin-bottom: 0;
}

@media (max-width: 900px) {
  .auth-screen,
  .workspace-grid {
    grid-template-columns: 1fr;
  }

  .mode-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 620px) {
  .auth-screen,
  .mode-screen,
  .workbench {
    width: min(100% - 24px, 1180px);
    padding: 20px 0;
  }

  .mode-grid,
  .topbar {
    grid-template-columns: 1fr;
    display: grid;
  }

  h1 {
    font-size: 2.25rem;
  }
}
```

- [ ] **Step 5: Run frontend tests**

Run: `npm run test:web`

Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add web/index.html web/src/api.js web/src/app.js web/src/styles.css
git commit -m "feat: add web mvp interface"
```

## Task 5: Verification Script And Documentation

**Files:**
- Create: `scripts/verify-web-platform.mjs`
- Modify: `README.md`
- Modify: `docs/architecture.md`

- [ ] **Step 1: Create verification script**

Create `scripts/verify-web-platform.mjs`:

```js
import { readFile } from "node:fs/promises";

const requiredFiles = [
  "web/index.html",
  "web/src/app.js",
  "web/src/api.js",
  "web/src/app-state.js",
  "web/src/product-data.js",
  "web/src/styles.css",
  "server/server.mjs",
  "server/job-store.mjs",
  "server/demo-adapter.mjs"
];

const requiredMarkers = [
  ["web/index.html", "VisionCraft Studio"],
  ["web/src/app.js", "Continue as guest"],
  ["web/src/app.js", "WeChat login planned"],
  ["web/src/styles.css", ".before-strip"],
  ["server/server.mjs", "/uploads"],
  ["server/server.mjs", "/jobs"]
];

for (const file of requiredFiles) {
  await readFile(file, "utf-8");
}

for (const [file, marker] of requiredMarkers) {
  const content = await readFile(file, "utf-8");
  if (!content.includes(marker)) {
    throw new Error(`${file} is missing marker: ${marker}`);
  }
}

console.log(`Verified ${requiredFiles.length} web platform files and ${requiredMarkers.length} public markers.`);
```

- [ ] **Step 2: Update README**

Add this section after Quick Start:

```md
## Web-First MVP

The repository now includes a browser-first product shell that is separate from the original Gradio workbench.

Run the web MVP:

```powershell
npm install
npm run start:web
```

Then open:

```text
http://127.0.0.1:5177
```

Verify the web layer:

```powershell
npm test
npm run verify:web
```

The first web backend uses a deterministic demo adapter. It proves login, mode selection, upload, job creation, before/after review, and download states without requiring GPU model setup.
```

- [ ] **Step 3: Update architecture docs**

Append to `docs/architecture.md`:

```md
## Web-first platform layer

The repository also contains a browser-first product layer:

| Area | Path | Role |
| --- | --- | --- |
| Web MVP | `web/` | User-facing login, mode selection, upload, before/after review, and download flow |
| Web API | `server/` | Health, config, upload, job, result, and event endpoints |
| Demo adapter | `server/demo-adapter.mjs` | Deterministic processing result for browser-first verification |

This layer does not replace the Gradio workbench. It creates a product-facing route that can later deploy behind `57.158.25.133` and connect to external image APIs, a local VisionCraft bridge, or a GPU worker through an adapter boundary.
```

- [ ] **Step 4: Run verification**

Run:

```powershell
npm test
npm run verify:web
python -m unittest tests.test_visioncraft_core
```

Expected:

- Node web tests pass.
- Node server tests pass.
- Web platform marker verification passes.
- Existing Python regression tests pass or report only pre-existing environment/model dependency issues.

- [ ] **Step 5: Commit**

```powershell
git add scripts/verify-web-platform.mjs README.md docs/architecture.md
git commit -m "docs: document web first mvp"
```

## Task 6: Runtime Smoke Test

**Files:**
- No new files unless a defect is found.

- [ ] **Step 1: Start the local web server**

Run: `npm run start:web`

Expected: terminal prints `VisionCraft web platform running at http://127.0.0.1:5177`.

- [ ] **Step 2: Verify API endpoints**

Run in another shell:

```powershell
curl.exe http://127.0.0.1:5177/health
curl.exe http://127.0.0.1:5177/config
```

Expected: both return JSON with `"ok":true`.

- [ ] **Step 3: Open the browser page**

Open `http://127.0.0.1:5177`.

Expected:

- Auth screen is visible.
- Guest entry works.
- Mode selection shows four workflows.
- Workbench upload panel is visible.
- Result panel is user-facing and has no technical stack wording.

- [ ] **Step 4: Run final verification**

Run:

```powershell
npm test
npm run verify:web
```

Expected: PASS.

- [ ] **Step 5: Commit any smoke-test fixes**

If no fixes are needed, do not create an empty commit. If fixes are needed:

```powershell
git add <changed-files>
git commit -m "fix: polish web mvp smoke path"
```

