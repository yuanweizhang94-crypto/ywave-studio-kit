/**
 * 一帧漫剧工坊 (YWave Studio Kit) — 纯原生 ES Module 主控逻辑
 * 零依赖、零构建步骤、纯浏览器直连 Open v1 兼容接口，绝不调用 GET /runs 列表接口。
 */

import {
  ENDPOINTS,
  DEFAULT_MODEL_IDS,
  DEFAULT_VOICES,
  PRESET_MODELS,
  SAMPLE_SCRIPTS,
  AGENT_PROMPTS,
  buildMcpConfigSnippet,
  SKILL_INSTALL_COMMAND,
} from './samples.js';

const STORAGE_STATE_KEY = 'ywave_studio_kit_state_v1';
const STORAGE_AUTH_KEY = 'ywave_studio_kit_auth_v1';

const CATEGORY_LABELS = {
  VIDEO_R2V: '视频生成',
  IMAGE: '图片生成',
  AUDIO: '音频配音',
  VIDEO_ENHANCE: '后期增强',
  LLM: '文本模型',
};

const SHOT_STATUS_META = {
  pending: { label: '待制片', cls: 'badge-pending', cardCls: '' },
  img_queued: { label: '排队出图中', cls: 'badge-img-running', cardCls: 'status-running' },
  img_running: { label: '出图中…', cls: 'badge-img-running', cardCls: 'status-running' },
  img_done: { label: '已出图', cls: 'badge-img-done', cardCls: '' },
  vid_queued: { label: '排队出视频', cls: 'badge-vid-running', cardCls: 'status-running' },
  vid_running: { label: '出视频中…', cls: 'badge-vid-running', cardCls: 'status-running' },
  vid_done: { label: '已成片', cls: 'badge-vid-done', cardCls: 'status-done' },
  failed: { label: '失败自动退分', cls: 'badge-failed', cardCls: 'status-failed' },
};

// =====================================================================
// 1. 状态与本地持久化
// =====================================================================

function genId(prefix = 'id') {
  const rand = Math.random().toString(16).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function makeIdempotencyKey(tag = 'shot') {
  const cleanTag = String(tag).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'op';
  const rand = Math.random().toString(36).slice(2, 10);
  // 严格控制在 8–128 字符内
  return `yzgf_${cleanTag}_${Date.now()}_${rand}`.slice(0, 120);
}

function cloneSampleShots(sampleKey) {
  const sample = SAMPLE_SCRIPTS[sampleKey] || SAMPLE_SCRIPTS.neon;
  return sample.shots.map((s) => ({
    id: genId('shot'),
    title: s.title,
    imagePrompt: s.imagePrompt,
    videoPrompt: s.videoPrompt,
    duration: s.duration || 6,
    videoVariantOverride: '', // 空表示继承全局默认规格
    videoModelOverride: '',   // 空表示继承全局默认视频模型
    useGlobalRefs: true,
    mediaRole: 'reference_image', // 'reference_image' | 'first_frame'
    status: 'pending',
    errorMsg: '',
    quoteText: '',
    imageResult: null, // { url, storageKey, runId, actualCredits? }
    videoResult: null, // { url, storageKey, runId, actualCredits? }
  }));
}

function loadAuth() {
  try {
    const raw = localStorage.getItem(STORAGE_AUTH_KEY);
    if (!raw) return { endpointId: 'domestic', customBaseUrl: '', apiKey: '' };
    const parsed = JSON.parse(raw);
    return {
      endpointId: ENDPOINTS[parsed.endpointId] ? parsed.endpointId : 'domestic',
      customBaseUrl: typeof parsed.customBaseUrl === 'string' ? parsed.customBaseUrl : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { endpointId: 'domestic', customBaseUrl: '', apiKey: '' };
  }
}

function saveAuth() {
  try {
    localStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(state.auth));
  } catch {
    // 忽略隐私模式写入异常
  }
}

function getDefaultState() {
  return {
    activeTab: 'storyboard',
    viewMode: 'card',
    projectName: SAMPLE_SCRIPTS.neon.name,
    aspectRatio: SAMPLE_SCRIPTS.neon.aspectRatio,
    concurrency: 2,
    defaultImageModel: DEFAULT_MODEL_IDS.image,
    defaultImageVariant: DEFAULT_MODEL_IDS.imageVariant,
    defaultVideoModel: DEFAULT_MODEL_IDS.video,
    defaultVideoVariant: DEFAULT_MODEL_IDS.videoVariant,
    globalRefs: [], // { id, name, previewUrl, storageKey, url, locked, uploaded }
    shots: cloneSampleShots('neon'),
    postHistory: [],  // { id, runId, type: 'subtitle'|'enhance', label, status, sourceUrl, outputUrl, storageKey, estimatedCredits, errorMsg, createdAt }
    audioHistory: [], // { id, runId, voice, text, style, status, outputUrl, estimatedCredits, errorMsg, createdAt }
    activeRuns: [],   // { runId, kind: 'shot_img'|'shot_vid'|'post'|'audio', targetId, label, status, estimatedCredits, createdAt, outputUrl?, errorMsg? }
  };
}

function loadPersistedState() {
  const base = getDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    // 恢复时注意过滤无法跨刷新的 blob: URL，只保留真实 http/data/storageKey 引用
    const cleanRefs = Array.isArray(saved.globalRefs)
      ? saved.globalRefs.map((r) => ({
          ...r,
          previewUrl: r.previewUrl && r.previewUrl.startsWith('blob:') ? (r.url || '') : (r.previewUrl || r.url || ''),
        }))
      : [];
    return {
      ...base,
      ...saved,
      globalRefs: cleanRefs.filter((r) => r.storageKey || r.url || r.previewUrl),
      shots: Array.isArray(saved.shots) && saved.shots.length > 0 ? saved.shots : base.shots,
      postHistory: Array.isArray(saved.postHistory) ? saved.postHistory : [],
      audioHistory: Array.isArray(saved.audioHistory) ? saved.audioHistory : [],
      activeRuns: Array.isArray(saved.activeRuns) ? saved.activeRuns : [],
    };
  } catch {
    return base;
  }
}

let saveTimer = null;
function scheduleSaveState() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      // 避免把超大 data:URL 塞爆 localStorage，未上传的本地预览保留在内存
      const persistRefs = state.globalRefs
        .filter((r) => r.storageKey || r.url || (r.previewUrl && r.previewUrl.length < 180000))
        .map((r) => ({
          id: r.id,
          name: r.name,
          storageKey: r.storageKey || '',
          url: r.url || '',
          previewUrl: r.url || (r.previewUrl && !r.previewUrl.startsWith('blob:') && r.previewUrl.length < 180000 ? r.previewUrl : ''),
          locked: !!r.locked,
          uploaded: !!r.uploaded,
        }));
      const snapshot = {
        activeTab: state.activeTab,
        viewMode: state.viewMode,
        projectName: state.projectName,
        aspectRatio: state.aspectRatio,
        concurrency: state.concurrency,
        defaultImageModel: state.defaultImageModel,
        defaultImageVariant: state.defaultImageVariant,
        defaultVideoModel: state.defaultVideoModel,
        defaultVideoVariant: state.defaultVideoVariant,
        globalRefs: persistRefs,
        shots: state.shots,
        postHistory: state.postHistory.slice(0, 30),
        audioHistory: state.audioHistory.slice(0, 30),
        activeRuns: state.activeRuns.slice(0, 60),
      };
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(snapshot));
    } catch {
      // localStorage 满额时忽略
    }
  }, 180);
}

const state = {
  ...loadPersistedState(),
  auth: loadAuth(),
  connected: false,
  balance: null, // { balance, frozen, total?, spent? }
  models: PRESET_MODELS,
  modelsIsLive: false,
  modelFilterCategory: 'ALL',
  modelSearch: '',
  modelSort: 'default',
  // 后期工作台临时状态
  postSource: null, // { sourceType: 'shot'|'upload', label, storageKey, url, durationSeconds, previewUrl }
  audioRef: null,   // { name, storageKey, url }
  // 并发队列运行态
  queueRunning: false,
  queueCancelRequested: false,
  queueDone: 0,
  queueTotal: 0,
  queueLabel: '',
};

// 正在轮询中的 runId 集合，避免重复开定时器
const pollingInFlight = new Set();

// =====================================================================
// 2. 工具函数
// =====================================================================

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtCredits(num, digits = 2) {
  const n = Number(num);
  if (!Number.isFinite(n)) return '0.00';
  if (n > 0 && n < 0.01) return n.toFixed(4);
  return n.toFixed(digits);
}

function safeDownloadName(name, fallback = 'ywave-asset') {
  return String(name || fallback).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48);
}

function toast(message, type = 'info', duration = 3600) {
  const stack = $('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'ok' ? 'ok' : type === 'err' ? 'err' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

async function copyText(text, successMsg = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMsg, 'ok', 2200);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(successMsg, 'ok', 2200);
  }
}

function getCurrentEndpointConfig() {
  return ENDPOINTS[state.auth.endpointId] || ENDPOINTS.domestic;
}

function getBaseUrl() {
  if (state.auth.endpointId === 'custom') {
    return (state.auth.customBaseUrl || '').trim().replace(/\/+$/, '');
  }
  return getCurrentEndpointConfig().baseUrl.replace(/\/+$/, '');
}

function getModelByCode(code) {
  return state.models.find((m) => m.code === code) || null;
}

function getVariant(model, variantCode) {
  if (!model || !Array.isArray(model.variants) || model.variants.length === 0) return null;
  if (variantCode) {
    const exact = model.variants.find((v) => v.code === variantCode);
    if (exact) return exact;
  }
  return model.variants.find((v) => v.defaultVariant) || model.variants[0];
}

function getImageResolutionParam(variant) {
  if (!variant) return 'IMAGE_1K';
  return variant.resolutionTier || variant.code || 'IMAGE_1K';
}

function getVideoResolutionParam(variant) {
  if (!variant) return 'VIDEO_720P';
  if (variant.resolutionTier) return String(variant.resolutionTier);
  const raw = String(variant.code || '720P').trim().toUpperCase();
  if (raw.startsWith('VIDEO_')) return raw;
  return `VIDEO_${raw}`;
}

function cleanModelDisplayName(name) {
  return String(name || '')
    .replace(/（\s*随时爆炸\s*）|\(\s*随时爆炸\s*\)/g, '（弹性特惠池）')
    .replace(/（\s*无敌特惠\s*）|\(\s*无敌特惠\s*\)/g, '（限时特惠）')
    .trim();
}

function isVolatileModel(model) {
  const txt = `${model?.displayName || ''} ${(model?.tags || []).join(' ')}`;
  return /随时爆炸|弹性特惠池|波动|不稳定|volatile/i.test(txt);
}

function getModelHealthBadge(model) {
  if (model.status === 'MAINTENANCE') {
    return { label: '维护中', cls: 'badge-maint' };
  }
  if (isVolatileModel(model)) {
    return { label: '波动特惠池', cls: 'badge-volatile' };
  }
  return { label: '高稳主力', cls: 'badge-stable' };
}

function estimateModelPrice(model, variant, durationSec = 6) {
  if (!variant) return 0;
  const unit = Number(variant.creditsPerUnit);
  if (!Number.isFinite(unit)) return 0;
  const billing = String(variant.billingUnit || '').toUpperCase();
  if (billing === 'SECOND') {
    const clamped = clampDuration(variant, durationSec);
    return unit * clamped;
  }
  return unit;
}

function clampDuration(variant, dur) {
  const min = Number(variant?.minDurationSeconds) || 4;
  const max = Number(variant?.maxDurationSeconds) || 45;
  const n = Math.round(Number(dur) || min);
  return Math.max(min, Math.min(max, n));
}

function getAvailableVoices() {
  const audioModel = getModelByCode(DEFAULT_MODEL_IDS.audio) || state.models.find((m) => m.category === 'AUDIO');
  const voiceField = audioModel?.variants?.[0]?.canvasFields?.find((f) => f.key === 'voice');
  if (voiceField?.options?.length) {
    return voiceField.options.map((o) => ({ label: o.label || o.value, value: o.value }));
  }
  return DEFAULT_VOICES.map((v) => ({ label: v, value: v }));
}

function extractOutputAsset(runData) {
  const outputs = runData?.outputs || {};
  const asset = outputs.asset || null;
  const firstImg = Array.isArray(outputs.images) && outputs.images.length ? outputs.images[0] : null;
  const firstVid = Array.isArray(outputs.videos) && outputs.videos.length ? outputs.videos[0] : null;
  const firstAud = Array.isArray(outputs.audios) && outputs.audios.length ? outputs.audios[0] : null;
  const pick = asset || firstImg || firstVid || firstAud || {};
  return {
    url: pick.url || outputs.url || runData?.outputUrl || '',
    storageKey: pick.storageKey || outputs.storageKey || '',
    thumbnailUrl: pick.thumbnailUrl || '',
  };
}

