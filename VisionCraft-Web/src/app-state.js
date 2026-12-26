import { backgroundStyles, batchUploadLimit, findWorkflow, storeStyleTemplates, workflows } from "./product-data.js";

export function createInitialState() {
  return {
    view: "auth",
    session: null,
    selectedWorkflowId: workflows[0].id,
    selectedStyleId: backgroundStyles[0].id,
    selectedPresetId: "square",
    selectedTemplateId: "",
    selectedVariantId: "",
    targetPrompt: "前景主体",
    upload: null,
    batchUploads: [],
    job: null,
    result: null,
    batchResult: null,
    history: [],
    projects: [],
    customTemplates: [],
    insights: null,
    worker: { lastSeenAt: null, device: "", message: "" },
    error: ""
  };
}

export function setWorker(state, worker) {
  return {
    ...state,
    worker: {
      lastSeenAt: worker?.lastSeenAt || null,
      device: worker?.device || "",
      message: worker?.message || "",
      bridgeReady: Boolean(worker?.bridgeReady),
      queuedCount: Number(worker?.queuedCount || 0),
      processingCount: Number(worker?.processingCount || 0)
    }
  };
}

export function queueJob(state, job) {
  return {
    ...state,
    job: { ...job, status: job?.status || "queued" },
    selectedVariantId: "",
    result: null,
    batchResult: null,
    error: ""
  };
}

export function setTargetPrompt(state, targetPrompt) {
  return {
    ...state,
    targetPrompt: String(targetPrompt || "").trim() || "前景主体"
  };
}

export function enterAsGuest(state) {
  return {
    ...state,
    view: "workbench",
    session: {
      type: "guest",
      displayName: "Guest",
      createdAt: new Date().toISOString()
    },
    error: ""
  };
}

export function signIn(state, { user, token } = {}) {
  const email = String(user?.email || "");
  return {
    ...state,
    view: "workbench",
    session: {
      type: "email",
      id: user?.id || "",
      email,
      token: token || "",
      displayName: email
    },
    error: ""
  };
}

export function signOut(state) {
  return {
    ...state,
    session: null,
    view: "cases",
    job: null,
    result: null,
    upload: null,
    batchUploads: [],
    batchResult: null,
    error: ""
  };
}

