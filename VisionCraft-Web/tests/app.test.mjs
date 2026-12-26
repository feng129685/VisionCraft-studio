import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  WORKER_ONLINE_MS,
  canStartRealtimeJob,
  describeJobStatus,
  describeWorkerStatus,
  featuredCase,
  hasDistinctPair,
  isWorkerOnline,
  jobTimeline,
  normalizeBatchPayload,
  normalizeJobPayload,
  queuePosition,
  queuedJobsOldestFirst,
  readStoredJobId,
  readStoredSession,
  shouldPollJob,
  writeStoredJobId,
  writeStoredSession
} from "../src/processing-logic.js";
import { betaGuide, caseStudies, workflows } from "../src/product-data.js";
import { appendBatchUploads, createInitialState, failJob, queueJob, setWorker, signIn, signOut } from "../src/app-state.js";
import { AUTH_MIN_PASSWORD_LENGTH, authStepContent, getAuthStepAfter, isAuthPasswordValid, isValidAuthEmail } from "../src/auth-flow.js";

const now = Date.parse("2026-09-15T01:00:00.000Z");

assert.equal(WORKER_ONLINE_MS, 45_000);
assert.equal(isWorkerOnline({ lastSeenAt: "2026-09-15T00:59:50.000Z" }, now), true);
assert.equal(isWorkerOnline({ lastSeenAt: "2026-09-15T00:58:00.000Z" }, now), false);

const offline = describeWorkerStatus({ lastSeenAt: null }, now);
assert.match(offline.label, /离线/);

const queued = describeJobStatus({ status: "queued", queuePosition: 2 }, { lastSeenAt: null }, now);
assert.match(queued.title, /排队/);
assert.match(queued.body, /第 2 位/);

const waiting = jobTimeline({ status: "queued" }, { lastSeenAt: null }, now);
assert.equal(waiting.active, "queue");
assert.equal(waiting.paused, true);
const extracting = jobTimeline({ status: "processing" }, { lastSeenAt: "2026-09-15T00:59:50.000Z" }, now);
assert.equal(extracting.active, "extract");
assert.equal(extracting.paused, false);
const failedMidway = jobTimeline({ status: "failed" }, { lastSeenAt: "2026-09-15T00:59:50.000Z" }, now);
assert.equal(failedMidway.active, "extract");

const failedGeneric = describeJobStatus({ status: "failed" }, { lastSeenAt: null }, now);
assert.match(failedGeneric.body, /重试/);
assert.equal(/桥接未连接/.test(failedGeneric.body), false);
const failedBridge = describeJobStatus(
  { status: "failed", error: "处理节点在线，但本机 VisionCraft 桥接未启动。" },
  { lastSeenAt: null },
  now
);
assert.match(failedBridge.body, /桥接未连接/);
const failedBridgeEn = describeJobStatus(
  { status: "failed", error: "bridge is not ready" },
  { lastSeenAt: null },
  now
);
assert.match(failedBridgeEn.body, /桥接未连接/);

assert.equal(shouldPollJob({ status: "queued" }), true);
assert.equal(canStartRealtimeJob({ lastSeenAt: null }, now), false);

const normalized = normalizeJobPayload({
  job: { id: "job_1", status: "queued", queuePosition: 1 },
  result: { afterUrl: "data:image/png;base64,fake" }
});
assert.equal(normalized.result, null);
assert.equal(normalized.job.queuePosition, 1);

const partialBatch = normalizeBatchPayload({
  job: { id: "batch_1", status: "processing", workflowId: "batch-listing" },
  items: [
    { uploadId: "up_a", status: "ready", result: { beforeUrl: "before-a", afterUrl: "after-a" } },
    { uploadId: "up_b", status: "queued" }
  ],
  result: null
}, [
  { name: "a.png", dataUrl: "local-a" },
  { name: "b.png", dataUrl: "local-b" },
  { name: "c.png", dataUrl: "local-c" }
]);
assert.equal(partialBatch.items.length, 3);
assert.equal(partialBatch.items[0].result.afterUrl, "after-a");
assert.equal(partialBatch.items[1].status, "queued");
assert.equal(partialBatch.items[2].name, "c.png");
assert.equal(partialBatch.result, null);