function normalizeRunStatus(raw) {
  const s = String(raw || '').toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'DONE'].includes(s)) return 'SUCCESS';
  if (['FAILED', 'ERROR', 'REJECTED'].includes(s)) return 'FAILED';
  if (['CANCELED', 'CANCELLED'].includes(s)) return 'CANCELED';
  return s || 'RUNNING';
}

function formatHttpError(status, json, fallbackText) {
  const msg = json?.message || json?.error?.message || json?.error || fallbackText || '';
  if (status === 401 || status === 403) return `API Key 无效或未授权 (${status})${msg ? '：' + msg : ''}`;
  if (status === 402) return `积分余额不足 (${status})${msg ? '：' + msg : ''}`;
  if (status === 429) return `请求过于频繁，请稍后重试 (429)`;
  return `请求失败 (${status})${msg ? '：' + msg : ''}`;
}

// =====================================================================
// 3. 真实 Open v1 API 客户端（严格禁调 GET /runs 列表接口）
// =====================================================================

async function apiRequest(path, { method = 'GET', body = null, isFormData = false, idempotencyKey = '', overrideBase = '', overrideKey = '' } = {}) {
  const base = (overrideBase || getBaseUrl()).replace(/\/+$/, '');
  const key = (overrideKey || state.auth.apiKey || '').trim();
  if (!base) throw new Error('请先配置有效的接口 Base URL');
  if (!key) throw new Error('请先点击右上角「连接 API Key」填写密钥');

  const headers = { 'X-API-Key': key };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (body && !isFormData) headers['Content-Type'] = 'application/json';

  let resp;
  try {
    resp = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
    });
  } catch (err) {
    throw new Error(`无法连接 ${base}（可能是网络异常或目标接口未开启跨域 CORS）：${err.message || err}`);
  }

  const text = await resp.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = null;
  }

  if (!resp.ok) {
    throw new Error(formatHttpError(resp.status, json, text.slice(0, 140)));
  }

  if (json && typeof json.code === 'number' && json.code !== 200 && json.code !== 0) {
    throw new Error(json.message || `业务错误 (code=${json.code})`);
  }

  return json && json.data !== undefined ? json.data : json;
}

async function fetchBalance(opts = {}) {
  const data = await apiRequest('/balance', opts);
  return data || {};
}

async function fetchLiveModels(opts = {}) {
  const data = await apiRequest('/models', opts);
  const list = Array.isArray(data) ? data : (data?.models || []);
  return list.filter((m) => m && m.code);
}

async function uploadMediaFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  const data = await apiRequest('/media/upload', {
    method: 'POST',
    body: fd,
    isFormData: true,
  });
  return {
    storageKey: data?.storageKey || '',
    url: data?.url || '',
    thumbnailUrl: data?.thumbnailUrl || '',
    durationSeconds: Number(data?.durationSeconds) || 0,
  };
}

async function quoteGeneration(kind, payload) {
  const map = {
    image: '/images/quote',
    video: '/videos/quote',
    enhance: '/videos/enhancements/quote',
    subtitle: '/videos/subtitle-removal/quote',
  };
  return apiRequest(map[kind], { method: 'POST', body: payload });
}

async function submitGeneration(kind, payload, idempotencyTag) {
  const map = {
    image: '/images/generations',
    video: '/videos/generations',
    audio: '/audios/generations',
    enhance: '/videos/enhancements/generations',
    subtitle: '/videos/subtitle-removal/generations',
  };
  const idem = makeIdempotencyKey(idempotencyTag || kind);
  return apiRequest(map[kind], {
    method: 'POST',
    body: payload,
    idempotencyKey: idem,
  });
}

// 严格逐条调用 GET /runs/{id}
async function fetchSingleRun(runId) {
  return apiRequest(`/runs/${encodeURIComponent(runId)}`);
}

async function syncAccountAndModels({ silent = false } = {}) {
  if (!state.auth.apiKey.trim()) return false;
  try {
    const [bal, liveModels] = await Promise.all([
      fetchBalance(),
      fetchLiveModels(),
    ]);
    state.balance = bal;
    state.connected = true;
    if (liveModels.length > 0) {
      state.models = liveModels;
      state.modelsIsLive = true;
    }
    ensureDefaultModelsValid();
    renderAll();
    if (!silent) toast(`已连接成功，实时同步 ${state.models.length} 款模型`, 'ok');
    return true;
  } catch (err) {
    state.connected = false;
    renderHeaderAndMeta();
    if (!silent) toast(err.message, 'err', 5000);
    return false;
  }
}

function ensureDefaultModelsValid() {
  const imgModels = state.models.filter((m) => m.category === 'IMAGE');
  const vidModels = state.models.filter((m) => m.category === 'VIDEO_R2V');
  if (imgModels.length && !imgModels.some((m) => m.code === state.defaultImageModel)) {
    state.defaultImageModel = imgModels[0].code;
    state.defaultImageVariant = getVariant(imgModels[0])?.code || '';
  }
  if (vidModels.length && !vidModels.some((m) => m.code === state.defaultVideoModel)) {
    state.defaultVideoModel = vidModels[0].code;
    state.defaultVideoVariant = getVariant(vidModels[0])?.code || '';
  }
}

// =====================================================================
// 4. 任务追踪与单条 /runs/{id} 轮询引擎
// =====================================================================

