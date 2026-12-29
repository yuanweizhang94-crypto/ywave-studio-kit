import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { YWaveClient, makeIdempotencyKey, planDramaBudget } from "../src/client.mjs";
import { runBatchStoryboard } from "../src/batch.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_BIN = path.resolve(__dirname, "../bin/ywave-studio-mcp.mjs");
const CLI_BIN = path.resolve(__dirname, "../cli/ywave-cli.mjs");
const SAMPLE_STORYBOARD = path.resolve(__dirname, "../examples/storyboard.sample.json");

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

class McpStdioClient {
  constructor(env = {}, mode = "newline") {
    this.mode = mode;
    this.child = spawn(process.execPath, [MCP_BIN], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    this.stderr = "";
    this.buffer = Buffer.alloc(0);
    this.pending = new Map();
    this.nextId = 1;

    this.child.stderr.on("data", (c) => { this.stderr += c.toString("utf8"); });
    this.child.stdout.on("data", (c) => {
      this.buffer = Buffer.concat([this.buffer, c]);
      this.#drain();
    });
  }

  #drain() {
    while (this.buffer.length > 0) {
      if (this.mode === "content-length") {
        while (this.buffer.length > 0 && (this.buffer[0] === 0x0d || this.buffer[0] === 0x0a)) {
          this.buffer = this.buffer.subarray(1);
        }
        if (this.buffer.length === 0) break;
        const headerEnd = this.buffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) break;
        const header = this.buffer.subarray(0, headerEnd).toString("ascii");
        const m = /Content-Length:\s*(\d+)/i.exec(header);
        assert.ok(m, `Invalid Content-Length header: ${header}`);
        const len = Number(m[1]);
        if (this.buffer.length < headerEnd + 4 + len) break;
        const body = this.buffer.subarray(headerEnd + 4, headerEnd + 4 + len).toString("utf8");
        this.buffer = this.buffer.subarray(headerEnd + 4 + len);
        this.#onMessage(JSON.parse(body));
      } else {
        const nl = this.buffer.indexOf(0x0a);
        if (nl === -1) break;
        const line = this.buffer.subarray(0, nl).toString("utf8").trim();
        this.buffer = this.buffer.subarray(nl + 1);
        if (line) this.#onMessage(JSON.parse(line));
      }
    }
  }

  #onMessage(msg) {
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const { resolve, timer } = this.pending.get(msg.id);
      clearTimeout(timer);
      this.pending.delete(msg.id);
      resolve(msg);
    }
  }

  #write(obj) {
    const json = JSON.stringify(obj);
    if (this.mode === "content-length") {
      const body = Buffer.from(json, "utf8");
      const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "utf8");
      this.child.stdin.write(Buffer.concat([header, body]));
    } else {
      this.child.stdin.write(`${json}\n`);
    }
  }

  request(method, params = {}, timeoutMs = 15_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for ${method}. stderr=${this.stderr}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      this.#write({ jsonrpc: "2.0", id, method, params });
    });
  }

  async close() {
    this.child.stdin.end();
    await new Promise((resolve) => {
      this.child.once("exit", resolve);
      setTimeout(() => { this.child.kill("SIGTERM"); resolve(); }, 2000).unref();
    });
    assert.equal(this.stderr, "", `Unexpected stderr: ${this.stderr}`);
  }
}

function parseTool(resp) {
  assert.ok(resp.result, JSON.stringify(resp));
  assert.equal(resp.result.isError, false, JSON.stringify(resp.result));
  return JSON.parse(resp.result.content[0].text);
}

