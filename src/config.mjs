/**
 * 一帧漫剧工坊（YWave Studio Kit）默认线路、模型配置与过滤规则
 * 零外部依赖，兼容 macOS / Linux / Windows (Node.js >= 18)
 */

export const KIT_NAME = "ywave-studio-kit";
export const KIT_VERSION = "1.0.1";

export const REGIONS = {
  cn: {
    id: "cn",
    label: "国内极速线 (yw.ljvideo.cn)",
    apiBase: "https://yw.ljvideo.cn/api/open/v1",
    publicCatalogUrl: "https://yw.ljvideo.cn/api/model-catalog",
    publicHealthUrl: "https://yw.ljvideo.cn/api/model-catalog/health",
    getKeyUrl: "https://yw.ljvideo.cn/developer",
    studioUrl: "https://yw.ljvideo.cn/drama",
    canvasUrl: "https://yw.ljvideo.cn/workflows",
    modelsUrl: "https://yw.ljvideo.cn/models",
    creditLabel: "点/积分 (CN)",
    usdPerCredit: null,
  },
  global: {
    id: "global",
    label: "海外全球线 (Global Studio · studio.imzyw.com)",
    apiBase: "https://studio.imzyw.com/api/open/v1",
    publicCatalogUrl: "https://studio.imzyw.com/api/public/models",
    publicHealthUrl: null,
    getKeyUrl: "https://studio.imzyw.com/",
    studioUrl: "https://studio.imzyw.com/",
    canvasUrl: "https://studio.imzyw.com/",
    modelsUrl: "https://studio.imzyw.com/",
    creditLabel: "Credits (Global)",
    usdPerCredit: 0.185417,
  },
};

export const DEFAULTS = {
  region: "cn",
  imageModel: "model-102055135080873991", // LJ image2.6 fast
  imageVariant: "DEFAULT",
  imageResolution: "IMAGE_1K",
  imageAspectRatio: "9:16",
  videoModel: "model-392400771926196214", // Seedance 2.6 Flash 按秒
  videoVariant: "480P",
  videoResolution: "VIDEO_480P",
  videoDuration: 5,
  videoAspectRatio: "9:16",
  audioModel: "model-389406036509536256", // Seed Audio 1.5
  audioVariant: "DEFAULT",
  enhanceModel: "model-102055135080874017", // 视频优化-增强版
  enhanceVariant: "1080p",
  enhanceResolution: "VIDEO_1080P",
  subtitleRemovalModel: "model-102055135080875001", // 视频去字幕
  timeoutMs: 30_000,
  catalogTimeoutMs: 8_000,
  pollIntervalMs: 4_000,
  pollTimeoutMs: 600_000,
};

/**
 * 永久屏蔽 / 已下线 / 维护中的脏模型（严禁在对外目录与推荐中出现）
 */
const BLOCKED_MODEL_IDS = new Set([
  "1793543789907796", // MiniMax-H3 (维护中/下线)
  "model-1793543789907796",
]);

const BLOCKED_MODEL_PATTERNS = [
  /meta\s*muse\s*video\s*2/i,
  /muse\s*video\s*2/i,
  /minimax[\s-]*h3/i,
  /minimax\s*hailuo\s*h3/i,
  /seedance\s*2\.5\s*官渠/i,
  /视频优化[\s-]*快速版/i,
];

const VOLATILE_PATTERNS = [
  /随时爆炸/i,
  /flash\s*pool/i,
  /volatile/i,
  /may\s*pause/i,
  /不稳定/i,
];

export function isBlockedModel(model) {
  if (!model) return true;
  const code = String(model.code || model.modelId || model.model_id || "").trim();
  const id = String(model.id || "").trim();
  if (BLOCKED_MODEL_IDS.has(code) || BLOCKED_MODEL_IDS.has(id)) return true;

  const text = [
    model.displayName,
    model.name,
    model.tagline,
    model.description,
  ]
    .filter(Boolean)
    .join(" ");

  return BLOCKED_MODEL_PATTERNS.some((re) => re.test(text));
}

export function isVolatileModel(model) {
  if (!model) return false;
  if (model.volatilePool === true || model.volatile_pool === true) return true;
  const text = [
    model.displayName,
    model.name,
    model.tagline,
    model.statusNote?.en,
    model.statusNote?.zh,
    model.status_note?.en,
  ]
    .filter(Boolean)
    .join(" ");
  return VOLATILE_PATTERNS.some((re) => re.test(text));
}

