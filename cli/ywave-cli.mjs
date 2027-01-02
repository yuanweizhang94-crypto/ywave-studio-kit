#!/usr/bin/env node
/**
 * 一帧漫剧工坊（YWave Studio Kit）命令行批量制片工具
 * 零外部 npm 依赖，纯 Node.js >= 18 ESM
 */
import { YWaveClient, planDramaBudget } from "../src/client.mjs";
import { runBatchStoryboard } from "../src/batch.mjs";
import { DEFAULTS, KIT_VERSION } from "../src/config.mjs";

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq !== -1) {
        const k = body.slice(0, eq);
        const v = body.slice(eq + 1);
        appendFlag(flags, k, v);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          appendFlag(flags, body, next);
          i += 1;
        } else {
          appendFlag(flags, body, true);
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0] || "help", positionals: positionals.slice(1), flags };
}

function appendFlag(flags, key, value) {
  if (key === "ref") {
    if (!Array.isArray(flags.ref)) flags.ref = [];
    flags.ref.push(value);
  } else {
    flags[key] = value;
  }
}

function toArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function printJson(obj) {
  process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
}

function printHelp() {
  const help = `一帧漫剧工坊（YWave Studio Kit）CLI v${KIT_VERSION}

用法:
  ywave-cli <command> [options]

环境变量:
  YWAVE_API_KEY       账户 API Key（国内文档: https://yw.ljvideo.cn/api-docs ｜ 海外: https://studio.imzyw.com/）
  YWAVE_REGION        cn（默认，国内极速线）| global（海外全球线 / Global Studio）
  YWAVE_API_BASE      自定义任意兼容 Open v1 端点

命令:
  balance
      查询实时账户余额

  models [--category IMAGE|VIDEO_R2V|AUDIO|VIDEO_ENHANCE] [--query 关键词] [--stable-only] [--min-rate 95]
      读取可用模型目录与近 12 小时健康度（免 Key 也可查询公开目录）

  image --prompt "..." [--ref ./char.png] [--model ...] [--ratio 9:16] [--resolution 1K|2K|4K] [--wait] [--out ./out.png] [--dry-run]
      生成角色定妆图或分镜图（--ref 可重复传入多张参考图自动上传）

  video --prompt "..." [--ref ./shot.png] [--first-frame ./f1.png] [--last-frame ./f2.png] [--duration 5] [--resolution 480P|720P|1080P] [--ratio 9:16] [--wait] [--out ./out.mp4] [--dry-run]
      生成 AI 视频镜头（默认 Seedance 2.6 Flash 按秒）

  audio --text "..." [--voice 沉稳解说Pro] [--prompt 情绪描述] [--wait] [--out ./out.mp3] [--dry-run]
      使用 Seed Audio 1.5 生成角色配音/旁白

  enhance --video ./in.mp4 [--resolution 1080p|2k|4k] [--wait] [--out ./hd.mp4] [--dry-run]
      视频超分增强（视频优化-增强版）

  remove-subtitles --video ./in.mp4 [--wait] [--out ./clean.mp4] [--dry-run]
      一键去除视频硬字幕

  batch <storyboard.json> [--out ./renders] [--stage all|images|videos] [--concurrency 2] [--dry-run]
      批量漫剧分镜流水线（自动上传参考图 → 生分镜图 → 回填 storageKey 出片 → manifest.json 断点续跑）

  budget [--episodes 10] [--shots 8] [--duration 5] [--resolution 720P] [--region cn|global]
      两段式算力预算规划（480P 试镜 → 720P/1080P 精修）
`;
  process.stdout.write(help);
}

async function uploadMediaFlags(client, flags, dryRun) {
  const media = [];
  const uploads = [];
  for (const p of toArray(flags.ref)) uploads.push({ path: p, type: "image", role: "reference_image" });
  if (flags["first-frame"]) uploads.push({ path: flags["first-frame"], type: "image", role: "first_frame" });
  if (flags["last-frame"]) uploads.push({ path: flags["last-frame"], type: "image", role: "last_frame" });
  if (flags.video) uploads.push({ path: flags.video, type: "video", role: "reference_video" });

  for (const item of uploads) {
    if (dryRun) {
      media.push({ type: item.type, role: item.role, pendingLocalPath: item.path });
      continue;
    }
    const up = await client.uploadMedia(item.path);
    if (!up.ok) return { error: up };
    const mediaRef = up.storageKey || up.url;
    media.push({
      type: item.type,
      role: item.role,
      ...(mediaRef ? { url: mediaRef } : {}),
    });
  }
  return { media };
}

async function maybeWait(client, res, flags, defaultExt) {
  if (!res.ok || res.dryRun || !flags.wait || !res.runId) return res;
  return await client.waitForRun(res.runId, {
    downloadTo: flags.out || flags["output-dir"],
    pollIntervalMs: flags["poll-interval-ms"] ? Number(flags["poll-interval-ms"]) : DEFAULTS.pollIntervalMs,
    timeoutMs: flags["timeout-ms"] ? Number(flags["timeout-ms"]) : DEFAULTS.pollTimeoutMs,
    defaultExt,
  });
}