const failedBatch = normalizeBatchPayload({
  job: { id: "batch_2", status: "failed", error: "第二张失败" },
  items: [
    { uploadId: "up_a", status: "ready", result: { beforeUrl: "before-a", afterUrl: "after-a" } },
    { uploadId: "up_b", status: "failed", error: "第二张失败" },
    { uploadId: "up_c", status: "queued" }
  ],
  result: null
});
assert.equal(failedBatch.items.length, 3);
assert.equal(failedBatch.items[0].result.afterUrl, "after-a");
assert.equal(failedBatch.batchResult.parentFailed, true);

const appended = appendBatchUploads(
  appendBatchUploads(createInitialState(), [{ name: "one.png", dataUrl: "data:1" }]),
  [{ name: "two.png", dataUrl: "data:2" }]
);
assert.deepEqual(appended.batchUploads.map((item) => item.name), ["one.png", "two.png"]);
const kept = failJob(
  { ...appended, job: { id: "batch_2", status: "processing" }, batchResult: failedBatch.batchResult },
  "第二张失败",
  failedBatch.batchResult
);
assert.equal(kept.job.status, "failed");
assert.equal(kept.batchResult.items[0].status, "ready");
assert.equal(kept.batchResult.items[2].status, "queued");

assert.deepEqual(betaGuide.navItems, ["案例", "开始处理", "节点"]);
assert.ok(caseStudies.length >= 3);
assert.ok(caseStudies.every(hasDistinctPair));
assert.equal(featuredCase(caseStudies).id, "restore-people");
assert.notEqual(featuredCase(caseStudies).beforeImage, featuredCase(caseStudies).afterImage);
assert.ok(caseStudies.every((item) => item.title && item.duration && item.note));

const recommended = workflows.find((item) => item.recommended);
assert.equal(recommended.id, "product-background");
assert.equal(workflows.find((item) => item.id === "clothing-tryon").runnable, false);

const signed = signIn(createInitialState(), {
  user: { id: "user_1", email: "owner@example.com" },
  token: "tok_abc"
});
assert.equal(signed.view, "workbench");
assert.equal(signed.session.email, "owner@example.com");
assert.equal(signed.session.token, "tok_abc");
assert.notEqual(signed.session.displayName, "Guest");

const signedOut = signOut(signed);
assert.equal(signedOut.session, null);
assert.equal(signedOut.view, "cases");
assert.equal(signedOut.job, null);

const memory = new Map();
const storage = {
  getItem: (key) => memory.get(key) || null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key)
};
writeStoredJobId(storage, "job_saved");
assert.equal(readStoredJobId(storage), "job_saved");
writeStoredJobId(storage, "");
assert.equal(readStoredJobId(storage), "");
writeStoredSession(storage, { token: "tok_abc", email: "owner@example.com" });
assert.equal(readStoredSession(storage).token, "tok_abc");
writeStoredSession(storage, null);
assert.equal(readStoredSession(storage), null);

const jobs = [
  { id: "new", status: "queued", createdAt: "2026-09-15T01:00:10.000Z" },
  { id: "old", status: "queued", createdAt: "2026-09-15T01:00:00.000Z" }
];
assert.equal(queuedJobsOldestFirst(jobs)[0].id, "old");
assert.equal(queuePosition(jobs, "new"), 2);

const state = queueJob(setWorker(signed, { lastSeenAt: null }), { id: "job_queued", status: "queued" });
assert.equal(state.job.status, "queued");
assert.equal(state.result, null);