function upsertActiveRun(record) {
  const idx = state.activeRuns.findIndex((r) => r.runId === record.runId);
  if (idx >= 0) {
    state.activeRuns[idx] = { ...state.activeRuns[idx], ...record };
  } else {
    state.activeRuns.unshift(record);
  }
  state.activeRuns = state.activeRuns.slice(0, 60);
  scheduleSaveState();
  renderStatusBar();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollRunUntilDone(runId, { kind, targetId, label, maxAttempts = 120 } = {}) {
  if (pollingInFlight.has(runId)) return null;
  pollingInFlight.add(runId);

  try {
    let attempt = 0;
    while (attempt < maxAttempts) {
      attempt += 1;
      const delayMs = attempt === 1 ? 2500 : Math.min(10000, 3000 + attempt * 350);
      await sleep(delayMs);

      let run;
      try {
        run = await fetchSingleRun(runId);
      } catch (err) {
        // 网络抖动仅跳过本轮继续查，绝不重新提交生成
        if (attempt >= maxAttempts) throw err;
        continue;
      }

      const norm = normalizeRunStatus(run?.status);
      if (norm === 'SUCCESS') {
        const asset = extractOutputAsset(run);
        upsertActiveRun({
          runId,
          status: 'SUCCESS',
          outputUrl: asset.url,
          storageKey: asset.storageKey,
          actualCredits: run?.actualCredits ?? run?.estimatedCredits ?? null,
        });
        applyRunResult(kind, targetId, { status: 'SUCCESS', asset, run });
        // 顺便静默刷新一次余额
        fetchBalance().then((b) => { state.balance = b; renderHeaderAndMeta(); }).catch(() => {});
        return { status: 'SUCCESS', asset, run };
      }

      if (norm === 'FAILED' || norm === 'CANCELED') {
        const errMsg = run?.errorMessage || run?.error?.message || run?.error || run?.message || (norm === 'CANCELED' ? '任务已取消，积分已退回' : '生成失败，平台确认后积分自动退回');
        upsertActiveRun({ runId, status: norm, errorMsg: String(errMsg) });
        applyRunResult(kind, targetId, { status: norm, errorMsg: String(errMsg), run });
        fetchBalance().then((b) => { state.balance = b; renderHeaderAndMeta(); }).catch(() => {});
        return { status: norm, errorMsg: String(errMsg), run };
      }

      upsertActiveRun({ runId, status: norm });
    }
    throw new Error(`任务 ${runId} 查询超时，稍后可在底部「任务追踪记录」中继续查看`);
  } finally {
    pollingInFlight.delete(runId);
    renderAll();
  }
}

function applyRunResult(kind, targetId, result) {
  if (kind === 'shot_img') {
    const shot = state.shots.find((s) => s.id === targetId);
    if (!shot) return;
    if (result.status === 'SUCCESS') {
      shot.status = shot.videoResult?.url ? 'vid_done' : 'img_done';
      shot.errorMsg = '';
      shot.imageResult = {
        url: result.asset.url,
        storageKey: result.asset.storageKey,
        runId: result.run?.id || shot.imageResult?.runId || '',
        actualCredits: result.run?.actualCredits ?? null,
      };
      toast(`分镜 #${getShotIndexLabel(shot.id)} 关键帧已生成`, 'ok');
    } else {
      shot.status = 'failed';
      shot.errorMsg = result.errorMsg || '出图失败，积分已自动退回';
      toast(`分镜 #${getShotIndexLabel(shot.id)} 出图失败：${shot.errorMsg}`, 'err', 5000);
    }
  } else if (kind === 'shot_vid') {
    const shot = state.shots.find((s) => s.id === targetId);
    if (!shot) return;
    if (result.status === 'SUCCESS') {
      shot.status = 'vid_done';
      shot.errorMsg = '';
      shot.videoResult = {
        url: result.asset.url,
        storageKey: result.asset.storageKey,
        runId: result.run?.id || shot.videoResult?.runId || '',
        actualCredits: result.run?.actualCredits ?? null,
      };
      toast(`分镜 #${getShotIndexLabel(shot.id)} 视频已成片`, 'ok');
    } else {
      shot.status = shot.imageResult?.url ? 'img_done' : 'failed';
      shot.errorMsg = result.errorMsg || '生视频失败，积分已自动退回';
      toast(`分镜 #${getShotIndexLabel(shot.id)} 视频失败：${shot.errorMsg}`, 'err', 5000);
    }
  } else if (kind === 'post') {
    const item = state.postHistory.find((p) => p.id === targetId);
    if (!item) return;
    if (result.status === 'SUCCESS') {
      item.status = 'SUCCESS';
      item.outputUrl = result.asset.url;
      item.storageKey = result.asset.storageKey;
      item.errorMsg = '';
      item.actualCredits = result.run?.actualCredits ?? null;
      toast(`后期任务「${item.label}」已完成`, 'ok');
    } else {
      item.status = result.status;
      item.errorMsg = result.errorMsg || '后期处理失败';
      toast(`后期任务失败：${item.errorMsg}`, 'err', 5000);
    }
  } else if (kind === 'audio') {
    const item = state.audioHistory.find((a) => a.id === targetId);
    if (!item) return;
    if (result.status === 'SUCCESS') {
      item.status = 'SUCCESS';
      item.outputUrl = result.asset.url;
      item.storageKey = result.asset.storageKey;
      item.errorMsg = '';
      item.actualCredits = result.run?.actualCredits ?? null;
      toast(`角色配音（${item.voice}）已生成`, 'ok');
    } else {
      item.status = result.status;
      item.errorMsg = result.errorMsg || '配音生成失败';
      toast(`配音生成失败：${item.errorMsg}`, 'err', 5000);
    }
  }
  scheduleSaveState();
}

function resumePendingRuns() {
  if (!state.auth.apiKey.trim()) return;
  const pending = state.activeRuns.filter(
    (r) => !['SUCCESS', 'FAILED', 'CANCELED'].includes(normalizeRunStatus(r.status))
  );
  if (pending.length === 0) return;
  toast(`检测到 ${pending.length} 条未完成任务，正在自动续询状态…`, 'info');
  for (const r of pending) {
    pollRunUntilDone(r.runId, {
      kind: r.kind,
      targetId: r.targetId,
      label: r.label,
    }).catch(() => {});
  }
}

// =====================================================================
// 5. Payload 构建（图片 / 视频 / 后期 / 配音）
// =====================================================================

function getShotVideoConfig(shot) {
  const modelCode = shot.videoModelOverride || state.defaultVideoModel;
  const model = getModelByCode(modelCode) || getModelByCode(state.defaultVideoModel) || state.models.find((m) => m.category === 'VIDEO_R2V');
  const variantCode = shot.videoVariantOverride || state.defaultVideoVariant;
  const variant = getVariant(model, variantCode);
  return { model, variant };
}

function getLockedUploadedRefs(maxCount = 9) {
  if (!maxCount || maxCount <= 0) return [];
  return state.globalRefs
    .filter((r) => r.locked && (r.storageKey || r.url))
    .slice(0, maxCount);
}

async function ensureGlobalRefsUploadedIfNeeded(shot) {
  if (!shot.useGlobalRefs) return;
  const localOnly = state.globalRefs.filter((r) => r.locked && !r.storageKey && !r.url && r._file);
  for (const ref of localOnly) {
    const up = await uploadMediaFile(ref._file);
    ref.storageKey = up.storageKey;
    ref.url = up.url;
    ref.uploaded = true;
    delete ref._file;
  }
  scheduleSaveState();
  renderGlobalRefs();
}

function buildImagePayload(shot) {
  const model = getModelByCode(state.defaultImageModel) || state.models.find((m) => m.category === 'IMAGE');
  const variant = getVariant(model, state.defaultImageVariant);
  const maxRef = model?.maxReferenceImages || 0;
  const media = [];
  if (shot.useGlobalRefs && maxRef > 0) {
    for (const ref of getLockedUploadedRefs(maxRef)) {
      media.push({
        type: 'image',
        role: 'reference_image',
        url: ref.storageKey || ref.url,
      });
    }
  }
  const payload = {
    model: model.code,
    variant: variant.code,
    resolution: getImageResolutionParam(variant),
    prompt: shot.imagePrompt.trim(),
    aspect_ratio: state.aspectRatio,
  };
  if (media.length > 0) payload.media = media;
  return { payload, model, variant };
}

function buildVideoPayload(shot) {
  const { model, variant } = getShotVideoConfig(shot);
  const media = [];
  const maxRef = model?.maxReferenceImages || 0;

  // 若分镜已生成关键帧，优先串联 storageKey 或 url
  const hasShotImg = Boolean(shot.imageResult?.storageKey || shot.imageResult?.url);
  if (hasShotImg) {
    const role = model?.supportsFirstFrame && shot.mediaRole === 'first_frame'
      ? 'first_frame'
      : 'reference_image';
    media.push({
      type: 'image',
      role,
      url: shot.imageResult.storageKey || shot.imageResult.url,
    });
  }

  // 叠加全局锁定的角色/场景参考图（严格不超过模型 maxReferenceImages）
  if (shot.useGlobalRefs && maxRef > 0) {
    const remaining = Math.max(0, maxRef - media.length);
    const seen = new Set(media.map((m) => m.url));
    for (const ref of getLockedUploadedRefs(remaining)) {
      const targetUrl = ref.storageKey || ref.url;
      if (!seen.has(targetUrl)) {
        media.push({ type: 'image', role: 'reference_image', url: targetUrl });
        seen.add(targetUrl);
      }
    }
  }

  const duration = clampDuration(variant, shot.duration);
  const payload = {
    model: model.code,
    variant: variant.code,
    resolution: getVideoResolutionParam(variant),
    prompt: (shot.videoPrompt || shot.imagePrompt).trim(),
    aspect_ratio: state.aspectRatio,
    duration,
  };
  if (media.length > 0) payload.media = media;
  return { payload, model, variant };
}

function getShotIndexLabel(shotId) {
  const idx = state.shots.findIndex((s) => s.id === shotId);
  return String(idx + 1).padStart(2, '0');
}

// =====================================================================
// 6. 单镜与批量执行引擎（支持 1/2/3 路并发与随时停止队列）
// =====================================================================

function requireApiKeyOrPrompt() {
  if (!state.auth.apiKey.trim()) {
    toast('请先连接 API Key 即可调用真实生成与实时估价', 'info', 3800);
    openApiModal();
    return false;
  }
  return true;
}

async function runSingleShotImage(shotId) {
  if (!requireApiKeyOrPrompt()) return;
  const shot = state.shots.find((s) => s.id === shotId);
  if (!shot || !shot.imagePrompt.trim()) {
    toast('请先填写分镜生图提示词', 'err');
    return;
  }
  shot.status = 'img_running';
  shot.errorMsg = '';
  renderShotList();

  try {
    await ensureGlobalRefsUploadedIfNeeded(shot);
    const { payload } = buildImagePayload(shot);
    const res = await submitGeneration('image', payload, `img_${getShotIndexLabel(shot.id)}`);
    const runId = res?.id;
    if (!res?.id) {
      throw new Error('接口未返回任务 ID');
    }
    upsertActiveRun({
      runId,
      kind: 'shot_img',
      targetId: shot.id,
      label: `分镜 #${getShotIndexLabel(shot.id)} 出图 · ${shot.title}`,
      status: res.status || 'QUEUED',
      estimatedCredits: res.estimatedCredits ?? null,
      createdAt: Date.now(),
    });
    await pollRunUntilDone(runId, {
      kind: 'shot_img',
      targetId: shot.id,
      label: shot.title,
    });
  } catch (err) {
    shot.status = 'failed';
    shot.errorMsg = err.message;
    scheduleSaveState();
    renderShotList();
    toast(`分镜 #${getShotIndexLabel(shot.id)} 出图失败：${err.message}`, 'err', 5000);
  }
}

async function runSingleShotVideo(shotId) {
  if (!requireApiKeyOrPrompt()) return;
  const shot = state.shots.find((s) => s.id === shotId);
  if (!shot || (!shot.videoPrompt.trim() && !shot.imagePrompt.trim())) {
    toast('请先填写视频运镜提示词', 'err');
    return;
  }
  shot.status = 'vid_running';
  shot.errorMsg = '';
  renderShotList();

  try {
    await ensureGlobalRefsUploadedIfNeeded(shot);
    const { payload } = buildVideoPayload(shot);
    const res = await submitGeneration('video', payload, `vid_${getShotIndexLabel(shot.id)}`);
    const runId = res?.id;
    if (!res?.id) {
      throw new Error('接口未返回任务 ID');
    }
    upsertActiveRun({
      runId,
      kind: 'shot_vid',
      targetId: shot.id,
      label: `分镜 #${getShotIndexLabel(shot.id)} 视频 · ${shot.title}`,
      status: res.status || 'QUEUED',
      estimatedCredits: res.estimatedCredits ?? null,
      createdAt: Date.now(),
    });
    await pollRunUntilDone(runId, {
      kind: 'shot_vid',
      targetId: shot.id,
      label: shot.title,
    });
  } catch (err) {
    shot.status = shot.imageResult?.url ? 'img_done' : 'failed';
    shot.errorMsg = err.message;
    scheduleSaveState();
    renderShotList();
    toast(`分镜 #${getShotIndexLabel(shot.id)} 生视频失败：${err.message}`, 'err', 5000);
  }
}

async function quoteSingleShot(shotId) {
  if (!requireApiKeyOrPrompt()) return;
  const shot = state.shots.find((s) => s.id === shotId);
  if (!shot) return;
  shot.quoteText = '正在向接口询价…';
  renderShotList();

  try {
    const imgBuilt = buildImagePayload(shot);
    const vidBuilt = buildVideoPayload(shot);
    const [imgQ, vidQ] = await Promise.all([
      quoteGeneration('image', imgBuilt.payload),
      quoteGeneration('video', vidBuilt.payload),
    ]);
    const iVal = Number(imgQ?.estimatedCredits ?? 0);
    const vVal = Number(vidQ?.estimatedCredits ?? 0);
    shot.quoteText = `实时估价：图 ${fmtCredits(iVal)} + 视频 ${fmtCredits(vVal)} = 合计 ${fmtCredits(iVal + vVal)} 积分`;
    scheduleSaveState();
    renderShotList();
    toast(`#${getShotIndexLabel(shot.id)} 实时询价完成`, 'ok', 2200);
  } catch (err) {
    shot.quoteText = `询价失败：${err.message}`;
    renderShotList();
    toast(err.message, 'err', 4500);
  }
}

async function runBatchQueue(shotIds, mode) {
  if (!requireApiKeyOrPrompt()) return;
  if (state.queueRunning) {
    toast('当前已有批量队列在运行，请等待完成或先点击「停止队列」', 'info');
    return;
  }
  if (!shotIds.length) {
    toast(mode === 'image' ? '所有镜头均已出图，无需重复生成' : '暂无“已出图待转视频”的镜头', 'info');
    return;
  }

  state.queueRunning = true;
  state.queueCancelRequested = false;
  state.queueDone = 0;
  state.queueTotal = shotIds.length;
  state.queueLabel = mode === 'image' ? '批量生成分镜关键帧' : '批量已出图转视频';

  // 先标记排队态
  for (const id of shotIds) {
    const s = state.shots.find((x) => x.id === id);
    if (s) s.status = mode === 'image' ? 'img_queued' : 'vid_queued';
  }
  renderQueueControls();
  renderShotList();

  const queue = [...shotIds];
  const workerCount = Math.max(1, Math.min(3, Number(state.concurrency) || 1));

  async function worker() {
    while (queue.length > 0 && !state.queueCancelRequested) {
      const id = queue.shift();
      if (!id) break;
      if (mode === 'image') {
        await runSingleShotImage(id);
      } else {
        await runSingleShotVideo(id);
      }
      state.queueDone += 1;
      renderQueueControls();
    }
  }

  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    // 清理未执行的排队状态
    if (state.queueCancelRequested && queue.length > 0) {
      for (const id of queue) {
        const s = state.shots.find((x) => x.id === id);
        if (s && (s.status === 'img_queued' || s.status === 'vid_queued')) {
          s.status = s.imageResult?.url ? 'img_done' : 'pending';
        }
      }
      toast(`已停止派发后续队列（剩余 ${queue.length} 镜未提交，已提交任务仍会继续追踪）`, 'info', 4500);
    } else {
      toast(`${state.queueLabel}已完成（${state.queueDone}/${state.queueTotal}）`, 'ok', 4000);
    }
  } finally {
    state.queueRunning = false;
    state.queueCancelRequested = false;
    scheduleSaveState();
    renderQueueControls();
    renderShotList();
  }
}

// =====================================================================
// 7. 全局渲染
// =====================================================================

function renderAll() {
  renderHeaderAndMeta();
  renderSidebarModelSelects();
  renderGlobalRefs();
  renderKPIs();
  renderQueueControls();
  renderShotList();
  renderPostWorkbench();
  renderAudioVoices();
  renderPostAndAudioHistory();
  renderModelsPanel();
  renderAgentPanel();
  renderStatusBar();
}

function renderHeaderAndMeta() {
  const ep = getCurrentEndpointConfig();
  $('endpointSelect').value = state.auth.endpointId;
  const dot = $('endpointDot');
  dot.className = `endpoint-dot ${state.auth.endpointId}`;

  // 顶部外链随国内 / 海外线切换
  const links = ep.links;
  const extItems = [
    { label: 'API 文档', url: links.apiKey, primary: true },
    { label: '深度复刻', url: links.drama },
    { label: '画布教程', url: links.workflows },
    { label: '模型广场', url: links.models },
    { label: '比价总表', url: links.download },
  ];
  $('studioExtLinks').innerHTML = extItems
    .map(
      (i) =>
        `<a class="ext-link ${i.primary ? 'ext-primary' : ''}" href="${escapeHtml(i.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(i.label)}</a>`
    )
    .join('');

  // API 胶囊状态
  const cap = $('apiCapsuleBtn');
  const capLabel = $('apiCapsuleLabel');
  if (state.connected && state.balance) {
    cap.classList.add('connected');
    capLabel.textContent = `${fmtCredits(state.balance.balance)} 积分`;
  } else if (state.auth.apiKey.trim()) {
    cap.classList.remove('connected');
    capLabel.textContent = '待验证密钥';
  } else {
    cap.classList.remove('connected');
    capLabel.textContent = '连接 API Key';
  }

  // 目录来源标签
  $('modelsTabCount').textContent = String(state.models.length);
  const badge = $('catalogSourceBadge');
  if (state.modelsIsLive) {
    badge.className = 'meta-pill live';
    badge.innerHTML = `<span class="dot-emerald"></span>已实时同步 ${state.models.length} 款在线模型`;
  } else {
    badge.className = 'meta-pill';
    badge.innerHTML = `<span class="dot-amber"></span>2027-01-02 精选预置目录（1 积分 = ¥1.00 · 免 Key 试算）`;
  }

  $('projectNameInput').value = state.projectName;
  $('globalAspectSelect').value = state.aspectRatio;
  $('concurrencySelect').value = String(state.concurrency);
}

function renderSidebarModelSelects() {
  const imgModels = state.models.filter((m) => m.category === 'IMAGE');
  const vidModels = state.models.filter((m) => m.category === 'VIDEO_R2V');

  const imgSelect = $('defaultImageModelSelect');
  imgSelect.innerHTML = imgModels
    .map((m) => `<option value="${escapeHtml(m.code)}">${escapeHtml(m.displayName)}</option>`)
    .join('');
  if (imgModels.some((m) => m.code === state.defaultImageModel)) {
    imgSelect.value = state.defaultImageModel;
  }

  const curImgModel = getModelByCode(state.defaultImageModel) || imgModels[0];
  const imgVarSelect = $('defaultImageVariantSelect');
  imgVarSelect.innerHTML = (curImgModel?.variants || [])
    .map(
      (v) =>
        `<option value="${escapeHtml(v.code)}">${escapeHtml(v.displayName || v.code)} · ${fmtCredits(v.creditsPerUnit)} 积分/${v.billingUnit === 'CALL' ? '次' : '张'}</option>`
    )
    .join('');
  const activeImgVar = getVariant(curImgModel, state.defaultImageVariant);
  if (activeImgVar) {
    imgVarSelect.value = activeImgVar.code;
    state.defaultImageVariant = activeImgVar.code;
  }

  const vidSelect = $('defaultVideoModelSelect');
  vidSelect.innerHTML = vidModels
    .map((m) => `<option value="${escapeHtml(m.code)}">${escapeHtml(m.displayName)}${m.status === 'MAINTENANCE' ? '（维护中）' : ''}</option>`)
    .join('');
  if (vidModels.some((m) => m.code === state.defaultVideoModel)) {
    vidSelect.value = state.defaultVideoModel;
  }

  const curVidModel = getModelByCode(state.defaultVideoModel) || vidModels[0];
  const vidVarSelect = $('defaultVideoVariantSelect');
  vidVarSelect.innerHTML = (curVidModel?.variants || [])
    .map(
      (v) =>
        `<option value="${escapeHtml(v.code)}">${escapeHtml(v.displayName || v.code)} · ${fmtCredits(v.creditsPerUnit)} 积分/${v.billingUnit === 'SECOND' ? '秒' : '次'}</option>`
    )
    .join('');
  const activeVidVar = getVariant(curVidModel, state.defaultVideoVariant);
  if (activeVidVar) {
    vidVarSelect.value = activeVidVar.code;
    state.defaultVideoVariant = activeVidVar.code;
  }
}

