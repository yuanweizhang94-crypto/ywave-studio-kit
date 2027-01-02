#!/usr/bin/env node
/**
 * 一帧漫剧工坊（YWave Studio Kit）MCP Server
 * 标准 MCP JSON-RPC 2.0 over stdio（同时兼容 Content-Length 与 newline-delimited JSON）
 * 零外部 npm 依赖，纯 Node.js >= 18 ESM
 */
import { fileURLToPath } from "node:url";
import { DEFAULTS, KIT_NAME, KIT_VERSION } from "./config.mjs";
import { YWaveClient, planDramaBudget } from "./client.mjs";

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const DEFAULT_PROTOCOL_VERSION = "2024-11-05";

export const TOOLS = [
  {
    name: "ywave_check_balance",
    description:
      "查询 YWave 账户实时余额与可用积分（Check live account credit balance，国内线 1 积分 = ¥1.00 人民币）。需要配置 YWAVE_API_KEY；未配置时返回领取指引（国内 yw.ljvideo.cn/api-docs，海外 studio.imzyw.com）。",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", enum: ["cn", "global"], description: "可选：cn（国内极速线，默认）或 global（海外全球线 / Global Studio）。" },
      },
    },
  },
  {
    name: "ywave_list_models",
    description:
      "获取可用 AI 视频/图像/配音/超分模型目录与近 12 小时健康度（successRate 与 avgDurationSec），自动过滤已下线/维护模型。无需 API Key 即可读取公开目录。",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["ALL", "IMAGE", "VIDEO", "VIDEO_R2V", "AUDIO", "VIDEO_ENHANCE", "LLM"],
          default: "ALL",
          description: "按模型类别筛选。",
        },
        query: { type: "string", default: "", description: "按名称、模型 ID 或厂商关键词检索。" },
        include_health: { type: "boolean", default: true, description: "是否合并近 12 小时成功率与平均耗时。" },
        active_only: { type: "boolean", default: true, description: "仅返回 ACTIVE 状态模型。" },
        exclude_volatile: { type: "boolean", default: false, description: "排除特惠波动池（推荐批量生产开启）。" },
        min_success_rate: { type: "number", minimum: 0, maximum: 100, default: 0, description: "最低 12 小时成功率阈值。" },
        region: { type: "string", enum: ["cn", "global"], description: "可选线路切换。" },
      },
    },
  },
  {
    name: "ywave_quote_task",
    description:
      "提交生成前查询真实实时报价 /quote（不扣费）。支持 image / video / audio / enhance / subtitle-removal。",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["image", "video", "audio", "enhance", "subtitle-removal"],
          description: "报价任务类型。",
        },
        payload: { type: "object", description: "对应生成接口的请求体参数（model, variant, resolution, duration, media 等）。" },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["kind", "payload"],
    },
  },
  {
    name: "ywave_upload_media",
    description:
      "上传本地图片/视频/音频文件到 YWave 素材仓，返回可用于多图锁脸、首尾帧、超分与去字幕的 storageKey 与 url。",
    inputSchema: {
      type: "object",
      properties: {
        file_path: { type: "string", description: "本地素材文件绝对或相对路径。" },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["file_path"],
    },
  },
  {
    name: "ywave_generate_image",
    description:
      "生成漫剧角色定妆图或分镜关键帧（默认 YW Image 2.6 Fast / 1K / 9:16）。支持传 ref_image_paths 本地路径自动上传锁脸；wait=true 时自动轮询并下载到本地。",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "画面提示词（建议包含构图、光影、角色特征与画风）。" },
        model: { type: "string", default: DEFAULTS.imageModel, description: "默认 model-102055135080873991 (YW Image 2.6 Fast)。" },
        variant: { type: "string", description: "变体代码，如 DEFAULT / IMAGE_2K / IMAGE_4K。" },
        resolution: { type: "string", enum: ["1K", "2K", "4K", "IMAGE_1K", "IMAGE_2K", "IMAGE_4K"], default: "1K" },
        aspect_ratio: { type: "string", default: "9:16", description: "画面比例，如 9:16、16:9、1:1。" },
        ref_image_paths: { type: "array", items: { type: "string" }, description: "可选本地参考图路径列表，自动上传后附加到 media。" },
        media: { type: "array", items: { type: "object" }, description: "可选已上传素材列表（含 storageKey）。" },
        idempotency_key: { type: "string", description: "可选幂等键（防重试重复扣费）。" },
        dry_run: { type: "boolean", default: false, description: "为 true 时仅预览请求体与估价，不提交任务。" },
        wait: { type: "boolean", default: false, description: "为 true 时等待生成完成。" },
        output_dir: { type: "string", description: "wait=true 时自动下载成图到此目录或文件路径。" },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["prompt"],
    },
  },
  {
    name: "ywave_generate_video",
    description:
      "生成 AI 漫剧/短剧视频镜头（国内线 1 积分 = ¥1.00：Seedance 2.6 30s 720P model-1797839494588339 ¥4.20 · 2.6 Flash 30s model-392334768842175204 ¥1.90/¥2.80 · HappyWan 45s model-391156574416556714 ¥3.90/¥5.10/¥6.30 · Seedance 2.5 30s model-383098755454392198 ¥3.00/¥4.10 · MAGI 2.5 1080P model-396365914364173362 ¥3.50 · 可灵 4.5 model-390902319505469232 ¥0.16/¥0.47/s · Seedance 2.0 Fast 15s model-380964836437125373 ¥1.10；默认 Seedance 2.6 Flash 按秒 / 480P / 5s / 9:16）。支持传 ref_image_paths、first_frame_path、last_frame_path、ref_video_paths、ref_audio_paths 本地文件自动上传！wait=true 自动轮询并下载 mp4。",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "运镜、动作、情绪与对白画面提示词。" },
        model: { type: "string", default: DEFAULTS.videoModel, description: "默认 model-392400771926196214 (Seedance 2.6 Flash 按秒)；可选 model-396365914364173362 (MAGI 2.5 1080P 30s Flat)、model-1797839494588339 (2.6 经济版)、model-383098755454392198 (2.5 经济版)。" },
        variant: { type: "string", description: "分辨率变体，如 480P / 720P / 1080P。" },
        resolution: { type: "string", enum: ["480P", "720P", "1080P", "VIDEO_480P", "VIDEO_720P", "VIDEO_1080P"], default: "480P" },
        aspect_ratio: { type: "string", default: "9:16" },
        duration: { type: "integer", minimum: 1, maximum: 60, default: 5, description: "时长（秒）。" },
        ref_image_paths: { type: "array", items: { type: "string" }, description: "可选参考图本地路径列表（自动上传）。" },
        first_frame_path: { type: "string", description: "可选首帧本地路径（自动上传）。" },
        last_frame_path: { type: "string", description: "可选尾帧本地路径（自动上传）。" },
        ref_video_paths: { type: "array", items: { type: "string" }, description: "可选参考视频本地路径列表（自动上传）。" },
        ref_audio_paths: { type: "array", items: { type: "string" }, description: "可选参考音频本地路径列表（自动上传）。" },
        media: { type: "array", items: { type: "object" }, description: "可选已上传素材数组（含 storageKey / role）。" },
        idempotency_key: { type: "string" },
        dry_run: { type: "boolean", default: false },
        wait: { type: "boolean", default: false },
        output_dir: { type: "string", description: "wait=true 时自动下载成片到此目录或文件路径。" },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["prompt"],
    },
  },
  {
    name: "ywave_generate_audio",
    description:
      "使用 Seed Audio 1.5 生成角色配音、旁白或情绪对白音频。支持指定音色 voice、情绪 prompt 与自动等待下载。",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "要合成的台词或旁白正文。" },
        prompt: { type: "string", description: "可选语气、情绪与节奏描述。" },
        voice: { type: "string", description: "可选音色名（如 沉稳解说Pro）。" },
        model: { type: "string", default: DEFAULTS.audioModel },
        variant: { type: "string", default: DEFAULTS.audioVariant },
        ref_audio_paths: { type: "array", items: { type: "string" }, description: "可选参考音色音频本地路径（自动上传）。" },
        media: { type: "array", items: { type: "object" } },
        idempotency_key: { type: "string" },
        dry_run: { type: "boolean", default: false },
        wait: { type: "boolean", default: false },
        output_dir: { type: "string" },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["text"],
    },
  },
  {
    name: "ywave_enhance_video",
    description:
      "视频画质超分增强（默认 视频优化-增强版，支持 720p / 1080p / 2k / 4k）。传入本地 video_path 自动上传，或直接传 storage_key。",
    inputSchema: {
      type: "object",
      properties: {
        video_path: { type: "string", description: "待增强本地视频路径（自动上传）。" },
        storage_key: { type: "string", description: "已上传视频的 storageKey（二选一）。" },
        media: { type: "array", items: { type: "object" } },
        model: { type: "string", default: DEFAULTS.enhanceModel },
        variant: { type: "string", description: "720p / 1080p / 2k / 4k" },
        resolution: { type: "string", enum: ["720P", "1080P", "2K", "4K", "VIDEO_720P", "VIDEO_1080P", "VIDEO_2K", "VIDEO_4K"], default: "1080P" },
        idempotency_key: { type: "string" },
        dry_run: { type: "boolean", default: false },
        wait: { type: "boolean", default: false },
        output_dir: { type: "string" },
        region: { type: "string", enum: ["cn", "global"] },
      },
    },
  },
  {
    name: "ywave_remove_subtitles",
    description:
      "一键去除视频硬字幕（默认 model-102055135080875001 视频去字幕）。传入本地 video_path 自动上传，或直接传 storage_key。",
    inputSchema: {
      type: "object",
      properties: {
        video_path: { type: "string", description: "待去字幕本地视频路径（自动上传）。" },
        storage_key: { type: "string", description: "已上传视频的 storageKey（二选一）。" },
        media: { type: "array", items: { type: "object" } },
        model: { type: "string", default: DEFAULTS.subtitleRemovalModel },
        idempotency_key: { type: "string" },
        dry_run: { type: "boolean", default: false },
        wait: { type: "boolean", default: false },
        output_dir: { type: "string" },
        region: { type: "string", enum: ["cn", "global"] },
      },
    },
  },
  {
    name: "ywave_get_run",
    description:
      "查询单条任务进度 GET /runs/{runId}（仅单条接口）。wait=true 时自动轮询直至完成；指定 output_path 时自动下载成品。",
    inputSchema: {
      type: "object",
      properties: {
        run_id: { type: "string", description: "提交任务后返回的 runId。" },
        wait: { type: "boolean", default: false, description: "是否轮询等待直到任务结束。" },
        output_path: { type: "string", description: "完成后自动下载的本地目录或文件路径。" },
        poll_interval_ms: { type: "integer", minimum: 50, maximum: 60000, default: DEFAULTS.pollIntervalMs },
        timeout_ms: { type: "integer", minimum: 1000, maximum: 1800000, default: DEFAULTS.pollTimeoutMs },
        region: { type: "string", enum: ["cn", "global"] },
      },
      required: ["run_id"],
    },
  },
  {
    name: "ywave_plan_drama_budget",
    description:
      "两段式 AI 漫剧算力与预算规划（Stage 1: 480P 低成本试镜筛片 → Stage 2: 720P/1080P 精修 + 配音/超分/去字幕），对比直出精修省算力比例并推荐稳池模型。无需 API Key。",
    inputSchema: {
      type: "object",
      properties: {
        episodes: { type: "integer", minimum: 1, maximum: 1000, default: 10 },
        shots_per_episode: { type: "integer", minimum: 1, maximum: 200, default: 8 },
        avg_shot_seconds: { type: "number", minimum: 1, maximum: 60, default: 5 },
        draft_ratio: { type: "number", minimum: 0, maximum: 10, default: 1.5, description: "480P 试镜倍率（如 1.5 表示每镜试 1.5 次）。" },
        retake_factor: { type: "number", minimum: 1, maximum: 5, default: 1.2 },
        image_model: { type: "string", default: DEFAULTS.imageModel },
        video_model: { type: "string", default: DEFAULTS.videoModel },
        resolution: { type: "string", enum: ["480P", "720P", "1080P"], default: "720P" },
        include_audio: { type: "boolean", default: true },
        include_enhance: { type: "boolean", default: false },
        include_subtitle_removal: { type: "boolean", default: false },
        region: { type: "string", enum: ["cn", "global"], default: "cn" },
      },
    },
  },
];

