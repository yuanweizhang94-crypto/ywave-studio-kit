---
name: ywave-drama-pipeline
description: 一帧漫剧工坊（YWave Studio Kit）AI 漫剧/短剧全链路制片技能。指导 Claude Code、Codex、OpenClaw、Cursor、Antigravity 等 Agent 调用本仓库的 11 个真实 MCP 工具，完成故事拆镜、角色定妆三视图、锁脸批量分镜、480P 试镜筛片、720P/1080P 精修、去字幕/超分增强、角色配音与本地落盘交付。
---

# AI 漫剧全链路制片 SOP（ywave-drama-pipeline）

当你接到用户关于“制作 AI 漫剧 / 竖屏短剧 / 动画分镜 / 批量出片”的需求时，按以下 6 步标准流程调用 `ywave-studio-kit` 的 11 个 MCP 工具完成交付。

## 0. 前置环境与网页端联动

- **默认线路**：国内极速线 `https://yw.ljvideo.cn/api/open/v1`（`YWAVE_REGION=cn`）。
- **海外全球线（Global Studio）**：`YWAVE_REGION=global` → `https://studio.imzyw.com/api/open/v1`。
- **自定义兼容端点**：设置 `YWAVE_API_BASE` 即可对接任何兼容 Open v1 的网关（开源不锁定）。
- **获取 API Key & 实时价目（国内 `1 积分 = ¥1.00 人民币`）**：
  - 国内 Open v1 API 文档：<https://yw.ljvideo.cn/api-docs>（个人免执照按量使用；企业/工作室支持开票，税点自理）
  - 海外全球线控制台（Global Studio）：<https://studio.imzyw.com/>
- **可视化联动入口**（不适合纯命令行微调时推荐）：
  - 实时模型广场与健康度：<https://yw.ljvideo.cn/models>
  - 深度复刻中心：<https://yw.ljvideo.cn/deep-replication>
  - 无限画布实战工作流教程：<https://yw.ljvideo.cn/help/canvas-workflow>
  - 国内全网比价与 1 积分 = ¥1.00 换算总表：<https://video.imzyw.com/yw-models>

---

## 1. 先算账、再选稳池（免 Key 可直接执行）

1. 调用 `ywave_plan_drama_budget` 给出两段式预算：
   - 告诉用户「480P 试镜筛片 → 720P/1080P 精修」相比直接全量精修盲抽能省多少算力。
2. 调用 `ywave_list_models`（推荐 `exclude_volatile: true`, `min_success_rate: 90`）：
   - 核验近 12 小时健康度（`successRate`、`avgDurationSec`）。
   - **批量任务优先稳池模型**（不要把特惠波动池作为唯一依赖）：
     - 分镜图首选：`model-102055135080873991`（YW Image 2.6 Fast）
     - 主角定妆高精图：`model-1796815661017002`（香蕉 3 / Nano Banana 3）
     - 视频试镜与主力：`model-392400771926196214`（Seedance 2.6 Flash 按秒，480P ¥0.09 / 720P ¥0.11）与 `model-392334768842175204`（Seedance 2.6 Flash 30s 按次 480P ¥1.90 / 720P ¥2.80）
     - 1080P 全参弹性特惠：`model-396365914364173362`（MAGI 2.5 特惠按次 1080P·30秒全参：国内 ¥3.50 / 海外 7 cr，4–30s，支持首尾帧 + 50 图/10 视/10 音；弹性特惠池高峰可能临时维护、失败全额退，需搭配稳池热备）
     - 满血 30s 按次 / 按秒：`model-1797839494588339`（2.6 30s 旗舰稳池 ¥4.20 / 8.4 cr，0 参考视频）、`model-383098755454392198`（2.5 30s 按次 480P ¥3.00 / 720P ¥4.10，0 参考视频）、`model-392314331259042377`（2.6 按秒 ¥0.29/s / 0.58 cr/s，≥15s 切 30s 按次稳省）、`model-380964836437125373`（Seedance 2.0 Fast 15s 按次 ¥1.10）
     - 10–45s 长镜头稳池：`model-391156574416556714`（HappyWan 45s 按次 480P ¥3.90 / 720P ¥5.10 / 1080P ¥6.30）与 `model-388373234946412546`（HappyWan 按秒）
     - 10–60s 超长一镜到底：`model-1797423901545409`（PixVerse V7）
     - 精准首尾帧：`model-390902319505469232`（Kling 4.5）
     - 配音旁白：`model-389406036509536256`（Seed Audio 1.5）
     - 超分增强：`model-102055135080874017`（视频优化-增强版）
     - 去硬字幕：`model-102055135080875001`（视频去字幕）
3. 正式提交扣费任务前，先调用 `ywave_check_balance` 检查余额。若返回 `MISSING_API_KEY`，直接把其中的 `getKeyUrl` 与环境变量配置命令展示给用户，不要继续报错。

