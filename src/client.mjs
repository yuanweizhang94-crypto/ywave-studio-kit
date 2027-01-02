/**
 * 一帧漫剧工坊（YWave Studio Kit）核心 Open v1 SDK
 * 零外部 npm 依赖，纯 Node.js >= 18 ESM，兼容 macOS / Linux / Windows
 *
 * 默认线路：
 *   国内极速线 (YWAVE_REGION=cn):     https://yw.ljvideo.cn/api/open/v1
 *   海外全球线 (YWAVE_REGION=global): https://studio.imzyw.com/api/open/v1
 *   自定义端点: YWAVE_API_BASE=https://your-gateway.example/api/open/v1
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  BUDGET_RATES,
  DEFAULTS,
  RECOMMENDED_STABLE_POOLS,
  REGIONS,
  isBlockedModel,
  isVolatileModel,
} from "./config.mjs";

const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
};

const EXT_BY_MIME = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/webm": ".webm",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/mp4": ".m4a",
  "audio/ogg": ".ogg",
  "audio/flac": ".flac",
};

const QUOTE_PATHS = {
  image: "images/quote",
  images: "images/quote",
  video: "videos/quote",
  videos: "videos/quote",
  audio: "audios/quote",
  audios: "audios/quote",
  enhance: "videos/enhancements/quote",
  enhancement: "videos/enhancements/quote",
  enhancements: "videos/enhancements/quote",
  video_enhance: "videos/enhancements/quote",
  subtitle: "videos/subtitle-removal/quote",
  subtitles: "videos/subtitle-removal/quote",
  "subtitle-removal": "videos/subtitle-removal/quote",
  subtitle_removal: "videos/subtitle-removal/quote",
};

const TERMINAL_SUCCESS = new Set(["SUCCESS", "SUCCEEDED", "COMPLETED"]);
const TERMINAL_FAILURE = new Set(["FAILED", "ERROR", "CANCELED", "CANCELLED"]);

export function resolveConfig(overrides = {}, env = process.env) {
  const rawRegion = String(overrides.region ?? env.YWAVE_REGION ?? DEFAULTS.region)
    .trim()
    .toLowerCase();
  const regionKey = rawRegion === "global" || rawRegion === "intl" || rawRegion === "en" ? "global" : "cn";
  const preset = REGIONS[regionKey];

  const customBase = String(overrides.apiBase ?? env.YWAVE_API_BASE ?? "").trim();
  const apiBase = (customBase || preset.apiBase).replace(/\/+$/, "");

  const isCustomBase = Boolean(customBase) && !apiBase.startsWith("https://yw.ljvideo.cn") && !apiBase.startsWith("https://studio.imzyw.com");
  const publicCatalogUrl = overrides.publicCatalogUrl ?? env.YWAVE_PUBLIC_CATALOG_URL ?? (isCustomBase ? null : preset.publicCatalogUrl);
  const publicHealthUrl = overrides.publicHealthUrl ?? env.YWAVE_PUBLIC_HEALTH_URL ?? (isCustomBase ? null : preset.publicHealthUrl);

  const apiKey = String(overrides.apiKey ?? env.YWAVE_API_KEY ?? "").trim();
  const authMode = String(overrides.authMode ?? env.YWAVE_AUTH_MODE ?? "x-api-key")
    .trim()
    .toLowerCase();

  return {
    region: regionKey,
    regionLabel: isCustomBase ? `自定义 Open v1 端点 (${apiBase})` : preset.label,
    apiBase,
    publicCatalogUrl,
    publicHealthUrl,
    getKeyUrl: preset.getKeyUrl,
    studioUrl: preset.studioUrl,
    canvasUrl: preset.canvasUrl,
    modelsUrl: preset.modelsUrl,
    creditLabel: preset.creditLabel,
    usdPerCredit: preset.usdPerCredit,
    apiKey,
    authMode,
    isCustomBase,
    timeoutMs: Number(overrides.timeoutMs ?? DEFAULTS.timeoutMs),
    catalogTimeoutMs: Number(overrides.catalogTimeoutMs ?? DEFAULTS.catalogTimeoutMs),
  };
}

/**
 * 生成符合网关要求的 Idempotency-Key（长度 8–128 字符）
 */