function renderGlobalRefs() {
  $('globalRefCount').textContent = `${state.globalRefs.length} 张`;
  const box = $('globalRefGallery');
  if (!state.globalRefs.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = state.globalRefs
    .map((r) => {
      const uploaded = !!(r.storageKey || r.url);
      const src = r.previewUrl || r.url || '';
      return `
        <div class="ref-thumb ${r.locked ? 'locked' : ''}" data-ref-id="${escapeHtml(r.id)}">
          <button type="button" class="ref-remove-btn" data-action="remove-ref" data-ref-id="${escapeHtml(r.id)}" title="移除参考图">✕</button>
          ${src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(r.name)}" />` : `<div style="height:76px;display:grid;place-items:center;font-size:10px;color:#6B7484;">已上传素材</div>`}
          <div class="ref-thumb-meta">
            <span class="ref-status-badge ${uploaded ? '' : 'pending'}">
              ${uploaded ? '已上传云端' : '待连 Key 上传'}
            </span>
            <label class="ref-thumb-actions" style="cursor:pointer;">
              <span>锁入全镜</span>
              <input type="checkbox" data-action="toggle-ref-lock" data-ref-id="${escapeHtml(r.id)}" ${r.locked ? 'checked' : ''} />
            </label>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderKPIs() {
  const total = state.shots.length;
  const imagesDone = state.shots.filter((s) => s.imageResult?.url).length;
  const videosDone = state.shots.filter((s) => s.videoResult?.url).length;

  const imgModel = getModelByCode(state.defaultImageModel);
  const imgVar = getVariant(imgModel, state.defaultImageVariant);
  let estImg = 0;
  let estVid = 0;
  for (const s of state.shots) {
    if (!s.imageResult?.url) estImg += estimateModelPrice(imgModel, imgVar, 1);
    const { model: vm, variant: vv } = getShotVideoConfig(s);
    if (!s.videoResult?.url) estVid += estimateModelPrice(vm, vv, s.duration);
  }

  $('sidebarShotBadge').textContent = `${total} 镜`;
  $('kpiTotalShots').textContent = String(total);
  $('kpiImagesDone').textContent = String(imagesDone);
  $('kpiVideosDone').textContent = String(videosDone);
  $('kpiEstImgCredits').textContent = fmtCredits(estImg);
  $('kpiEstVidCredits').textContent = fmtCredits(estVid);
}

function renderQueueControls() {
  const banner = $('queueBanner');
  const stopBtn = $('stopQueueBtn');
  const batchImgBtn = $('batchGenImagesBtn');
  const batchVidBtn = $('batchGenVideosBtn');

  stopBtn.disabled = !state.queueRunning;
  batchImgBtn.disabled = state.queueRunning;
  batchVidBtn.disabled = state.queueRunning;

  if (state.queueRunning) {
    banner.classList.remove('hidden');
    const pct = state.queueTotal ? Math.round((state.queueDone / state.queueTotal) * 100) : 0;
    $('queueBannerText').textContent = state.queueCancelRequested
      ? `正在安全停止队列（已完成 ${state.queueDone}/${state.queueTotal}，不中断已提交任务）…`
      : `${state.queueLabel} · ${state.queueDone}/${state.queueTotal} 镜（${state.concurrency} 路并行）`;
    $('queueProgressFill').style.width = `${pct}%`;
  } else {
    banner.classList.add('hidden');
  }
}

function renderShotList() {
  const list = $('shotList');
  list.classList.toggle('compact', state.viewMode === 'compact');

  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === state.viewMode);
  });

  if (!state.shots.length) {
    list.innerHTML = `<div class="empty-state">当前没有分镜。点击上方「+ 新增镜头」或左侧「载入示范剧本」开始创作。</div>`;
    renderKPIs();
    return;
  }

  const defImgModel = getModelByCode(state.defaultImageModel);
  const defImgVar = getVariant(defImgModel, state.defaultImageVariant);
  const imgEstUnit = estimateModelPrice(defImgModel, defImgVar, 1);

  list.innerHTML = state.shots
    .map((shot, idx) => {
      const no = String(idx + 1).padStart(2, '0');
      const st = SHOT_STATUS_META[shot.status] || SHOT_STATUS_META.pending;
      const { model: vm, variant: vv } = getShotVideoConfig(shot);
      const vidEst = estimateModelPrice(vm, vv, shot.duration);
      const durMin = Number(vv?.minDurationSeconds) || 4;
      const durMax = Number(vv?.maxDurationSeconds) || 45;
      const imgUrl = shot.imageResult?.url || '';
      const vidUrl = shot.videoResult?.url || '';
      const isBusy = shot.status === 'img_running' || shot.status === 'vid_running' || shot.status === 'img_queued' || shot.status === 'vid_queued';

      // 每镜可选视频规格下拉（包含继承全局 + 该模型全部规格）
      const specOptions = [
        `<option value="">继承全局 (${escapeHtml(getVariant(getModelByCode(state.defaultVideoModel), state.defaultVideoVariant)?.displayName || state.defaultVideoVariant)})</option>`,
        ...(vm?.variants || []).map(
          (v) =>
            `<option value="${escapeHtml(v.code)}" ${shot.videoVariantOverride === v.code ? 'selected' : ''}>${escapeHtml(v.displayName || v.code)} · ${fmtCredits(v.creditsPerUnit)}/${v.billingUnit === 'SECOND' ? 's' : '次'}</option>`
        ),
      ].join('');

      const canFirstFrame = !!vm?.supportsFirstFrame;
      const imgBusy = shot.status === 'img_running' || shot.status === 'img_queued';
      const vidBusy = shot.status === 'vid_running' || shot.status === 'vid_queued';

      return `
        <article class="shot-card ${st.cardCls}" data-shot-id="${escapeHtml(shot.id)}">
          <div class="shot-head">
            <div class="shot-head-left">
              <span class="shot-index">#${no}</span>
              <input class="shot-title-input" type="text" data-field="title" value="${escapeHtml(shot.title)}" aria-label="镜头标题" />
              <span class="status-badge ${st.cls}">${isBusy ? '<span class="spinner" style="width:10px;height:10px;border-width:1.6px;"></span>' : ''}${st.label}</span>
            </div>
            <div class="shot-head-right">
              <button type="button" class="icon-btn" data-action="move-up" title="上移" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="icon-btn" data-action="move-down" title="下移" ${idx === state.shots.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="icon-btn" data-action="dup-shot" title="复制镜头">⧉</button>
              <button type="button" class="icon-btn danger" data-action="del-shot" title="删除镜头">✕</button>
            </div>
          </div>

          <div class="shot-body">
            <div class="shot-prompts">
              <div class="field-group" style="margin-bottom:0;">
                <label class="field-label">分镜生图提示词（${escapeHtml(defImgModel?.displayName || '默认图模')}）</label>
                <textarea class="textarea" rows="${state.viewMode === 'compact' ? 2 : 3}" data-field="imagePrompt" placeholder="描述画面构图、角色外观、光影与美术风格…">${escapeHtml(shot.imagePrompt)}</textarea>
              </div>

              <div class="field-group" style="margin-bottom:0;">
                <label class="field-label">视频运镜与动态提示词（${escapeHtml(vm?.displayName || '默认视频模型')}）</label>
                <textarea class="textarea" rows="${state.viewMode === 'compact' ? 2 : 3}" data-field="videoPrompt" placeholder="描述镜头推拉摇移、角色动作、氛围与声音节奏…">${escapeHtml(shot.videoPrompt)}</textarea>
              </div>

              <div class="shot-meta-controls">
                <div class="ctrl-dur">
                  <label class="field-label">时长(${durMin}-${durMax}s)</label>
                  <input class="input input-sm mono" type="number" min="4" max="60" step="1" data-field="duration" value="${escapeHtml(shot.duration)}" />
                </div>
                <div class="ctrl-spec">
                  <label class="field-label">视频规格 / 分辨率</label>
                  <select class="select select-sm" data-field="videoVariantOverride">${specOptions}</select>
                </div>
                ${
                  canFirstFrame
                    ? `
                <div class="ctrl-role">
                  <label class="field-label">关键帧驱动模式</label>
                  <select class="select select-sm" data-field="mediaRole">
                    <option value="reference_image" ${shot.mediaRole === 'reference_image' ? 'selected' : ''}>参考图锁定</option>
                    <option value="first_frame" ${shot.mediaRole === 'first_frame' ? 'selected' : ''}>首帧直驱</option>
                  </select>
                </div>`
                    : ''
                }
                <label class="checkbox-label" style="height:32px;">
                  <input type="checkbox" data-field="useGlobalRefs" ${shot.useGlobalRefs ? 'checked' : ''} />
                  <span>挂载全局参考图</span>
                </label>
              </div>

              ${shot.errorMsg ? `<div class="shot-error-line">${escapeHtml(shot.errorMsg)}</div>` : ''}

              <div class="shot-footer-bar">
                <span class="shot-quote-chip">
                  ${
                    shot.quoteText
                      ? escapeHtml(shot.quoteText)
                      : `参考预估：图 <strong>${fmtCredits(imgEstUnit)}</strong> + 视频 <strong>${fmtCredits(vidEst)}</strong> 积分`
                  }
                </span>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button type="button" class="btn btn-ghost btn-xs" data-action="quote-shot">实时估价</button>
                  <button type="button" class="btn ${imgUrl ? 'btn-secondary' : 'btn-amber'} btn-xs" data-action="gen-img" ${imgBusy ? 'disabled' : ''}>${imgUrl ? '重出分镜图' : '生成分镜图'}</button>
                  <button type="button" class="btn ${imgUrl ? 'btn-amber' : 'btn-secondary'} btn-xs" data-action="gen-vid" ${vidBusy ? 'disabled' : ''}>${vidUrl ? '重出视频' : imgUrl ? '用此图生视频' : '直接生视频'}</button>
                </div>
              </div>
            </div>

            <div class="shot-previews">
              <div class="monitor-box">
                <div class="monitor-head">
                  <span>关键帧监看</span>
                  ${shot.imageResult?.storageKey ? '<span style="color:#34D399;">已串联 key</span>' : ''}
                </div>
                <div class="monitor-screen">
                  ${
                    imgUrl
                      ? `<img src="${escapeHtml(imgUrl)}" alt="分镜 #${no} 关键帧" data-action="zoom-img" data-img-url="${escapeHtml(imgUrl)}" data-caption="#${no} ${escapeHtml(shot.title)}" />`
                      : `<div class="monitor-placeholder">${imgBusy ? '<span class="spinner"></span><span>正在绘制关键帧…</span>' : '<span>暂无关键帧</span><small>先图后片更省积分</small>'}</div>`
                  }
                </div>
                <div class="monitor-actions">
                  ${
                    imgUrl
                      ? `<a class="btn btn-ghost btn-xs" href="${escapeHtml(imgUrl)}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(safeDownloadName(`shot_${no}_${shot.title}.png`))}">下载</a>
                         <button type="button" class="btn btn-ghost btn-xs" data-action="zoom-img" data-img-url="${escapeHtml(imgUrl)}" data-caption="#${no} ${escapeHtml(shot.title)}">放大</button>
                         <button type="button" class="btn btn-ghost btn-xs" data-action="gen-img">重生</button>`
                      : `<span style="font-size:10.5px;color:#6B7484;">待生成</span>`
                  }
                </div>
              </div>

              <div class="monitor-box">
                <div class="monitor-head">
                  <span>成片监看</span>
                  <span>${escapeHtml(clampDuration(vv, shot.duration))}s</span>
                </div>
                <div class="monitor-screen">
                  ${
                    vidUrl
                      ? `<video src="${escapeHtml(vidUrl)}" controls playsinline preload="metadata"></video>`
                      : `<div class="monitor-placeholder">${vidBusy ? '<span class="spinner"></span><span>云端渲染成片中…</span>' : '<span>暂无视频成片</span><small>保留24h请及时下载</small>'}</div>`
                  }
                </div>
                <div class="monitor-actions">
                  ${
                    vidUrl
                      ? `<a class="btn btn-ghost btn-xs" href="${escapeHtml(vidUrl)}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(safeDownloadName(`shot_${no}_${shot.title}.mp4`))}">下载</a>
                         <button type="button" class="btn btn-outline-amber btn-xs" data-action="send-to-post">去字幕/超分</button>`
                      : `<span style="font-size:10.5px;color:#6B7484;">待生成</span>`
                  }
                </div>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  renderKPIs();
}

function renderPostWorkbench() {
  const picker = $('postShotPicker');
  const videoShots = state.shots.filter((s) => s.videoResult?.url);
  picker.innerHTML = [
    `<option value="">-- 选择已出片镜头（共 ${videoShots.length} 条），或在下方拖入本地 MP4 --</option>`,
    ...videoShots.map((s) => {
      const no = getShotIndexLabel(s.id);
      return `<option value="${escapeHtml(s.id)}">#${no} ${escapeHtml(s.title)}（${s.duration}s${s.videoResult?.storageKey ? ' · 已带storageKey' : ''}）</option>`;
    }),
  ].join('');

  const subModel = getModelByCode(DEFAULT_MODEL_IDS.subtitleRemoval);
  const subUnit = Number(subModel?.variants?.[0]?.creditsPerUnit ?? 0.0266666666666);
  $('subRemovePriceLabel').textContent = `${fmtCredits(subUnit, 3)} 积分/秒`;

  const enhModel = getModelByCode(DEFAULT_MODEL_IDS.enhance);
  const enhCode = $('enhanceVariantSelect').value || '1080p';
  const enhVar = getVariant(enhModel, enhCode);
  $('enhancePriceLabel').textContent = `${fmtCredits(enhVar?.creditsPerUnit ?? 0.2171, 3)} 积分/秒`;

  const preview = $('postSourcePreview');
  if (state.postSource) {
    preview.classList.remove('hidden');
    $('postSourceTag').textContent = `${state.postSource.label}${state.postSource.storageKey ? ' · storageKey就绪' : ''}`;
    $('postDurationInput').value = String(state.postSource.durationSeconds || 10);
    const vEl = $('postSourceVideoEl');
    const targetSrc = state.postSource.previewUrl || state.postSource.url || '';
    if (targetSrc && vEl.getAttribute('src') !== targetSrc) {
      vEl.setAttribute('src', targetSrc);
    }
  } else {
    preview.classList.add('hidden');
    const vEl = $('postSourceVideoEl');
    if (vEl && vEl.getAttribute('src')) {
      vEl.removeAttribute('src');
      vEl.load();
    }
  }
}