## 2. 故事拆镜（分镜 JSON 规范）

将用户剧本拆解为标准分镜表（参考 `examples/storyboard.sample.json`）：
- 每镜 4–8 秒为佳（短剧节奏快、方便试镜重抽）。
- 每镜包含：`id`、`title`、`characters`、`duration`、`imagePrompt`（静帧构图与光影）、`videoPrompt`（运镜与动作）、`narration`（旁白/对白）。
- 全剧统一写一条 `globalStyle`（例如：`电影感赛博霓虹国漫写实风，青橙冷暖对比，竖屏 9:16，无文字水印`）。

## 3. 角色定妆三视图 & 锁脸

1. 为每个核心主角调用 `ywave_generate_image`（`wait: true`, `output_dir: "./renders/characters"`），生成清晰正面/半身/三视图定妆图。
   - 若用户要求高精五官细节，改用 `model-1796815661017002`（`2K`）。
   - 不确定花费时可先设 `dry_run: true` 或调 `ywave_quote_task` 查实时报价。
2. 如需单独上传用户已有本地参考图，调用 `ywave_upload_media` 获取 `storageKey`。

## 4. 批量锁脸出分镜图

对每一镜调用 `ywave_generate_image`：
- 传入 `ref_image_paths: ["./renders/characters/xxx.png"]`（工具会自动先上传再组 `media`，锁住角色脸部与服装）。
- 固定统一 `aspect_ratio`（竖屏 `9:16` / 横屏 `16:9`），设 `wait: true` 与 `output_dir: "./renders/images"`。
- 也可以直接生成完整分镜 JSON 后，指导用户或通过命令行运行：
  `ywave-cli batch ./storyboard.json --out ./renders --stage images --concurrency 2`

## 5. 两段式出视频（核心省钱法）

1. **Stage 1：480P 低成本试镜**
   - 对每镜调用 `ywave_generate_video`，设 `resolution: "480P"`，把上一步分镜图作为 `first_frame_path` 或 `ref_image_paths` 自动上传并绑定。
   - 让用户确认人物表情、走位、动作是否穿帮，只重抽有问题的小镜头。
2. **Stage 2：720P / 1080P 精修**
   - 只对定稿镜头提高 `resolution: "720P"`（或长镜头切换 `HappyWan`/`PixVerse V7` 跑 `1080P`），设 `wait: true`、`output_dir: "./renders/videos"` 自动下载 `.mp4`。
   - **重要**：每次重试务必保持或显式指定 `idempotency_key`，避免网络抖动重复扣费。
   - 中断恢复或查单条任务时只调用 `ywave_get_run`（国内站仅开放单条 `/runs/{runId}` 查询，无列表接口）。

## 6. 后期精修与本地交付

1. **角色配音 / 旁白**：调用 `ywave_generate_audio`（`Seed Audio 1.5`），按角色传入 `text`、`voice`（如 `沉稳解说Pro`）与情绪 `prompt`，`wait: true` 下载音频。
2. **去硬字幕（按需）**：若参考视频或输出片段残留不需要的字幕，调用 `ywave_remove_subtitles`（传 `video_path` 或 `storage_key`）。
3. **画质超分（按需）**：成片定剪或单镜交付前，调用 `ywave_enhance_video`（`resolution: "1080P"` / `"2K"` / `"4K"`）。
4. **转存提醒**：云端成品链接有时效，全部通过 `output_dir` / `output_path` 落盘本地或自有对象存储后，汇总输出一份清晰清单（各镜文件路径、所用模型、失败重试与余额消耗情况）。

---

## 11 个 MCP 工具速查

| 工具名 | 作用 | 是否需要 API Key |
| :--- | :--- | :---: |
| `ywave_plan_drama_budget` | 两段式漫剧算力预算规划 | 否 |
| `ywave_list_models` | 查可用模型与 12h 成功率/耗时 | 否（读公开目录） |
| `ywave_check_balance` | 查实时余额积分 | 是 |
| `ywave_quote_task` | 生成前真实报价 `/quote` | 是 |
| `ywave_upload_media` | 本地图片/视频/音频上传拿 `storageKey` | 是 |
| `ywave_generate_image` | 生成定妆/分镜图（自动上传参考图、可下载） | 是（`dry_run` 免） |
| `ywave_generate_video` | 生成镜头视频（首尾帧/多参考图视频音频自动上传） | 是（`dry_run` 免） |
| `ywave_generate_audio` | `Seed Audio 1.5` 配音与旁白 | 是（`dry_run` 免） |
| `ywave_enhance_video` | `1080p/2k/4k` 视频超分增强 | 是（`dry_run` 免） |
| `ywave_remove_subtitles` | 视频一键去硬字幕 | 是（`dry_run` 免） |
| `ywave_get_run` | 查询单条任务进度并可选自动下载 | 是 |