export function makeIdempotencyKey(prefix = "ywkit") {
  const cleanPrefix = String(prefix || "ywkit").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "ywkit";
  const key = `${cleanPrefix}_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  return key.slice(0, 128);
}

export function normalizeIdempotencyKey(value, prefix = "ywkit") {
  if (!value) return makeIdempotencyKey(prefix);
  const str = String(value).trim();
  if (str.length >= 8 && str.length <= 128) return str;
  if (str.length < 8) return `${str}_${crypto.randomBytes(4).toString("hex")}`.slice(0, 128);
  return crypto.createHash("sha256").update(str).digest("hex").slice(0, 48);
}

export function mimeTypeForPath(filePath) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

export function normalizeImageSpec({ variant, resolution } = {}) {
  const rawRes = String(resolution ?? variant ?? DEFAULTS.imageResolution).trim().toUpperCase();
  if (rawRes === "4K" || rawRes === "IMAGE_4K") {
    return { variant: variant || "IMAGE_4K", resolution: "IMAGE_4K" };
  }
  if (rawRes === "2K" || rawRes === "IMAGE_2K") {
    return { variant: variant || "IMAGE_2K", resolution: "IMAGE_2K" };
  }
  return { variant: variant || "DEFAULT", resolution: "IMAGE_1K" };
}

export function normalizeVideoSpec({ variant, resolution } = {}) {
  const raw = String(resolution ?? variant ?? DEFAULTS.videoVariant).trim().toUpperCase();
  if (raw === "1080P" || raw === "VIDEO_1080P") {
    return { variant: variant || "1080P", resolution: "VIDEO_1080P" };
  }
  if (raw === "720P" || raw === "VIDEO_720P") {
    return { variant: variant || "720P", resolution: "VIDEO_720P" };
  }
  if (raw === "4K" || raw === "VIDEO_4K") {
    return { variant: variant || "4K", resolution: "VIDEO_4K" };
  }
  if (raw === "2K" || raw === "VIDEO_2K") {
    return { variant: variant || "2K", resolution: "VIDEO_2K" };
  }
  return { variant: variant || "480P", resolution: "VIDEO_480P" };
}

export function normalizeEnhanceSpec({ variant, resolution } = {}) {
  const raw = String(resolution ?? variant ?? DEFAULTS.enhanceVariant).trim().toUpperCase();
  if (raw === "4K" || raw === "VIDEO_4K") {
    return { variant: variant || "4k", resolution: "VIDEO_4K" };
  }
  if (raw === "2K" || raw === "VIDEO_2K") {
    return { variant: variant || "2k", resolution: "VIDEO_2K" };
  }
  if (raw === "720P" || raw === "VIDEO_720P") {
    return { variant: variant || "720p", resolution: "VIDEO_720P" };
  }
  return { variant: variant || "1080p", resolution: "VIDEO_1080P" };
}

export function buildMissingKeyResult(config, action = "调用此接口") {
  const winCmd = `$env:YWAVE_API_KEY="yw_your_key_here"`;
  const unixCmd = `export YWAVE_API_KEY="yw_your_key_here"`;
  return {
    ok: false,
    error: "MISSING_API_KEY",
    action,
    region: config.region,
    apiBase: config.apiBase,
    getKeyUrl: config.getKeyUrl,
    envVar: "YWAVE_API_KEY",
    message:
      config.region === "global"
        ? `未检测到 YWAVE_API_KEY，无法${action}。请前往 ${config.getKeyUrl}（Global Studio，支持 Google/GitHub 一键登录、10 链 USDT/USDC $2 起 +5% 或银行卡/Apple Pay $5 起）获取 API Key 后配置环境变量：${unixCmd}`
        : `未检测到 YWAVE_API_KEY，无法${action}。请前往 ${config.getKeyUrl} 获取 API Key（个人免执照按量使用；企业/工作室支持开票，税点自理），然后执行：${unixCmd}`,
    setupCommands: {
      macos_linux: unixCmd,
      windows_powershell: winCmd,
    },
    links: {
      getKeyUrl: config.getKeyUrl,
      studioUrl: config.studioUrl,
      canvasUrl: config.canvasUrl,
      modelsUrl: config.modelsUrl,
    },
  };
}

function unwrapData(json) {
  if (json && typeof json === "object" && Object.prototype.hasOwnProperty.call(json, "data")) {
    return json.data;
  }
  return json;
}

function formatHttpError(status, payload, rawText, url) {
  const serverMsg =
    (payload && typeof payload === "object" && (payload.message || payload.error?.message || payload.error)) ||
    rawText?.slice(0, 300) ||
    `HTTP ${status}`;
  return {
    ok: false,
    error: `HTTP_${status}`,
    status,
    url,
    message: typeof serverMsg === "string" ? serverMsg : JSON.stringify(serverMsg),
    raw: payload ?? rawText ?? null,
  };
}

function normalizeModelId(m) {
  const code = String(m.code || "").trim();
  if (code) return code;
  const id = String(m.id || "").trim();
  if (!id) return "";
  return id.startsWith("model-") ? id : `model-${id}`;
}

function bareModelId(mOrCode) {
  const val = typeof mOrCode === "string" ? mOrCode : String(mOrCode?.id || mOrCode?.code || "");
  return val.replace(/^model-/, "");
}

function normalizeCategory(raw) {
  const cat = String(raw || "").trim().toUpperCase();
  if (cat === "ALL" || cat === "") return "ALL";
  if (cat === "VIDEO" || cat === "VIDEO_R2V") return "VIDEO_R2V";
  if (cat === "ENHANCE" || cat === "VIDEO_ENHANCE") return "VIDEO_ENHANCE";
  if (cat === "IMAGE") return "IMAGE";
  if (cat === "AUDIO") return "AUDIO";
  if (cat === "LLM") return "LLM";
  return cat;
}

function sanitizeModelEntry(m, healthMap) {
  const code = normalizeModelId(m);
  const idNum = bareModelId(m.id || code);
  const rawHealth = m.health || healthMap?.get(idNum) || healthMap?.get(code) || null;
  let health = null;
  if (rawHealth) {
    const avgDurationSec =
      rawHealth.avgDurationSec != null
        ? Math.round(Number(rawHealth.avgDurationSec))
        : rawHealth.avgDurationMs != null
          ? Math.round(Number(rawHealth.avgDurationMs) / 1000)
          : null;
    health = {
      windowHours: Number(rawHealth.windowHours ?? 12),
      successRate: rawHealth.successRate != null ? Number(rawHealth.successRate) : null,
      avgDurationSec,
      hourlyRates: Array.isArray(rawHealth.hourlyRates) ? rawHealth.hourlyRates : undefined,
    };
  }
  const volatile = isVolatileModel(m);
  return {
    id: code,
    rawId: idNum,
    name: m.displayName || m.name || code,
    manufacturer: m.manufacturer || null,
    category: String(m.category || "OTHER").toUpperCase(),
    status: String(m.status || "UNKNOWN").toUpperCase(),
    volatilePool: volatile,
    statusNote: m.statusNote || (volatile ? { code: "volatile", tier: "warn", zh: "特惠波动池，批量前请查健康度", en: "Flash pool · May pause" } : null),
    health,
    supportsFirstFrame: Boolean(m.supportsFirstFrame),
    supportsLastFrame: Boolean(m.supportsLastFrame),
    supportsFirstLastFrames: Boolean(m.supportsFirstLastFrames || (m.supportsFirstFrame && m.supportsLastFrame)),
    supportsReferenceImages: Boolean(m.supportsReferenceImages),
    maxReferenceImages: Number(m.maxReferenceImages ?? 0),
    supportsReferenceVideos: Boolean(m.supportsReferenceVideos),
    maxReferenceVideos: Number(m.maxReferenceVideos ?? 0),
    supportsReferenceAudios: Boolean(m.supportsReferenceAudios),
    maxReferenceAudios: Number(m.maxReferenceAudios ?? 0),
    videoSubtitleRemoval: Boolean(m.videoSubtitleRemoval),
    variants: Array.isArray(m.variants)
      ? m.variants.map((v) => ({
          code: v.code || "",
          displayName: v.displayName || v.code || "",
          billingUnit: v.billingUnit || "",
          creditsPerUnit:
            v.creditsPerUnit != null
              ? Number(v.creditsPerUnit)
              : v.creditPrice != null
                ? Number(v.creditPrice)
                : v.price != null
                  ? Number(v.price)
                  : null,
          minDurationSeconds: v.minDurationSeconds ?? null,
          maxDurationSeconds: v.maxDurationSeconds ?? null,
        }))
      : [],
  };
}

export function extractRunOutput(runData) {
  const data = runData && typeof runData === "object" ? runData : {};
  const outputs = data.outputs;
  let url = null;
  let thumbnailUrl = null;
  let storageKey = null;
  let mediaType = null;

  const pickItem = (item, fallbackType = null) => {
    if (!item || typeof item !== "object") return false;
    const candidateUrl = item.url || item.downloadUrl || item.signedUrl || null;
    if (candidateUrl && !url) url = candidateUrl;
    if (item.thumbnailUrl && !thumbnailUrl) thumbnailUrl = item.thumbnailUrl;
    if (item.storageKey && !storageKey) storageKey = item.storageKey;
    if ((item.type || item.mediaType || fallbackType) && !mediaType) {
      mediaType = item.type || item.mediaType || fallbackType;
    }
    return Boolean(url || storageKey);
  };

  if (outputs && typeof outputs === "object" && !Array.isArray(outputs)) {
    if (outputs.asset) pickItem(outputs.asset);
    if (outputs.video) pickItem(outputs.video, "video");
    if (outputs.audio) pickItem(outputs.audio, "audio");
    if (Array.isArray(outputs.images) && outputs.images.length > 0) pickItem(outputs.images[0], "image");
    if (Array.isArray(outputs.videos) && outputs.videos.length > 0) pickItem(outputs.videos[0], "video");
    if (Array.isArray(outputs.audios) && outputs.audios.length > 0) pickItem(outputs.audios[0], "audio");
    if (Array.isArray(outputs.assets) && outputs.assets.length > 0) pickItem(outputs.assets[0]);
  } else if (Array.isArray(outputs) && outputs.length > 0) {
    const first = outputs[0];
    if (typeof first === "string") {
      url = first;
    } else {
      pickItem(first);
    }
  }

  if (!url && typeof data.outputUrl === "string") url = data.outputUrl;
  if (!storageKey && typeof data.storageKey === "string") storageKey = data.storageKey;

  return { url, thumbnailUrl, storageKey, mediaType, outputs: outputs ?? null };
}

function guessExtFromUrlAndType(url, contentType, fallback = ".bin") {
  if (contentType) {
    const clean = String(contentType).split(";")[0].trim().toLowerCase();
    if (EXT_BY_MIME[clean]) return EXT_BY_MIME[clean];
  }
  if (url) {
    try {
      const pathname = new URL(url).pathname;
      const ext = path.extname(pathname).toLowerCase();
      if (ext && ext.length <= 6) return ext;
    } catch {
      // ignore invalid url
    }
  }
  return fallback;
}

function round4(n) {
  return Number(Number(n).toFixed(4));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function planDramaBudget({
  episodes = 10,
  shotsPerEpisode = 8,
  avgShotSeconds = 5,
  draftRatio = 1.5,
  retakeFactor = 1.2,
  imageModel = DEFAULTS.imageModel,
  imageResolution = "1K",
  videoModel = DEFAULTS.videoModel,
  resolution = "720P",
  draftResolution = "480P",
  region = DEFAULTS.region,
  includeAudio = true,
  includeEnhance = false,
  includeSubtitleRemoval = false,
} = {}) {
  const cfg = resolveConfig({ region });
  const rateTable = BUDGET_RATES[cfg.region];
  const epCount = Math.max(1, Math.round(Number(episodes) || 1));
  const shotsPerEp = Math.max(1, Math.round(Number(shotsPerEpisode) || 1));
  const shotSec = Math.max(1, Number(avgShotSeconds) || 5);
  const dRatio = Math.max(0, Number(draftRatio ?? 1.5));
  const rFactor = Math.max(1, Number(retakeFactor ?? 1.2));

  const imgKey = rateTable.images[imageModel] ? imageModel : DEFAULTS.imageModel;
  const imgInfo = rateTable.images[imgKey];
  const imgRes = ["1K", "2K", "4K"].includes(String(imageResolution).toUpperCase())
    ? String(imageResolution).toUpperCase()
    : "1K";
  const imgUnit = imgInfo[imgRes] ?? imgInfo["1K"];

  const vidKey = rateTable.videos[videoModel] ? videoModel : DEFAULTS.videoModel;
  const vidInfo = rateTable.videos[vidKey];
  const finalRes = String(resolution || "720P").toUpperCase();
  const draftRes = String(draftResolution || "480P").toUpperCase();

  const finalVideoUnit = vidInfo[finalRes] ?? vidInfo["720P"] ?? vidInfo["1080P"] ?? vidInfo["480P"];
  const draftVideoUnit = vidInfo[draftRes] ?? rateTable.videos[DEFAULTS.videoModel]["480P"];
  const resolvedFinalRes = vidInfo[finalRes] != null ? finalRes : vidInfo["720P"] != null ? "720P" : Object.keys(vidInfo).find((k) => /\d+P/i.test(k)) || "720P";

  const totalShots = epCount * shotsPerEp;
  const totalSeconds = totalShots * shotSec;
  const totalDraftShots = Math.round(totalShots * dRatio);

  const calcVidCost = (info, unit, seconds, count) =>
    info.billingUnit === "CALL" ? unit * count : unit * seconds * count;

  const imageCredits = round4(totalShots * rFactor * imgUnit);
  const stage1DraftCredits = round4(calcVidCost(vidInfo, draftVideoUnit, shotSec, totalDraftShots));
  const stage2FinalCredits = round4(calcVidCost(vidInfo, finalVideoUnit, shotSec, Math.round(totalShots * rFactor)));

  const audioCredits = includeAudio ? round4(totalShots * rateTable.audioPerCall) : 0;
  const enhanceUnit = rateTable.enhancePerSecond[resolvedFinalRes] ?? rateTable.enhancePerSecond["1080P"];
  const enhanceCredits = includeEnhance ? round4(totalSeconds * enhanceUnit) : 0;
  const subtitleCredits = includeSubtitleRemoval ? round4(totalSeconds * rateTable.subtitleRemovalPerSecond) : 0;

  const totalCredits = round4(
    imageCredits + stage1DraftCredits + stage2FinalCredits + audioCredits + enhanceCredits + subtitleCredits
  );
  // 对比直接用精修分辨率盲抽试镜的花费
  const naiveAllFinalCredits = round4(
    imageCredits +
      calcVidCost(vidInfo, finalVideoUnit, shotSec, Math.round(totalShots * (dRatio + rFactor))) +
      audioCredits +
      enhanceCredits +
      subtitleCredits
  );
  const savedCredits = round4(Math.max(0, naiveAllFinalCredits - totalCredits));
  const savedPercent = naiveAllFinalCredits > 0 ? round4((savedCredits / naiveAllFinalCredits) * 100) : 0;

  return {
    ok: true,
    region: cfg.region,
    regionLabel: cfg.regionLabel,
    creditLabel: cfg.creditLabel,
    disclaimer: "以上基于 2026-12 公开目录单价测算，仅供参考；真实扣费以线上 quote 接口与运行记录为准，失败任务自动退还。",
    parameters: {
      episodes: epCount,
      shotsPerEpisode: shotsPerEp,
      totalShots,
      avgShotSeconds: shotSec,
      totalFinalVideoSeconds: totalSeconds,
      draftRatio: dRatio,
      retakeFactor: rFactor,
      draftResolution: draftRes,
      finalResolution: resolvedFinalRes,
      imageModel: imgKey,
      imageResolution: imgRes,
      videoModel: vidKey,
      includeAudio: Boolean(includeAudio),
      includeEnhance: Boolean(includeEnhance),
      includeSubtitleRemoval: Boolean(includeSubtitleRemoval),
    },
    twoStageBreakdown: {
      keyframes: {
        modelId: imgKey,
        modelName: imgInfo.name,
        resolution: imgRes,
        countWithRetakes: Math.round(totalShots * rFactor),
        unitCredits: imgUnit,
        credits: imageCredits,
      },
      stage1DraftAudition: {
        modelId: vidKey,
        modelName: vidInfo.name,
        resolution: draftRes,
        billingUnit: vidInfo.billingUnit,
        draftShots: totalDraftShots,
        credits: stage1DraftCredits,
        tip: "先用 480P 验证走位、表情与构图，筛除废片后再进精修阶段",
      },
      stage2FinalRender: {
        modelId: vidKey,
        modelName: vidInfo.name,
        resolution: resolvedFinalRes,
        billingUnit: vidInfo.billingUnit,
        finalShotsWithRetakes: Math.round(totalShots * rFactor),
        credits: stage2FinalCredits,
      },
      audioDubbing: {
        enabled: Boolean(includeAudio),
        modelId: DEFAULTS.audioModel,
        credits: audioCredits,
      },
      videoEnhance: {
        enabled: Boolean(includeEnhance),
        modelId: DEFAULTS.enhanceModel,
        credits: enhanceCredits,
      },
      subtitleRemoval: {
        enabled: Boolean(includeSubtitleRemoval),
        modelId: DEFAULTS.subtitleRemovalModel,
        credits: subtitleCredits,
      },
    },
    totals: {
      totalCredits,
      perEpisodeCredits: round4(totalCredits / epCount),
      perShotCredits: round4(totalCredits / totalShots),
      approxUsd: cfg.usdPerCredit ? round4(totalCredits * cfg.usdPerCredit) : null,
      comparisonVsAllFinalCredits: naiveAllFinalCredits,
      estimatedSavedCredits: savedCredits,
      estimatedSavedPercent: savedPercent,
    },
    recommendedStablePools: RECOMMENDED_STABLE_POOLS,
    links: {
      getKeyUrl: cfg.getKeyUrl,
      studioUrl: cfg.studioUrl,
      canvasUrl: cfg.canvasUrl,
      modelsUrl: cfg.modelsUrl,
    },
  };
}

export class YWaveClient {
  constructor(options = {}) {
    this.config = resolveConfig(options, options.env ?? process.env);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  #authHeaders(extra = {}) {
    if (this.config.authMode === "bearer") {
      return { Authorization: `Bearer ${this.config.apiKey}`, ...extra };
    }
    return { "X-API-Key": this.config.apiKey, ...extra };
  }

  #requireKey(action) {
    if (!this.config.apiKey) return buildMissingKeyResult(this.config, action);
    return null;
  }

  async #requestJson(url, { method = "GET", headers = {}, body, timeoutMs } = {}) {
    try {
      const res = await this.fetchImpl(url, {
        method,
        headers: {
          Accept: "application/json",
          ...headers,
        },
        body,
        signal: AbortSignal.timeout(timeoutMs ?? this.config.timeoutMs),
      });
      const rawText = await res.text();
      let payload = null;
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = null;
        }
      }
      if (!res.ok) {
        return formatHttpError(res.status, payload, rawText, url);
      }
      if (payload && typeof payload === "object" && typeof payload.code === "number" && payload.code !== 200 && payload.code !== 0) {
        return {
          ok: false,
          error: `API_${payload.code}`,
          status: res.status,
          code: payload.code,
          url,
          message: String(payload.message || `API 返回业务错误码 ${payload.code}`),
          raw: payload,
        };
      }
      return { ok: true, status: res.status, raw: payload, data: unwrapData(payload) };
    } catch (err) {
      return {
        ok: false,
        error: "NETWORK_ERROR",
        url,
        message: err?.message || String(err),
      };
    }
  }

  async #fetchHealthMap() {
    const map = new Map();
    if (!this.config.publicHealthUrl) return { map, meta: null };
    const resp = await this.#requestJson(this.config.publicHealthUrl, {
      timeoutMs: this.config.catalogTimeoutMs,
    });
    if (!resp.ok) return { map, meta: { ok: false, error: resp.message } };
    const d = resp.data;
    const list = Array.isArray(d?.models) ? d.models : Array.isArray(d) ? d : [];
    for (const item of list) {
      const id = bareModelId(item.modelId || item.code || item.id);
      if (!id) continue;
      map.set(id, {
        windowHours: d?.windowHours ?? 12,
        successRate: item.successRate,
        avgDurationMs: item.avgDurationMs,
        avgDurationSec: item.avgDurationSec,
        hourlyRates: item.hourlyRates,
      });
    }
    return {
      map,
      meta: {
        ok: true,
        windowHours: d?.windowHours ?? 12,
        updatedAt: d?.updatedAt ?? null,
      },
    };
  }

  async getBalance() {
    const missing = this.#requireKey("查询账户余额");
    if (missing) return missing;
    const resp = await this.#requestJson(`${this.config.apiBase}/balance`, {
      headers: this.#authHeaders(),
    });
    if (!resp.ok) return resp;
    return {
      ok: true,
      region: this.config.region,
      apiBase: this.config.apiBase,
      balance: resp.data,
      links: { getKeyUrl: this.config.getKeyUrl, studioUrl: this.config.studioUrl },
    };
  }

  async listModels({
    includeHealth = true,
    category = "ALL",
    query = "",
    activeOnly = true,
    excludeVolatile = false,
    minSuccessRate = 0,
  } = {}) {
    const targetCategory = normalizeCategory(category);
    const q = String(query || "").trim().toLowerCase();
    const minRate = Number(minSuccessRate || 0);

    let source = "public_catalog";
    let rawModels = null;
    let healthMeta = null;
    let healthMap = new Map();

    // 1. 有 Key 时优先读认证端点 /models，并与公开健康度合并
    if (this.config.apiKey) {
      const authResp = await this.#requestJson(`${this.config.apiBase}/models`, {
        headers: this.#authHeaders(),
        timeoutMs: this.config.catalogTimeoutMs,
      });
      if (authResp.ok) {
        rawModels = Array.isArray(authResp.data) ? authResp.data : Array.isArray(authResp.data?.models) ? authResp.data.models : null;
        if (rawModels) source = "authenticated_api";
      } else if (authResp.status === 401 || authResp.status === 403) {
        return authResp;
      }
    }

    // 2. 拉取健康度或公开目录兜底
    if (!rawModels && this.config.publicCatalogUrl) {
      const pubResp = await this.#requestJson(this.config.publicCatalogUrl, {
        timeoutMs: this.config.catalogTimeoutMs,
      });
      if (!pubResp.ok) return pubResp;
      rawModels = Array.isArray(pubResp.data) ? pubResp.data : Array.isArray(pubResp.data?.models) ? pubResp.data.models : [];
      source = "public_catalog";
    } else if (!rawModels) {
      return this.#requireKey("获取模型列表") || {
        ok: false,
        error: "CATALOG_UNAVAILABLE",
        message: "当前自定义端点未配置公开目录地址，请先设置 YWAVE_API_KEY。",
      };
    }

    if (includeHealth) {
      if (this.config.publicHealthUrl) {
        const fetched = await this.#fetchHealthMap();
        healthMap = fetched.map;
        healthMeta = fetched.meta;
      } else if (source === "authenticated_api" && this.config.publicCatalogUrl) {
        // 海外站健康度内嵌于 publicCatalogUrl
        const pubHealthResp = await this.#requestJson(this.config.publicCatalogUrl, {
          timeoutMs: this.config.catalogTimeoutMs,
        });
        if (pubHealthResp.ok && Array.isArray(pubHealthResp.data)) {
          for (const pm of pubHealthResp.data) {
            if (pm.health) healthMap.set(bareModelId(pm), pm.health);
          }
          healthMeta = { ok: true, windowHours: 12 };
        }
      }
    }

    const sanitized = rawModels
      .filter((m) => !isBlockedModel(m))
      .map((m) => sanitizeModelEntry(m, healthMap));

    const filtered = sanitized.filter((m) => {
      if (activeOnly && m.status !== "ACTIVE") return false;
      if (excludeVolatile && m.volatilePool) return false;
      if (targetCategory !== "ALL" && m.category !== targetCategory) return false;
      if (minRate > 0 && m.health?.successRate != null && m.health.successRate < minRate) return false;
      if (q) {
        const hay = `${m.id} ${m.name} ${m.manufacturer || ""} ${m.category} ${m.statusNote?.zh || ""} ${m.statusNote?.en || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return {
      ok: true,
      source,
      region: this.config.region,
      apiBase: this.config.apiBase,
      healthMeta,
      summary: {
        totalAfterBlockFilter: sanitized.length,
        returned: filtered.length,
        filters: { category: targetCategory, query: q, activeOnly, excludeVolatile, minSuccessRate: minRate },
      },
      models: filtered,
      links: {
        modelsUrl: this.config.modelsUrl,
        getKeyUrl: this.config.getKeyUrl,
      },
    };
  }

  async uploadMedia(filePath) {
    const missing = this.#requireKey("上传本地素材");
    if (missing) return missing;

    const absPath = path.resolve(String(filePath));
    let bytes;
    try {
      bytes = await fs.readFile(absPath);
    } catch (err) {
      return {
        ok: false,
        error: "FILE_READ_ERROR",
        filePath: absPath,
        message: `无法读取本地文件：${absPath} (${err?.message || err})`,
      };
    }

    const filename = path.basename(absPath);
    const mimeType = mimeTypeForPath(absPath);
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mimeType }), filename);

    const resp = await this.#requestJson(`${this.config.apiBase}/media/upload`, {
      method: "POST",
      headers: this.#authHeaders(),
      body: form,
      timeoutMs: Math.max(this.config.timeoutMs, 120_000),
    });
    if (!resp.ok) return resp;

    const d = resp.data || {};
    return {
      ok: true,
      filePath: absPath,
      filename,
      mimeType,
      bytes: bytes.length,
      storageKey: d.storageKey ?? d.storage_key ?? d.key ?? null,
      url: d.url ?? d.downloadUrl ?? null,
      thumbnailUrl: d.thumbnailUrl ?? d.thumbnail_url ?? null,
      durationSeconds: d.durationSeconds ?? d.duration_seconds ?? null,
      raw: d,
    };
  }

  async quoteTask(kind, payload = {}) {
    const missing = this.#requireKey("查询实时报价 (quote)");
    if (missing) return missing;

    const normalizedKind = String(kind || "").trim().toLowerCase();
    const relPath = QUOTE_PATHS[normalizedKind];
    if (!relPath) {
      return {
        ok: false,
        error: "INVALID_QUOTE_KIND",
        message: `不支持的报价类型 "${kind}"，可选：image, video, audio, enhance, subtitle-removal`,
      };
    }

    const resp = await this.#requestJson(`${this.config.apiBase}/${relPath}`, {
      method: "POST",
      headers: this.#authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(payload),
    });
    if (!resp.ok) return resp;
    return {
      ok: true,
      kind: normalizedKind,
      endpoint: `/${relPath}`,
      quote: resp.data,
    };
  }

  #normalizeMedia(media, defaultType = "image", defaultRole = "reference_image") {
    if (!Array.isArray(media)) return [];
    return media
      .filter((item) => item && typeof item === "object")
      .map((item) => {
        if (item.pendingLocalPath) return item;
        const urlVal = item.url || item.storageKey || item.storage_key || "";
        const rawRole = String(item.role || defaultRole);
        const role = rawRole === "source" ? "reference_video" : rawRole;
        return {
          type: item.type || defaultType,
          role,
          ...(urlVal ? { url: urlVal } : {}),
        };
      });
  }

  async #submitGeneration({ endpoint, quoteKind, payload, idempotencyKey, prefix, dryRun = false }) {
    if (Array.isArray(payload?.media)) {
      const defType = endpoint.includes("enhance") || endpoint.includes("subtitle") ? "video" : "image";
      const defRole = defType === "video" ? "reference_video" : "reference_image";
      payload = { ...payload, media: this.#normalizeMedia(payload.media, defType, defRole) };
    }
    const idemKey = normalizeIdempotencyKey(idempotencyKey, prefix);
    if (dryRun) {
      let quote = null;
      if (this.config.apiKey && quoteKind) {
        const qResp = await this.quoteTask(quoteKind, payload);
        quote = qResp.ok ? qResp.quote : { unavailable: true, reason: qResp.message };
      }
      return {
        ok: true,
        dryRun: true,
        endpoint: `${this.config.apiBase}/${endpoint}`,
        idempotencyKey: idemKey,
        payload,
        quote,
        message: quote
          ? "dry-run 预览成功（未提交任务、未扣费），已附真实实时报价。"
          : "dry-run 预览成功（未提交任务、未扣费）。配置 YWAVE_API_KEY 后可同时获取实时 quote 估价。",
      };
    }

    const missing = this.#requireKey(`提交任务 (${endpoint})`);
    if (missing) return missing;

    const resp = await this.#requestJson(`${this.config.apiBase}/${endpoint}`, {
      method: "POST",
      headers: this.#authHeaders({
        "Content-Type": "application/json",
        "Idempotency-Key": idemKey,
      }),
      body: JSON.stringify(payload),
    });
    if (!resp.ok) return resp;

    const d = resp.data || {};
    const runId = d.id || d.runId || d.run_id || null;
    return {
      ok: true,
      runId,
      status: String(d.status || "QUEUED").toUpperCase(),
      idempotencyKey: idemKey,
      endpoint: `/${endpoint}`,
      data: d,
    };
  }

  async generateImage({
    model = DEFAULTS.imageModel,
    variant,
    resolution,
    prompt,
    aspectRatio = DEFAULTS.imageAspectRatio,
    media = [],
    idempotencyKey,
    dryRun = false,
  } = {}) {
    if (!prompt || !String(prompt).trim()) {
      return { ok: false, error: "MISSING_PROMPT", message: "请提供图片生成提示词 prompt。" };
    }
    const spec = normalizeImageSpec({ variant, resolution });
    const payload = {
      model: model || DEFAULTS.imageModel,
      variant: spec.variant,
      resolution: spec.resolution,
      prompt: String(prompt).trim(),
      aspect_ratio: aspectRatio || DEFAULTS.imageAspectRatio,
      media: Array.isArray(media) ? media : [],
    };
    return this.#submitGeneration({
      endpoint: "images/generations",
      quoteKind: "image",
      payload,
      idempotencyKey,
      prefix: "img",
      dryRun,
    });
  }

  async generateVideo({
    model = DEFAULTS.videoModel,
    variant,
    resolution,
    prompt,
    aspectRatio = DEFAULTS.videoAspectRatio,
    duration = DEFAULTS.videoDuration,
    media = [],
    idempotencyKey,
    dryRun = false,
  } = {}) {
    if (!prompt || !String(prompt).trim()) {
      return { ok: false, error: "MISSING_PROMPT", message: "请提供视频生成提示词 prompt。" };
    }
    const dur = Math.round(Number(duration ?? DEFAULTS.videoDuration));
    if (!Number.isFinite(dur) || dur < 1 || dur > 60) {
      return { ok: false, error: "INVALID_DURATION", message: "duration 须为 1–60 的整数秒。" };
    }
    const spec = normalizeVideoSpec({ variant, resolution });
    const payload = {
      model: model || DEFAULTS.videoModel,
      variant: spec.variant,
      resolution: spec.resolution,
      prompt: String(prompt).trim(),
      aspect_ratio: aspectRatio || DEFAULTS.videoAspectRatio,
      duration: dur,
      media: Array.isArray(media) ? media : [],
    };
    return this.#submitGeneration({
      endpoint: "videos/generations",
      quoteKind: "video",
      payload,
      idempotencyKey,
      prefix: "vid",
      dryRun,
    });
  }

  async generateAudio({
    model = DEFAULTS.audioModel,
    variant = DEFAULTS.audioVariant,
    text,
    prompt,
    voice,
    media = [],
    idempotencyKey,
    dryRun = false,
  } = {}) {
    const contentText = String(text ?? prompt ?? "").trim();
    if (!contentText) {
      return { ok: false, error: "MISSING_TEXT", message: "请提供配音文案 text 或情感描述 prompt。" };
    }
    const payload = {
      model: model || DEFAULTS.audioModel,
      variant: variant || DEFAULTS.audioVariant,
      text: contentText,
      prompt: prompt ? String(prompt).trim() : contentText,
      ...(voice ? { voice: String(voice).trim() } : {}),
      media: Array.isArray(media) ? media : [],
    };
    return this.#submitGeneration({
      endpoint: "audios/generations",
      quoteKind: "audio",
      payload,
      idempotencyKey,
      prefix: "aud",
      dryRun,
    });
  }

  async enhanceVideo({
    model = DEFAULTS.enhanceModel,
    variant,
    resolution,
    media = [],
    idempotencyKey,
    dryRun = false,
  } = {}) {
    if (!Array.isArray(media) || media.length === 0) {
      return { ok: false, error: "MISSING_MEDIA", message: "请至少传入一个待增强视频的 media（storageKey 或先上传本地文件）。" };
    }
    const spec = normalizeEnhanceSpec({ variant, resolution });
    const payload = {
      model: model || DEFAULTS.enhanceModel,
      variant: spec.variant,
      resolution: spec.resolution,
      media,
    };
    return this.#submitGeneration({
      endpoint: "videos/enhancements/generations",
      quoteKind: "enhance",
      payload,
      idempotencyKey,
      prefix: "enh",
      dryRun,
    });
  }

  async removeSubtitles({
    model = DEFAULTS.subtitleRemovalModel,
    media = [],
    idempotencyKey,
    dryRun = false,
  } = {}) {
    if (!Array.isArray(media) || media.length === 0) {
      return { ok: false, error: "MISSING_MEDIA", message: "请至少传入一个待去字幕视频的 media（storageKey 或先上传本地文件）。" };
    }
    const payload = {
      model: model || DEFAULTS.subtitleRemovalModel,
      media,
    };
    return this.#submitGeneration({
      endpoint: "videos/subtitle-removal/generations",
      quoteKind: "subtitle-removal",
      payload,
      idempotencyKey,
      prefix: "sub",
      dryRun,
    });
  }

  /**
   * 仅查询单条任务进度 GET /runs/{runId}（国内站未开放 /runs 列表接口）
   */
  async getRun(runId) {
    const missing = this.#requireKey("查询任务进度");
    if (missing) return missing;
    const id = String(runId || "").trim();
    if (!id) return { ok: false, error: "MISSING_RUN_ID", message: "请提供有效的 runId。" };

    const resp = await this.#requestJson(`${this.config.apiBase}/runs/${encodeURIComponent(id)}`, {
      headers: this.#authHeaders(),
    });
    if (!resp.ok) return resp;

    const d = resp.data || {};
    const status = String(d.status || "UNKNOWN").toUpperCase();
    const extracted = extractRunOutput(d);
    return {
      ok: true,
      runId: d.id || id,
      status,
      done: TERMINAL_SUCCESS.has(status) || TERMINAL_FAILURE.has(status),
      succeeded: TERMINAL_SUCCESS.has(status),
      ...extracted,
      errorMessage: d.errorMessage || d.error || null,
      data: d,
    };
  }

  async downloadFile(url, destPath, { runId = "output", defaultExt = ".bin" } = {}) {
    try {
      const res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(Math.max(this.config.timeoutMs, 120_000)),
      });
      if (!res.ok) {
        return { ok: false, error: `DOWNLOAD_HTTP_${res.status}`, message: `下载成片失败：HTTP ${res.status}`, url };
      }
      const contentType = res.headers?.get?.("content-type") || "";
      const ext = guessExtFromUrlAndType(url, contentType, defaultExt);

      let target = path.resolve(String(destPath));
      let treatAsDir = String(destPath).endsWith("/") || String(destPath).endsWith("\\") || !path.extname(target);
      if (!treatAsDir) {
        try {
          const st = await fs.stat(target);
          if (st.isDirectory()) treatAsDir = true;
        } catch {
          // path does not exist yet
        }
      }
      if (treatAsDir) {
        await fs.mkdir(target, { recursive: true });
        target = path.join(target, `${String(runId).replace(/[^a-zA-Z0-9_-]/g, "_")}${ext}`);
      } else {
        await fs.mkdir(path.dirname(target), { recursive: true });
      }

      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(target, buf);
      return { ok: true, localPath: target, bytes: buf.length, contentType };
    } catch (err) {
      return { ok: false, error: "DOWNLOAD_ERROR", message: err?.message || String(err), url };
    }
  }

  async waitForRun(
    runId,
    {
      pollIntervalMs = DEFAULTS.pollIntervalMs,
      timeoutMs = DEFAULTS.pollTimeoutMs,
      downloadTo,
      onProgress,
      defaultExt = ".bin",
    } = {}
  ) {
    const missing = this.#requireKey("轮询任务进度");
    if (missing) return missing;

    const interval = Math.max(50, Number(pollIntervalMs ?? DEFAULTS.pollIntervalMs));
    const maxWait = Math.max(interval, Number(timeoutMs ?? DEFAULTS.pollTimeoutMs));
    const started = Date.now();
    let attempts = 0;

    while (true) {
      attempts += 1;
      const run = await this.getRun(runId);
      if (!run.ok) return run;
      if (typeof onProgress === "function") onProgress(run, attempts);

      if (TERMINAL_SUCCESS.has(run.status)) {
        let download = null;
        if (downloadTo && run.url) {
          download = await this.downloadFile(run.url, downloadTo, { runId: run.runId, defaultExt });
        }
        return {
          ...run,
          attempts,
          elapsedMs: Date.now() - started,
          ...(download ? { localPath: download.localPath || null, download } : {}),
          persistenceTip: "云端成品链接有时效，请及时转存本地或自有对象存储（OSS/R2/S3）。",
        };
      }

      if (TERMINAL_FAILURE.has(run.status)) {
        return {
          ...run,
          ok: false,
          error: `RUN_${run.status}`,
          attempts,
          elapsedMs: Date.now() - started,
          message: run.errorMessage || `任务以 ${run.status} 状态结束（平台确认失败后自动退还积分）。`,
        };
      }

      if (Date.now() - started + interval > maxWait) {
        return {
          ok: false,
          error: "POLL_TIMEOUT",
          runId: run.runId,
          status: run.status,
          attempts,
          elapsedMs: Date.now() - started,
          message: `轮询超过 ${Math.round(maxWait / 1000)}s 尚未结束，请稍后使用 getRun("${run.runId}") 继续查询。`,
        };
      }
      await sleep(interval);
    }
  }

  planDramaBudget(options = {}) {
    return planDramaBudget({ region: this.config.region, ...options });
  }
}

export { planDramaBudget as defaultPlanDramaBudget };
export { REGIONS, DEFAULTS, RECOMMENDED_STABLE_POOLS, isBlockedModel, isVolatileModel } from "./config.mjs";