function renderAudioVoices() {
  const select = $('audioVoiceSelect');
  const prev = select.value;
  const voices = getAvailableVoices();
  $('voiceCountBadge').textContent = `${voices.length} 音色`;
  select.innerHTML = voices
    .map((v) => `<option value="${escapeHtml(v.value)}">${escapeHtml(v.label)}</option>`)
    .join('');
  if (prev && voices.some((v) => v.value === prev)) {
    select.value = prev;
  }

  const audioModel = getModelByCode(DEFAULT_MODEL_IDS.audio) || state.models.find((m) => m.category === 'AUDIO');
  const unit = Number(audioModel?.variants?.[0]?.creditsPerUnit ?? 2.76);
  $('audioPriceHint').textContent = `参考价 ~${fmtCredits(unit)} 积分 / 次（以实时账单为准）`;
}

function renderPostAndAudioHistory() {
  $('postHistoryCount').textContent = `${state.postHistory.length} 条`;
  const postList = $('postHistoryList');
  if (!state.postHistory.length) {
    postList.innerHTML = `<div class="empty-state">暂无后期处理记录。选一条视频后点击去字幕或画质增强即可开始。</div>`;
  } else {
    postList.innerHTML = state.postHistory
      .map((item) => {
        const done = item.status === 'SUCCESS' && item.outputUrl;
        const fail = item.status === 'FAILED' || item.status === 'CANCELED';
        const badgeCls = done ? 'badge-stable' : fail ? 'badge-failed' : 'badge-vid-running';
        const badgeTxt = done ? '已完成' : fail ? '失败退分' : '处理中…';
        return `
          <div class="history-item">
            <div class="history-item-head">
              <strong>${escapeHtml(item.label)}</strong>
              <span class="status-badge ${badgeCls}">${badgeTxt}</span>
            </div>
            ${item.errorMsg ? `<div class="shot-error-line">${escapeHtml(item.errorMsg)}</div>` : ''}
            ${
              done
                ? `<video src="${escapeHtml(item.outputUrl)}" controls playsinline preload="metadata"></video>
                   <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
                     <span class="mono-hint">请 24 小时内下载 · ${item.actualCredits != null ? `实扣 ${fmtCredits(item.actualCredits)} 分` : ''}</span>
                     <a class="btn btn-secondary btn-xs" href="${escapeHtml(item.outputUrl)}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(safeDownloadName(item.label + '.mp4'))}">下载成品 MP4</a>
                   </div>`
                : ''
            }
          </div>
        `;
      })
      .join('');
  }

  $('audioHistoryCount').textContent = `${state.audioHistory.length} 条`;
  const audioList = $('audioHistoryList');
  if (!state.audioHistory.length) {
    audioList.innerHTML = `<div class="empty-state">暂无配音记录。选好音色输入台词即可一键生成真声。</div>`;
  } else {
    audioList.innerHTML = state.audioHistory
      .map((item) => {
        const done = item.status === 'SUCCESS' && item.outputUrl;
        const fail = item.status === 'FAILED' || item.status === 'CANCELED';
        const badgeCls = done ? 'badge-stable' : fail ? 'badge-failed' : 'badge-img-running';
        const badgeTxt = done ? '已完成' : fail ? '失败退分' : '配音中…';
        return `
          <div class="history-item">
            <div class="history-item-head">
              <strong>音色：${escapeHtml(item.voice)}</strong>
              <span class="status-badge ${badgeCls}">${badgeTxt}</span>
            </div>
            <div style="font-size:12px;color:#A1A9B8;">${escapeHtml(item.text.slice(0, 80))}${item.text.length > 80 ? '…' : ''}</div>
            ${item.errorMsg ? `<div class="shot-error-line mt-6">${escapeHtml(item.errorMsg)}</div>` : ''}
            ${
              done
                ? `<audio src="${escapeHtml(item.outputUrl)}" controls preload="metadata"></audio>
                   <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
                     <span class="mono-hint">请 24 小时内下载 · ${item.actualCredits != null ? `实扣 ${fmtCredits(item.actualCredits)} 分` : ''}</span>
                     <a class="btn btn-secondary btn-xs" href="${escapeHtml(item.outputUrl)}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(safeDownloadName(`voice_${item.voice}.mp3`))}">下载音频</a>
                   </div>`
                : ''
            }
          </div>
        `;
      })
      .join('');
  }
}

function renderModelsPanel() {
  const notice = $('modelsNoticeBar');
  if (state.modelsIsLive) {
    notice.className = 'models-notice live';
    notice.innerHTML = `已实时同步自 <code class="mono">${escapeHtml(getBaseUrl())}/models</code>，共 <strong>${state.models.length}</strong> 款模型（点击「设为默认模型」立即应用到分镜台）。`;
  } else {
    notice.className = 'models-notice';
    notice.innerHTML = `当前展示 <strong>2027-01-02 国内实测主力目录（1 积分 = ¥1.00 人民币）</strong>（含 Seedance 2.6 30s ¥4.20、2.6 Flash ¥1.90/¥2.80、HappyWan 45s ¥3.90 起、MAGI 2.5 1080P ¥3.50）；连接 API Key 后将实时同步全站最新模型与精确单价。`;
  }

  let list = [...state.models];
  if (state.modelFilterCategory !== 'ALL') {
    list = list.filter((m) => m.category === state.modelFilterCategory);
  }
  const kw = state.modelSearch.trim().toLowerCase();
  if (kw) {
    list = list.filter((m) => {
      const hay = `${m.displayName || ''} ${m.code || ''} ${m.manufacturer || ''} ${(m.tags || []).join(' ')}`.toLowerCase();
      return hay.includes(kw);
    });
  }
  if (state.modelSort === 'priceAsc') {
    list.sort((a, b) => {
      const minA = Math.min(...(a.variants || []).map((v) => Number(v.creditsPerUnit) || 9999));
      const minB = Math.min(...(b.variants || []).map((v) => Number(v.creditsPerUnit) || 9999));
      return minA - minB;
    });
  } else if (state.modelSort === 'durationDesc') {
    list.sort((a, b) => {
      const maxA = Math.max(0, ...(a.variants || []).map((v) => Number(v.maxDurationSeconds) || 0));
      const maxB = Math.max(0, ...(b.variants || []).map((v) => Number(v.maxDurationSeconds) || 0));
      return maxB - maxA;
    });
  }

  const epLinks = getCurrentEndpointConfig().links;
  const grid = $('modelsGrid');
  if (!list.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">没有找到匹配的模型，请尝试清空筛选条件。</div>`;
    return;
  }

  grid.innerHTML = list
    .map((m) => {
      const health = getModelHealthBadge(m);
      const isDefault = m.code === state.defaultImageModel || m.code === state.defaultVideoModel;
      const maxDur = Math.max(0, ...(m.variants || []).map((v) => Number(v.maxDurationSeconds) || 0));
      const minDur = Math.min(...(m.variants || []).map((v) => Number(v.minDurationSeconds) || 999));
      const caps = [];
      if (m.supportsFirstFrame) caps.push('首帧');
      if (m.supportsLastFrame) caps.push('尾帧');
      if (m.maxReferenceImages > 0) caps.push(`参考图≤${m.maxReferenceImages}`);
      if (m.maxReferenceVideos > 0) caps.push(`参考视频≤${m.maxReferenceVideos}`);
      if (m.maxReferenceAudios > 0) caps.push(`参考音频≤${m.maxReferenceAudios}`);
      if (maxDur > 0 && minDur < 999) caps.push(`${minDur}-${maxDur}s`);
      if (m.videoSubtitleRemoval) caps.push('字幕擦除');

      const variantsHtml = (m.variants || [])
        .map((v) => {
          const unitLbl = v.billingUnit === 'SECOND' ? '秒' : v.billingUnit === 'IMAGE' ? '张' : v.billingUnit === 'TOKEN' ? 'token' : '次';
          return `<span class="variant-pill">${escapeHtml(v.displayName || v.code)} <span>${fmtCredits(v.creditsPerUnit, v.creditsPerUnit < 0.05 ? 3 : 2)}</span>/${unitLbl}</span>`;
        })
        .join('');

      const canSetDefault = m.category === 'IMAGE' || m.category === 'VIDEO_R2V';
      const isMaint = m.status === 'MAINTENANCE';

      return `
        <article class="model-card ${isDefault ? 'is-default' : ''} ${isMaint ? 'is-maint' : ''}">
          <div>
            <div class="model-card-head">
              <div>
                <h3 class="model-name">${escapeHtml(cleanModelDisplayName(m.displayName || m.code))}</h3>
                <div class="model-code">${escapeHtml(m.code)}${m.manufacturer ? ` · ${escapeHtml(m.manufacturer)}` : ''}</div>
              </div>
              <div class="model-badges">
                <span class="status-badge ${health.cls}">${health.label}</span>
                <span class="mono-tag">${escapeHtml(CATEGORY_LABELS[m.category] || m.category)}</span>
              </div>
            </div>

            <div class="model-caps mt-6">${caps.map((c) => `<span class="cap-chip">${escapeHtml(c)}</span>`).join('')}</div>
            <div class="variant-list mt-6">${variantsHtml}</div>
          </div>

          <div class="model-card-foot">
            ${
              canSetDefault
                ? `<button type="button" class="btn ${isDefault ? 'btn-emerald' : 'btn-secondary'} btn-xs" data-action="set-default-model" data-model-code="${escapeHtml(m.code)}" ${isMaint ? 'disabled' : ''}>${isMaint ? '维护中暂不可用' : isDefault ? '当前默认模型' : '设为默认模型'}</button>`
                : `<span class="mono-hint">专属工坊直用</span>`
            }
            <a class="link-btn-muted" href="${escapeHtml(epLinks.models)}" target="_blank" rel="noopener noreferrer">在线创作台 ↗</a>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderAgentPanel() {
  $('mcpConfigCode').textContent = buildMcpConfigSnippet(getBaseUrl() || ENDPOINTS.domestic.baseUrl);
  $('skillInstallCode').textContent = SKILL_INSTALL_COMMAND;
  $('agentPromptsGrid').innerHTML = AGENT_PROMPTS.map(
    (p, i) => `
      <div class="prompt-card">
        <div>
          <span class="prompt-card-tag">${escapeHtml(p.tag)} · ${escapeHtml(p.title)}</span>
          <p class="prompt-card-text">${escapeHtml(p.text)}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-xs" data-action="copy-prompt" data-idx="${i}">复制口令</button>
      </div>
    `
  ).join('');
}

function renderStatusBar() {
  const runningCount = state.activeRuns.filter(
    (r) => !['SUCCESS', 'FAILED', 'CANCELED'].includes(normalizeRunStatus(r.status))
  ).length;
  $('activeRunsSummary').textContent = `当前进行中任务：${runningCount} 条（本地追踪共 ${state.activeRuns.length} 条）`;
  $('currentEndpointText').textContent = getBaseUrl() || '未配置自定义接口地址';
}

function renderRunLogModal() {
  const box = $('runLogList');
  if (!state.activeRuns.length) {
    box.innerHTML = `<div class="empty-state">暂无任务追踪记录。</div>`;
    return;
  }
  box.innerHTML = state.activeRuns
    .map((r) => {
      const s = normalizeRunStatus(r.status);
      const cls = s === 'SUCCESS' ? 'badge-stable' : s === 'FAILED' || s === 'CANCELED' ? 'badge-failed' : 'badge-img-running';
      const lbl = s === 'SUCCESS' ? '已完成' : s === 'FAILED' ? '失败退分' : s === 'CANCELED' ? '已取消' : s;
      return `
        <div class="run-log-item">
          <div class="run-log-meta">
            <strong>${escapeHtml(r.label || r.kind)}</strong>
            <span class="run-log-id">runId: ${escapeHtml(r.runId)}${r.actualCredits != null ? ` · 扣分 ${fmtCredits(r.actualCredits)}` : r.estimatedCredits != null ? ` · 预估 ${fmtCredits(r.estimatedCredits)}` : ''}</span>
            ${r.errorMsg ? `<span style="font-size:11px;color:#FCA5A5;">${escapeHtml(r.errorMsg)}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
            ${r.outputUrl ? `<a class="btn btn-ghost btn-xs" href="${escapeHtml(r.outputUrl)}" target="_blank" rel="noopener noreferrer">查看/下载</a>` : ''}
            <span class="status-badge ${cls}">${escapeHtml(lbl)}</span>
          </div>
        </div>
      `;
    })
    .join('');
}

// =====================================================================
// 8. 弹窗管理 & 工程导入导出
// =====================================================================

function openModal(id) {
  $(id)?.classList.remove('hidden');
}
function closeModal(id) {
  $(id)?.classList.add('hidden');
}

function openApiModal() {
  $('modalEndpointSelect').value = state.auth.endpointId;
  $('customBaseUrlInput').value = state.auth.customBaseUrl;
  $('apiKeyInput').value = state.auth.apiKey;
  $('apiKeyInput').type = 'password';
  $('toggleApiKeyVisBtn').textContent = '显示';
  $('apiModalMsg').classList.add('hidden');
  updateApiModalEndpointUI();
  if (state.connected && state.balance) {
    $('modalBalanceCard').classList.remove('hidden');
    $('modalBalanceAvail').textContent = `${fmtCredits(state.balance.balance)} 积分`;
    $('modalBalanceFrozen').textContent = `${fmtCredits(state.balance.frozen ?? 0)} 积分`;
    $('modalModelCount').textContent = `${state.models.length} 款`;
  } else {
    $('modalBalanceCard').classList.add('hidden');
  }
  openModal('apiModalBackdrop');
}

function updateApiModalEndpointUI() {
  const id = $('modalEndpointSelect').value;
  $('customBaseUrlGroup').classList.toggle('hidden', id !== 'custom');
  const ep = ENDPOINTS[id] || ENDPOINTS.domestic;
  $('modalGetKeyLink').href = ep.links.apiKey;
}

function exportProjectJson() {
  const payload = {
    schema: 'ywave-studio-kit-project/v1',
    exportedAt: new Date().toISOString(),
    projectName: state.projectName,
    aspectRatio: state.aspectRatio,
    concurrency: state.concurrency,
    defaultImageModel: state.defaultImageModel,
    defaultImageVariant: state.defaultImageVariant,
    defaultVideoModel: state.defaultVideoModel,
    defaultVideoVariant: state.defaultVideoVariant,
    globalRefs: state.globalRefs.map((r) => ({
      id: r.id,
      name: r.name,
      storageKey: r.storageKey || '',
      url: r.url || '',
      locked: !!r.locked,
      uploaded: !!r.uploaded,
    })),
    shots: state.shots,
  };
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }),
    `${safeDownloadName(state.projectName, 'ywave-project')}.json`
  );
  toast('已导出工程文件 .json', 'ok');
}

