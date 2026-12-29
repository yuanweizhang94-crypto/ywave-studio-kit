/**
 * 一帧漫剧工坊（YWave Studio Kit）批量分镜流水线
 * 流程：读取 JSON 分镜表 -> 上传全局参考图 -> 并发生成分镜图 -> 自动回填 storageKey 并发出视频
 * 每一步实时写回 {outDir}/manifest.json，支持中断后断点续跑。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULTS } from "./config.mjs";
import { YWaveClient, makeIdempotencyKey, planDramaBudget } from "./client.mjs";

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function runPool(items, concurrency, worker) {
  const limit = Math.max(1, Math.floor(Number(concurrency) || 2));
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

async function loadOrInitManifest(manifestPath, storyboard) {
  try {
    const raw = await fs.readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      parsed.globalRefs = parsed.globalRefs || {};
      parsed.shots = parsed.shots || {};
      return parsed;
    }
  } catch {
    // create fresh manifest
  }
  return {
    schemaVersion: 1,
    title: storyboard.title || "未命名漫剧工程",
    region: storyboard.region || DEFAULTS.region,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    globalRefs: {},
    shots: {},
  };
}

async function saveManifest(manifestPath, manifest) {
  manifest.updatedAt = new Date().toISOString();
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  const tmpPath = `${manifestPath}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(manifest, null, 2), "utf8");
  await fs.rename(tmpPath, manifestPath);
}

function buildCombinedPrompt(shot, globalStyle) {
  const parts = [];
  if (globalStyle && String(globalStyle).trim()) parts.push(String(globalStyle).trim());
  if (shot.prompt && String(shot.prompt).trim()) parts.push(String(shot.prompt).trim());
  return parts.join("，");
}

function collectGlobalRefSpecs(storyboard) {
  const specs = [];
  if (Array.isArray(storyboard.globalRefs)) {
    for (const ref of storyboard.globalRefs) {
      if (typeof ref === "string") {
        specs.push({ id: path.basename(ref, path.extname(ref)), path: ref, role: "reference_image", type: "image" });
      } else if (ref && ref.path) {
        specs.push({
          id: ref.id || path.basename(ref.path, path.extname(ref.path)),
          path: ref.path,
          name: ref.name || ref.id,
          role: ref.role || "reference_image",
          type: ref.type || "image",
        });
      }
    }
  }
  if (Array.isArray(storyboard.characters)) {
    for (const ch of storyboard.characters) {
      if (ch && ch.refImage) {
        specs.push({
          id: ch.id || ch.name,
          name: ch.name || ch.id,
          path: ch.refImage,
          role: "reference_image",
          type: "image",
        });
      }
    }
  }
  return specs;
}

export async function runBatchStoryboard({
  storyboardPath,
  outDir = "./renders",
  stage = "all",
  concurrency = 2,
  dryRun = false,
  pollIntervalMs = DEFAULTS.pollIntervalMs,
  timeoutMs = DEFAULTS.pollTimeoutMs,
  client,
  onEvent,
} = {}) {
  const emit = typeof onEvent === "function" ? onEvent : () => {};
  const absStoryboardPath = path.resolve(String(storyboardPath));
  const storyboardDir = path.dirname(absStoryboardPath);
  const absOutDir = path.resolve(String(outDir));
  const normalizedStage = String(stage || "all").trim().toLowerCase();

  if (!["all", "images", "videos"].includes(normalizedStage)) {
    return {
      ok: false,
      error: "INVALID_STAGE",
      message: `不支持的 stage "${stage}"，可选：all, images, videos`,
    };
  }

  let storyboard;
  try {
    const raw = await fs.readFile(absStoryboardPath, "utf8");
    storyboard = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: "STORYBOARD_READ_ERROR",
      message: `无法解析分镜文件 ${absStoryboardPath}：${err?.message || err}`,
    };
  }

  const shots = Array.isArray(storyboard.shots) ? storyboard.shots : [];
  if (shots.length === 0) {
    return { ok: false, error: "EMPTY_STORYBOARD", message: "分镜表中没有任何 shots。" };
  }

  const defaults = storyboard.defaults || {};
  const activeClient = client || new YWaveClient({ region: storyboard.region || undefined });
  const refSpecs = collectGlobalRefSpecs(storyboard);
  const manifestPath = path.join(absOutDir, "manifest.json");
  const imagesDir = path.join(absOutDir, "images");
  const videosDir = path.join(absOutDir, "videos");

  const avgShotSeconds =
    shots.reduce((sum, s) => sum + Number(s.duration ?? defaults.videoDuration ?? DEFAULTS.videoDuration), 0) /
    shots.length;

  // dry-run: 全程不上传、不提交、不扣费
  if (dryRun) {
    const previewShots = shots.map((shot, i) => {
      const shotId = shot.id || `shot_${String(i + 1).padStart(2, "0")}`;
      const imagePrompt = buildCombinedPrompt(
        { prompt: shot.imagePrompt || shot.prompt },
        storyboard.globalStyle
      );
      const videoPrompt = shot.videoPrompt || shot.motionPrompt || shot.prompt || imagePrompt;
      return {
        id: shotId,
        title: shot.title || shotId,
        characters: shot.characters || [],
        image: {
          model: shot.imageModel || defaults.imageModel || DEFAULTS.imageModel,
          resolution: shot.imageResolution || defaults.imageResolution || "1K",
          aspect_ratio: shot.aspectRatio || defaults.aspectRatio || "9:16",
          prompt: imagePrompt,
          outPath: path.join(imagesDir, `${shotId}.png`),
        },
        video: {
          model: shot.videoModel || defaults.videoModel || DEFAULTS.videoModel,
          resolution: shot.videoResolution || defaults.videoResolution || "480P",
          aspect_ratio: shot.aspectRatio || defaults.aspectRatio || "9:16",
          duration: Number(shot.duration ?? defaults.videoDuration ?? DEFAULTS.videoDuration),
          prompt: videoPrompt,
          outPath: path.join(videosDir, `${shotId}.mp4`),
        },
      };
    });

    const budgetEstimate = planDramaBudget({
      episodes: 1,
      shotsPerEpisode: shots.length,
      avgShotSeconds: Math.max(1, Math.round(avgShotSeconds)),
      draftRatio: 1,
      retakeFactor: 1,
      imageModel: defaults.imageModel || DEFAULTS.imageModel,
      videoModel: defaults.videoModel || DEFAULTS.videoModel,
      resolution: defaults.videoResolution || "720P",
      region: activeClient.config.region,
      includeAudio: false,
    });

    return {
      ok: true,
      dryRun: true,
      title: storyboard.title || "未命名漫剧工程",
      stage: normalizedStage,
      concurrency,
      region: activeClient.config.region,
      apiBase: activeClient.config.apiBase,
      storyboardPath: absStoryboardPath,
      outDir: absOutDir,
      manifestPath,
      globalRefs: refSpecs.map((r) => ({
        ...r,
        resolvedPath: path.resolve(storyboardDir, r.path),
      })),
      shotCount: previewShots.length,
      shots: previewShots,
      budgetEstimate,
      message: "dry-run 预览完成（未上传素材、未提交任务、未扣费）。去掉 --dry-run 并配置 YWAVE_API_KEY 即可真实出片。",
    };
  }

  // 非 dry-run 前先确认 Key 存在，避免写半截脏 manifest
  if (!activeClient.config.apiKey) {
    return activeClient.getBalance(); // 返回统一的优雅 MISSING_API_KEY 指引
  }

  await fs.mkdir(imagesDir, { recursive: true });
  await fs.mkdir(videosDir, { recursive: true });
  const manifest = await loadOrInitManifest(manifestPath, storyboard);
  let writeLock = Promise.resolve();
  const persist = async () => {
    writeLock = writeLock.then(() => saveManifest(manifestPath, manifest));
    return writeLock;
  };
  await persist();

  // 1. 上传全局参考图（断点续传：已有 storageKey 自动跳过）
  if (normalizedStage === "all" || normalizedStage === "images") {
    for (const ref of refSpecs) {
      if (manifest.globalRefs[ref.id]?.storageKey) {
        emit({ type: "ref_skipped", id: ref.id, storageKey: manifest.globalRefs[ref.id].storageKey });
        continue;
      }
      const absRefPath = path.resolve(storyboardDir, ref.path);
      if (!(await fileExists(absRefPath))) {
        emit({ type: "ref_missing", id: ref.id, path: absRefPath });
        manifest.globalRefs[ref.id] = {
          id: ref.id,
          name: ref.name || ref.id,
          localPath: absRefPath,
          status: "MISSING_FILE",
        };
        await persist();
        continue;
      }
      emit({ type: "ref_uploading", id: ref.id, path: absRefPath });
      const up = await activeClient.uploadMedia(absRefPath);
      if (!up.ok) {
        manifest.globalRefs[ref.id] = { id: ref.id, localPath: absRefPath, status: "FAILED", error: up.message };
        await persist();
        return up;
      }
      manifest.globalRefs[ref.id] = {
        id: ref.id,
        name: ref.name || ref.id,
        localPath: absRefPath,
        storageKey: up.storageKey,
        url: up.url,
        role: ref.role,
        type: ref.type,
        status: "UPLOADED",
      };
      await persist();
      emit({ type: "ref_uploaded", id: ref.id, storageKey: up.storageKey });
    }
  }

  const errors = [];

  // 2. 并发生成分镜图
  if (normalizedStage === "all" || normalizedStage === "images") {
    await runPool(shots, concurrency, async (shot, idx) => {
      const shotId = shot.id || `shot_${String(idx + 1).padStart(2, "0")}`;
      manifest.shots[shotId] = manifest.shots[shotId] || { id: shotId, title: shot.title || shotId };
      const existing = manifest.shots[shotId].image;
      if (existing?.status === "SUCCESS" && (existing.storageKey || (await fileExists(existing.localPath)))) {
        emit({ type: "image_skipped", shotId, localPath: existing.localPath, storageKey: existing.storageKey });
        return;
      }

      const refMedia = [];
      const wantedRefIds = Array.isArray(shot.refs)
        ? shot.refs
        : Array.isArray(shot.characters)
          ? shot.characters
          : Object.keys(manifest.globalRefs);
      for (const refId of wantedRefIds) {
        const entry = manifest.globalRefs[refId];
        if (entry?.storageKey) {
          refMedia.push({ type: entry.type || "image", role: entry.role || "reference_image", url: entry.storageKey });
        }
      }

      const imgPrompt = buildCombinedPrompt(
        { prompt: shot.imagePrompt || shot.prompt },
        storyboard.globalStyle
      );
      const outPath = path.join(imagesDir, `${shotId}.png`);
      const idemKey = existing?.idempotencyKey || makeIdempotencyKey(`bimg_${shotId}`);

      emit({ type: "image_started", shotId });
      const submit = await activeClient.generateImage({
        model: shot.imageModel || defaults.imageModel || DEFAULTS.imageModel,
        resolution: shot.imageResolution || defaults.imageResolution || "1K",
        aspectRatio: shot.aspectRatio || defaults.aspectRatio || "9:16",
        prompt: imgPrompt,
        media: refMedia,
        idempotencyKey: idemKey,
      });

      if (!submit.ok) {
        manifest.shots[shotId].image = { status: "FAILED", idempotencyKey: idemKey, error: submit.message };
        await persist();
        errors.push({ stage: "images", shotId, error: submit.message });
        return;
      }

      manifest.shots[shotId].image = {
        status: submit.status || "QUEUED",
        runId: submit.runId,
        idempotencyKey: submit.idempotencyKey,
      };
      await persist();

      const done = await activeClient.waitForRun(submit.runId, {
        pollIntervalMs,
        timeoutMs,
        downloadTo: outPath,
        defaultExt: ".png",
      });

      if (!done.ok) {
        manifest.shots[shotId].image = {
          status: done.status || "FAILED",
          runId: submit.runId,
          idempotencyKey: submit.idempotencyKey,
          error: done.message,
        };
        await persist();
        errors.push({ stage: "images", shotId, error: done.message });
        return;
      }

      manifest.shots[shotId].image = {
        status: "SUCCESS",
        runId: done.runId,
        idempotencyKey: submit.idempotencyKey,
        storageKey: done.storageKey,
        url: done.url,
        localPath: done.localPath || outPath,
      };
      await persist();
      emit({ type: "image_done", shotId, localPath: done.localPath || outPath, storageKey: done.storageKey });
    });
  }

  // 3. 并发生成视频（自动复用本镜分镜图 storageKey）
  if (normalizedStage === "all" || normalizedStage === "videos") {
    await runPool(shots, concurrency, async (shot, idx) => {
      const shotId = shot.id || `shot_${String(idx + 1).padStart(2, "0")}`;
      manifest.shots[shotId] = manifest.shots[shotId] || { id: shotId, title: shot.title || shotId };
      const existingVid = manifest.shots[shotId].video;
      if (existingVid?.status === "SUCCESS" && (await fileExists(existingVid.localPath))) {
        emit({ type: "video_skipped", shotId, localPath: existingVid.localPath });
        return;
      }

      const media = [];
      let imageStorageKey = shot.imageStorageKey || manifest.shots[shotId].image?.storageKey || null;
      if (!imageStorageKey && shot.firstFramePath) {
        const up = await activeClient.uploadMedia(path.resolve(storyboardDir, shot.firstFramePath));
        if (up.ok) imageStorageKey = up.storageKey;
      } else if (!imageStorageKey && manifest.shots[shotId].image?.localPath && (await fileExists(manifest.shots[shotId].image.localPath))) {
        const up = await activeClient.uploadMedia(manifest.shots[shotId].image.localPath);
        if (up.ok) {
          imageStorageKey = up.storageKey;
          manifest.shots[shotId].image.storageKey = up.storageKey;
          await persist();
        }
      }

      if (imageStorageKey) {
        media.push({
          type: "image",
          role: shot.imageRole || "reference_image",
          url: imageStorageKey,
        });
      }

      const vidPrompt = shot.videoPrompt || shot.motionPrompt || shot.prompt;
      const outPath = path.join(videosDir, `${shotId}.mp4`);
      const idemKey = existingVid?.idempotencyKey || makeIdempotencyKey(`bvid_${shotId}`);

      emit({ type: "video_started", shotId, hasImageRef: Boolean(imageStorageKey) });
      const submit = await activeClient.generateVideo({
        model: shot.videoModel || defaults.videoModel || DEFAULTS.videoModel,
        resolution: shot.videoResolution || defaults.videoResolution || "480P",
        aspectRatio: shot.aspectRatio || defaults.aspectRatio || "9:16",
        duration: Number(shot.duration ?? defaults.videoDuration ?? DEFAULTS.videoDuration),
        prompt: vidPrompt,
        media,
        idempotencyKey: idemKey,
      });

      if (!submit.ok) {
        manifest.shots[shotId].video = { status: "FAILED", idempotencyKey: idemKey, error: submit.message };
        await persist();
        errors.push({ stage: "videos", shotId, error: submit.message });
        return;
      }

      manifest.shots[shotId].video = {
        status: submit.status || "QUEUED",
        runId: submit.runId,
        idempotencyKey: submit.idempotencyKey,
        imageStorageKey,
      };
      await persist();

      const done = await activeClient.waitForRun(submit.runId, {
        pollIntervalMs,
        timeoutMs,
        downloadTo: outPath,
        defaultExt: ".mp4",
      });

      if (!done.ok) {
        manifest.shots[shotId].video = {
          status: done.status || "FAILED",
          runId: submit.runId,
          idempotencyKey: submit.idempotencyKey,
          imageStorageKey,
          error: done.message,
        };
        await persist();
        errors.push({ stage: "videos", shotId, error: done.message });
        return;
      }

      manifest.shots[shotId].video = {
        status: "SUCCESS",
        runId: done.runId,
        idempotencyKey: submit.idempotencyKey,
        imageStorageKey,
        storageKey: done.storageKey,
        url: done.url,
        localPath: done.localPath || outPath,
      };
      await persist();
      emit({ type: "video_done", shotId, localPath: done.localPath || outPath });
    });
  }

  return {
    ok: errors.length === 0,
    stage: normalizedStage,
    outDir: absOutDir,
    manifestPath,
    shotCount: shots.length,
    succeededImages: Object.values(manifest.shots).filter((s) => s.image?.status === "SUCCESS").length,
    succeededVideos: Object.values(manifest.shots).filter((s) => s.video?.status === "SUCCESS").length,
    errors,
    manifest,
  };
}