export function selectWorkflow(state, workflowId) {
  return {
    ...state,
    view: "workbench",
    selectedWorkflowId: workflowId,
    selectedVariantId: "",
    upload: null,
    batchUploads: [],
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function selectStyle(state, styleId) {
  return {
    ...state,
    selectedStyleId: styleId,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function selectPreset(state, presetId) {
  return {
    ...state,
    selectedPresetId: presetId,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function selectStoreTemplate(state, templateId) {
  const template = storeStyleTemplates.find((item) => item.id === templateId);
  if (!template) return state;
  return applyStoreTemplate(state, template);
}

export function applyStoreTemplate(state, template) {
  if (!template) return state;
  return {
    ...state,
    selectedTemplateId: template.id,
    selectedStyleId: template.styleId,
    selectedPresetId: template.presetId,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function selectVariant(state, variantId) {
  return {
    ...state,
    selectedVariantId: variantId,
    error: ""
  };
}

export function saveCurrentProject(state, name = "") {
  if (!state.upload || !state.result) return state;
  if ((state.projects || []).some((item) => item.resultId === state.result.id)) return state;
  const project = createProjectItem(state, name);
  return {
    ...state,
    projects: [project, ...(state.projects || []).filter((item) => item.resultId !== state.result.id)].slice(0, 8),
    error: ""
  };
}

export function createCurrentProjectPayload(state, name = "") {
  if (!state.upload || !state.result) return null;
  return createProjectItem(state, name);
}

export function setProjects(state, projects) {
  return {
    ...state,
    projects: Array.isArray(projects) ? projects.slice(0, 24) : [],
    error: ""
  };
}

export function upsertProject(state, project) {
  if (!project?.id) return state;
  return {
    ...state,
    projects: [
      project,
      ...(state.projects || []).filter((item) => item.id !== project.id && item.resultId !== project.resultId)
    ].slice(0, 24),
    error: ""
  };
}

export function setCustomTemplates(state, templates) {
  return {
    ...state,
    customTemplates: Array.isArray(templates) ? templates.slice(0, 24) : [],
    error: ""
  };
}

export function upsertCustomTemplate(state, template) {
  if (!template?.id) return state;
  return {
    ...state,
    customTemplates: [
      template,
      ...(state.customTemplates || []).filter((item) => item.id !== template.id)
    ].slice(0, 24),
    error: ""
  };
}

export function setInsights(state, insights) {
  return {
    ...state,
    insights: insights || null,
    error: ""
  };
}

export function recordDownload(state, projectId, targetId) {
  return {
    ...state,
    projects: (state.projects || []).map((project) => {
      if (project.id !== projectId) return project;
      return {
        ...project,
        downloads: [
          { targetId, createdAt: new Date().toISOString() },
          ...(project.downloads || [])
        ].slice(0, 12)
      };
    })
  };
}

export function setUpload(state, upload) {
  return {
    ...state,
    upload,
    batchUploads: [],
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function setBatchUploads(state, uploads) {
  const batchUploads = (uploads || []).slice(0, batchUploadLimit).map((upload) => ({
    name: upload.name,
    dataUrl: upload.dataUrl
  }));
  return {
    ...state,
    upload: null,
    batchUploads,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function appendBatchUploads(state, uploads) {
  const incoming = (uploads || []).map((upload) => ({
    name: upload.name,
    dataUrl: upload.dataUrl
  }));
  const batchUploads = [...(state.batchUploads || []), ...incoming].slice(0, batchUploadLimit);
  return {
    ...state,
    upload: null,
    batchUploads,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: batchUploads.length >= batchUploadLimit && (state.batchUploads || []).length + incoming.length > batchUploadLimit
      ? `一次最多 ${batchUploadLimit} 张。超出的图片没有加入。`
      : ""
  };
}

export function removeBatchUpload(state, index) {
  const batchUploads = (state.batchUploads || []).filter((_, itemIndex) => itemIndex !== index);
  return {
    ...state,
    upload: null,
    batchUploads,
    selectedVariantId: "",
    job: null,
    result: null,
    batchResult: null,
    error: ""
  };
}

export function startJob(state, job) {
  const status = job?.status === "queued" ? "queued" : (job?.status || "generating");
  const items = Array.isArray(job?.items) ? job.items : null;
  return {
    ...state,
    job: { ...job, status, ...(items ? { items } : {}) },
    selectedVariantId: "",
    result: null,
    batchResult: items || state.batchResult?.items?.length ? state.batchResult : null,
    error: ""
  };
}

export function finishJob(state, result) {
  const readyJob = state.job ? { ...state.job, status: "ready" } : { status: "ready" };
  const selectedVariantId = result.variants?.[0]?.id || "";
  const history = state.upload
    ? [createHistoryItem(state, result), ...(state.history || [])].slice(0, 6)
    : state.history || [];

  return {
    ...state,
    job: readyJob,
    result,
    batchResult: null,
    selectedStyleId: result.selectedStyleId || state.selectedStyleId,
    selectedPresetId: result.selectedPresetId || state.selectedPresetId,
    selectedVariantId,
    history,
    error: ""
  };
}

export function finishBatchJob(state, batchResult) {
  const readyJob = state.job ? { ...state.job, status: "ready" } : { status: "ready" };
  const history = state.batchUploads?.length
    ? [createBatchHistoryItem(state, batchResult), ...(state.history || [])].slice(0, 6)
    : state.history || [];

  return {
    ...state,
    job: readyJob,
    result: null,
    batchResult,
    selectedStyleId: batchResult.selectedStyleId || state.selectedStyleId,
    selectedPresetId: batchResult.selectedPresetId || state.selectedPresetId,
    selectedVariantId: "",
    history,
    error: ""
  };
}

export function failJob(state, message, batchResult = null) {
  const retained = batchResult?.items?.length ? batchResult : state.batchResult;
  return {
    ...state,
    job: state.job ? { ...state.job, status: "failed" } : { status: "failed" },
    result: null,
    batchResult: retained
      ? { ...retained, parentFailed: true, error: message || retained.error || "" }
      : null,
    error: message
  };
}

export function replayHistoryItem(state, historyId) {
  const item = (state.history || []).find((entry) => entry.id === historyId);
  if (!item) return state;
  return {
    ...state,
    view: "workbench",
    selectedWorkflowId: item.workflowId,
    selectedStyleId: item.styleId || state.selectedStyleId,
    selectedPresetId: item.presetId || state.selectedPresetId,
    selectedVariantId: item.result?.variants?.[0]?.id || "",
    upload: item.upload,
    batchUploads: item.batchUploads || [],
    job: { id: item.jobId, status: "ready" },
    result: item.result || null,
    batchResult: item.batchResult || null,
    error: ""
  };
}

function createHistoryItem(state, result) {
  const workflow = findWorkflow(state.selectedWorkflowId);
  const createdAt = new Date().toISOString();
  return {
    id: `history_${result.id || Math.random().toString(36).slice(2, 10)}`,
    jobId: state.job?.id || "ready",
    workflowId: state.selectedWorkflowId,
    workflowTitle: workflow.title,
    styleId: result.selectedStyleId || state.selectedStyleId,
    styleLabel: result.styleLabel || "",
    presetId: result.selectedPresetId || state.selectedPresetId,
    filename: state.upload.name,
    createdAt,
    upload: state.upload,
    result
  };
}

function createBatchHistoryItem(state, batchResult) {
  const workflow = findWorkflow(state.selectedWorkflowId);
  const createdAt = new Date().toISOString();
  const count = state.batchUploads?.length || batchResult.items?.length || 0;
  return {
    id: `history_${batchResult.id || Math.random().toString(36).slice(2, 10)}`,
    jobId: state.job?.id || "ready",
    workflowId: state.selectedWorkflowId,
    workflowTitle: workflow.title,
    styleId: batchResult.selectedStyleId || state.selectedStyleId,
    styleLabel: batchResult.styleLabel || "",
    presetId: batchResult.selectedPresetId || state.selectedPresetId,
    filename: `${count} 张商品图`,
    createdAt,
    upload: null,
    batchUploads: state.batchUploads || [],
    result: null,
    batchResult
  };
}

function createProjectItem(state, name) {
  const workflow = findWorkflow(state.selectedWorkflowId);
  const result = state.result;
  const createdAt = new Date().toISOString();
  return {
    id: `project_${result.id || Math.random().toString(36).slice(2, 10)}`,
    resultId: result.id || "",
    name: String(name || state.upload.name || "未命名商品").trim(),
    workflowId: state.selectedWorkflowId,
    workflowTitle: workflow.title,
    original: state.upload,
    result,
    deliverables: result.deliverables || [],
    qualityReport: result.qualityReport || null,
    styleId: result.selectedStyleId || state.selectedStyleId,
    styleLabel: result.styleLabel || "",
    presetId: result.selectedPresetId || state.selectedPresetId,
    templateId: state.selectedTemplateId || "",
    downloads: [],
    editable: true,
    createdAt,
    updatedAt: createdAt
  };
}