async function buildMediaFromPaths(client, args, { dryRun = false } = {}) {
  const media = Array.isArray(args.media) ? [...args.media] : [];
  const uploaded = [];
  const uploadQueue = [];

  if (args.first_frame_path) uploadQueue.push({ path: args.first_frame_path, type: "image", role: "first_frame" });
  if (args.last_frame_path) uploadQueue.push({ path: args.last_frame_path, type: "image", role: "last_frame" });
  if (Array.isArray(args.ref_image_paths)) {
    for (const p of args.ref_image_paths) uploadQueue.push({ path: p, type: "image", role: "reference_image" });
  }
  if (Array.isArray(args.ref_video_paths)) {
    for (const p of args.ref_video_paths) uploadQueue.push({ path: p, type: "video", role: "reference_video" });
  }
  if (Array.isArray(args.ref_audio_paths)) {
    for (const p of args.ref_audio_paths) uploadQueue.push({ path: p, type: "audio", role: "reference_audio" });
  }
  if (args.storage_key) {
    media.push({ type: "video", role: "reference_video", url: args.storage_key });
  }
  if (args.video_path) {
    uploadQueue.push({ path: args.video_path, type: "video", role: "reference_video" });
  }

  for (const item of uploadQueue) {
    if (dryRun) {
      media.push({ type: item.type, role: item.role, pendingLocalPath: item.path });
      continue;
    }
    const up = await client.uploadMedia(item.path);
    if (!up.ok) return { error: up };
    uploaded.push({ path: item.path, storageKey: up.storageKey, url: up.url });
    const mediaRef = up.storageKey || up.url;
    media.push({
      type: item.type,
      role: item.role,
      ...(mediaRef ? { url: mediaRef } : {}),
    });
  }

  return { media, uploaded };
}