function exportProjectMarkdown() {
  const lines = [
    `# ${state.projectName || '一帧漫剧工坊工程'}`,
    '',
    `- 导出时间：${new Date().toLocaleString('zh-CN')}`,
    `- 画幅：${state.aspectRatio} | 镜头总数：${state.shots.length}`,
    `- 默认分镜图模型：\`${state.defaultImageModel}\` (${state.defaultImageVariant})`,
    `- 默认视频模型：\`${state.defaultVideoModel}\` (${state.defaultVideoVariant})`,
    '- **重要提醒**：API 生成的图片与视频链接保留 **24 小时**，请及时下载保存。',
    '',
    '---',
    '',
  ];

  state.shots.forEach((s, i) => {
    const no = String(i + 1).padStart(2, '0');
    lines.push(`## #${no} ${s.title}（${s.duration}s）`);
    lines.push('');
    lines.push(`- **状态**：${SHOT_STATUS_META[s.status]?.label || s.status}`);
    lines.push(`- **分镜生图提示词**：${s.imagePrompt}`);
    lines.push(`- **视频运镜提示词**：${s.videoPrompt}`);
    lines.push(`- **分镜关键帧**：${s.imageResult?.url ? `[下载关键帧](${s.imageResult.url})` : '尚未生成'}`);
    lines.push(`- **成片视频**：${s.videoResult?.url ? `[下载视频成片](${s.videoResult.url})` : '尚未生成'}`);
    lines.push('');
  });

  triggerDownload(
    new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }),
    `${safeDownloadName(state.projectName, 'ywave-storyboard')}.md`
  );
  toast('已导出分镜清单 + 下载链接汇总 .md', 'ok');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseBatchStoryboardText(raw) {
  const lines = String(raw || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line, i) => {
    const parts = line.split(/[|｜]/).map((p) => p.trim());
    if (parts.length >= 2) {
      const dur = Number(parts[2]) || 6;
      return {
        id: genId('shot'),
        title: parts[0].slice(0, 14) || `镜头 ${i + 1}`,
        imagePrompt: parts[0],
        videoPrompt: parts[1] || parts[0],
        duration: Math.max(4, Math.min(45, Math.round(dur))),
        videoVariantOverride: '',
        videoModelOverride: '',
        useGlobalRefs: true,
        mediaRole: 'reference_image',
        status: 'pending',
        errorMsg: '',
        quoteText: '',
        imageResult: null,
        videoResult: null,
      };
    }
    return {
      id: genId('shot'),
      title: line.slice(0, 14) || `镜头 ${i + 1}`,
      imagePrompt: line,
      videoPrompt: `${line}，电影感平稳运镜，自然光影呼吸节奏`,
      duration: 6,
      videoVariantOverride: '',
      videoModelOverride: '',
      useGlobalRefs: true,
      mediaRole: 'reference_image',
      status: 'pending',
      errorMsg: '',
      quoteText: '',
      imageResult: null,
      videoResult: null,
    };
  });
}

// =====================================================================
// 9. 文件上传处理（全局参考图 / 后期视频 / 配音参考音频）
// =====================================================================

async function handleGlobalRefFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;

  for (const file of files) {
    const localUrl = URL.createObjectURL(file);
    const entry = {
      id: genId('ref'),
      name: file.name,
      previewUrl: localUrl,
      storageKey: '',
      url: '',
      locked: true,
      uploaded: false,
      _file: file,
    };
    state.globalRefs.push(entry);
    renderGlobalRefs();

    if (state.auth.apiKey.trim()) {
      try {
        const up = await uploadMediaFile(file);
        entry.storageKey = up.storageKey;
        entry.url = up.url;
        entry.previewUrl = up.thumbnailUrl || up.url || localUrl;
        entry.uploaded = true;
        delete entry._file;
        toast(`参考图「${file.name}」已上传云端`, 'ok', 2500);
      } catch (err) {
        toast(`上传「${file.name}」失败：${err.message}`, 'err', 4500);
      }
    } else {
      toast(`已暂存「${file.name}」，连接 API Key 后将自动上传`, 'info', 3200);
    }
  }
  scheduleSaveState();
  renderGlobalRefs();
}

async function handlePostVideoFile(file) {
  if (!file) return;
  const localUrl = URL.createObjectURL(file);
  $('postVideoDropText').textContent = `已加载：${file.name}`;

  // 读取本地视频真实时长
  let detectedDur = 10;
  try {
    detectedDur = await new Promise((resolve) => {
      const tmp = document.createElement('video');
      tmp.preload = 'metadata';
      tmp.onloadedmetadata = () => {
        const d = Math.round(tmp.duration || 10);
        resolve(Math.max(1, Math.min(600, d)));
      };
      tmp.onerror = () => resolve(10);
      tmp.src = localUrl;
    });
  } catch {
    detectedDur = 10;
  }

  state.postSource = {
    sourceType: 'upload',
    label: file.name,
    storageKey: '',
    url: '',
    previewUrl: localUrl,
    durationSeconds: detectedDur,
    _file: file,
  };
  renderPostWorkbench();

  if (state.auth.apiKey.trim()) {
    try {
      toast(`正在上传 ${file.name} 到所选 API…`, 'info', 2500);
      const up = await uploadMediaFile(file);
      state.postSource.storageKey = up.storageKey;
      state.postSource.url = up.url;
      if (up.durationSeconds) state.postSource.durationSeconds = Math.round(up.durationSeconds);
      delete state.postSource._file;
      toast('视频已上传就绪，可点击估价或启动后期处理', 'ok');
      renderPostWorkbench();
    } catch (err) {
      toast(`视频上传失败：${err.message}`, 'err', 5000);
    }
  }
}

async function ensurePostSourceReady() {
  if (!state.postSource) throw new Error('请先选择一条分镜视频或上传本地 MP4');
  if (!state.postSource.storageKey && !state.postSource.url) {
    if (state.postSource._file) {
      const up = await uploadMediaFile(state.postSource._file);
      state.postSource.storageKey = up.storageKey;
      state.postSource.url = up.url;
      delete state.postSource._file;
      renderPostWorkbench();
    } else {
      throw new Error('视频尚未上传完成');
    }
  }
  return state.postSource.storageKey || state.postSource.url;
}

async function runPostOp(type, quoteOnly = false) {
  if (!requireApiKeyOrPrompt()) return;
  try {
    const mediaUrl = await ensurePostSourceReady();
    const duration = Math.max(1, Math.round(Number($('postDurationInput').value) || 10));
    const isSub = type === 'subtitle';
    const modelCode = isSub ? DEFAULT_MODEL_IDS.subtitleRemoval : DEFAULT_MODEL_IDS.enhance;
    const enhanceVarCode = $('enhanceVariantSelect').value || '1080p';
    const enhModel = getModelByCode(modelCode);
    const variant = getVariant(enhModel, isSub ? 'original' : enhanceVarCode);

    const payload = isSub
      ? {
          model: modelCode,
          media: [{ type: 'video', role: 'reference_video', url: mediaUrl }],
        }
      : {
          model: modelCode,
          variant: variant?.code || enhanceVarCode,
          resolution: getVideoResolutionParam(variant || { code: enhanceVarCode }),
          media: [{ type: 'video', role: 'reference_video', url: mediaUrl }],
        };

    const bar = $('postQuoteBar');
    if (quoteOnly) {
      const q = await quoteGeneration(isSub ? 'subtitle' : 'enhance', payload);
      bar.classList.remove('hidden');
      const est = q?.estimatedCredits ?? 0;
      const note = est > 0 ? `${fmtCredits(est)} 积分` : `按秒参考约 ${fmtCredits((variant?.creditsPerUnit ?? 0) * duration)} 积分（以实时账单为准）`;
      bar.textContent = `${isSub ? '无痕去字幕' : `画质增强 (${enhanceVarCode.toUpperCase()})`} 实时估价：${note}`;
      toast('实时估价已返回', 'ok', 2000);
      return;
    }

    const res = await submitGeneration(isSub ? 'subtitle' : 'enhance', payload, isSub ? 'subrm' : 'enh');
    const runId = res?.id;
    if (!res?.id) {
      throw new Error('接口未返回任务 ID');
    }

    const item = {
      id: genId('post'),
      runId,
      type,
      label: isSub ? `无痕去字幕 · ${state.postSource.label}` : `画质增强 ${enhanceVarCode.toUpperCase()} · ${state.postSource.label}`,
      status: 'RUNNING',
      sourceUrl: mediaUrl,
      outputUrl: '',
      storageKey: '',
      estimatedCredits: res.estimatedCredits ?? null,
      errorMsg: '',
      createdAt: Date.now(),
    };
    state.postHistory.unshift(item);
    upsertActiveRun({
      runId,
      kind: 'post',
      targetId: item.id,
      label: item.label,
      status: res.status || 'QUEUED',
      estimatedCredits: res.estimatedCredits ?? null,
      createdAt: Date.now(),
    });
    renderPostAndAudioHistory();
    toast(`已提交「${item.label}」，正在轮询进度…`, 'info');
    pollRunUntilDone(runId, { kind: 'post', targetId: item.id, label: item.label }).catch((e) => {
      toast(e.message, 'err', 5000);
    });
  } catch (err) {
    toast(err.message, 'err', 5000);
  }
}