const appSource = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
const styleSource = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
const authPageSource = readFileSync(new URL("../src/auth-page.js", import.meta.url), "utf8");
const shellLabels = ["单张复原", "批量排队", "杂物清理", "试衣预览"];
for (const label of shellLabels) {
  assert.equal(appSource.includes(label), true, `missing workflow label ${label}`);
}
assert.match(appSource, /class="workflow-rail"/);
assert.match(appSource, /class="workspace-center"/);
assert.match(appSource, /class="status-rail"/);
assert.match(appSource, /aria-label="统一工作台"/);
assert.match(appSource, /aria-label="节点与任务"/);
assert.match(appSource, /class="compare-slider"/);
assert.match(appSource, /class="compare-range compare-bottom-range"/);
assert.match(appSource, /function bindCompareSlider\(root = app\)/);
assert.equal(/class="workflow-item[^>]*>[\s\S]*role="listitem"/.test(appSource), false);
assert.match(appSource, /一次最多 20 张，按顺序串行处理/);
assert.match(appSource, /试衣模型尚未接入，不能提交/);
assert.match(appSource, /function handleSingleGenerate\(/);
assert.match(appSource, /function handleBatchGenerate\(/);
assert.match(appSource, /createJob\(/);
assert.match(appSource, /createBatchJob\(/);
assert.match(appSource, /multiple/);
assert.match(appSource, /appendBatchUploads\(/);
assert.match(appSource, /data-remove-upload/);
assert.match(appSource, /class="batch-upload-list"/);
assert.match(appSource, /class="batch-result-card"/);
assert.match(appSource, /batchItemLabel\(status\)/);
assert.match(appSource, /event\.target\.value = ""/);
assert.equal(/item\.availability !== "ready"/.test(appSource), true);
assert.match(appSource, /clothing-tryon"[\s\S]*availability: "disabled"/);
assert.match(appSource, /item\.availability !== "ready"/);
assert.match(styleSource, /\.workspace-grid\.is-unified[\s\S]*grid-template-columns:\s*minmax\(196px,\s*232px\)/);
assert.match(styleSource, /@media \(max-width:\s*980px\)[\s\S]*\.workspace-grid\.is-unified[\s\S]*grid-template-columns:\s*1fr/);
assert.match(styleSource, /\.workflow-item\.is-pending/);
assert.match(styleSource, /\.workflow-item\.is-disabled/);
assert.match(appSource, /class="compare-toolbar"/);
assert.match(appSource, /左右拖动看前后/);
assert.match(appSource, /aria-valuetext/);
assert.match(appSource, /function renderCompareReveal\(/);
assert.match(appSource, /data-dropzone/);
assert.match(appSource, /is-dragover/);
assert.match(appSource, /uploadStatus === "reading"/);
assert.match(appSource, /class="task-list"/);
assert.match(appSource, /队列第 \$\{index \+ 1\} 张/);
assert.match(appSource, /class="model-summary"/);
assert.match(appSource, /这里不能选择或切换模型/);
assert.equal(/<select[^>]*model/i.test(appSource), false);
assert.match(styleSource, /\.dropzone\.is-dragover/);
assert.match(styleSource, /\.dropzone\.is-error/);
assert.match(styleSource, /\.task-item\.is-failed/);
assert.match(styleSource, /\.model-summary/);
assert.match(styleSource, /min-height:\s*44px/);
assert.match(styleSource, /@media \(max-width:\s*760px\)/);
assert.match(styleSource, /@media \(max-width:\s*420px\)/);

assert.match(appSource, /function renderHome\(\)[\s\S]*bare:\s*true/);
assert.match(appSource, /function renderHome\(\)[\s\S]*class="prisma-hero"/);
assert.equal(/function renderCaseGallery\(/.test(appSource), false);
assert.equal(/function renderHome\(\)[\s\S]*renderCaseGallery\(/.test(appSource), false);
assert.match(appSource, /options\.bare === true/);
assert.match(appSource, /\$\{bare \? "" : `<nav class="site-nav"/);
assert.match(appSource, /class="prisma-wordmark"/);
assert.match(appSource, /aria-label="首页导航"/);
assert.match(appSource, /data-nav="案例"/);
assert.match(appSource, /data-nav="开始处理"/);
assert.match(appSource, /data-nav="节点"/);
assert.match(appSource, /开始本机处理/);
assert.match(appSource, /不会上传到云端推理/);
assert.match(appSource, /<video class="prisma-media" autoplay loop muted playsinline/);
assert.match(appSource, /cloudfront\.net\/user_38xzZboKViGWJOttwIXH07lWA1P\/hf_20260405_170732_8a9ccda6-5cff-4628-b164-059c500a2b41\.mp4/);
assert.match(appSource, /class="skip-link"/);
assert.equal(/framer-motion|lucide-react/.test(appSource), false);
assert.match(appSource, /function renderAuth\(\)[\s\S]*renderAuthPage\(/);
assert.match(appSource, /function renderAuth\(\)[\s\S]*bare:\s*true/);
assert.match(appSource, /async function handleAuthSubmit\(event\)[\s\S]*authStep === "email"[\s\S]*authStep === "password"/);
assert.match(appSource, /authModal = \{ status: "loading", message: "" \}/);
assert.match(authPageSource, /class="authv2-stage"/);
assert.match(authPageSource, /class="authv2-progress"/);
assert.match(authPageSource, /class="authv2-field"/);
assert.match(authPageSource, /class="authv2-modal"/);
assert.match(authPageSource, /data-auth-confetti/);
assert.match(authPageSource, /不会发送到云端 GPU/);
assert.equal(/GoogleIcon|GitHubIcon|Google|GitHub/.test(authPageSource), false);
assert.equal(/节点已就绪/.test(authPageSource), false);
assert.match(styleSource, /\.authv2-stage[\s\S]*min-height:\s*100dvh/);
assert.match(styleSource, /\.authv2-field[\s\S]*backdrop-filter/);
assert.match(styleSource, /@keyframes authv2-float-a/);
assert.match(styleSource, /@media \(max-width:\s*760px\)[\s\S]*\.authv2-center/);
assert.match(styleSource, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*\.authv2-orb/);
assert.match(styleSource, /\.home-shell[\s\S]*padding:\s*0/);
assert.match(styleSource, /\.prisma-hero[\s\S]*min-height:\s*100dvh/);
assert.match(appSource, /function renderWorkbench\(/);
assert.match(appSource, /function renderWorker\(/);
assert.match(appSource, /function renderCompareReveal\(/);
assert.match(styleSource, /\.prisma-stage[\s\S]*overflow:\s*hidden/);
assert.match(styleSource, /@media \(max-width:\s*980px\)[\s\S]*\.prisma-bottom/);
assert.match(styleSource, /@media \(max-width:\s*760px\)[\s\S]*\.prisma-stage/);
assert.match(styleSource, /@media \(max-width:\s*420px\)[\s\S]*\.prisma-nav[\s\S]*position:\s*static/);
assert.match(styleSource, /@media \(prefers-reduced-motion:\s*reduce\)[\s\S]*\.prisma-cta:hover \.prisma-cta-mark/);
assert.match(styleSource, /\.prisma-nav-link:focus-visible/);

assert.equal(AUTH_MIN_PASSWORD_LENGTH, 8);
assert.equal(isValidAuthEmail("captain@visioncraft.local"), true);
assert.equal(isValidAuthEmail("not-an-email"), false);
assert.equal(isAuthPasswordValid("1234567"), false);
assert.equal(isAuthPasswordValid("12345678"), true);
assert.equal(getAuthStepAfter("login", "email", { email: "captain@visioncraft.local" }), "password");
assert.equal(getAuthStepAfter("login", "password", { password: "12345678" }), "submit");
assert.equal(getAuthStepAfter("register", "password", { password: "12345678" }), "confirmPassword");
assert.equal(authStepContent("register", "confirmPassword").title, "最后一步");

console.log("VisionCraft Web honesty tests passed");
