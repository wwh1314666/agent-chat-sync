# Antigravity Lite Sync

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Policy Safe](https://img.shields.io/badge/Policy--Safe-Zero%20Intrusion-brightgreen.svg)](#安全与零风控红线)
[![Multi-Client](https://img.shields.io/badge/Clients-Antigravity%20%7C%20Claude%20Code%20%7C%20Codex%20%7C%20WorkBuddy%20%7C%20Muse-purple.svg)](#支持的客户端)
[![Lightweight](https://img.shields.io/badge/VSIX%20Size-45%20KB-orange.svg)](#安装与使用)

> **一个真正“开箱即用、零风控、不占空间”的多客户端 AI 编程聊天实时备份与无损换号交接工具。**  
> 只要开着 IDE 就在后台默默把聊天文字存成干净的 Markdown（大文件与数据包**只记原路径、绝不复制本体**），换账号或换客户端只需点一下 **⚡ 智能一键导入**，连数万字的大型工程都能完整无损续聊。
>
> **Zero-intrusion, policy-safe, ultra-lightweight real-time chat sync & lossless cross-account / cross-client handoff for Antigravity, Claude Code, Codex CLI, WorkBuddy & Muse.**

---

## 为什么选择它？（对比其他插件我们独有的 6 大优势）

市面上的聊天备份工具通常有三大硬伤：**① 整包搬运吃掉几个 GB 空间；② 修改 IDE 内部数据库导致换号报 `trajectory not found` 甚至触发风控；③ 只能手动单次导出，不支持跨客户端与大工程无损交接。**

| 核心维度 | 传统整包同步插件 | 手动 CLI 导出 / 迁移脚本 | **Antigravity Lite Sync（本项目）** |
| :--- | :---: | :---: | :--- |
| **大文件 / 数据包处理** | 整包复制上传，动辄 **1~5 GB** | 手动打包 `.zip`，体积臃肿 | **百倍脱水**：只记原路径与体积，绝不复制大文件本体（实测 79 条对话仅占 **2.04 MB**，跳过 **924.9 MB** 冗余大包） |
| **客户端风控与稳定性** | 需改 `state.vscdb` / 重建索引，易报 `500 trajectory not found` | 部分需读内部 `.db` | **绝对零风控**：纯本地只读、零联网、零注入、硬编码屏蔽所有 `auth`/`token`/`cred`/`models.json`/`.db` |
| **多客户端统一支持** | 仅支持单一客户端 | 仅支持单一客户端 | **一库通吃 5+ 主流客户端**：自动探测 Antigravity / Claude Code / Codex CLI / WorkBuddy / Muse，支持**跨客户端自由互导** |
| **大型工程无损换号交接** | 换号易失效，或直接截断丢细节 | 需手动翻文件复制 | **大工程交接增强**：自动追踪本会话**修改/查阅过的项目文件清单**；**⚡ 一键智能导入**自动识别长短对话（大工程自动切无截断交接文件防漏细节） |
| **多设备网盘同步防冲突** | `.db` / 索引极易冲突损坏 | 无自动合并机制 | **磁盘自愈索引**：每条对话独立 `.md`，放 OneDrive / 坚果云 / iCloud 即使 `index.json` 冲突或被删也能 100% 自动找回 |
| **使用门槛与运行形态** | 配置繁琐、需云端 OAuth 授权 | 需手敲命令、开命令行黑框 | **零配置开箱即用**：IDE 打开自动后台静默守护（无黑框），同时附带零依赖独立 CLI 照顾纯终端用户 |

---

## 支持的客户端

默认 **`auto` 全自动探测**，无需手动填路径，装上就能同步你电脑上所有已安装的客户端：

| 客户端 | 本地只读数据源 | 零风控隔离保障 |
| :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.../transcript*.jsonl` | 绝不碰本体、`state.vscdb`、`.db` |
| **Claude Code** | `~/.claude/projects/<project>/*.jsonl` | 严禁读取 `.credentials.json` 或登录态 |
| **OpenAI Codex CLI** | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | 严禁读取 `auth.json` 或 API Key，自动过滤 `<environment_context>` 噪音 |
| **WorkBuddy / CodeBuddy** | `%APPDATA%/CodeBuddyExtension/Data` / `~/.workbuddy/` | 硬编码屏蔽 `models.json`、`token*`、`auth*` |
| **Muse** | `~/agents/*/sessions/*.jsonl` / `$MUSE_AGENTS_DIR` | 纯只读追加日志，跳过索引文件 |
| **自定义 / 未来新客户端** | 设置中 `sourceDirs` 任意追加路径 | 宽松多格式容错解析，抗官方改版 |

---

## 核心亮点细节

1. **⚡ 懒人一键智能换号/跨端导入（不用做选择题）**
   - 悬停侧边栏任意历史对话，点击 **闪电图标**（或点击右下角状态栏 `AGY Sync` 打开快捷菜单）：
     - **普通对话**：自动将完整无删减对话 + 触碰文件清单复制到剪贴板，切到新账号/新客户端 `Ctrl+V` 即聊；
     - **大型超长工程对话**：自动切换为**无截断完整交接文件模式**（`handoff/*.md`），并自动复制带“分段通读 + 核对修改文件清单”的引导语，避免数万字工程交接缺胳膊少腿。
2. **🛠 大工程触碰文件自动追踪**
   - 无需开启繁杂的工具日志，默认自动从工具调用（含 `edit_file`、`write_file`、Claude `Edit`、Codex `apply_patch` 等）中去重提取**本会话修改/创建过的项目文件**与**查阅过的核心文件**，直接列在 Markdown 顶部，新号 AI 瞬间掌握工程全貌。
3. **📅 侧边栏按时间智能分组 + 全文/按客户端秒搜**
   - 自动按 **今天 / 昨天 / 近 7 天 / 更早** 折叠归档；搜索框支持同时检索标题、正文、项目路径与客户端名称（如直接搜 `codex` 或 `claude`）。

---

## 安全与零风控红线

- **100% 纯本地运行**：不含任何网络请求代码，不上传、不遥测、不联网。
- **纯只读访问**：绝不向任何客户端的数据目录写入哪怕 1 个字节，绝不注入客户端进程。
- **敏感文件硬编码黑名单**：自动跳过 `auth*`、`token*`、`cred*`、`secret*`、`key*`、`models.json`、`settings.json`、`config.json`、`state.vscdb`、`*.sqlite*`、`*.db*`、`*.env*`。

---

## 安装与使用

### 方式一：安装 IDE 扩展 `.vsix`（推荐，支持 Antigravity / VS Code / Cursor / Windsurf）
1. 从 GitHub Releases 下载 `antigravity-lite-sync-1.0.0.vsix`（或克隆仓库运行 `npm run package` 1 秒本地构建）。
2. 在左侧扩展面板点击右上角 `...` → **从 VSIX 安装 (Install from VSIX...)** → 选中 `.vsix` 文件。
3. **装完即生效！** 随 IDE 自动后台静默同步，点击右下角状态栏 `AGY Sync` 或左侧羽毛图标即可随时预览与一键换号导入。

### 方式二：零依赖独立 CLI（适合纯终端 Claude Code / Codex / Muse 用户）
```bash
npm install
npm run compile

# 执行一次全客户端增量同步
node cli/sync.js

# 后台静默实时监听
node cli/sync.js --watch

# 指定网盘同步目录（如 OneDrive / 坚果云 / iCloud）
node cli/sync.js --watch --out /path/to/your/sync-folder
```

---

## 源码极速构建（零外网打包依赖，1 秒出包）

```bash
npm install
npm run package
```

---

## License

[MIT](./LICENSE)