async function runAudioGeneration() {
  if (!requireApiKeyOrPrompt()) return;
  const text = $('audioTextInput').value.trim();
  const voice = $('audioVoiceSelect').value;
  const prompt = $('audioStyleInput').value.trim();
  if (!text) {
    toast('请输入需要配音的台词文案', 'err');
    return;
  }

  const audioModel = getModelByCode(DEFAULT_MODEL_IDS.audio) || state.models.find((m) => m.category === 'AUDIO');
  const variant = getVariant(audioModel, 'DEFAULT');
  const payload = {
    model: audioModel?.code || DEFAULT_MODEL_IDS.audio,
    variant: variant?.code || 'DEFAULT',
    text,
    voice,
  };
  if (prompt) payload.prompt = prompt;
  if (state.audioRef?.storageKey || state.audioRef?.url) {
    payload.media = [{ type: 'audio', role: 'reference_audio', url: state.audioRef.storageKey || state.audioRef.url }];
  }

  const btn = $('runAudioGenBtn');
  btn.disabled = true;
  try {
    const res = await submitGeneration('audio', payload, 'aud');
    const runId = res?.id;
    if (!res?.id) {
      throw new Error('接口未返回任务 ID');
    }
    const item = {
      id: genId('aud'),
      runId,
      voice,
      text,
      style: prompt,
      status: 'RUNNING',
      outputUrl: '',
      estimatedCredits: res.estimatedCredits ?? null,
      errorMsg: '',
      createdAt: Date.now(),
    };
    state.audioHistory.unshift(item);
    upsertActiveRun({
      runId,
      kind: 'audio',
      targetId: item.id,
      label: `Seed Audio 1.5 配音 · ${voice}`,
      status: res.status || 'QUEUED',
      estimatedCredits: res.estimatedCredits ?? null,
      createdAt: Date.now(),
    });
    renderPostAndAudioHistory();
    toast(`配音任务已提交（音色：${voice}）`, 'info');
    pollRunUntilDone(runId, { kind: 'audio', targetId: item.id, label: voice }).catch((e) => {
      toast(e.message, 'err', 5000);
    });
  } catch (err) {
    toast(err.message, 'err', 5000);
  } finally {
    btn.disabled = false;
  }
}

// =====================================================================
// 10. Tab 切换与事件绑定
// =====================================================================

