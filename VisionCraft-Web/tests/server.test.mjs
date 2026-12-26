import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVisionCraftWebServer } from "../server/server.mjs";

async function startTestServer() {
  const dataDir = await mkdtemp(join(tmpdir(), "visioncraft-web-"));
  const server = createVisionCraftWebServer({ dataDir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    }
  };
}

async function requestJson(baseUrl, path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
  const payload = await response.json();
  return { response, payload };
}

function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X89QAAAAASUVORK5CYII=";
const server = await startTestServer();

try {
  {
    const { response, payload } = await requestJson(server.baseUrl, "/health");
    assert.equal(response.status, 200);
    assert.equal(payload.service, "visioncraft-web-platform");
  }

  {
    const { payload } = await requestJson(server.baseUrl, "/config");
    assert.equal(payload.features.demoProcessing, false);
    assert.equal(payload.features.localWorker, true);
    assert.equal(payload.features.emailLogin, true);
  }

  {
    const { payload } = await requestJson(server.baseUrl, "/worker/status");
    assert.equal(payload.worker.online, false);
    assert.match(payload.worker.message, /离线|排队/);
  }

  {
    const anonUpload = await requestJson(server.baseUrl, "/uploads", {
      method: "POST",
      body: JSON.stringify({ filename: "cup.png", dataUrl: tinyPng })
    });
    assert.equal(anonUpload.response.status, 401);
  }

  {
    const shortPassword = await requestJson(server.baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "short@example.com", password: "123" })
    });
    assert.equal(shortPassword.response.status, 400);
  }

  const registered = await requestJson(server.baseUrl, "/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "  Owner@Example.com ", password: "correct-horse" })
  });
  assert.equal(registered.response.status, 200);
  assert.equal(registered.payload.user.email, "owner@example.com");
  assert.ok(registered.payload.token);
  assert.equal(registered.payload.user.passwordHash, undefined);
  const ownerToken = registered.payload.token;

  {
    const duplicate = await requestJson(server.baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct-horse" })
    });
    assert.equal(duplicate.response.status, 409);
  }

  {
    const badLogin = await requestJson(server.baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "wrong-password" })
    });
    assert.equal(badLogin.response.status, 401);
  }

  const loggedIn = await requestJson(server.baseUrl, "/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "owner@example.com", password: "correct-horse" })
  });
  assert.equal(loggedIn.response.status, 200);
  assert.equal(loggedIn.payload.user.email, "owner@example.com");
  const loginToken = loggedIn.payload.token;
  assert.ok(loginToken);

  const me = await requestJson(server.baseUrl, "/auth/me", {
    headers: authHeader(ownerToken)
  });
  assert.equal(me.payload.user.email, "owner@example.com");

  const uploaded = await requestJson(server.baseUrl, "/uploads", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ filename: "cup.png", dataUrl: tinyPng })
  });
  assert.equal(uploaded.payload.ok, true);

  const created = await requestJson(server.baseUrl, "/jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({
      uploadId: uploaded.payload.upload.id,
      workflowId: "product-background",
      targetPrompt: "杯子"
    })
  });
  assert.equal(created.response.status, 200);
  assert.equal(created.payload.job.status, "queued");
  assert.equal(created.payload.result, null);
  assert.equal(created.payload.job.queuePosition, 1);

  const secondUpload = await requestJson(server.baseUrl, "/uploads", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ filename: "later.png", dataUrl: tinyPng })
  });
  const later = await requestJson(server.baseUrl, "/jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({
      uploadId: secondUpload.payload.upload.id,
      workflowId: "product-background",
      targetPrompt: "后来的任务"
    })
  });
  assert.equal(later.payload.job.queuePosition, 2);

  const polled = await requestJson(server.baseUrl, `/jobs/${created.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(polled.payload.job.status, "queued");
  assert.equal(polled.payload.result, null);
  assert.equal(polled.payload.job.queuePosition, 1);

  const listed = await requestJson(server.baseUrl, "/jobs", {
    headers: authHeader(loginToken)
  });
  assert.equal(listed.payload.jobs.length, 2);
  assert.equal(listed.payload.jobs[0].id, later.payload.job.id);

  const stranger = await requestJson(server.baseUrl, "/auth/register", {
    method: "POST",
    body: JSON.stringify({ email: "other@example.com", password: "another-pass" })
  });
  const stolen = await requestJson(server.baseUrl, `/jobs/${created.payload.job.id}`, {
    headers: authHeader(stranger.payload.token)
  });
  assert.equal(stolen.response.status, 404);

  const anonJob = await requestJson(server.baseUrl, `/jobs/${created.payload.job.id}`);
  assert.equal(anonJob.response.status, 401);

  const workerStatus = await requestJson(server.baseUrl, "/worker/status");
  assert.equal(workerStatus.payload.worker.queuedCount, 2);

  const heartbeat = await requestJson(server.baseUrl, "/worker/heartbeat", {
    method: "POST",
    body: JSON.stringify({ device: "cuda", bridgeReady: true })
  });
  assert.equal(heartbeat.payload.worker.online, true);

  const claimed = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(claimed.payload.job.id, created.payload.job.id);
  assert.equal(claimed.payload.job.status, "processing");
  assert.equal(claimed.payload.uploads[0].filename, "cup.png");

  const rejected = await requestJson(server.baseUrl, `/worker/jobs/${created.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({ status: "ready" })
  });
  assert.equal(rejected.response.status, 400);

  const completed = await requestJson(server.baseUrl, `/worker/jobs/${created.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      status: "ready",
      result: { id: "result_1", beforeUrl: tinyPng, afterUrl: tinyPng }
    })
  });
  assert.equal(completed.payload.job.status, "ready");
  assert.ok(completed.payload.result.afterUrl);

  const recovered = await requestJson(server.baseUrl, `/jobs/${created.payload.job.id}`, {
    headers: authHeader(loginToken)
  });
  assert.equal(recovered.payload.job.status, "ready");
  assert.ok(recovered.payload.result.afterUrl);

  const batchUploads = [];
  for (const filename of ["batch-a.png", "batch-b.png"]) {
    const item = await requestJson(server.baseUrl, "/uploads", {
      method: "POST",
      headers: authHeader(ownerToken),
      body: JSON.stringify({ filename, dataUrl: tinyPng })
    });
    assert.equal(item.response.status, 200);
    batchUploads.push(item.payload.upload.id);
  }
  const strangerUpload = await requestJson(server.baseUrl, "/uploads", {
    method: "POST",
    headers: authHeader(stranger.payload.token),
    body: JSON.stringify({ filename: "stranger.png", dataUrl: tinyPng })
  });
  assert.equal(strangerUpload.response.status, 200);
  const crossOwnerJob = await requestJson(server.baseUrl, "/jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ uploadId: strangerUpload.payload.upload.id })
  });
  assert.equal(crossOwnerJob.response.status, 400);

  const jobsBeforeInvalid = await requestJson(server.baseUrl, "/jobs", {
    headers: authHeader(ownerToken)
  });
  const invalidBatch = await requestJson(server.baseUrl, "/batch-jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ uploadIds: [] })
  });
  assert.equal(invalidBatch.response.status, 400);
  assert.equal(invalidBatch.payload.ok, false);
  const jobsAfterInvalid = await requestJson(server.baseUrl, "/jobs", {
    headers: authHeader(ownerToken)
  });
  assert.deepEqual(
    jobsAfterInvalid.payload.jobs.map((job) => job.id),
    jobsBeforeInvalid.payload.jobs.map((job) => job.id)
  );

  const anonBatch = await requestJson(server.baseUrl, "/batch-jobs", {
    method: "POST",
    body: JSON.stringify({ uploadIds: batchUploads })
  });
  assert.equal(anonBatch.response.status, 401);

  const mixedBatch = await requestJson(server.baseUrl, "/batch-jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({
      uploadIds: [batchUploads[0], strangerUpload.payload.upload.id]
    })
  });
  assert.equal(mixedBatch.response.status, 400);
  assert.equal(mixedBatch.payload.ok, false);
  const jobsAfterMixed = await requestJson(server.baseUrl, "/jobs", {
    headers: authHeader(ownerToken)
  });
  assert.deepEqual(
    jobsAfterMixed.payload.jobs.map((job) => job.id),
    jobsBeforeInvalid.payload.jobs.map((job) => job.id)
  );
  const strangerJobs = await requestJson(server.baseUrl, "/jobs", {
    headers: authHeader(stranger.payload.token)
  });
  assert.equal(strangerJobs.payload.jobs.length, 0);

  const batched = await requestJson(server.baseUrl, "/batch-jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({
      uploadIds: batchUploads,
      workflowId: "batch-listing",
      targetPrompt: "前景主体"
    })
  });
  assert.equal(batched.response.status, 200);
  assert.equal(batched.payload.job.status, "queued");
  assert.equal(batched.payload.job.userId, undefined);
  assert.deepEqual(batched.payload.job.uploadIds, batchUploads);
  assert.equal(batched.payload.result, null);
  assert.deepEqual(
    batched.payload.items,
    batchUploads.map((uploadId) => ({ uploadId, status: "queued" }))
  );

  const ownerBatch = await requestJson(server.baseUrl, `/jobs/${batched.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(ownerBatch.response.status, 200);
  assert.deepEqual(ownerBatch.payload.items, batched.payload.items);
  assert.equal(ownerBatch.payload.result, null);

  const strangerBatch = await requestJson(server.baseUrl, `/jobs/${batched.payload.job.id}`, {
    headers: authHeader(stranger.payload.token)
  });
  assert.equal(strangerBatch.response.status, 404);
  assert.equal(strangerBatch.payload.items, undefined);

  const singleStill = await requestJson(server.baseUrl, `/jobs/${later.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(singleStill.payload.job.status, "queued");
  assert.equal(singleStill.payload.job.uploadId, secondUpload.payload.upload.id);
  assert.equal(singleStill.payload.items, undefined);

  const earlierSingle = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(earlierSingle.payload.job.id, later.payload.job.id);
  assert.equal(earlierSingle.payload.uploads[0].id, secondUpload.payload.upload.id);
  const earlierDone = await requestJson(server.baseUrl, `/worker/jobs/${later.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      status: "ready",
      result: { id: "result_later", beforeUrl: tinyPng, afterUrl: tinyPng }
    })
  });
  assert.equal(earlierDone.payload.job.status, "ready");

  const firstClaim = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(firstClaim.response.status, 200);
  assert.equal(firstClaim.payload.job.id, batched.payload.job.id);
  assert.equal(firstClaim.payload.job.status, "processing");
  assert.equal(firstClaim.payload.item.uploadId, batchUploads[0]);
  assert.equal(firstClaim.payload.item.status, "processing");
  assert.equal(firstClaim.payload.uploads.length, 1);
  assert.equal(firstClaim.payload.uploads[0].id, batchUploads[0]);
  assert.equal(firstClaim.payload.uploads[0].filename, "batch-a.png");

  const firstReady = await requestJson(server.baseUrl, `/worker/jobs/${batched.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      uploadId: batchUploads[0],
      status: "ready",
      result: { id: "result_a", beforeUrl: tinyPng, afterUrl: tinyPng }
    })
  });
  assert.equal(firstReady.response.status, 200);
  assert.equal(firstReady.payload.job.status, "processing");
  assert.equal(firstReady.payload.result, null);
  assert.equal(firstReady.payload.items[0].status, "ready");
  assert.ok(firstReady.payload.items[0].result.afterUrl);
  assert.equal(firstReady.payload.items[1].status, "queued");

  const midOwner = await requestJson(server.baseUrl, `/jobs/${batched.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(midOwner.payload.job.status, "processing");
  assert.equal(midOwner.payload.result, null);
  assert.equal(midOwner.payload.items[0].status, "ready");
  assert.equal(midOwner.payload.items[1].status, "queued");

  const repeated = await requestJson(server.baseUrl, `/worker/jobs/${batched.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      uploadId: batchUploads[0],
      status: "ready",
      result: { id: "result_repeat", beforeUrl: tinyPng, afterUrl: tinyPng }
    })
  });
  assert.equal(repeated.response.status, 409);

  const secondClaim = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(secondClaim.payload.job.id, batched.payload.job.id);
  assert.equal(secondClaim.payload.item.uploadId, batchUploads[1]);
  assert.equal(secondClaim.payload.item.index, 1);
  assert.equal(secondClaim.payload.uploads.length, 1);
  assert.equal(secondClaim.payload.uploads[0].filename, "batch-b.png");

  const secondReady = await requestJson(server.baseUrl, `/worker/jobs/${batched.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      itemIndex: 1,
      status: "ready",
      result: { id: "result_b", beforeUrl: tinyPng, afterUrl: "data:image/png;base64,YmF0Y2gtYg==" }
    })
  });
  assert.equal(secondReady.response.status, 200);
  assert.equal(secondReady.payload.job.status, "ready");
  assert.deepEqual(
    secondReady.payload.result.items.map((entry) => entry.uploadId),
    batchUploads
  );
  assert.equal(secondReady.payload.result.items[0].result.afterUrl, tinyPng);
  assert.equal(secondReady.payload.result.items[1].result.afterUrl, "data:image/png;base64,YmF0Y2gtYg==");

  const finalOwner = await requestJson(server.baseUrl, `/jobs/${batched.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(finalOwner.payload.job.status, "ready");
  assert.deepEqual(finalOwner.payload.result.items.map((entry) => entry.uploadId), batchUploads);
  assert.equal(finalOwner.payload.items[0].status, "ready");
  assert.equal(finalOwner.payload.items[1].status, "ready");

  const repeatedParent = await requestJson(server.baseUrl, `/worker/jobs/${batched.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({
      itemIndex: 1,
      status: "ready",
      result: { id: "result_again", beforeUrl: tinyPng, afterUrl: tinyPng }
    })
  });
  assert.equal(repeatedParent.response.status, 409);

  const failUploads = [];
  for (const filename of ["fail-a.png", "fail-b.png"]) {
    const item = await requestJson(server.baseUrl, "/uploads", {
      method: "POST",
      headers: authHeader(ownerToken),
      body: JSON.stringify({ filename, dataUrl: tinyPng })
    });
    failUploads.push(item.payload.upload.id);
  }
  const failing = await requestJson(server.baseUrl, "/batch-jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ uploadIds: failUploads, targetPrompt: "失败用例" })
  });
  assert.equal(failing.response.status, 200);

  const failClaim = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(failClaim.payload.job.id, failing.payload.job.id);
  assert.equal(failClaim.payload.item.uploadId, failUploads[0]);

  const failedItem = await requestJson(server.baseUrl, `/worker/jobs/${failing.payload.job.id}/complete`, {
    method: "POST",
    body: JSON.stringify({ uploadId: failUploads[0], status: "failed", error: "桥接没有返回结果图。" })
  });
  assert.equal(failedItem.response.status, 200);
  assert.equal(failedItem.payload.job.status, "failed");
  assert.equal(failedItem.payload.result, null);
  assert.equal(failedItem.payload.items[0].status, "failed");
  assert.equal(failedItem.payload.items[0].error, "桥接没有返回结果图。");
  assert.equal(failedItem.payload.items[1].status, "queued");

  const failedOwner = await requestJson(server.baseUrl, `/jobs/${failing.payload.job.id}`, {
    headers: authHeader(ownerToken)
  });
  assert.equal(failedOwner.payload.job.status, "failed");
  assert.equal(failedOwner.payload.result, null);
  assert.equal(failedOwner.payload.items[0].status, "failed");
  assert.equal(failedOwner.payload.items[1].status, "queued");

  const trailingUpload = await requestJson(server.baseUrl, "/uploads", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ filename: "after-fail.png", dataUrl: tinyPng })
  });
  const trailing = await requestJson(server.baseUrl, "/jobs", {
    method: "POST",
    headers: authHeader(ownerToken),
    body: JSON.stringify({ uploadId: trailingUpload.payload.upload.id, targetPrompt: "失败后的单图" })
  });
  const afterFailure = await requestJson(server.baseUrl, "/worker/jobs/claim", { method: "POST", body: "{}" });
  assert.equal(afterFailure.payload.job.id, trailing.payload.job.id);
  assert.equal(afterFailure.payload.item, undefined);
  assert.equal(afterFailure.payload.uploads[0].id, trailingUpload.payload.upload.id);

  console.log("VisionCraft Web server tests passed");
} finally {
  await server.close();
}
