<div align="center">

<img src="./resources/icon.png" alt="Antigravity Lite Sync Logo" width="84" height="84" />

# Antigravity Lite Sync `v2.0`

**零风控 · 百倍脱水 · 多客户端 AI 编程聊天实时同步与无损换号交接工具**  
*Zero-intrusion, policy-safe, ultra-lightweight real-time chat sync & lossless cross-account / cross-client handoff.*

<p>
  <a href="./CHANGELOG.md"><img src="https://img.shields.io/badge/Version-v2.0.0-0284c7?style=flat-square" alt="Version v2.0.0" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-38bdf8?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Policy--Safe-Zero%20Intrusion-34d399?style=flat-square" alt="Zero Intrusion" />
  <img src="https://img.shields.io/badge/Clients-Antigravity%20%7C%20Claude%20Code%20%7C%20Codex%20%7C%20WorkBuddy%20%7C%20Muse-818cf8?style=flat-square" alt="Multi-Client" />
</p>

[🆕 v2.0 更新亮点](#-v20-重磅更新亮点) · [📸 实拍界面](#-界面预览) · [✨ 独家优势](#-为什么选它对比其他插件独有的-6-大优势) · [📖 使用教程](#-完整使用教程) · [🛡 零风控红线](#-安全与零风控红线)

</div>

---

## 💡 项目简介

在日常使用 **Antigravity、Claude Code、OpenAI Codex CLI、WorkBuddy、Muse** 等 AI 编程工具做项目时，你一定遇到过这些痛点：
- 换账号、换电脑或重装系统后，之前的长对话和大型工程上下文全断了；
- 用传统全量备份插件，结果把几百 MB 的 `.apk` / `.stl` / `.mp4` / 录屏 / 数据包一股脑全复制进网盘，瞬间吃掉 **1~5 GB** 空间；
- 强行修改 IDE 内部数据库（`state.vscdb` / `.db`），换号后反而触发 `API Error 500: trajectory not found`，甚至有触碰客户端风控的风险。

**Antigravity Lite Sync** 用最克制、最稳健的方式彻底解决这些问题：  
**纯本地只读监听 → 实时脱水存成干净 Markdown（大文件只记路径，绝不复制本体） → 一键智能无损换号/跨客户端续聊。**

---

## 🆕 v2.0 重磅更新亮点

完整更新记录请见 [CHANGELOG.md](./CHANGELOG.md)：
- **🖥️ 新增零依赖本地可视化控制台**：完美适配 **Antigravity 2.0 独立桌面版**与所有终端用户，双击无黑框打开清爽暗色面板，支持 Markdown 排版阅读（代码块/附件路径表格）与原文一键切换。
- **⚙️ 新增清爽图形化设置抽屉**：在控制台点右上角 `⚙ 设置` 即可直观修改备份目录、客户端勾选、导入阈值等，保存即热生效，后台静默进程自动同步配置。
- **🧹 精准过滤内部子代理噪音**：自动过滤 `browser` / `research` 等无用户发言的内部子代理日志，让会话栏 100% 干净。
- **📦 新增会话「归档」与「删除」**：支持一键归档与查看已归档列表；删除仅移除本地备份并加入忽略名单，**绝不触碰原客户端任何数据**。

---

## 📸 界面预览

### 1. 多客户端同步主界面 & ⚡ 一键智能换号导入
> 支持 5 大客户端筛选、时间分组、悬停归档/删除、清爽 Markdown 排版预览（含大工程触碰项目文件清单与附件路径表格），以及右上角一键智能换号导入。

<div align="center">
  <img src="./docs/screenshots/dashboard-preview.png" alt="Antigravity Lite Sync v2 Dashboard" width="95%" />
</div>

### 2. 清爽图形化 `⚙ 设置` 抽屉（开箱即用，改完热生效）
> 默认已是全自动最优配置，如需指向 OneDrive / 坚果云 / iCloud 或微调客户端与阈值，点开抽屉保存即可立即热重载。

<div align="center">
  <img src="./docs/screenshots/settings-drawer.png" alt="Antigravity Lite Sync v2 Settings Drawer" width="95%" />
</div>

---

## ✨ 为什么选它？（对比其他插件独有的 6 大优势）

| 核心维度 | 传统整包同步插件 | 手动 CLI 导出 / ZIP 迁移脚本 | **Antigravity Lite Sync（本项目）** |
| :--- | :---: | :---: | :--- |
| **大文件 / 数据包处理** | 整包复制上传，动辄 **1~5 GB** | 手动打包，体积臃肿 | **百倍脱水**：只记原路径与体积，绝不复制本体（实测真实记录仅占 **1.85 MB**，跳过 **605 MB+** 大包） |
| **零风控与本体稳定性** | 需改 `state.vscdb` / 重建索引，易报 `500 trajectory not found` | 需读内部 `.db` | **绝对零风控**：纯本地只读、零联网、零注入、硬编码屏蔽所有 `auth`/`token`/`cred`/`models.json`/`.db` |
| **多客户端统一支持** | 仅支持单一客户端 | 仅支持单一客户端 | **一库通吃 5+ 主流客户端**：自动探测 Antigravity / Claude Code / Codex CLI / WorkBuddy / Muse，支持**跨客户端自由互导** |
| **大型工程无损交接** | 换号易失效，或硬截断丢细节 | 需手动翻文件粘贴 | **大工程增强**：自动追踪本会话**修改/查阅过的项目文件清单**；**⚡ 一键智能导入**自动识别长短对话（超长工程自动切无截断交接文件） |
| **多设备网盘防冲突** | `.db` / 索引极易冲突损坏 | 无自动合并机制 | **磁盘自愈索引**：每条对话独立 `.md`，放 OneDrive / 坚果云 / iCloud 即使 `index.json` 冲突或被删也能 100% 自动找回 |
| **使用门槛与形态** | 需配云端 OAuth，步骤繁琐 | 需手敲命令开黑框 | **三形态开箱即用**：IDE 扩展（`.vsix`）+ 无黑框静默后台 + 本地 Web 可视化控制台 & 零依赖 CLI |

---

## 🧭 支持的客户端

| 客户端 | 本地只读数据源 | 零风控隔离保障 |
| :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.../transcript*.jsonl` | 绝不碰本体、`state.vscdb`、`.db`，自动过滤内部子代理噪音 |
| **Claude Code** | `~/.claude/projects/<project>/*.jsonl` | 严禁读取 `.credentials.json` 或登录态 |
| **OpenAI Codex CLI** | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | 严禁读取 `auth.json` / API Key，自动过滤 `<environment_context>` 噪音 |
| **WorkBuddy / CodeBuddy** | `%APPDATA%/CodeBuddyExtension/Data` / `~/.workbuddy/` | 硬编码屏蔽 `models.json`、`token*`、`auth*` |
| **Muse** | `~/agents/*/sessions/*.jsonl` / `$MUSE_AGENTS_DIR` | 纯只读追加日志，跳过索引文件 |
| **自定义 / 未来新客户端** | 设置中 `sourceDirs` 任意追加路径 | 宽松多格式容错解析，抗官方改版 |

---

## 📖 完整使用教程

### 场景 A：Antigravity 2.0 独立桌面版 / 多客户端通用（推荐）
1. **克隆并编译（仅需 Node.js 18+）**：
   ```bash
   git clone https://github.com/wwh1314666/antigravity-lite-sync.git
   cd antigravity-lite-sync
   npm install && npm run compile
   ```
2. **打开可视化控制台（无黑框）**：
   - **Windows**：直接双击 `cli/open-dashboard.vbs`（自动后台启动并打开 `http://127.0.0.1:3899`，重复双击自动复用不报错）。
   - **macOS / Linux**：运行 `node cli/dashboard.js` 后访问 `http://127.0.0.1:3899`。
3. **（可选）开启纯后台静默守护**：
   - Windows 双击 `cli/start-silent.vbs` 即可无黑框静默同步（停止请双击 `cli/stop-silent.bat`）。
4. **换新账号 / 换客户端 2 步无缝续聊**：
   - **第 1 步**：在控制台点右上角 `⚙ 设置` → 把「备份目录」指向你的网盘同步目录（如 OneDrive / 坚果云 / iCloud）或旧备份文件夹。
   - **第 2 步**：在左侧选中任意历史对话，点击右上角 **⚡ 一键智能换号导入**：
     - 普通对话自动复制完整全文，切到新账号对话框 **`Ctrl+V` 发送**即可；
     - 数万字大型工程自动生成无截断交接文件（`handoff/*.md`）并复制分段通读引导语，切到新账号 **`Ctrl+V` 发送**即可零遗漏续接。

### 场景 B：作为 IDE 插件安装（VS Code / Cursor / Windsurf / 旧版 Antigravity IDE）
1. 从 [Releases](https://github.com/wwh1314666/antigravity-lite-sync/releases) 下载 `antigravity-lite-sync-2.0.0.vsix`（或在本地运行 `npm run package` 1 秒打包）。
2. 在左侧扩展面板点击右上角 `...` → **从 VSIX 安装 (Install from VSIX...)** → 选中 `.vsix` 文件。
3. 装完即自动在后台静默运行，点击右下角状态栏 **`AGY Sync`** 或左侧羽毛图标即可浏览历史与一键换号导入。

### 场景 C：纯终端 CLI（适合 Claude Code CLI / Codex CLI / Muse 重度终端用户）
```bash
# 执行一次全客户端增量同步
node cli/sync.js

# 后台静默实时监听
node cli/sync.js --watch

# 指定自定义备份目录
node cli/sync.js --watch --out /path/to/your/sync-folder
```

---

## 🛡 安全与零风控红线

- **100% 纯本地运行**：不含任何网络请求代码，不上传、不遥测、不联网。
- **纯只读访问**：绝不向任何客户端的数据目录写入哪怕 1 个字节，绝不注入客户端进程。
- **敏感文件硬编码黑名单**：自动跳过 `auth*`、`token*`、`cred*`、`secret*`、`key*`、`models.json`、`settings.json`、`config.json`、`state.vscdb`、`*.sqlite*`、`*.db*`、`*.env*`。

---

## 📄 License

Distributed under the [MIT License](./LICENSE). 如果这个工具帮到了你，欢迎点一个 **⭐ Star**！
