export const workflows = [
  {
    id: "product-background",
    title: "目标提取与背景复原",
    shortTitle: "背景复原",
    tagline: "指出要留下的目标，提取主体，复原或替换周围背景。",
    uploadLabel: "上传一张需要处理的图片",
    outputLabel: "目标保留、背景复原后的结果",
    status: "推荐",
    audience: "适合旧照翻新、杂物去除、旅行照和商品图",
    resultHint: "处理节点在线时真实推理；离线时任务排队，不返回假图",
    runnable: true,
    recommended: true
  },
  {
    id: "batch-listing",
    title: "多张照片排队复原",
    shortTitle: "批量复原",
    tagline: "把一组旧照或杂物图排进同一条提取与复原链路。",
    uploadLabel: "上传多张需要处理的图片",
    outputLabel: "逐张提取目标并复原背景",
    status: "演示可用",
    audience: "适合一次整理多张旅行照或旧相册",
    resultHint: "仍走同一条提取与复原路径，离线时排队，不返回假图",
    runnable: true,
    recommended: false
  },
  {
    id: "secondhand-cleanup",
    title: "杂物清理与背景复原",
    shortTitle: "杂物清理",
    tagline: "指出要留下的物品，清掉周围杂物并复原背景。",
    uploadLabel: "上传一张含杂物的照片",
    outputLabel: "目标保留、杂物去掉后的结果",
    status: "演示可用",
    audience: "适合桌面整理、旧物翻拍和旅行照",
    resultHint: "处理节点在线时真实推理；离线时任务排队",
    runnable: true,
    recommended: false
  },
  {
    id: "clothing-tryon",
    title: "AI 试衣预览",
    shortTitle: "试衣预览",
    tagline: "上传人物照和服装图，预览服装上身效果。",
    uploadLabel: "人物照片和服装照片",
    outputLabel: "试衣预览图",
    status: "规划中",
    audience: "适合服饰展示和穿搭预览",
    resultHint: "需要接入真实双图试衣模型后开放",
    runnable: false,
    recommended: false
  }
];

export const batchUploadLimit = 20;

export const exportPresets = [
  { id: "square", label: "通用方图", ratio: "1:1" },
  { id: "taobao", label: "淘宝主图", ratio: "1:1" },
  { id: "jd", label: "京东商品图", ratio: "1:1" },
  { id: "pdd", label: "拼多多商品图", ratio: "1:1" },
  { id: "xianyu", label: "闲鱼转卖图", ratio: "4:5" },
  { id: "xiaohongshu", label: "小红书封面", ratio: "3:4" }
];

export const backgroundStyles = [
  {
    id: "clean-studio",
    label: "干净浅底",
    description: "柔和浅色，让主体更清楚。",
    prompt: "clean soft light background, natural shadow, subject preserved, quiet photo restoration"
  },
  {
    id: "white-marketplace",
    label: "纯净白底",
    description: "干净白底，适合证件照或静物。",
    prompt: "plain white background, crisp edge, minimal shadow, subject centered"
  },
  {
    id: "warm-wood",
    label: "室内暖光",
    description: "温暖室内光，适合旧照和人物。",
    prompt: "warm indoor daylight, wooden tabletop, soft depth, natural photo restoration"
  },
  {
    id: "fresh-grass",
    label: "户外自然",
    description: "草地或天空一类的室外背景。",
    prompt: "fresh outdoor background, soft daylight, natural scene, clean subject boundary"
  }
];

export const listingDeliverables = [
  {
    id: "main-image",
    label: "平台主图",
    presetId: "square",
    intent: "白底或浅底，适合作为淘宝、京东、拼多多首图。",
    downloadName: "main-image.jpg"
  },
  {
    id: "scene-card",
    label: "场景展示",
    presetId: "xianyu",
    intent: "保留生活感，适合详情页和转卖展示。",
    downloadName: "scene-card.jpg"
  },
  {
    id: "social-cover",
    label: "小红书封面",
    presetId: "xiaohongshu",
    intent: "竖版封面比例，适合笔记或种草内容。",
    downloadName: "social-cover.jpg"
  },
  {
    id: "transparent-cutout",
    label: "透明底素材",
    presetId: "square",
    intent: "保留主体，方便后续拼图和二次设计。",
    downloadName: "transparent-cutout.png"
  }
];