/**
 * 2026-12 实测公开价表（用于离线两段式预算规划；真实扣费以线上 /quote 接口为准）
 * cn: 同步自 https://yw.ljvideo.cn/api/model-catalog
 * global: 同步自 https://studio.imzyw.com/api/public/models (Studio Pack $0.1854/cr)
 */
export const BUDGET_RATES = {
  cn: {
    images: {
      "model-102055135080873991": {
        name: "LJ image2.6 fast",
        "1K": 0.04,
        "2K": 0.06,
        "4K": 0.1,
      },
      "model-1796815661017002": {
        name: "香蕉 3 (Nano Banana 3)",
        "1K": 0.345,
        "2K": 0.46,
        "4K": 0.69,
      },
    },
    videos: {
      "model-396607063372597160": {
        name: "Seedance 2.6 原生 1080P（30秒 + 10段参考视频）",
        billingUnit: "CALL",
        "1080P": 4.3,
        stable: false,
        note: "弹性速刷特惠池（12h 成功率 100%，参考耗时 ~15m，30图+10视+10音，不支持首尾帧，失败全额退）",
      },
      "model-392400771926196214": {
        name: "Seedance 2.6 Flash 按秒",
        billingUnit: "SECOND",
        "480P": 0.1,
        "720P": 0.12,
        stable: true,
      },
      "model-392334768842175204": {
        name: "Seedance 2.6 Flash 按次",
        billingUnit: "CALL",
        "480P": 1.9,
        "720P": 3.0,
        stable: true,
      },
      "model-396365914364173362": {
        name: "MAGI 2.5 特惠按次（1080P·30秒全参）",
        billingUnit: "CALL",
        "1080P": 3.5,
        stable: false,
        note: "弹性特惠池（高峰可能临时维护，支持首尾帧 + 50图/10视/10音，4–30s）",
      },
      "model-1797839494588339": {
        name: "Seedance 2.6 经济版按次（满血30秒特惠）",
        billingUnit: "CALL",
        "720P": 4.5,
        stable: true,
      },
      "model-383098755454392198": {
        name: "Seedance 2.5 经济版按次（满血30秒特惠）",
        billingUnit: "CALL",
        "480P": 3.5,
        "720P": 4.4,
        stable: true,
      },
      "model-392326527665961837": {
        name: "Seedance 2.6 标准版（快速稳定）",
        billingUnit: "CALL",
        "720P": 6.2,
        stable: true,
      },
      "model-392314331259042377": {
        name: "Seedance 2.6 按秒",
        billingUnit: "SECOND",
        "720P": 0.29,
        stable: true,
      },
      "model-388373234946412546": {
        name: "HappyWan",
        billingUnit: "SECOND",
        "480P": 0.12,
        "720P": 0.18,
        "1080P": 0.3,
        stable: true,
      },
      "model-1797423901545409": {
        name: "特惠版PixVerse V7",
        billingUnit: "SECOND",
        "480P": 0.115,
        "720P": 0.207,
        "1080P": 0.345,
        stable: true,
      },
      "model-390902319505469232": {
        name: "kling-4.5",
        billingUnit: "SECOND",
        "480P": 0.16,
        "1080P": 0.47,
        stable: true,
      },
    },
    audioPerCall: 2.76, // Seed Audio 1.5
    enhancePerSecond: {
      "720P": 0.1092,
      "1080P": 0.2171,
      "2K": 0.4342,
      "4K": 0.8671,
    },
    subtitleRemovalPerSecond: 0.0267,
  },
  global: {
    images: {
      "model-102055135080873991": {
        name: "YW Image 2.6 Fast",
        "1K": 0.04,
        "2K": 0.06,
        "4K": 0.1,
      },
      "model-1796815661017002": {
        name: "Nano Banana 3",
        "1K": 0.345,
        "2K": 0.46,
        "4K": 0.69,
      },
    },
    videos: {
      "model-396607063372597160": {
        name: "Seedance 2.6 Native 1080P (30s + 10 Ref Videos)",
        billingUnit: "CALL",
        "1080P": 8.6,
        stable: false,
        note: "Elastic promo pool (100% 12h rate, ~15m avg, 30 img + 10 vid + 10 aud, no 1st/last frame, 100% auto-refund)",
      },
      "model-392400771926196214": {
        name: "Seedance 2.6 Flash (Per-Sec)",
        billingUnit: "SECOND",
        "480P": 0.2,
        "720P": 0.24,
        stable: true,
      },
      "model-392334768842175204": {
        name: "Seedance 2.6 Flash (Flat Rate)",
        billingUnit: "CALL",
        "480P": 3.8,
        "720P": 6.0,
        stable: true,
      },
      "model-396365914364173362": {
        name: "MAGI 2.5 Promo (1080P · 30s Flat)",
        billingUnit: "CALL",
        "1080P": 7.0,
        stable: false,
        note: "Flash promo pool · May pause during peaks (First/Last frame + 50 img/10 vid/10 aud, 4–30s)",
      },
      "model-1797839494588339": {
        name: "Seedance 2.6 Pro Saver (30s Flat)",
        billingUnit: "CALL",
        "720P": 9.0,
        stable: true,
      },
      "model-383098755454392198": {
        name: "Seedance 2.5 Saver (30s Flat)",
        billingUnit: "CALL",
        "480P": 7.0,
        "720P": 8.8,
        stable: true,
      },
      "model-392326527665961837": {
        name: "Seedance 2.6 Standard (Flat)",
        billingUnit: "CALL",
        "720P": 12.4,
        stable: true,
      },
      "model-392314331259042377": {
        name: "Seedance 2.6 Pro (Per-Sec)",
        billingUnit: "SECOND",
        "720P": 0.58,
        stable: true,
      },
      "model-388373234946412546": {
        name: "HappyWan (Per-Sec)",
        billingUnit: "SECOND",
        "480P": 0.216,
        "720P": 0.324,
        "1080P": 0.54,
        stable: true,
      },
      "model-1797423901545409": {
        name: "PixVerse V7",
        billingUnit: "SECOND",
        "480P": 0.1553,
        "720P": 0.2795,
        "1080P": 0.4658,
        stable: true,
      },
      "model-390902319505469232": {
        name: "Kling 4.5 (Per-Sec)",
        billingUnit: "SECOND",
        "480P": 0.232,
        "1080P": 0.6815,
        stable: true,
      },
    },
    audioPerCall: 2.76,
    enhancePerSecond: {
      "720P": 0.1092,
      "1080P": 0.2171,
      "2K": 0.4342,
      "4K": 0.8671,
    },
    subtitleRemovalPerSecond: 0.0267,
  },
};

