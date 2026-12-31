# 一帧漫剧工坊（YWave Studio Kit）

[![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18.0-22c55e)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/依赖-零外部依赖-38bdf8)](#)
[![MCP Server](https://img.shields.io/badge/MCP-11%20个可执行工具-a855f7)](#三mcp-serverclaude-code--cursor--windsurf--cline--antigravity--openclaw)
[![npm version](https://img.shields.io/npm/v/ywave-studio-kit)](https://www.npmjs.com/package/ywave-studio-kit)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)](./LICENSE)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-yuanweizhang94-crypto-ywave-studio-kit-809b1ce2/badge.svg)](https://www.tensorblock.co/mcp/servers/github-yuanweizhang94-crypto-ywave-studio-kit-809b1ce2)


面向中文创作者与开发者的 **AI 漫剧 / 短剧全链路开源工具套件**。  
纯 Node.js ≥ 18 ESM，**零外部 npm 依赖**，开箱即用：集成了 **零依赖 SDK**、**11 工具 MCP Server**、**断点续跑批量 CLI** 以及 **AI 漫剧全链路 Agent Skill**。

> **🔥 2026-12-30 18:43 头号王牌预设上线**：**`Seedance 2.6 原生 1080P`（`model-396607063372597160`）** — 4–30 秒一口价 **国内 ¥4.30/条（折合 ¥0.143/秒）** / **海外 8.6 cr（USDT +5% `$1.52` ≈ `$0.051/s` · Card `$1.59`）**，全参支持 **30 图 + 10 段参考视频 + 10 段音频**（不支持首尾帧 · 弹性速刷特惠池 ~15m · 近 12h 成功率 100% · 失败自动全额退），比 720P 无参视按次（¥4.50）画质更高还便宜 ¥0.20！

> **在线工作台入口**：<https://yuanweizhang94-crypto.github.io/ywave-studio-kit/>  
> 无需安装即可在浏览器体验分镜拆分、两段式算力测算与模型健康度查看。

---


> **Global Users & Hosted Canvas MCP (Dec 31, 2026)**: For international creators & developers (EN / RU, Card / Apple Pay / 0% USDT `+5%` bonus, zero China phone required), try the browser **[Infinite Canvas](https://studio.imzyw.com/canvas)** (19 node types, 30x parallel queue, one-click CapCut `.zip` / DaVinci / Premiere `.fcpxml` & `.edl` export) or connect Claude Code / Cursor / Codex directly to our hosted **16-tool Streamable HTTP MCP Server**: `https://studio.imzyw.com/api/mcp`.


## 功能全景

| 形态 | 适用人群 | 核心能力 |
| :--- | :--- | :--- |
| **网页工作台** | 编剧 / 导演 / 运营 | 在线拆镜、预算估算、实时模型健康度与导出 `storyboard.json`（[打开工作台](https://yuanweizhang94-crypto.github.io/ywave-studio-kit/)） |
| **MCP Server (`ywave-studio-mcp`)** | Claude Code / Cursor / Windsurf / Cline / Antigravity / OpenClaw | 11 个真实可执行工具，支持本地参考图/首尾帧/音视频自动上传、异步轮询与自动落盘 |
| **批量 CLI (`ywave-cli`)** | 工作室 / 自动化流水线 | 读入分镜 JSON → 上传参考图 → 并发出分镜图 → 自动回填 `storageKey` 批量出片，`manifest.json` 断点续跑 |
| **Agent Skill (`ywave-drama-pipeline`)** | AI 智能体工作流 | 教 Agent 按「定妆三视图 → 锁脸分镜 → 480P 试镜 → 720P/1080P 精修 → 配音/超分/去字幕」规范交付 |
| **Open v1 SDK (`src/client.mjs`)** | 二次开发接入 | 封装 `balance` / `models` / `health` / `media/upload` / `quote` / 生图 / 生视频 / 配音 / 超分 / 去字幕 / 单条 `runs/{id}` |

---

## 30 秒快速上手

### 一、安装方式（无需 `npm install` 第三方包）

只需本机安装 **Node.js 18 或更高版本**（兼容 macOS / Linux / Windows）。

#### 配置 API Key（可选：仅查询公开模型列表、预算规划与 `--dry-run` 无需 Key）

```bash
# macOS / Linux
export YWAVE_API_KEY="yw_your_key_here"

# Windows PowerShell
$env:YWAVE_API_KEY="yw_your_key_here"
```

- **国内极速线（默认）**：前往 <https://yw.ljvideo.cn/developer> 获取 Key。个人创作者免执照按量使用；企业/工作室支持开具发票（税点由客户自理）；失败任务确认后自动退还积分。
- **海外免 +86 线**：设置 `YWAVE_REGION=global`，前往 <https://studio.imzyw.com/> 获取 Key。
- **真开源不锁定**：通过 `YWAVE_API_BASE` 可自由指向任意兼容 Open v1 协议的自建或第三方网关。

---

### 二、CLI 命令行批量制片

```bash
# 1. 免 Key 查看实时模型目录与近 12 小时健康度（只看稳池）
npx -y --package=ywave-studio-kit ywave-cli models --stable-only

# 2. 两段式漫剧预算规划（480P 试镜 → 720P 精修）
npx -y --package=ywave-studio-kit ywave-cli budget --episodes 10 --shots 8 --duration 5 --resolution 720P

# 3. 预览示例 4 镜《雨夜霓虹侦探》批处理流程（不扣费、不上传）
node ./cli/ywave-cli.mjs batch ./examples/storyboard.sample.json --out ./renders --dry-run

# 4. 真实批量出片（自动断点续跑，中断后重跑同一命令即可接着做）
node ./cli/ywave-cli.mjs batch ./examples/storyboard.sample.json --out ./renders --stage all --concurrency 2
```

单条任务常用命令：

```bash
# 查余额
node ./cli/ywave-cli.mjs balance

# 带参考图锁脸生成分镜图并自动下载
node ./cli/ywave-cli.mjs image --prompt "雨夜巷口侦探撑黑伞" --ref ./lin_che.png --ratio 9:16 --wait --out ./s01.png

# 以分镜图作首帧生成 480P 试镜视频
node ./cli/ywave-cli.mjs video --prompt "镜头从积水霓虹缓慢上摇" --first-frame ./s01.png --duration 5 --resolution 480P --wait --out ./s01.mp4

# 角色配音（Seed Audio 1.5）
node ./cli/ywave-cli.mjs audio --text "午夜十二点零七分，第三封匿名信到了。" --voice 沉稳解说Pro --wait --out ./s01.mp3

# 视频超分增强 / 一键去硬字幕
node ./cli/ywave-cli.mjs enhance --video ./s01.mp4 --resolution 1080p --wait --out ./s01_hd.mp4
node ./cli/ywave-cli.mjs remove-subtitles --video ./s01.mp4 --wait --out ./s01_clean.mp4
```

---

### 三、MCP Server（Claude Code / Cursor / Windsurf / Cline / Antigravity / OpenClaw）

仓库默认 `bin` 就是 `ywave-studio-mcp`，在任意支持 MCP stdio 的客户端配置中添加：

```json
{
  "mcpServers": {
    "ywave-studio-kit": {
      "command": "npx",
      "args": ["-y", "ywave-studio-kit"],
      "env": {
        "YWAVE_REGION": "cn",
        "YWAVE_API_KEY": "yw_your_key_here"
      }
    }
  }
}
```

#### 已注册 11 个 MCP 工具

| 工具名 | 功能说明 | 免 Key |
| :--- | :--- | :---: |
| `ywave_check_balance` | 查询账户实时积分余额 | 否 |
| `ywave_list_models` | 查询可用模型目录与近 12h 成功率/耗时，自动过滤已下线/维护模型 | 是 |
| `ywave_quote_task` | 提交前查询真实报价（`/quote`，不扣费） | 否 |
| `ywave_upload_media` | 上传本地图片/视频/音频并返回 `storageKey` 与 `url` | 否 |
| `ywave_generate_image` | 生成定妆/分镜图（支持 `ref_image_paths` 自动上传 + `wait` 自动下载） | `dry_run` 可 |
| `ywave_generate_video` | 生成镜头视频（支持首尾帧、多参考图/视频/音频自动上传 + `wait` 下载） | `dry_run` 可 |
| `ywave_generate_audio` | `Seed Audio 1.5` 配音与旁白生成 | `dry_run` 可 |
| `ywave_enhance_video` | 视频 `720p / 1080p / 2k / 4k` 超分增强 | `dry_run` 可 |
| `ywave_remove_subtitles` | 一键清除视频硬字幕 | `dry_run` 可 |
| `ywave_get_run` | 查询单条任务进度 `GET /runs/{runId}`（可选 `wait` 与自动下载） | 否 |
| `ywave_plan_drama_budget` | 两段式（480P 试镜 → 720P/1080P 精修）算力规划 | 是 |

---

### 四、安装 AI 漫剧 Agent Skill

将 [`skills/ywave-drama-pipeline/`](./skills/ywave-drama-pipeline/SKILL.md) 复制到你的 Agent 技能目录即可：

- **Claude Code**：`~/.claude/skills/ywave-drama-pipeline/`
- **Codex / Antigravity / 通用**：`.agents/skills/ywave-drama-pipeline/` 或对应工具的全局 `skills/` 目录

---

## 双线路与自定义端点说明

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `YWAVE_REGION` | `cn` | `cn`（国内极速线 `https://yw.ljvideo.cn/api/open/v1`）｜ `global`（海外免 +86 线 `https://studio.imzyw.com/api/open/v1`） |
| `YWAVE_API_BASE` | 按 `YWAVE_REGION` 自动匹配 | 可填入任意兼容 Open v1 协议的接口地址 |
| `YWAVE_API_KEY` | 空 | 未设置时调用需鉴权接口会优雅返回中文领取与配置指引，不会崩溃 |
| `YWAVE_AUTH_MODE` | `x-api-key` | 可选 `bearer`，适配部分兼容网关的 `Authorization: Bearer` 鉴权 |

---

## 2026-12-30 最新模型预设与实时参考价

| 模型名称 | Model ID | 规格 / 参考权限 | 国内 (CN) / 海外 (Global) | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **★ Seedance 2.6 原生 1080P（30秒+10段参视）** | `model-396607063372597160` | 原生 1080P · 4–30s · 30 图 + 10 视 + 10 音（无首尾帧） | **¥4.30/条（¥0.143/s）** / **8.6 cr** (`$1.52` USDT +5% / `$1.59` Card) | 弹性速刷特惠池（12h 100% · ~15m · 失败全额退） |
| **MAGI 2.5 特惠按次（1080P·30秒全参）** | `model-396365914364173362` | 原生 1080P · 4–30s · 首尾帧 + 50 图/10 视/10 音 | **¥3.50/条** / **7.0 cr** (`$1.24` USDT +5%) | 弹性特惠池（需首尾帧时首选热备，失败全额退） |
| **Seedance 2.6 经济版按次（满血30秒特惠）** | `model-1797839494588339` | 720P · 5–30s · 30 图+10 音 · 0 参考视频 | **¥4.50/条** / **9.0 cr** | `≥16s` 切按次更省 |
| **Seedance 2.5 经济版按次（满血30秒特惠）** | `model-383098755454392198` | 480P / 720P · 4–30s · 30 图+10 音 · 0 参考视频 | **¥3.50 / ¥4.40** / **7.0 / 8.8 cr** | 错峰批跑，720P `≥16s` 切按次更省 |
| **Seedance 2.6 标准版（快速稳定）** | `model-392326527665961837` | 720P · 10–30s · 30 图+10 音 · 0 参考视频 | **¥6.20/条** / **12.4 cr** | 商业优先队列，急单 `≥22s` 更省 |
| **Seedance 2.6 按秒（支持参考视频）** | `model-392314331259042377` | 720P · 10–30s · 30 图+10 视+10 音 | **¥0.29/秒** / **0.58 cr/s** | `≤15s` 短镜或需参考视频首选 |

---

## 配套可视化平台联动

如果你希望在图形界面完成分镜编排、节点串联或查看完整模型状态，可直接打开：

- **国内极速线 · 开发者中心（领 API Key / 查账单）**：<https://yw.ljvideo.cn/developer>
- **国内极速线 · 短剧片场**：<https://yw.ljvideo.cn/drama>
- **国内极速线 · 无限画布**：<https://yw.ljvideo.cn/workflows>
- **国内极速线 · 模型广场与健康度**：<https://yw.ljvideo.cn/models>
- **海外免 +86 线 · YWave Studio**：<https://studio.imzyw.com/>

---

## 示范工程与本地测试

- 示范 4 镜竖屏漫剧工程：[`examples/storyboard.sample.json`](./examples/storyboard.sample.json)
- 单元测试（使用本地 Mock HTTP 服务，覆盖全部接口、断点续跑批量流水线与 MCP stdio 双协议）：

```bash
npm test
```

---

## 2027 实战教程与公开价目入口

- [2027 AI 漫剧产线终极实测：稳定高速 30 秒一口价（Seedance 2.6 Flash ¥1.90 起）+ 无限画布一键导剪映草稿](https://gpt.imzyw.com/guides/ai-video-stable-fast-30s-flat-rate-infinite-canvas-jianying-2027.html)
- [YWave AI 视频国内公开价目表与预算算账器（零月卡永不过期 · 支持企业开票）](https://ai.gptyw.pro/video.html)
- [免费开源剪映 5.x/6.x & DaVinci Resolve 草稿生成 MCP（imzyw/jianying-capcut-draft-mcp）](https://github.com/imzyw/jianying-capcut-draft-mcp)
- [YWave Global Studio 海外英文/俄语画布与托管 MCP（$5 尝鲜 · 5 链 USDT）](https://studio.imzyw.com/)

## 协议与致谢

本项目采用 [MIT License](./LICENSE) 开源。  
英文定价对比与海外 MCP 工具另见兄弟仓库：[ywave-ai-video-mcp](https://github.com/yuanweizhang94-crypto/ywave-ai-video-mcp)。