async function main() {
  const { command, positionals, flags } = parseArgs(process.argv.slice(2));
  if (command === "help" || command === "-h" || command === "--help" || flags.help) {
    printHelp();
    return;
  }

  const dryRun = Boolean(flags["dry-run"]);
  const client = new YWaveClient({
    region: typeof flags.region === "string" ? flags.region : undefined,
    apiBase: typeof flags["api-base"] === "string" ? flags["api-base"] : undefined,
  });

  let result;
  switch (command) {
    case "balance": {
      result = await client.getBalance();
      break;
    }
    case "models": {
      result = await client.listModels({
        category: typeof flags.category === "string" ? flags.category : "ALL",
        query: typeof flags.query === "string" ? flags.query : "",
        activeOnly: flags["include-inactive"] ? false : true,
        excludeVolatile: Boolean(flags["stable-only"]),
        minSuccessRate: flags["min-rate"] ? Number(flags["min-rate"]) : 0,
      });
      break;
    }
    case "image": {
      const prep = await uploadMediaFlags(client, flags, dryRun);
      if (prep.error) {
        result = prep.error;
        break;
      }
      const submitted = await client.generateImage({
        prompt: flags.prompt,
        model: flags.model,
        variant: flags.variant,
        resolution: flags.resolution,
        aspectRatio: flags.ratio,
        media: prep.media,
        idempotencyKey: flags["idempotency-key"],
        dryRun,
      });
      result = await maybeWait(client, submitted, flags, ".png");
      break;
    }
    case "video": {
      const prep = await uploadMediaFlags(client, flags, dryRun);
      if (prep.error) {
        result = prep.error;
        break;
      }
      const submitted = await client.generateVideo({
        prompt: flags.prompt,
        model: flags.model,
        variant: flags.variant,
        resolution: flags.resolution,
        aspectRatio: flags.ratio,
        duration: flags.duration ? Number(flags.duration) : DEFAULTS.videoDuration,
        media: prep.media,
        idempotencyKey: flags["idempotency-key"],
        dryRun,
      });
      result = await maybeWait(client, submitted, flags, ".mp4");
      break;
    }
    case "audio": {
      const submitted = await client.generateAudio({
        text: flags.text,
        prompt: flags.prompt,
        voice: flags.voice,
        model: flags.model,
        variant: flags.variant,
        idempotencyKey: flags["idempotency-key"],
        dryRun,
      });
      result = await maybeWait(client, submitted, flags, ".mp3");
      break;
    }
    case "enhance": {
      const prep = await uploadMediaFlags(client, flags, dryRun);
      if (prep.error) {
        result = prep.error;
        break;
      }
      if (flags["storage-key"]) {
        prep.media.push({ type: "video", role: "reference_video", url: flags["storage-key"] });
      }
      const submitted = await client.enhanceVideo({
        model: flags.model,
        variant: flags.variant,
        resolution: flags.resolution,
        media: prep.media,
        idempotencyKey: flags["idempotency-key"],
        dryRun,
      });
      result = await maybeWait(client, submitted, flags, ".mp4");
      break;
    }
    case "remove-subtitles": {
      const prep = await uploadMediaFlags(client, flags, dryRun);
      if (prep.error) {
        result = prep.error;
        break;
      }
      if (flags["storage-key"]) {
        prep.media.push({ type: "video", role: "reference_video", url: flags["storage-key"] });
      }
      const submitted = await client.removeSubtitles({
        model: flags.model,
        media: prep.media,
        idempotencyKey: flags["idempotency-key"],
        dryRun,
      });
      result = await maybeWait(client, submitted, flags, ".mp4");
      break;
    }
    case "batch": {
      const storyboardPath = positionals[0] || flags.storyboard;
      if (!storyboardPath) {
        result = { ok: false, error: "MISSING_STORYBOARD", message: "请指定分镜表 JSON 路径，例如：ywave-cli batch ./examples/storyboard.sample.json --dry-run" };
        break;
      }
      result = await runBatchStoryboard({
        storyboardPath,
        outDir: flags.out || "./renders",
        stage: flags.stage || "all",
        concurrency: flags.concurrency ? Number(flags.concurrency) : 2,
        dryRun,
        pollIntervalMs: flags["poll-interval-ms"] ? Number(flags["poll-interval-ms"]) : DEFAULTS.pollIntervalMs,
        timeoutMs: flags["timeout-ms"] ? Number(flags["timeout-ms"]) : DEFAULTS.pollTimeoutMs,
        client,
      });
      break;
    }
    case "budget": {
      result = planDramaBudget({
        episodes: flags.episodes ? Number(flags.episodes) : 10,
        shotsPerEpisode: flags.shots ? Number(flags.shots) : 8,
        avgShotSeconds: flags.duration ? Number(flags.duration) : 5,
        draftRatio: flags["draft-ratio"] ? Number(flags["draft-ratio"]) : 1.5,
        retakeFactor: flags.retake ? Number(flags.retake) : 1.2,
        resolution: typeof flags.resolution === "string" ? flags.resolution : "720P",
        region: client.config.region,
        includeAudio: flags["no-audio"] ? false : true,
        includeEnhance: Boolean(flags.enhance),
        includeSubtitleRemoval: Boolean(flags["subtitle-removal"]),
      });
      break;
    }
    default: {
      result = { ok: false, error: "UNKNOWN_COMMAND", message: `未知命令 "${command}"，运行 ywave-cli help 查看用法。` };
      break;
    }
  }

  printJson(result);
  if (result && result.ok === false) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  printJson({ ok: false, error: "CLI_ERROR", message: err?.message || String(err) });
  process.exitCode = 1;
});