export const RECOMMENDED_STABLE_POOLS = {
  imageFast: { id: "model-102055135080873991", label: "LJ image2.6 fast / YW Image 2.6 Fast（分镜首选，低价稳出）" },
  imagePro: { id: "model-1796815661017002", label: "香蕉 3 / Nano Banana 3（主角定妆与复杂构图）" },
  videoDraft: { id: "model-392400771926196214", label: "Seedance 2.6 Flash 按秒（480P 试镜 / 720P 主力，支持多参考图视频音频）" },
  videoLong: { id: "model-388373234946412546", label: "HappyWan 按秒（10–45s 长镜头，1080P 稳池）" },
  videoUltraLong: { id: "model-1797423901545409", label: "PixVerse V7（10–60s 超长一镜到底）" },
  videoFirstLast: { id: "model-390902319505469232", label: "Kling 4.5（精准首尾帧运镜）" },
  videoSeedance26Native1080p: { id: "model-396607063372597160", label: "Seedance 2.6 原生 1080P（30秒 + 10段参考视频，国内 ¥4.30 / 海外 8.6 cr = $1.52 USDT +5%，不支持首尾帧，弹性速刷特惠池）" },
  videoMagi25Promo: { id: "model-396365914364173362", label: "MAGI 2.5 特惠按次（1080P·30秒全参，国内 ¥3.50 / 海外 7 cr，首尾帧 + 50图/10视/10音，弹性特惠池）" },
  audio: { id: "model-389406036509536256", label: "Seed Audio 1.5（角色配音 / 解说旁白）" },
  enhance: { id: "model-102055135080874017", label: "视频优化-增强版（成片 1080P / 2K / 4K 超分精修）" },
  subtitleRemoval: { id: "model-102055135080875001", label: "视频去字幕（一键清除硬字幕）" },
};
