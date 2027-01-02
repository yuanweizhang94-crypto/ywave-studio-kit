# 一帧漫剧工坊（YWave Studio Kit）

[![Node >= 18](https://img.shields.io/badge/Node-%3E%3D18.0-22c55e)](https://nodejs.org)
[![Zero Dependencies](https://img.shields.io/badge/依赖-零外部依赖-38bdf8)](#)
[![MCP Server](https://img.shields.io/badge/MCP-11%20个可执行工具-a855f7)](#三mcp-serverclaude-code--cursor--windsurf--cline--antigravity--openclaw)
[![npm version](https://img.shields.io/npm/v/ywave-studio-kit)](https://www.npmjs.com/package/ywave-studio-kit)
[![Glama MCP Server](https://glama.ai/mcp/servers/yuanweizhang94-crypto/ywave-studio-kit/badges/score.svg)](https://glama.ai/mcp/servers/yuanweizhang94-crypto/ywave-studio-kit)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)](./LICENSE)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-yuanweizhang94-crypto-ywave-studio-kit-809b1ce2/badge.svg)](https://www.tensorblock.co/mcp/servers/github-yuanweizhang94-crypto-ywave-studio-kit-809b1ce2)


面向中文创作者与开发者的 **AI 漫剧 / 短剧全链路开源工具套件**。  
纯 Node.js ≥ 18 ESM，**零外部 npm 依赖**，开箱即用：集成了 **零依赖 SDK**、**11 工具 MCP Server**、**断点续跑批量 CLI** 以及 **AI 漫剧全链路 Agent Skill**。

> **2027-01-01 实测稳池主力矩阵（不赌波动池 · 12h 成功率 100% · 积分永不过期 · 失败全额自动退）**：
> - **Seedance 2.6 Pro 30 秒一口价稳池（`model-1797839494588339`）**：720P 满血 30s — 国内 **¥4.20/条（¥0.140/秒）**｜海外 `8.4 Cr`（**`$1.48–$1.75/条`**，`$0.049–$0.058/s`，均耗 `8.9m`）
> - **Seedance 2.6 Flash 30 秒一口价（`model-392334768842175204`）**：480P/720P — 国内 **¥1.90 / ¥2.80**｜海外 `3.8 / 5.6 Cr`（**`$0.67–$1.17`**，均耗 `4.5m`）；`4–25s` 短镜或需首尾帧/参考视频切 **`Flash 按秒`**（`model-392400771926196214`，`0.22 Cr/s` / `¥0.11/s`，均耗 `3.1m`）更省更快
> - **HappyWan 45 秒长镜稳池（`model-391156574416556714`）**：480P / 720P / 1080P — 国内 **¥3.90 / ¥5.10 / ¥6.30**｜海外 `7.8 / 10.2 / 12.6 Cr`（**`$1.38–$2.63`**，均耗 `12.3m`）
> - **15 秒临界选型法则**：`Seedance 2.6 Pro` 单镜 **≥15 秒**切 30s 一口价必省；**≤14 秒**或需参考视频走按秒。

> **在线工作台入口**：<https://yuanweizhang94-crypto.github.io/ywave-studio-kit/>  
> 无需安装即可在浏览器体验分镜拆分、两段式算力测算与模型健康度查看。
>
> **国内纯净视频官网 & 全网比价换算总表（2027-01-02 · `1 积分 = ¥1.00 人民币`）**：<https://video.imzyw.com/> ｜ [国内全网比价与 1 积分 = ¥1.00 换算总表 (`/yw-models`)](https://video.imzyw.com/yw-models)  
> **国内已开放公开直连工作台 `YWave`（`yw.ljvideo.cn`）**：[实时模型广场 (`/models`)](https://yw.ljvideo.cn/models) · [深度复刻中心 (`/deep-replication`)](https://yw.ljvideo.cn/deep-replication) · [Open v1 API 文档 (`/api-docs`)](https://yw.ljvideo.cn/api-docs) · [无限画布工作流教程 (`/help/canvas-workflow`)](https://yw.ljvideo.cn/help/canvas-workflow) · [无限画布与 18 项原生 MCP](https://video.imzyw.com/canvas-mcp)
>
> **国内 7 款核心主力模型直达（2027-01-02 实测 · `1 积分 = ¥1.00`）**：[Seedance 2.6 30s ¥4.20](https://yw.ljvideo.cn/models/model-1797839494588339) · [Seedance 2.6 Flash 30s ¥1.90/¥2.80](https://yw.ljvideo.cn/models/model-392334768842175204) · [HappyWan 45s ¥3.90/¥5.10/¥6.30](https://yw.ljvideo.cn/models/model-391156574416556714) · [Seedance 2.5 30s ¥3.00/¥4.10](https://yw.ljvideo.cn/models/model-383098755454392198) · [MAGI 2.5 1080P ¥3.50](https://yw.ljvideo.cn/models/model-396365914364173362) · [可灵 4.5 ¥0.16/¥0.47/s](https://yw.ljvideo.cn/models/model-390902319505469232) · [Seedance 2.0 Fast 15s ¥1.10](https://yw.ljvideo.cn/models/model-380964836437125373)

---

> **Global Studio (`studio.imzyw.com` · 2027-01-02 全新升级 · 21 节点画布 + `/apps` 创意应用与深度复刻中心)**：
> - **21 节点无限画布（[`/canvas`](https://studio.imzyw.com/canvas)）+ 9 套制片模板**：新增 **`Creative App`（创意应用）** 与 **`Deep Video Replica`（深度视频复刻）** 原生节点，内置 **`char_4view_to_drama`**（单图 → 16:9 角色四视图 → 3 镜短剧）与 **`deep_replica_pipeline`**（深度视频复刻 → 电影渲染 → 剪映/CapCut 导出）等 9 套模板，支持 30 并发队列与一键导出 **CapCut `.zip` / DaVinci / Premiere `.fcpxml` & `.edl`**，并可直连托管 **16 工具 Streamable HTTP MCP**（`https://studio.imzyw.com/api/mcp`）。
> - **创意应用与深度复刻中心（[`/apps`](https://studio.imzyw.com/apps)）**：内置 **13 个一键创意图片应用**（角色四视图锁 `16:9` `0.08 Cr` 起 / 电商虚拟换装 / 人脸工坊 / 商品白底与场景图）、**2 步视频深度复刻**（`0.30 Cr` 浏览器本地零上传抽帧拆解 + 6 国对白语言 `EN/RU/ZH/JA/ES/TH`）、**提示词反推优化**（`0.15 Cr`）、以及 **0 积分纯浏览器本地隐私过人脸（Privacy Face Shield，Canvas 2D，0 上传）**。
> - **海外全球线（Global Studio）统一口径**：**Google/GitHub 一键登录 · Card/Apple Pay `$5` 起（`24 Cr`）或 10 链直充 USDT/USDC `$2` 起（`10.08 Cr` / `$5 = 25 Cr`，`+5%` 赠分**：USDT TRC20/BEP20/Arbitrum/Polygon/Solana + USDC Base/Arbitrum/Polygon/Solana/BEP20），零月卡、积分永不过期、失败 100% 自动退分、支持企业开票。单模型一口价直查：**[Seedance 2.6 30s Flat ($1.48–$1.75)](https://studio.imzyw.com/models/seedance-2-6-30s-flat-rate)** · **[HappyWan 45s Flat ($1.38–$2.23)](https://studio.imzyw.com/models/happywan-45s-flat-rate)** · **[Kling 4.5 PAYG](https://studio.imzyw.com/models/kling-4-5-pay-as-you-go)** · **[MAGI 2.5 1080P ($1.24)](https://studio.imzyw.com/models/magi-2-5-1080p-flat-rate)** · **[全球比价器](https://studio.imzyw.com/tools/seedance-cost-calculator)** · **[免费视频工具箱](https://studio.imzyw.com/tools)**。

---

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

- **国内极速线（默认）**：前往 YWave 国内工作台公开模型广场 <https://yw.ljvideo.cn/models> 与 Open v1 接口文档 <https://yw.ljvideo.cn/api-docs>（全网比价与 `1 积分 = ¥1.00` 换算总表见 <https://video.imzyw.com/yw-models>）获取 Key。个人创作者免执照按量使用（¥10 起充、无月卡绑定、积分永不过期）；企业/工作室支持开具发票（税点由客户自理）；失败任务确认后 100% 自动退还积分。
- **海外全球线（Global Studio）**：设置 `YWAVE_REGION=global`，前往 <https://studio.imzyw.com/> 获取 Key（**支持 Google/GitHub 一键登录 · Card/Apple Pay `$5` 起（`24 Cr`）或 10 链直充 USDT/USDC `$2` 起（`+5%` 赠分）**，零月卡、积分永不过期、失败 100% 自动退分、支持企业发票）。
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

如需免安装直接连接海外托管 **16 工具 Streamable HTTP MCP**（共享无限画布与永不过期余额）：

```json
{
  "mcpServers": {
    "ywave-canvas": {
      "type": "http",
      "url": "https://studio.imzyw.com/api/mcp",
      "headers": {
        "Authorization": "Bearer yw_live_YOUR_ACCESS_KEY"
      }
    }
  }
}
```

#### 已注册 11 个本地 MCP 工具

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
| `YWAVE_REGION` | `cn` | `cn`（国内极速线，接口文档见 `https://yw.ljvideo.cn/api-docs`，模型广场见 `https://yw.ljvideo.cn/models`）｜ `global`（海外全球线 Global Studio `https://studio.imzyw.com/api/open/v1`） |
| `YWAVE_API_BASE` | 按 `YWAVE_REGION` 自动匹配 | 可填入任意兼容 Open v1 协议的接口地址 |
| `YWAVE_API_KEY` | 空 | 未设置时调用需鉴权接口会优雅返回中文领取与配置指引，不会崩溃 |
| `YWAVE_AUTH_MODE` | `x-api-key` | 可选 `bearer`，适配部分兼容网关的 `Authorization: Bearer` 鉴权 |

---

## 国内已开放直连工作台 `YWave (yw.ljvideo.cn/models)` · `1 积分 = ¥1.00 人民币` 核价表（2027-01-02 实测）

> **口径隔离说明**：国内线（CN，`yw.ljvideo.cn/models` & `video.imzyw.com/yw-models`，**`1 积分 = ¥1.00 人民币`**、¥10 起充永不过期、失败全额自动退、支持企业开票税点自理）与海外线（Global，`studio.imzyw.com`，积分计价，Start from `$5`：`24 Cr` Card/Apple Pay 或 `25 Cr` 10 链直充 USDT/USDC `+5%` 赠分）物理分立。日常商业排期建议锁定稳定主力池；弹性特惠池仅作高光镜头加分项。

| 模型名称（点击直达国内公开页） | Model ID | 规格 / 参考权限 | 国内线 CN（`1 积分 = ¥1.00`） | 海外线 Global (`studio.imzyw.com`) | 稳度与选型建议 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **[Seedance 2.6 Pro 30秒一口价（稳定旗舰）](https://yw.ljvideo.cn/models/model-1797839494588339)** | `model-1797839494588339` | 720P · 5–30s · 30 图 + 10 音 | **¥4.20/条**（4.20 积分） | **8.4 Cr**（`$1.48–$1.75`，`$0.049–$0.058/s`） | 稳池 100% · `8.9m` · **`≥15s` 切一口价必省** |
| **[Seedance 2.6 Flash 30秒一口价（极速主力）](https://yw.ljvideo.cn/models/model-392334768842175204)** | `model-392334768842175204` | 480P / 720P · 4–30s · 10 图 + 5 音 | **¥1.90 / ¥2.80**（1.90 / 2.80 积分） | **3.8 / 5.6 Cr**（`$0.67–$1.17`，720P `$0.033/s`） | 稳池 100% · `4.5m` · 高频日更批量主力 |
| **[HappyWan 45秒一口价（长镜稳池）](https://yw.ljvideo.cn/models/model-391156574416556714)** | `model-391156574416556714` | 480P / 720P / 1080P · 5–45s · 50 图 + 10 音 | **¥3.90 / ¥5.10 / ¥6.30** | **7.8 / 10.2 / 12.6 Cr**（`$1.38–$2.63`） | 稳池 100% · `12.3m` · 45 秒一镜到底长叙事 |
| **[Seedance 2.5 30秒一口价（稳快双保险）](https://yw.ljvideo.cn/models/model-383098755454392198)** | `model-383098755454392198` | 480P / 720P · 4–30s · 30 图 + 10 音 | **¥3.00 / ¥4.10**（3.00 / 4.10 积分） | **5.8 / 8.2 Cr**（`$1.02–$1.71`） | 稳池 100% · `8.4m` · 480P 低成本试镜 + 720P 热备 |
| **[可灵 Kling 4.5（480P / 1080P 稳池）](https://yw.ljvideo.cn/models/model-390902319505469232)** | `model-390902319505469232` | 480P / 1080P · 4–45s · 首尾帧 + 9 图 | **¥0.16 / ¥0.47/秒** | **0.232 / 0.6815 Cr/s**（`$0.041–$0.142/s`） | 稳池 100% · 免月卡按秒直出精准首尾帧 |
| **[Seedance 2.0 Fast 15秒一口价（短镜省钱）](https://yw.ljvideo.cn/models/model-380964836437125373)** | `model-380964836437125373` | 720P · 4–15s · 9 图 + 3 音 | **¥1.10/条**（1.10 积分） | **2.2 Cr**（`$0.39–$0.46`） | 稳池 100% · `5.4m` · 15 秒内极速试镜 |
| **Seedance 2.6 Flash 按秒（极速·首尾帧）** | `model-392400771926196214` | 480P / 720P · 4–30s · 5 参视 + 首尾帧 | **¥0.09 / ¥0.11/秒** | **0.18 / 0.22 Cr/s**（`$0.032–$0.046/s`） | 稳池 100% · `3.1m` · **`4–25s` 短镜/首尾帧更省更快** |
| **Seedance 2.6 Pro 按秒（含 10 段参视）** | `model-392314331259042377` | 720P · 10–30s · 30 图 + 10 视 + 10 音 | **¥0.29/秒** | **0.58 Cr/s**（`$0.102–$0.121/s`） | 稳池 100% · `7.1m` · `≤14s` 短镜或参考视频刚需 |
| **分镜生图 `YW Image 2.6 Fast`** | `model-102055135080873991` | 1K / 2K / 4K 锁脸定妆与分镜首帧 | **¥0.04 / ¥0.06 / ¥0.10** | **0.04 / 0.06 / 0.10 Cr**（`$0.007–$0.021/张`） | 稳池 100% · `0.4m` · 先锁脸再批量出视频 |
| *[MAGI 2.5 特惠按次（1080P · 30秒全参）](https://yw.ljvideo.cn/models/model-396365914364173362)* | `model-396365914364173362` | *原生 1080P · 4–30s · 首尾帧 + 50 图/10 视/10 音* | *¥3.50/条（3.50 积分）* | *7.0 Cr（`$1.24–$1.46`）* | *弹性特惠池 · `6.3m` · 供给随上游波段浮动* |

---

## 2027 Provider Cost Benchmark & 15-Second Break-Even Rule (Global · Audited Jan 1, 2027)

For teams deploying on `YWAVE_REGION=global` (`https://studio.imzyw.com/`), here is the **2027-01-01** audited comparison against major overseas metered video APIs (full audit: **[Seedance 2.6 API Pricing 2027](https://gpt.imzyw.com/guides/seedance-2-6-api-pricing-2027-genmagic-poyo-fal-ai-vs-ywave.html)** · **[Hashnode Breakdown](https://ywaveai.hashnode.dev/cutting-30-second-seedance-2-6-api-bills-by-80-the-15-second-break-even-rule-2027-provider-benchmark)**):

| Provider (30s · 720P) | Seedance 2.6 Flagship / Pro | Seedance 2.6 Flash | 30 × 30s Episode (720P) | Credit Expiry & Key Terms |
| :--- | :--- | :--- | :--- | :--- |
| **GenMagic (`genmagic.co`)** | `$0.246/s` (`$7.38/30s`) | `$0.099/s` (`$2.97/30s`) | `$221.40` | Metered PAYG · Fast interactive queue |
| **PoYo (`poyo.ai`)** | `$0.253/s` (`$7.59/30s`) | `$0.102/s` (`$3.06/30s`) | `$227.70` | Metered prepaid · Fast interactive queue |
| **WaveSpeedAI / fal.ai** | `$0.342–$0.505/s` (`$10.26–$15.15/30s`) | `$0.072–$0.203/s` (`$2.16–$6.09/30s`) | `$307.80–$454.50` | **fal.ai prepaid credits expire after 365 days** · Low-latency US cloud SLA |
| **YWave Global Studio (`studio.imzyw.com`)** | **`$1.48–$1.75`** (`8.4 Cr` flat · `$0.049–$0.058/s`) | **`$0.99–$1.17`** (`5.6 Cr` flat · `$0.033–$0.039/s`, 480P `$0.67–$0.79`) | **`$44.50–$52.50`** Pro Flat (`$29.67` Flash Flat) | **`$5` Trial (`24 Cr` Card / `25 Cr` 10-chain USDT/USDC `+5%`) · Never expires · 100% auto-refund · Business invoices · 16-Tool Hosted MCP (`/api/mcp`)** |

- **15-Second Break-Even Rule**: On YWave Global, `Seedance 2.6 Pro` breaks even internally at `8.4 / 0.58 = 14.48s` (`≥15s` → 30s Flat always wins; `≤14s` or reference videos → Per-Sec); against GenMagic/PoYo, flat-rate already saves past **`6–7s`**. For `Seedance 2.6 Flash`, `4–25s` shorts run cheaper and faster on `Flash Per-Sec` (`0.22 Cr/s`, `3.1m` avg), switching to `Flash Flat` at `26–30s`.
- **Objective Latency Boundary**: YWave flat-rate pools use asynchronous batch queues (**`3–12m` avg**) and are **not suited for `<60s` real-time synchronous apps or US data-residency requirements** — for sub-minute sync UX or US cloud SLA, pick **`fal.ai`** or official cloud APIs.

---

## 配套可视化平台联动

如果你希望在图形界面完成分镜编排、节点串联、创意应用或视频深度复刻，可直接打开：

- **海外全球线（Global Studio） · 21 节点无限画布 + 9 套制片模板（含 `char_4view_to_drama` 与 `deep_replica_pipeline`）**：<https://studio.imzyw.com/canvas>
- **海外全球线（Global Studio） · 创意应用与深度复刻中心（13 个一键应用 `0.08 Cr` 起 · 2 步深度复刻 `0.30 Cr` · 0 积分本地过人脸）**：<https://studio.imzyw.com/apps>
- **海外全球线（Global Studio） · YWave Global Studio 主站（Card `$5` 起 / 10 链直充 USDT/USDC `$2` 起 `+5%`）**：<https://studio.imzyw.com/>
- **国内极速线 · YWave 实时模型广场（`1 积分 = ¥1.00`）**：<https://yw.ljvideo.cn/models>
- **国内极速线 · 深度复刻中心**：<https://yw.ljvideo.cn/deep-replication>
- **国内极速线 · Open v1 API 开发文档**：<https://yw.ljvideo.cn/api-docs>
- **国内极速线 · 无限画布实战工作流教程**：<https://yw.ljvideo.cn/help/canvas-workflow>
- **国内极速线 · 全网比价与 `1 积分 = ¥1.00` 换算总表**：<https://video.imzyw.com/yw-models>
- **国内极速线 · 无限画布与 18 项原生 MCP 入口**：<https://video.imzyw.com/canvas-mcp>
- **国内极速线 · 全网 AI 视频平台透明比价台**：<https://video.imzyw.com/compare>

---

## 示范工程与本地测试

- 示范 4 镜竖屏漫剧工程：[`examples/storyboard.sample.json`](./examples/storyboard.sample.json)
- 单元测试（使用本地 Mock HTTP 服务，覆盖全部接口、断点续跑批量流水线与 MCP stdio 双协议）：

```bash
npm test
```

---

## 2027 实战教程与权威基准入口

- [2027 海外视频 API 竞品价差与 15 秒临界法则实测（GenMagic vs PoYo vs fal.ai vs YWave Global Studio）](https://gpt.imzyw.com/guides/seedance-2-6-api-pricing-2027-genmagic-poyo-fal-ai-vs-ywave.html)
- [Hashnode Engineering Article: Cutting 30-Second Seedance 2.6 API Bills by 80% & The 15-Second Break-Even Rule](https://ywaveai.hashnode.dev/cutting-30-second-seedance-2-6-api-bills-by-80-the-15-second-break-even-rule-2027-provider-benchmark)
- [2027 AI 漫剧产线终极实测：稳定高速 30 秒一口价（Seedance 2.6 Flash ¥1.90 起）+ 无限画布一键导剪映草稿](https://gpt.imzyw.com/guides/ai-video-stable-fast-30s-flat-rate-infinite-canvas-jianying-2027.html)
- [YWave AI 视频国内公开价目表与预算算账器（零月卡永不过期 · 支持企业开票）](https://ai.gptyw.pro/video.html)
- [免费开源剪映 5.x/6.x & DaVinci Resolve 草稿生成 MCP（imzyw/jianying-capcut-draft-mcp）](https://github.com/imzyw/jianying-capcut-draft-mcp)
- [YWave Global Studio 海外英文/俄语 21 节点画布、`/apps` 创意应用与 16 工具托管 MCP（Start from $5 · 24 Cr Card / 25 Cr 10 链直充 USDT/USDC `+5%`）](https://studio.imzyw.com/)
- [YWave Global Studio 创意应用与深度复刻中心（13 个一键应用 · 2 步深度复刻 · 0 积分本地过人脸）](https://studio.imzyw.com/apps)
- [ComfyUI 官方自定义节点（ComfyUI-YWave · 已上架 Comfy Registry）](https://github.com/yuanweizhang94-crypto/ComfyUI-YWave)
- [n8n 自动化 AI 视频工作流模板（ywave-n8n-video-workflows）](https://github.com/yuanweizhang94-crypto/ywave-n8n-video-workflows)

## 协议与致谢

本项目采用 [MIT License](./LICENSE) 开源。  
英文定价对比与海外 MCP 工具另见兄弟仓库：[ywave-ai-video-mcp](https://github.com/yuanweizhang94-crypto/ywave-ai-video-mcp)、[ComfyUI-YWave](https://github.com/yuanweizhang94-crypto/ComfyUI-YWave)、[ywave-n8n-video-workflows](https://github.com/yuanweizhang94-crypto/ywave-n8n-video-workflows)。