describe("ywave-studio-kit full mock suite", () => {
  let server;
  let baseUrl;
  let catalogUrl;
  let healthUrl;
  let tmpDir;
  let refImgPath;
  let sampleVideoPath;
  const runPolls = new Map();
  const recordedRequests = [];

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "ywkit-test-"));
    refImgPath = path.join(tmpDir, "char_ref.png");
    sampleVideoPath = path.join(tmpDir, "clip.mp4");
    await fs.writeFile(refImgPath, Buffer.from("89504e470d0a1a0a", "hex"));
    await fs.writeFile(sampleVideoPath, Buffer.from("fake-mp4-bytes"));

    server = http.createServer(async (req, res) => {
      const urlObj = new URL(req.url, "http://127.0.0.1");
      const rawBuf = await readBody(req);
      const rawText = rawBuf.toString("utf8");
      recordedRequests.push({
        method: req.method,
        path: urlObj.pathname,
        apiKey: req.headers["x-api-key"] || null,
        idemKey: req.headers["idempotency-key"] || null,
        contentType: req.headers["content-type"] || null,
        body: rawText.slice(0, 4000),
      });

      const send = (status, obj) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(obj));
      };

      // Download mock files
      if (urlObj.pathname.startsWith("/files/")) {
        const isVid = urlObj.pathname.endsWith(".mp4");
        const isAud = urlObj.pathname.endsWith(".mp3");
        res.writeHead(200, { "Content-Type": isVid ? "video/mp4" : isAud ? "audio/mpeg" : "image/png" });
        res.end(Buffer.from(`mock-binary:${urlObj.pathname}`));
        return;
      }

      // Public catalog + health
      if (urlObj.pathname === "/api/model-catalog") {
        send(200, {
          code: 200,
          data: [
            { id: "102055135080873991", code: "model-102055135080873991", displayName: "LJ image2.6 fast", category: "IMAGE", status: "ACTIVE", variants: [{ code: "DEFAULT", billingUnit: "IMAGE", creditsPerUnit: 0.04 }] },
            { id: "392400771926196214", code: "model-392400771926196214", displayName: "Seedance 2.6 Flash 按秒", category: "VIDEO_R2V", status: "ACTIVE", supportsFirstLastFrames: true, supportsReferenceImages: true, variants: [{ code: "480P", billingUnit: "SECOND", creditsPerUnit: 0.1 }] },
            { id: "395663641099104262", code: "model-395663641099104262", displayName: "特惠版happywan（随时爆炸）", category: "VIDEO_R2V", status: "ACTIVE", variants: [{ code: "480P", billingUnit: "CALL", creditsPerUnit: 1.15 }] },
            { id: "1793543789907796", code: "model-1793543789907796", displayName: "Minimax-H3 特惠版", category: "VIDEO_R2V", status: "ACTIVE", variants: [] },
            { id: "9999999999990001", code: "model-9999999999990001", displayName: "Meta Muse Video 2", category: "VIDEO_R2V", status: "ACTIVE", variants: [] },
            { id: "9999999999990002", code: "model-9999999999990002", displayName: "Seedance 2.5 官渠", category: "VIDEO_R2V", status: "ACTIVE", variants: [] },
            { id: "9999999999990003", code: "model-9999999999990003", displayName: "视频优化-快速版", category: "VIDEO_ENHANCE", status: "ACTIVE", variants: [] },
            { id: "389406036509536256", code: "model-389406036509536256", displayName: "Seed Audio 1.5", category: "AUDIO", status: "ACTIVE", variants: [{ code: "DEFAULT", billingUnit: "CALL", creditsPerUnit: 2.76 }] },
          ],
        });
        return;
      }

      if (urlObj.pathname === "/api/model-catalog/health") {
        send(200, {
          code: 200,
          data: {
            windowHours: 12,
            updatedAt: "2026-12-29T19:00:00Z",
            models: [
              { modelId: "392400771926196214", successRate: 99.5, avgDurationMs: 120000 },
              { modelId: "395663641099104262", successRate: 62.0, avgDurationMs: 300000 },
              { modelId: "102055135080873991", successRate: 100, avgDurationMs: 18000 },
            ],
          },
        });
        return;
      }

      // Auth check for Open v1
      if (urlObj.pathname.startsWith("/api/open/v1/")) {
        if (req.headers["x-api-key"] !== "test-secret-key") {
          send(401, { code: 401, message: "Unauthorized" });
          return;
        }
      }

      if (urlObj.pathname === "/api/open/v1/balance") {
        send(200, { code: 200, data: { balanceCredits: 128.5, currency: "CREDIT" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/models") {
        send(200, {
          code: 200,
          data: [
            { id: "102055135080873991", code: "model-102055135080873991", displayName: "LJ image2.6 fast", category: "IMAGE", status: "ACTIVE", variants: [{ code: "DEFAULT", billingUnit: "IMAGE", creditsPerUnit: 0.04 }] },
            { id: "392400771926196214", code: "model-392400771926196214", displayName: "Seedance 2.6 Flash 按秒", category: "VIDEO_R2V", status: "ACTIVE", variants: [{ code: "480P", billingUnit: "SECOND", creditsPerUnit: 0.1 }] },
            { id: "9999999999990001", code: "model-9999999999990001", displayName: "Meta Muse Video 2", category: "VIDEO_R2V", status: "ACTIVE", variants: [] },
          ],
        });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/media/upload") {
        assert.ok((req.headers["content-type"] || "").includes("multipart/form-data"));
        assert.ok(rawText.includes('name="file"'));
        const id = `key_${recordedRequests.length}`;
        send(200, {
          code: 200,
          data: {
            storageKey: `uploads/${id}`,
            url: `http://127.0.0.1:${server.address().port}/files/${id}.png`,
            thumbnailUrl: `http://127.0.0.1:${server.address().port}/files/${id}_thumb.png`,
            durationSeconds: rawText.includes("clip.mp4") ? 5 : null,
          },
        });
        return;
      }

      if (urlObj.pathname.endsWith("/quote")) {
        send(200, { code: 200, data: { estimatedCredits: 0.5, endpoint: urlObj.pathname } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/images/generations") {
        const id = `run_img_${recordedRequests.length}`;
        runPolls.set(id, { type: "image", count: 0 });
        send(200, { code: 200, data: { id, status: "QUEUED" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/videos/generations") {
        const id = `run_vid_${recordedRequests.length}`;
        runPolls.set(id, { type: "video", count: 0 });
        send(200, { code: 200, data: { id, status: "QUEUED" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/audios/generations") {
        const id = `run_aud_${recordedRequests.length}`;
        runPolls.set(id, { type: "audio", count: 0 });
        send(200, { code: 200, data: { id, status: "QUEUED" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/videos/enhancements/generations") {
        const id = `run_enh_${recordedRequests.length}`;
        runPolls.set(id, { type: "video", count: 0 });
        send(200, { code: 200, data: { id, status: "QUEUED" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/videos/subtitle-removal/generations") {
        const id = `run_sub_${recordedRequests.length}`;
        runPolls.set(id, { type: "video", count: 0 });
        send(200, { code: 200, data: { id, status: "QUEUED" } });
        return;
      }

      if (urlObj.pathname === "/api/open/v1/runs") {
        send(404, { code: 404, message: "runs list endpoint is intentionally unavailable" });
        return;
      }

      if (urlObj.pathname.startsWith("/api/open/v1/runs/")) {
        const id = decodeURIComponent(urlObj.pathname.split("/").pop());
        const rec = runPolls.get(id) || { type: "video", count: 1 };
        rec.count += 1;
        runPolls.set(id, rec);
        const port = server.address().port;
        if (rec.count < 2) {
          send(200, { code: 200, data: { id, status: "RUNNING" } });
          return;
        }
        if (rec.type === "image") {
          send(200, {
            code: 200,
            data: {
              id,
              status: "SUCCESS",
              outputs: {
                images: [{ url: `http://127.0.0.1:${port}/files/${id}.png`, storageKey: `out/${id}.png` }],
              },
            },
          });
          return;
        }
        const ext = rec.type === "audio" ? "mp3" : "mp4";
        send(200, {
          code: 200,
          data: {
            id,
            status: "SUCCESS",
            outputs: {
              asset: { url: `http://127.0.0.1:${port}/files/${id}.${ext}`, storageKey: `out/${id}.${ext}` },
            },
          },
        });
        return;
      }

      send(404, { code: 404, message: `Not found: ${urlObj.pathname}` });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}/api/open/v1`;
    catalogUrl = `http://127.0.0.1:${port}/api/model-catalog`;
    healthUrl = `http://127.0.0.1:${port}/api/model-catalog/health`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("gracefully guides users when YWAVE_API_KEY is missing", async () => {
    const client = new YWaveClient({ apiKey: "", region: "cn" });
    const bal = await client.getBalance();
    assert.equal(bal.ok, false);
    assert.equal(bal.error, "MISSING_API_KEY");
    assert.ok(bal.getKeyUrl.includes("yw.ljvideo.cn/developer"));
    assert.ok(bal.setupCommands.macos_linux.includes("export YWAVE_API_KEY="));

    const globalClient = new YWaveClient({ apiKey: "", region: "global" });
    const gBal = await globalClient.getBalance();
    assert.equal(gBal.ok, false);
    assert.ok(gBal.getKeyUrl.includes("studio.imzyw.com"));
  });

  it("filters blocked dirty models and merges 12h health data (no-key and with-key)", async () => {
    const pubClient = new YWaveClient({
      apiKey: "",
      apiBase: baseUrl,
      publicCatalogUrl: catalogUrl,
      publicHealthUrl: healthUrl,
    });
    const pub = await pubClient.listModels({ excludeVolatile: true, minSuccessRate: 90 });
    assert.equal(pub.ok, true);
    assert.equal(pub.source, "public_catalog");
    const names = pub.models.map((m) => m.name).join(" ");
    assert.ok(!/Meta Muse Video 2|Minimax-H3|Seedance 2\.5 官渠|视频优化-快速版|随时爆炸/i.test(names));
    const sd = pub.models.find((m) => m.id === "model-392400771926196214");
    assert.equal(sd.health.successRate, 99.5);
    assert.equal(sd.health.avgDurationSec, 120);

    const authClient = new YWaveClient({
      apiKey: "test-secret-key",
      apiBase: baseUrl,
      publicCatalogUrl: catalogUrl,
      publicHealthUrl: healthUrl,
    });
    const authModels = await authClient.listModels();
    assert.equal(authModels.ok, true);
    assert.equal(authModels.source, "authenticated_api");
    assert.ok(!authModels.models.some((m) => m.name.includes("Meta Muse Video 2")));
  });

  it("executes balance, upload, quote, dryRun, all 5 generators, waitForRun, and auto-download", async () => {
    const client = new YWaveClient({
      apiKey: "test-secret-key",
      apiBase: baseUrl,
      publicCatalogUrl: catalogUrl,
      publicHealthUrl: healthUrl,
    });

    const bal = await client.getBalance();
    assert.equal(bal.ok, true);
    assert.equal(bal.balance.balanceCredits, 128.5);

    const idem = makeIdempotencyKey("unit");
    assert.ok(idem.length >= 8 && idem.length <= 128);

    const dryImg = await client.generateImage({ prompt: "霓虹雨夜", dryRun: true });
    assert.equal(dryImg.ok, true);
    assert.equal(dryImg.dryRun, true);
    assert.equal(dryImg.quote.estimatedCredits, 0.5);

    const upImg = await client.uploadMedia(refImgPath);
    assert.equal(upImg.ok, true);
    assert.ok(upImg.storageKey.startsWith("uploads/"));

    const subImg = await client.generateImage({ prompt: "主角定妆", media: [{ storageKey: upImg.storageKey }] });
    assert.equal(subImg.ok, true);
    const doneImg = await client.waitForRun(subImg.runId, {
      pollIntervalMs: 50,
      downloadTo: path.join(tmpDir, "dl_img.png"),
    });
    assert.equal(doneImg.ok, true);
    assert.equal(doneImg.status, "SUCCESS");
    assert.ok(doneImg.storageKey.startsWith("out/"));
    assert.ok((await fs.readFile(doneImg.localPath, "utf8")).startsWith("mock-binary:"));

    const subVid = await client.generateVideo({
      prompt: "镜头上摇",
      duration: 5,
      media: [{ type: "image", role: "first_frame", storageKey: doneImg.storageKey }],
    });
    const doneVid = await client.waitForRun(subVid.runId, {
      pollIntervalMs: 50,
      downloadTo: path.join(tmpDir, "dl_vid.mp4"),
    });
    assert.equal(doneVid.ok, true);

    const subAud = await client.generateAudio({ text: "第三封匿名信到了。", voice: "沉稳解说Pro" });
    const doneAud = await client.waitForRun(subAud.runId, { pollIntervalMs: 50, downloadTo: path.join(tmpDir, "dl_aud.mp3") });
    assert.equal(doneAud.ok, true);

    const upVid = await client.uploadMedia(sampleVideoPath);
    assert.equal(upVid.durationSeconds, 5);

    const subEnh = await client.enhanceVideo({ resolution: "1080P", media: [{ storageKey: upVid.storageKey }] });
    const doneEnh = await client.waitForRun(subEnh.runId, { pollIntervalMs: 50 });
    assert.equal(doneEnh.ok, true);

    const subRem = await client.removeSubtitles({ media: [{ storageKey: upVid.storageKey }] });
    const doneRem = await client.waitForRun(subRem.runId, { pollIntervalMs: 50 });
    assert.equal(doneRem.ok, true);

    const quote = await client.quoteTask("video", { model: "model-392400771926196214", duration: 5 });
    assert.equal(quote.ok, true);

    // Ensure /runs list endpoint was never called
    assert.ok(!recordedRequests.some((r) => r.path === "/api/open/v1/runs"));
  });

  it("plans two-stage drama budgets accurately for CN and global", () => {
    const cn = planDramaBudget({ episodes: 5, shotsPerEpisode: 6, avgShotSeconds: 5, draftRatio: 1.5, resolution: "720P", region: "cn" });
    assert.equal(cn.ok, true);
    assert.ok(cn.totals.totalCredits > 0);
    assert.ok(cn.totals.estimatedSavedCredits > 0);
    assert.equal(cn.totals.approxUsd, null);

    const gl = planDramaBudget({ episodes: 5, shotsPerEpisode: 6, avgShotSeconds: 5, draftRatio: 1.5, resolution: "720P", region: "global" });
    assert.equal(gl.ok, true);
    assert.ok(gl.totals.approxUsd > 0);
  });

  it("runs batch storyboard --dry-run and full mock pipeline with resume", async () => {
    const dryOut = path.join(tmpDir, "dry_renders");
    const dryRes = await runBatchStoryboard({ storyboardPath: SAMPLE_STORYBOARD, outDir: dryOut, dryRun: true });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.shotCount, 4);

    // Mini storyboard for real mock run + resume
    const miniDir = path.join(tmpDir, "mini_sb");
    await fs.mkdir(miniDir, { recursive: true });
    const localRef = path.join(miniDir, "hero.png");
    await fs.writeFile(localRef, Buffer.from("89504e470d0a1a0a", "hex"));
    const sbPath = path.join(miniDir, "storyboard.json");
    await fs.writeFile(
      sbPath,
      JSON.stringify({
        title: "测试短剧",
        globalStyle: "国漫电影风",
        characters: [{ id: "hero", name: "主角", refImage: "./hero.png" }],
        shots: [
          { id: "S01", title: "开场", characters: ["hero"], duration: 5, imagePrompt: "雨夜巷口", videoPrompt: "缓慢推镜" },
          { id: "S02", title: "特写", characters: ["hero"], duration: 4, imagePrompt: "眼神特写", videoPrompt: "微晃跟拍" },
        ],
      })
    );

    const client = new YWaveClient({ apiKey: "test-secret-key", apiBase: baseUrl, publicCatalogUrl: catalogUrl, publicHealthUrl: healthUrl });
    const outDir = path.join(miniDir, "out");
    const batch1 = await runBatchStoryboard({ storyboardPath: sbPath, outDir, stage: "all", concurrency: 2, pollIntervalMs: 50, client });
    assert.equal(batch1.ok, true);
    assert.equal(batch1.succeededImages, 2);
    assert.equal(batch1.succeededVideos, 2);
    const manifest = JSON.parse(await fs.readFile(path.join(outDir, "manifest.json"), "utf8"));
    assert.ok(manifest.globalRefs.hero.storageKey);
    assert.ok(manifest.shots.S01.video.imageStorageKey);

    // Re-running should resume cleanly and skip already finished work
    const reqCountBefore = recordedRequests.length;
    const events = [];
    const batch2 = await runBatchStoryboard({
      storyboardPath: sbPath,
      outDir,
      stage: "all",
      concurrency: 2,
      pollIntervalMs: 50,
      client,
      onEvent: (e) => events.push(e.type),
    });
    assert.equal(batch2.ok, true);
    assert.equal(recordedRequests.length, reqCountBefore);
    assert.ok(events.includes("ref_skipped"));
    assert.ok(events.includes("image_skipped"));
    assert.ok(events.includes("video_skipped"));
  });

  it("serves CLI batch --dry-run cleanly", async () => {
    const out = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [CLI_BIN, "batch", SAMPLE_STORYBOARD, "--dry-run"], {
        env: { ...process.env, YWAVE_API_KEY: "" },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
      child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
      child.on("exit", (code) => resolve({ code, stdout, stderr }));
      child.on("error", reject);
    });
    assert.equal(out.code, 0, out.stderr);
    const parsed = JSON.parse(out.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.shotCount, 4);
  });

  it("serves MCP stdio initialize, lists all 11 tools, and executes tools end-to-end", async () => {
    const client = new McpStdioClient({
      YWAVE_API_KEY: "test-secret-key",
      YWAVE_API_BASE: baseUrl,
      YWAVE_PUBLIC_CATALOG_URL: catalogUrl,
      YWAVE_PUBLIC_HEALTH_URL: healthUrl,
    });
    try {
      const init = await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } });
      assert.equal(init.result.serverInfo.name, "ywave-studio-kit");

      const list = await client.request("tools/list");
      const toolNames = list.result.tools.map((t) => t.name);
      assert.deepEqual(toolNames, [
        "ywave_check_balance",
        "ywave_list_models",
        "ywave_quote_task",
        "ywave_upload_media",
        "ywave_generate_image",
        "ywave_generate_video",
        "ywave_generate_audio",
        "ywave_enhance_video",
        "ywave_remove_subtitles",
        "ywave_get_run",
        "ywave_plan_drama_budget",
      ]);

      const bal = parseTool(await client.request("tools/call", { name: "ywave_check_balance", arguments: {} }));
      assert.equal(bal.ok, true);

      const models = parseTool(await client.request("tools/call", { name: "ywave_list_models", arguments: { exclude_volatile: true } }));
      assert.equal(models.ok, true);

      const img = parseTool(await client.request("tools/call", {
        name: "ywave_generate_image",
        arguments: {
          prompt: "赛博侦探特写",
          ref_image_paths: [refImgPath],
          wait: true,
          poll_interval_ms: 50,
          output_dir: path.join(tmpDir, "mcp_img"),
        },
      }));
      assert.equal(img.ok, true);
      assert.equal(img.uploadedMedia.length, 1);
      assert.ok(img.localPath);

      const up = parseTool(await client.request("tools/call", {
        name: "ywave_upload_media",
        arguments: { file_path: sampleVideoPath },
      }));
      assert.equal(up.ok, true);
      assert.ok(up.storageKey);

      const qt = parseTool(await client.request("tools/call", {
        name: "ywave_quote_task",
        arguments: { kind: "video", payload: { model: "model-392400771926196214", duration: 5 } },
      }));
      assert.equal(qt.ok, true);

      const aud = parseTool(await client.request("tools/call", {
        name: "ywave_generate_audio",
        arguments: { text: "测试配音", voice: "沉稳解说Pro", dry_run: true },
      }));
      assert.equal(aud.ok, true);
      assert.equal(aud.dryRun, true);

      const enh = parseTool(await client.request("tools/call", {
        name: "ywave_enhance_video",
        arguments: { storage_key: up.storageKey, resolution: "1080P", dry_run: true },
      }));
      assert.equal(enh.ok, true);
      assert.equal(enh.dryRun, true);

      const sub = parseTool(await client.request("tools/call", {
        name: "ywave_remove_subtitles",
        arguments: { storage_key: up.storageKey, dry_run: true },
      }));
      assert.equal(sub.ok, true);
      assert.equal(sub.dryRun, true);

      const vid = parseTool(await client.request("tools/call", {
        name: "ywave_generate_video",
        arguments: {
          prompt: "雨夜推镜",
          first_frame_path: refImgPath,
          duration: 5,
          wait: false,
        },
      }));
      assert.equal(vid.ok, true);
      assert.ok(vid.runId);

      const got = parseTool(await client.request("tools/call", {
        name: "ywave_get_run",
        arguments: { run_id: vid.runId, wait: true, poll_interval_ms: 50, output_path: path.join(tmpDir, "mcp_vid.mp4") },
      }));
      assert.equal(got.ok, true);
      assert.equal(got.status, "SUCCESS");

      const budget = parseTool(await client.request("tools/call", {
        name: "ywave_plan_drama_budget",
        arguments: { episodes: 3, shots_per_episode: 4, avg_shot_seconds: 5 },
      }));
      assert.equal(budget.ok, true);
      assert.equal(budget.parameters.totalShots, 12);
    } finally {
      await client.close();
    }
  });

  it("handles MCP Content-Length framing and graceful missing key", async () => {
    const client = new McpStdioClient({ YWAVE_API_KEY: "", YWAVE_REGION: "cn" }, "content-length");
    try {
      const init = await client.request("initialize", { protocolVersion: "2024-11-05", capabilities: {} });
      assert.equal(init.result.protocolVersion, "2024-11-05");
      const bal = parseTool(await client.request("tools/call", { name: "ywave_check_balance", arguments: {} }));
      assert.equal(bal.ok, false);
      assert.equal(bal.error, "MISSING_API_KEY");
      assert.ok(bal.getKeyUrl.includes("yw.ljvideo.cn/developer"));
    } finally {
      await client.close();
    }
  });
});