async function maybeWait(client, submitResult, args, defaultExt) {
  if (!submitResult.ok || submitResult.dryRun || !args.wait || !submitResult.runId) {
    return submitResult;
  }
  const done = await client.waitForRun(submitResult.runId, {
    downloadTo: args.output_dir || args.output_path,
    pollIntervalMs: args.poll_interval_ms ?? DEFAULTS.pollIntervalMs,
    timeoutMs: args.timeout_ms ?? DEFAULTS.pollTimeoutMs,
    defaultExt,
  });
  return { ...done, idempotencyKey: submitResult.idempotencyKey };
}

export async function handleToolCall(name, args = {}, clientOptions = {}) {
  const opts = { ...clientOptions };
  if (args.region) opts.region = args.region;
  const client = new YWaveClient(opts);

  switch (name) {
    case "ywave_check_balance":
      return await client.getBalance();

    case "ywave_list_models":
      return await client.listModels({
        includeHealth: args.include_health !== false,
        category: args.category ?? "ALL",
        query: args.query ?? "",
        activeOnly: args.active_only !== false,
        excludeVolatile: Boolean(args.exclude_volatile),
        minSuccessRate: Number(args.min_success_rate ?? 0),
      });

    case "ywave_quote_task":
      return await client.quoteTask(args.kind, args.payload ?? {});

    case "ywave_upload_media":
      return await client.uploadMedia(args.file_path);

    case "ywave_generate_image": {
      const prep = await buildMediaFromPaths(client, args, { dryRun: Boolean(args.dry_run) });
      if (prep.error) return prep.error;
      const submitted = await client.generateImage({
        model: args.model,
        variant: args.variant,
        resolution: args.resolution,
        prompt: args.prompt,
        aspectRatio: args.aspect_ratio,
        media: prep.media,
        idempotencyKey: args.idempotency_key,
        dryRun: Boolean(args.dry_run),
      });
      const finalRes = await maybeWait(client, submitted, args, ".png");
      return prep.uploaded.length ? { ...finalRes, uploadedMedia: prep.uploaded } : finalRes;
    }

    case "ywave_generate_video": {
      const prep = await buildMediaFromPaths(client, args, { dryRun: Boolean(args.dry_run) });
      if (prep.error) return prep.error;
      const submitted = await client.generateVideo({
        model: args.model,
        variant: args.variant,
        resolution: args.resolution,
        prompt: args.prompt,
        aspectRatio: args.aspect_ratio,
        duration: args.duration,
        media: prep.media,
        idempotencyKey: args.idempotency_key,
        dryRun: Boolean(args.dry_run),
      });
      const finalRes = await maybeWait(client, submitted, args, ".mp4");
      return prep.uploaded.length ? { ...finalRes, uploadedMedia: prep.uploaded } : finalRes;
    }

    case "ywave_generate_audio": {
      const prep = await buildMediaFromPaths(client, args, { dryRun: Boolean(args.dry_run) });
      if (prep.error) return prep.error;
      const submitted = await client.generateAudio({
        model: args.model,
        variant: args.variant,
        text: args.text,
        prompt: args.prompt,
        voice: args.voice,
        media: prep.media,
        idempotencyKey: args.idempotency_key,
        dryRun: Boolean(args.dry_run),
      });
      const finalRes = await maybeWait(client, submitted, args, ".mp3");
      return prep.uploaded.length ? { ...finalRes, uploadedMedia: prep.uploaded } : finalRes;
    }

    case "ywave_enhance_video": {
      const prep = await buildMediaFromPaths(client, args, { dryRun: Boolean(args.dry_run) });
      if (prep.error) return prep.error;
      const submitted = await client.enhanceVideo({
        model: args.model,
        variant: args.variant,
        resolution: args.resolution,
        media: prep.media,
        idempotencyKey: args.idempotency_key,
        dryRun: Boolean(args.dry_run),
      });
      const finalRes = await maybeWait(client, submitted, args, ".mp4");
      return prep.uploaded.length ? { ...finalRes, uploadedMedia: prep.uploaded } : finalRes;
    }

    case "ywave_remove_subtitles": {
      const prep = await buildMediaFromPaths(client, args, { dryRun: Boolean(args.dry_run) });
      if (prep.error) return prep.error;
      const submitted = await client.removeSubtitles({
        model: args.model,
        media: prep.media,
        idempotencyKey: args.idempotency_key,
        dryRun: Boolean(args.dry_run),
      });
      const finalRes = await maybeWait(client, submitted, args, ".mp4");
      return prep.uploaded.length ? { ...finalRes, uploadedMedia: prep.uploaded } : finalRes;
    }

    case "ywave_get_run":
      if (args.wait) {
        return await client.waitForRun(args.run_id, {
          pollIntervalMs: args.poll_interval_ms ?? DEFAULTS.pollIntervalMs,
          timeoutMs: args.timeout_ms ?? DEFAULTS.pollTimeoutMs,
          downloadTo: args.output_path || args.output_dir,
        });
      }
      return await client.getRun(args.run_id);

    case "ywave_plan_drama_budget":
      return planDramaBudget({
        episodes: args.episodes,
        shotsPerEpisode: args.shots_per_episode,
        avgShotSeconds: args.avg_shot_seconds,
        draftRatio: args.draft_ratio,
        retakeFactor: args.retake_factor,
        imageModel: args.image_model,
        videoModel: args.video_model,
        resolution: args.resolution,
        includeAudio: args.include_audio,
        includeEnhance: args.include_enhance,
        includeSubtitleRemoval: args.include_subtitle_removal,
        region: args.region || client.config.region,
      });

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function startServer() {
  let detectedFraming = "newline";
  let inputBuffer = Buffer.alloc(0);

  function writeMessage(obj) {
    const json = JSON.stringify(obj);
    if (detectedFraming === "content-length") {
      const body = Buffer.from(json, "utf8");
      const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "utf8");
      process.stdout.write(Buffer.concat([header, body]));
    } else {
      process.stdout.write(`${json}\n`);
    }
  }

  function sendResult(id, result) {
    writeMessage({ jsonrpc: "2.0", id, result });
  }

  function sendError(id, code, message, data) {
    const err = { code, message };
    if (data !== undefined) err.data = data;
    writeMessage({ jsonrpc: "2.0", id: id ?? null, error: err });
  }

  async function dispatchMessage(rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      sendError(null, -32700, "Parse error");
      return;
    }

    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      if (msg && Object.prototype.hasOwnProperty.call(msg, "id")) {
        sendError(msg.id, -32600, "Invalid Request");
      }
      return;
    }

    const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
    const { id, method, params } = msg;
    if (!hasId) return;

    try {
      switch (method) {
        case "initialize": {
          const clientVersion = params?.protocolVersion;
          const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(clientVersion)
            ? clientVersion
            : DEFAULT_PROTOCOL_VERSION;
          sendResult(id, {
            protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: KIT_NAME, version: KIT_VERSION },
            instructions:
              "一帧漫剧工坊（YWave Studio Kit）MCP 服务：默认直连国内极速线 https://yw.ljvideo.cn/api/open/v1（YWAVE_REGION=global 切海外全球线 Global Studio https://studio.imzyw.com/api/open/v1，也支持自定义 YWAVE_API_BASE）。建议工作流：ywave_plan_drama_budget → ywave_list_models → ywave_generate_image（锁脸分镜）→ ywave_generate_video（480P 试镜 → 720P/1080P 精修）→ ywave_generate_audio / ywave_enhance_video / ywave_remove_subtitles。",
          });
          return;
        }
        case "ping": {
          sendResult(id, {});
          return;
        }
        case "tools/list": {
          sendResult(id, { tools: TOOLS });
          return;
        }
        case "tools/call": {
          const toolName = params?.name;
          const toolArgs = params?.arguments ?? {};
          if (typeof toolName !== "string" || !toolName) {
            sendError(id, -32602, "Missing required parameter: name");
            return;
          }
          try {
            const data = await handleToolCall(toolName, toolArgs);
            sendResult(id, {
              content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
              isError: false,
            });
          } catch (toolErr) {
            sendResult(id, {
              content: [{ type: "text", text: JSON.stringify({ ok: false, error: toolErr?.message || String(toolErr) }, null, 2) }],
              isError: true,
            });
          }
          return;
        }
        default: {
          sendError(id, -32601, `Method not found: ${method}`);
          return;
        }
      }
    } catch (err) {
      sendError(id, -32603, "Internal error", err?.message || String(err));
    }
  }

  let processingChain = Promise.resolve();
  function enqueueDispatch(rawText) {
    processingChain = processingChain.then(() => dispatchMessage(rawText));
  }

  function drainBuffer() {
    while (inputBuffer.length > 0) {
      while (inputBuffer.length > 0 && (inputBuffer[0] === 0x0d || inputBuffer[0] === 0x0a)) {
        inputBuffer = inputBuffer.subarray(1);
      }
      if (inputBuffer.length === 0) break;

      const preview = inputBuffer.subarray(0, Math.min(32, inputBuffer.length)).toString("ascii");
      if (/^Content-Length:/i.test(preview)) {
        const headerEndCRLF = inputBuffer.indexOf("\r\n\r\n");
        const headerEndLF = inputBuffer.indexOf("\n\n");
        let headerEnd = -1;
        let sepLen = 0;
        if (headerEndCRLF !== -1 && (headerEndLF === -1 || headerEndCRLF < headerEndLF)) {
          headerEnd = headerEndCRLF;
          sepLen = 4;
        } else if (headerEndLF !== -1) {
          headerEnd = headerEndLF;
          sepLen = 2;
        }
        if (headerEnd === -1) break;

        const headerStr = inputBuffer.subarray(0, headerEnd).toString("ascii");
        const match = /Content-Length:\s*(\d+)/i.exec(headerStr);
        if (!match) {
          sendError(null, -32700, "Invalid Content-Length header");
          inputBuffer = inputBuffer.subarray(headerEnd + sepLen);
          continue;
        }
        const length = Number(match[1]);
        const frameEnd = headerEnd + sepLen + length;
        if (inputBuffer.length < frameEnd) break;

        detectedFraming = "content-length";
        const bodyStr = inputBuffer.subarray(headerEnd + sepLen, frameEnd).toString("utf8");
        inputBuffer = inputBuffer.subarray(frameEnd);
        enqueueDispatch(bodyStr);
        continue;
      }

      const nl = inputBuffer.indexOf(0x0a);
      if (nl === -1) break;
      detectedFraming = "newline";
      const line = inputBuffer.subarray(0, nl).toString("utf8").trim();
      inputBuffer = inputBuffer.subarray(nl + 1);
      if (line) enqueueDispatch(line);
    }
  }

  process.stdin.on("data", (chunk) => {
    inputBuffer = Buffer.concat([inputBuffer, chunk]);
    drainBuffer();
  });

  process.stdin.on("end", () => {
    const trailing = inputBuffer.toString("utf8").trim();
    if (trailing && !/^Content-Length:/i.test(trailing)) {
      inputBuffer = Buffer.alloc(0);
      enqueueDispatch(trailing);
    }
  });

  process.stdout.on("error", (err) => {
    if (err && err.code === "EPIPE") process.exit(0);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startServer();
}