export const storeStyleTemplates = [
  {
    id: "minimal-white",
    label: "白底极简",
    tone: "干净、可信、适合平台主图",
    styleId: "white-marketplace",
    presetId: "square"
  },
  {
    id: "xiaohongshu-life",
    label: "小红书生活感",
    tone: "柔和、自然、适合种草封面",
    styleId: "warm-wood",
    presetId: "xiaohongshu"
  },
  {
    id: "warm-tabletop",
    label: "木桌暖调",
    tone: "温暖、居家、适合小件商品",
    styleId: "warm-wood",
    presetId: "xianyu"
  },
  {
    id: "outdoor-natural",
    label: "户外自然风",
    tone: "清新、轻生活、适合宠物和户外用品",
    styleId: "fresh-grass",
    presetId: "xianyu"
  },
  {
    id: "premium-gray",
    label: "高级灰品牌风",
    tone: "克制、高级、适合品牌展示",
    styleId: "clean-studio",
    presetId: "square"
  }
];

export const betaGuide = {
  statusPills: ["看案例", "提交一张图", "排队后出真结果"],
  navItems: ["案例", "开始处理", "节点"],
  steps: [
    "看一张真实前后对比",
    "上传图片并写下要留下的目标",
    "节点在线就处理，离线就排队"
  ],
  qualityChecks: [
    "目标主体是否被保住",
    "背景是否干净、自然",
    "边缘是否有明显穿帮"
  ]
};

export const caseStudies = [
  {
    id: "restore-people",
    featured: true,
    scene: "人物场景 / 背景复原",
    title: "留下人与玩偶，换成安静夜景",
    summary: "指出要留下的人物和玩偶后，把周围背景复原成安静夜景。这是当前主路径。",
    duration: "重绘约 1–2 分钟",
    note: "家用 GPU 峰值约 6GB，不适合放到无显卡云主机。",
    targetPrompt: "人物和玩偶",
    beforeImage: "/cases/restore-people-before.png",
    afterImage: "/cases/restore-people-after.png",
    beforeLabel: "原图",
    afterLabel: "复原后"
  },
  {
    id: "extract-glass",
    scene: "静物 / 自动提取",
    title: "自动找到玻璃杯主体",
    summary: "不手写复杂提示时，系统先理解画面，再提取杯子一类主体。",
    duration: "识别约半分钟",
    note: "自动描述偶尔会偏，关键目标仍建议手写。",
    targetPrompt: "玻璃杯",
    beforeImage: "/cases/extract-glass-before.png",
    afterImage: "/cases/extract-glass-after.png",
    beforeLabel: "原图",
    afterLabel: "提取后"
  },
  {
    id: "extract-bus",
    scene: "户外 / 目标分割",
    title: "把公交车从画面里分开",
    summary: "用目标词定位公交车后生成掩膜，这是背景复原前的一步。",
    duration: "分割约十余秒",
    note: "小目标和严重遮挡仍可能漏检。",
    targetPrompt: "公交车",
    beforeImage: "/cases/extract-bus-before.png",
    afterImage: "/cases/extract-bus-after.png",
    beforeLabel: "原图",
    afterLabel: "分割后"
  },
  {
    id: "restore-building",
    scene: "旅行照 / 局部复原",
    title: "远处建筑换成树林",
    summary: "圈出远处建筑后做局部重绘。链路已通，自然度还在优化。",
    duration: "重绘约 1–2 分钟",
    note: "远景边缘容易发糊，适合作为能力边界案例。",
    targetPrompt: "远处的建筑",
    beforeImage: "/cases/restore-building-before.png",
    afterImage: "/cases/restore-building-after.png",
    beforeLabel: "原图",
    afterLabel: "复原后"
  }
];

export function findWorkflow(workflowId) {
  return workflows.find((workflow) => workflow.id === workflowId) ?? workflows[0];
}

export function createSampleUpload(workflowId) {
  const workflow = findWorkflow(workflowId);
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="#f1eee6"/>
  <rect x="116" y="96" width="968" height="700" rx="52" fill="#fffdf8"/>
  <rect x="168" y="148" width="864" height="596" rx="38" fill="#edf6ef"/>
  <ellipse cx="604" cy="684" rx="320" ry="52" fill="#315c4b" opacity="0.15"/>
  <path d="M420 356c32-92 132-151 224-114 80 32 118 120 84 200-36 88-140 130-222 94-70-31-109-104-86-180z" fill="#8fc39b"/>
  <rect x="585" y="326" width="222" height="250" rx="42" fill="#d89a56"/>
  <circle cx="670" cy="418" r="52" fill="#fff8ec" opacity="0.66"/>
  <text x="600" y="176" text-anchor="middle" font-family="Microsoft YaHei, Arial, sans-serif" font-size="46" font-weight="700" fill="#19372d">${workflow.title}</text>
  <text x="600" y="735" text-anchor="middle" font-family="Microsoft YaHei, Arial, sans-serif" font-size="26" fill="#5d7168">VisionCraft 示例图片</text>
</svg>`;

  return {
    name: "visioncraft-sample-product.svg",
    dataUrl: `data:image/svg+xml;base64,${encodeBase64(svg)}`
  };
}

function encodeBase64(value) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(value, "utf-8").toString("base64");
  }
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}