function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${tabName}`);
  });
  scheduleSaveState();
}

function bindEvents() {
  // Tab 切换
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 顶栏线路切换
  $('endpointSelect').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'custom') {
      openApiModal();
      $('modalEndpointSelect').value = 'custom';
      updateApiModalEndpointUI();
      return;
    }
    state.auth.endpointId = val;
    saveAuth();
    renderAll();
    if (state.auth.apiKey.trim()) {
      syncAccountAndModels({ silent: false });
    } else {
      toast(`已切换线路：${getCurrentEndpointConfig().label}`, 'info', 2200);
    }
  });

  // API 弹窗
  $('apiCapsuleBtn').addEventListener('click', openApiModal);
  $('modalEndpointSelect').addEventListener('change', updateApiModalEndpointUI);
  $('toggleApiKeyVisBtn').addEventListener('click', () => {
    const inp = $('apiKeyInput');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    $('toggleApiKeyVisBtn').textContent = show ? '隐藏' : '显示';
  });

  $('clearApiKeyBtn').addEventListener('click', () => {
    state.auth.apiKey = '';
    state.connected = false;
    state.balance = null;
    state.models = PRESET_MODELS;
    state.modelsIsLive = false;
    saveAuth();
    ensureDefaultModelsValid();
    renderAll();
    closeModal('apiModalBackdrop');
    toast('已清除本地保存的 API Key', 'info');
  });

  $('saveAndTestKeyBtn').addEventListener('click', async () => {
    const endpointId = $('modalEndpointSelect').value;
    const customBaseUrl = $('customBaseUrlInput').value.trim().replace(/\/+$/, '');
    const apiKey = $('apiKeyInput').value.trim();
    const msg = $('apiModalMsg');

    if (endpointId === 'custom' && !customBaseUrl) {
      msg.className = 'modal-status-msg err';
      msg.textContent = '请先填写自定义兼容接口 Base URL';
      return;
    }
    if (!apiKey) {
      msg.className = 'modal-status-msg err';
      msg.textContent = '请粘贴你的 API Key';
      return;
    }

    const testBase = endpointId === 'custom' ? customBaseUrl : ENDPOINTS[endpointId].baseUrl;
    const btn = $('saveAndTestKeyBtn');
    btn.disabled = true;
    btn.textContent = '正在测试连通…';
    msg.classList.add('hidden');

    try {
      const [bal, liveModels] = await Promise.all([
        fetchBalance({ overrideBase: testBase, overrideKey: apiKey }),
        fetchLiveModels({ overrideBase: testBase, overrideKey: apiKey }),
      ]);
      state.auth = { endpointId, customBaseUrl, apiKey };
      saveAuth();
      state.balance = bal;
      state.connected = true;
      if (liveModels.length > 0) {
        state.models = liveModels;
        state.modelsIsLive = true;
      }
      ensureDefaultModelsValid();
      renderAll();

      $('modalBalanceCard').classList.remove('hidden');
      $('modalBalanceAvail').textContent = `${fmtCredits(bal.balance)} 积分`;
      $('modalBalanceFrozen').textContent = `${fmtCredits(bal.frozen ?? 0)} 积分`;
      $('modalModelCount').textContent = `${state.models.length} 款`;
      msg.className = 'modal-status-msg ok';
      msg.textContent = `连接成功！已实时同步 ${state.models.length} 款在线模型。`;
      toast(`已连接 ${ENDPOINTS[endpointId]?.label || '自定义接口'}，可用 ${fmtCredits(bal.balance)} 积分`, 'ok');
      resumePendingRuns();
      setTimeout(() => closeModal('apiModalBackdrop'), 900);
    } catch (err) {
      msg.className = 'modal-status-msg err';
      msg.textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = '测试连通并保存';
    }
  });

  // 通用弹窗关闭 & ESC
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) closeModal(bd.id);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((bd) => bd.classList.add('hidden'));
    }
  });

  // 左侧项目与默认模型参数
  $('projectNameInput').addEventListener('input', (e) => {
    state.projectName = e.target.value;
    scheduleSaveState();
  });
  $('globalAspectSelect').addEventListener('change', (e) => {
    state.aspectRatio = e.target.value;
    scheduleSaveState();
  });
  $('concurrencySelect').addEventListener('change', (e) => {
    state.concurrency = Number(e.target.value) || 1;
    scheduleSaveState();
  });

  $('defaultImageModelSelect').addEventListener('change', (e) => {
    state.defaultImageModel = e.target.value;
    const m = getModelByCode(state.defaultImageModel);
    state.defaultImageVariant = getVariant(m)?.code || '';
    scheduleSaveState();
    renderSidebarModelSelects();
    renderShotList();
  });
  $('defaultImageVariantSelect').addEventListener('change', (e) => {
    state.defaultImageVariant = e.target.value;
    scheduleSaveState();
    renderShotList();
  });
  $('defaultVideoModelSelect').addEventListener('change', (e) => {
    state.defaultVideoModel = e.target.value;
    const m = getModelByCode(state.defaultVideoModel);
    state.defaultVideoVariant = getVariant(m)?.code || '';
    // 清空每镜旧 override 以免与新模型规格不兼容
    state.shots.forEach((s) => {
      s.videoModelOverride = '';
      s.videoVariantOverride = '';
    });
    scheduleSaveState();
    renderSidebarModelSelects();
    renderShotList();
  });
  $('defaultVideoVariantSelect').addEventListener('change', (e) => {
    state.defaultVideoVariant = e.target.value;
    scheduleSaveState();
    renderShotList();
  });

  // 视频模型速切按钮
  document.querySelectorAll('[data-video-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.videoPreset;
      let targetModel = 'model-392400771926196214';
      let targetVar = '480P';
      if (p === 'magi25') {
        targetModel = 'model-396365914364173362';
        targetVar = '1080P';
      } else if (p === 'flash720') {
        targetModel = 'model-392400771926196214';
        targetVar = '720P';
      } else if (p === 'happywan45') {
        targetModel = 'model-388373234946412546';
        targetVar = '720P';
      } else if (p === 'kling45') {
        targetModel = 'model-390902319505469232';
        targetVar = '1080P';
      }
      if (!getModelByCode(targetModel)) {
        toast('当前线路模型库中暂未找到该预设模型', 'err');
        return;
      }
      state.defaultVideoModel = targetModel;
      state.defaultVideoVariant = targetVar;
      state.shots.forEach((s) => {
        s.videoModelOverride = '';
        s.videoVariantOverride = '';
      });
      scheduleSaveState();
      renderSidebarModelSelects();
      renderShotList();
      toast(`已切换视频默认引擎：${getModelByCode(targetModel)?.displayName} (${targetVar})`, 'ok', 2200);
    });
  });

  // 全局参考图拖拽上传
  const refDz = $('globalRefDropzone');
  const refInput = $('globalRefFileInput');
  refDz.addEventListener('click', () => refInput.click());
  refDz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); refInput.click(); } });
  refInput.addEventListener('change', (e) => { handleGlobalRefFiles(e.target.files); refInput.value = ''; });
  refDz.addEventListener('dragover', (e) => { e.preventDefault(); refDz.classList.add('dragover'); });
  refDz.addEventListener('dragleave', () => refDz.classList.remove('dragover'));
  refDz.addEventListener('drop', (e) => {
    e.preventDefault();
    refDz.classList.remove('dragover');
    handleGlobalRefFiles(e.dataTransfer?.files);
  });

  $('globalRefGallery').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-action="remove-ref"]');
    if (rm) {
      const id = rm.dataset.refId;
      state.globalRefs = state.globalRefs.filter((r) => r.id !== id);
      scheduleSaveState();
      renderGlobalRefs();
    }
  });
  $('globalRefGallery').addEventListener('change', (e) => {
    const chk = e.target.closest('[data-action="toggle-ref-lock"]');
    if (chk) {
      const r = state.globalRefs.find((x) => x.id === chk.dataset.refId);
      if (r) {
        r.locked = chk.checked;
        scheduleSaveState();
        renderGlobalRefs();
      }
    }
  });

  // 示范剧本与导入导出
  $('loadSampleNeonBtn').addEventListener('click', () => {
    state.projectName = SAMPLE_SCRIPTS.neon.name;
    state.aspectRatio = SAMPLE_SCRIPTS.neon.aspectRatio;
    state.shots = cloneSampleShots('neon');
    scheduleSaveState();
    renderHeaderAndMeta();
    renderShotList();
    toast('已载入示范剧本：《霓虹雨夜 · 6镜悬疑漫剧》', 'ok');
  });
  $('loadSampleXianxiaBtn').addEventListener('click', () => {
    state.projectName = SAMPLE_SCRIPTS.xianxia.name;
    state.aspectRatio = SAMPLE_SCRIPTS.xianxia.aspectRatio;
    state.shots = cloneSampleShots('xianxia');
    scheduleSaveState();
    renderHeaderAndMeta();
    renderShotList();
    toast('已载入示范剧本：《青锋问道 · 4镜国风仙侠》', 'ok');
  });

  // 批量粘贴弹窗
  $('openPasteModalBtn').addEventListener('click', () => {
    $('pasteStoryboardInput').value = '';
    $('pastePreviewCount').textContent = '将解析出 0 个镜头';
    openModal('pasteModalBackdrop');
  });
  $('pasteStoryboardInput').addEventListener('input', (e) => {
    const cnt = e.target.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).length;
    $('pastePreviewCount').textContent = `将解析出 ${cnt} 个镜头`;
  });
  $('confirmPasteBtn').addEventListener('click', () => {
    const parsed = parseBatchStoryboardText($('pasteStoryboardInput').value);
    if (!parsed.length) {
      toast('请先粘贴至少一行分镜描述', 'err');
      return;
    }
    if ($('pasteReplaceCheckbox').checked) {
      state.shots = parsed;
    } else {
      state.shots.push(...parsed);
    }
    scheduleSaveState();
    renderShotList();
    closeModal('pasteModalBackdrop');
    toast(`已成功导入 ${parsed.length} 张分镜卡`, 'ok');
  });

  $('exportJsonBtn').addEventListener('click', exportProjectJson);
  $('exportMarkdownBtn').addEventListener('click', exportProjectMarkdown);
  $('importJsonBtn').addEventListener('click', () => $('importJsonInput').click());
  $('importJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.shots)) throw new Error('无效的工程文件（缺少 shots 数组）');
      state.projectName = data.projectName || state.projectName;
      state.aspectRatio = data.aspectRatio || state.aspectRatio;
      state.concurrency = Number(data.concurrency) || state.concurrency;
      if (data.defaultImageModel) state.defaultImageModel = data.defaultImageModel;
      if (data.defaultImageVariant) state.defaultImageVariant = data.defaultImageVariant;
      if (data.defaultVideoModel) state.defaultVideoModel = data.defaultVideoModel;
      if (data.defaultVideoVariant) state.defaultVideoVariant = data.defaultVideoVariant;
      if (Array.isArray(data.globalRefs)) state.globalRefs = data.globalRefs;
      state.shots = data.shots;
      ensureDefaultModelsValid();
      scheduleSaveState();
      renderAll();
      toast(`已导入工程「${state.projectName}」（${state.shots.length} 镜）`, 'ok');
    } catch (err) {
      toast(`导入失败：${err.message}`, 'err', 4500);
    }
  });

  // 视图切换与批量按钮
  document.querySelectorAll('.view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.view;
      scheduleSaveState();
      renderShotList();
    });
  });

  $('addShotBtn').addEventListener('click', () => {
    state.shots.push({
      id: genId('shot'),
      title: `新增镜头 ${state.shots.length + 1}`,
      imagePrompt: '',
      videoPrompt: '',
      duration: 6,
      videoVariantOverride: '',
      videoModelOverride: '',
      useGlobalRefs: true,
      mediaRole: 'reference_image',
      status: 'pending',
      errorMsg: '',
      quoteText: '',
      imageResult: null,
      videoResult: null,
    });
    scheduleSaveState();
    renderShotList();
  });

  $('batchGenImagesBtn').addEventListener('click', () => {
    const todo = state.shots.filter((s) => !s.imageResult?.url && s.imagePrompt.trim()).map((s) => s.id);
    runBatchQueue(todo, 'image');
  });

  $('batchGenVideosBtn').addEventListener('click', () => {
    const todo = state.shots
      .filter((s) => s.imageResult?.url && !s.videoResult?.url)
      .map((s) => s.id);
    runBatchQueue(todo, 'video');
  });

  $('stopQueueBtn').addEventListener('click', () => {
    if (!state.queueRunning) return;
    state.queueCancelRequested = true;
    renderQueueControls();
  });

  // 分镜列表事件委托
  const shotListEl = $('shotList');
  shotListEl.addEventListener('input', (e) => {
    const card = e.target.closest('.shot-card');
    if (!card) return;
    const shot = state.shots.find((s) => s.id === card.dataset.shotId);
    if (!shot) return;
    const field = e.target.dataset.field;
    if (field === 'title' || field === 'imagePrompt' || field === 'videoPrompt') {
      shot[field] = e.target.value;
      scheduleSaveState();
    } else if (field === 'duration') {
      shot.duration = Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 6)));
      scheduleSaveState();
      renderKPIs();
    }
  });

  shotListEl.addEventListener('change', (e) => {
    const card = e.target.closest('.shot-card');
    if (!card) return;
    const shot = state.shots.find((s) => s.id === card.dataset.shotId);
    if (!shot) return;
    const field = e.target.dataset.field;
    if (field === 'videoVariantOverride' || field === 'mediaRole') {
      shot[field] = e.target.value;
      shot.quoteText = '';
      scheduleSaveState();
      renderShotList();
    } else if (field === 'useGlobalRefs') {
      shot.useGlobalRefs = e.target.checked;
      scheduleSaveState();
    } else if (field === 'duration') {
      const { variant } = getShotVideoConfig(shot);
      shot.duration = clampDuration(variant, e.target.value);
      scheduleSaveState();
      renderShotList();
    }
  });

  shotListEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'zoom-img') {
      $('lightboxImg').src = btn.dataset.imgUrl || '';
      $('lightboxCaption').textContent = btn.dataset.caption || '';
      openModal('lightboxBackdrop');
      return;
    }

    const card = e.target.closest('.shot-card');
    if (!card) return;
    const shotId = card.dataset.shotId;
    const idx = state.shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;

    if (action === 'move-up' && idx > 0) {
      [state.shots[idx - 1], state.shots[idx]] = [state.shots[idx], state.shots[idx - 1]];
      scheduleSaveState();
      renderShotList();
    } else if (action === 'move-down' && idx < state.shots.length - 1) {
      [state.shots[idx], state.shots[idx + 1]] = [state.shots[idx + 1], state.shots[idx]];
      scheduleSaveState();
      renderShotList();
    } else if (action === 'dup-shot') {
      const copy = {
        ...JSON.parse(JSON.stringify(state.shots[idx])),
        id: genId('shot'),
        title: `${state.shots[idx].title}（副本）`,
      };
      state.shots.splice(idx + 1, 0, copy);
      scheduleSaveState();
      renderShotList();
    } else if (action === 'del-shot') {
      state.shots.splice(idx, 1);
      scheduleSaveState();
      renderShotList();
    } else if (action === 'quote-shot') {
      quoteSingleShot(shotId);
    } else if (action === 'gen-img') {
      runSingleShotImage(shotId);
    } else if (action === 'gen-vid') {
      runSingleShotVideo(shotId);
    } else if (action === 'send-to-post') {
      const s = state.shots[idx];
      if (!s.videoResult?.url) return;
      state.postSource = {
        sourceType: 'shot',
        label: `#${String(idx + 1).padStart(2, '0')} ${s.title}`,
        storageKey: s.videoResult.storageKey || '',
        url: s.videoResult.url,
        previewUrl: s.videoResult.url,
        durationSeconds: Number(s.duration) || 10,
      };
      switchTab('post');
      renderPostWorkbench();
      toast('已送入后期工坊，请选择去字幕或画质增强', 'ok', 2400);
    }
  });

  // Tab 2: 后期与配音工坊
  $('postShotPicker').addEventListener('change', (e) => {
    const id = e.target.value;
    if (!id) return;
    const s = state.shots.find((x) => x.id === id);
    if (!s || !s.videoResult?.url) return;
    state.postSource = {
      sourceType: 'shot',
      label: `#${getShotIndexLabel(s.id)} ${s.title}`,
      storageKey: s.videoResult.storageKey || '',
      url: s.videoResult.url,
      previewUrl: s.videoResult.url,
      durationSeconds: Number(s.duration) || 10,
    };
    renderPostWorkbench();
  });

  const postDz = $('postVideoDropzone');
  const postFileInput = $('postVideoFileInput');
  postDz.addEventListener('click', () => postFileInput.click());
  postDz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); postFileInput.click(); } });
  postFileInput.addEventListener('change', (e) => { handlePostVideoFile(e.target.files?.[0]); postFileInput.value = ''; });
  postDz.addEventListener('dragover', (e) => { e.preventDefault(); postDz.classList.add('dragover'); });
  postDz.addEventListener('dragleave', () => postDz.classList.remove('dragover'));
  postDz.addEventListener('drop', (e) => {
    e.preventDefault();
    postDz.classList.remove('dragover');
    handlePostVideoFile(e.dataTransfer?.files?.[0]);
  });

  $('clearPostVideoBtn').addEventListener('click', () => {
    state.postSource = null;
    $('postVideoDropText').textContent = '拖入本地 MP4 / MOV 视频，或点击选择文件';
    $('postQuoteBar').classList.add('hidden');
    $('postShotPicker').value = '';
    renderPostWorkbench();
  });
  $('postDurationInput').addEventListener('change', (e) => {
    if (state.postSource) state.postSource.durationSeconds = Math.max(1, Math.round(Number(e.target.value) || 10));
  });
  $('enhanceVariantSelect').addEventListener('change', renderPostWorkbench);
  $('quoteSubRemoveBtn').addEventListener('click', () => runPostOp('subtitle', true));
  $('runSubRemoveBtn').addEventListener('click', () => runPostOp('subtitle', false));
  $('quoteEnhanceBtn').addEventListener('click', () => runPostOp('enhance', true));
  $('runEnhanceBtn').addEventListener('click', () => runPostOp('enhance', false));

  $('audioPresetPromptSelect').addEventListener('change', (e) => {
    if (e.target.value) $('audioStyleInput').value = e.target.value;
  });
  $('uploadAudioRefBtn').addEventListener('click', () => $('audioRefFileInput').click());
  $('audioRefFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!requireApiKeyOrPrompt()) return;
    try {
      toast(`正在上传参考音频 ${file.name}…`, 'info', 2500);
      const up = await uploadMediaFile(file);
      state.audioRef = { name: file.name, storageKey: up.storageKey, url: up.url };
      $('audioRefLabel').textContent = `已附加：${file.name}`;
      $('clearAudioRefBtn').classList.remove('hidden');
      toast('参考音频上传成功', 'ok');
    } catch (err) {
      toast(`上传失败：${err.message}`, 'err', 4500);
    }
  });
  $('clearAudioRefBtn').addEventListener('click', () => {
    state.audioRef = null;
    $('audioRefLabel').textContent = '未附加参考音频';
    $('clearAudioRefBtn').classList.add('hidden');
  });
  $('runAudioGenBtn').addEventListener('click', runAudioGeneration);

  // Tab 3: 模型面板筛选与设置默认
  $('modelCategoryFilters').addEventListener('click', (e) => {
    const pill = e.target.closest('.filter-pill');
    if (!pill) return;
    state.modelFilterCategory = pill.dataset.category;
    document.querySelectorAll('#modelCategoryFilters .filter-pill').forEach((p) => {
      p.classList.toggle('active', p === pill);
    });
    renderModelsPanel();
  });
  $('modelSearchInput').addEventListener('input', (e) => {
    state.modelSearch = e.target.value;
    renderModelsPanel();
  });
  $('modelSortSelect').addEventListener('change', (e) => {
    state.modelSort = e.target.value;
    renderModelsPanel();
  });
  $('refreshModelsBtn').addEventListener('click', async () => {
    if (!requireApiKeyOrPrompt()) return;
    toast('正在刷新实时模型库与单价…', 'info', 2000);
    await syncAccountAndModels({ silent: false });
  });
  $('modelsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="set-default-model"]');
    if (!btn) return;
    const m = getModelByCode(btn.dataset.modelCode);
    if (!m) return;
    if (m.category === 'IMAGE') {
      state.defaultImageModel = m.code;
      state.defaultImageVariant = getVariant(m)?.code || '';
    } else if (m.category === 'VIDEO_R2V') {
      state.defaultVideoModel = m.code;
      state.defaultVideoVariant = getVariant(m)?.code || '';
      state.shots.forEach((s) => {
        s.videoModelOverride = '';
        s.videoVariantOverride = '';
      });
    }
    scheduleSaveState();
    renderAll();
    toast(`已设为默认${CATEGORY_LABELS[m.category] || ''}模型：${m.displayName}`, 'ok', 2500);
  });

  // Tab 4: Agent 技能一键复制
  $('copyMcpConfigBtn').addEventListener('click', () => {
    copyText($('mcpConfigCode').textContent, '已复制 MCP 配置 JSON');
  });
  $('copySkillCmdBtn').addEventListener('click', () => {
    copyText(SKILL_INSTALL_COMMAND, '已复制 SKILL.md 安装命令');
  });
  $('agentPromptsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="copy-prompt"]');
    if (!btn) return;
    const p = AGENT_PROMPTS[Number(btn.dataset.idx)];
    if (p) copyText(p.text, `已复制口令「${p.title}」`);
  });

  // 底部任务日志弹窗
  $('openQueueLogBtn').addEventListener('click', () => {
    renderRunLogModal();
    openModal('queueModalBackdrop');
  });
  $('clearFinishedRunsBtn').addEventListener('click', () => {
    state.activeRuns = state.activeRuns.filter(
      (r) => !['SUCCESS', 'FAILED', 'CANCELED'].includes(normalizeRunStatus(r.status))
    );
    scheduleSaveState();
    renderRunLogModal();
    renderStatusBar();
    toast('已清理已完成记录', 'info', 2000);
  });
}

// =====================================================================
// 11. 初始化启动
// =====================================================================

function init() {
  bindEvents();
  switchTab(state.activeTab || 'storyboard');
  renderAll();

  // 若浏览器本地已保存 Key，静默刷新余额、全站实时模型并续询未完结任务
  if (state.auth.apiKey.trim()) {
    syncAccountAndModels({ silent: true }).then((ok) => {
      if (ok) resumePendingRuns();
    });
  }
}

init();
