<div align="center">

<img src="./resources/icon.png" alt="Antigravity Lite Sync Logo" width="84" height="84" />

# Antigravity Lite Sync

**零风控 · 百倍脱水 · 多客户端 AI 编程聊天实时同步与无损换号交接工具**  
*Zero-intrusion, policy-safe, ultra-lightweight real-time chat sync & lossless cross-account / cross-client handoff.*

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-38bdf8?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Policy--Safe-Zero%20Intrusion-34d399?style=flat-square" alt="Zero Intrusion" />
  <img src="https://img.shields.io/badge/VSIX%20Size-~47%20KB-fbbf24?style=flat-square" alt="Lightweight" />
  <img src="https://img.shields.io/badge/Clients-Antigravity%20%7C%20Claude%20Code%20%7C%20Codex%20%7C%20WorkBuddy%20%7C%20Muse-818cf8?style=flat-square" alt="Multi-Client" />
</p>

[✨ 核心优势](#-为什么选它对比其他插件独有的-6-大优势) · [📸 实拍界面](#-界面预览) · [🧭 支持的客户端](#-支持的客户端) · [🚀 30秒上手](#-快速开始30-秒开箱即用) · [🛡 零风控红线](#-安全与零风控红线)

</div>

---

## 💡 项目简介

在日常使用 **Antigravity、Claude Code、OpenAI Codex CLI、WorkBuddy、Muse** 等 AI 编程工具做项目时，你一定遇到过这些痛点：
- 换账号、换电脑或重装系统后，之前的长对话和工程上下文全断了；
- 用传统全量备份插件，结果把几百 MB 的 `.apk` / `.stl` / `.mp4` / 录屏 / 数据包一股脑全复制进网盘，瞬间吃掉 **1~5 GB** 空间；
- 强行修改 IDE 内部数据库（`state.vscdb` / `.db`），换号后反而触发 `API Error 500: trajectory not found`，甚至有触碰客户端风控的风险。

**Antigravity Lite Sync** 用最克制、最稳健的方式彻底解决这些问题：  
**纯本地只读监听 → 实时脱水存成干净 Markdown（大文件只记路径，绝不复制本体） → 一键智能无损换号/跨客户端续聊。**

---

## 📸 界面预览

> 下图为内置**零依赖本地可视化控制台**实拍效果（演示数据）：支持 5 大客户端标签筛选、实时全文搜索、大工程触碰文件清单预览，以及点击右上角 **⚡ 一键智能换号导入**。

<div align="center">
  <img src="./docs/screenshots/dashboard-preview.png" alt="Antigravity Lite Sync Dashboard Preview" width="95%" />
</div>

---

## ✨ 为什么选它？（对比其他插件独有的 6 大优势）

| 核心维度 | 传统整包同步插件 | 手动 CLI 导出 / ZIP 迁移脚本 | **Antigravity Lite Sync（本项目）** |
| :--- | :---: | :---: | :--- |
| **大文件 / 数据包处理** | 整包复制上传，动辄 **1~5 GB** | 手动打包，体积臃肿 | **百倍脱水**：只记原路径与体积，绝不复制本体（实测 79 条对话仅占 **2.05 MB**，跳过 **925 MB** 大包） |
| **零风控与本体稳定性** | 需改 `state.vscdb` / 重建索引，易报 `500 trajectory not found` | 需读内部 `.db` | **绝对零风控**：纯本地只读、零联网、零注入、硬编码屏蔽所有 `auth`/`token`/`cred`/`models.json`/`.db` |
| **多客户端统一支持** | 仅支持单一客户端 | 仅支持单一客户端 | **一库通吃 5+ 主流客户端**：自动探测 Antigravity / Claude Code / Codex CLI / WorkBuddy / Muse，支持**跨客户端自由互导** |
| **大型工程无损交接** | 换号易失效，或硬截断丢细节 | 需手动翻文件粘贴 | **大工程增强**：自动追踪本会话**修改/查阅过的项目文件清单**；**⚡ 一键智能导入**自动识别长短对话（超长工程自动切无截断交接文件） |
| **多设备网盘防冲突** | `.db` / 索引极易冲突损坏 | 无自动合并机制 | **磁盘自愈索引**：每条对话独立 `.md`，放 OneDrive / 坚果云 / iCloud 即使 `index.json` 冲突或被删也能 100% 自动找回 |
| **使用门槛与形态** | 需配云端 OAuth，步骤繁琐 | 需手敲命令开黑框 | **三形态开箱即用**：VS Code/Cursor 扩展（`.vsix`）+ Windows 无黑框静默后台 + 本地 Web 控制台 & 零依赖 CLI |

---

## 🧭 支持的客户端

默认 **`auto` 全自动探测**，无需手动填路径，装上就能同步你电脑上所有已安装的客户端：

| 客户端 | 本地只读数据源 | 零风控隔离保障 |
| :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.../transcript*.jsonl` | 绝不碰本体、`state.vscdb`、`.db` |
| **Claude Code** | `~/.claude/projects/<project>/*.jsonl` | 严禁读取 `.credentials.json` 或登录态 |
| **OpenAI Codex CLI** | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | 严禁读取 `auth.json` / API Key，自动过滤 `<environment_context>` 噪音 |
| **WorkBuddy / CodeBuddy** | `%APPDATA%/CodeBuddyExtension/Data` / `~/.workbuddy/` | 硬编码屏蔽 `models.json`、`token*`、`auth*` |
| **Muse** | `~/agents/*/sessions/*.jsonl` / `$MUSE_AGENTS_DIR` | 纯只读追加日志，跳过索引文件 |
| **自定义 / 未来新客户端** | 设置中 `sourceDirs` 任意追加路径 | 宽松多格式容错解析，抗官方改版 |

---

## ⚙ 工作原理

```mermaid
flowchart LR
    A["Antigravity / Claude Code / Codex / WorkBuddy / Muse"] -->|"纯只读监听（绝不碰本体与凭据）"| B["多客户端脱水引擎"]
    B -->|"纯文字 + 触碰项目文件清单"| C["sessions/*.md（仅数 MB）"]
    B -->|"大文件/数据包仅记录路径"| C
    C -->|"OneDrive / 坚果云 / iCloud / Git"| D["换新账号 / 换电脑 / 换客户端"]
    D -->|"⚡ 一键智能导入（自动匹配剪贴板或无截断交接文件）"| E["新对话 100% 无缝续聊"]
```

---

## 🚀 快速开始（30 秒开箱即用）

### 方式一：IDE 扩展插件 `.vsix`（VS Code / Cursor / Windsurf / 旧版 Antigravity IDE）
1. 从 [Releases](https://github.com/wwh1314666/antigravity-lite-sync/releases) 下载 `antigravity-lite-sync-1.0.0.vsix`（或克隆仓库执行 `npm run package` 1 秒本地构建）。
2. 在左侧扩展面板点击右上角 `...` → **从 VSIX 安装 (Install from VSIX...)** → 选中 `.vsix` 文件。
3. 装完即自动在后台静默同步，点击右下角状态栏 **`AGY Sync`** 或左侧羽毛图标即可预览与一键换号导入。

### 方式二：Antigravity 2.0 独立客户端 / Windows 无黑框后台 + 可视化控制台
```bash
git clone https://github.com/wwh1314666/antigravity-lite-sync.git
cd antigravity-lite-sync
npm install && npm run compile
```
- **无黑框静默后台同步**：双击 `cli/start-silent.vbs`（停止请双击 `cli/stop-silent.bat`）。
- **打开可视化控制台**：双击 `cli/open-dashboard.bat`（自动打开 `http://127.0.0.1:3899`，即上方截图界面）。

### 方式三：纯终端 CLI（适合只用 Claude Code CLI / Codex CLI / Muse 的开发者）
```bash
# 执行一次全客户端增量同步
node cli/sync.js

# 后台静默实时监听
node cli/sync.js --watch

# 指定网盘同步目录（如 OneDrive / 坚果云 / iCloud）
node cli/sync.js --watch --out /path/to/your/sync-folder
```

---

## 🛡 安全与零风控红线

- **100% 纯本地运行**：不含任何网络请求代码，不上传、不遥测、不联网。
- **纯只读访问**：绝不向任何客户端的数据目录写入哪怕 1 个字节，绝不注入客户端进程。
- **敏感文件硬编码黑名单**：自动跳过 `auth*`、`token*`、`cred*`、`secret*`、`key*`、`models.json`、`settings.json`、`config.json`、`state.vscdb`、`*.sqlite*`、`*.db*`、`*.env*`。

---

## 🗺 Roadmap

- [x] Antigravity / Claude Code / Codex CLI / WorkBuddy / Muse 多客户端统一适配
- [x] 大工程触碰项目文件自动追踪 + ⚡ 一键智能无损换号导入
- [x] 网盘多机同步磁盘自愈索引
- [x] IDE 扩展（`.vsix`）+ Windows 无黑框后台 + 本地 Web 控制台 + 零依赖 CLI
- [ ] 支持更多新兴 AI 编程客户端适配器（欢迎 PR）

---

## 📄 License

Distributed under the [MIT License](./LICENSE). 如果这个工具帮到了你，欢迎点一个 **⭐ Star**！
