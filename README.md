# Antigravity Lite Sync

> **零侵入 · 零风控 · 脱水轻量 · 跨账号/跨客户端无缝续聊**的多端 AI 编程聊天记录实时同步工具。  
> **Zero-intrusion, policy-safe, ultra-lightweight real-time chat sync & seamless cross-account / cross-client handoff for Antigravity, Claude Code, Codex CLI, WorkBuddy & Muse.**

---

## Supported Clients / 支持的客户端（自动探测，零配置开箱即用）

| Client / 客户端 | Local Read-Only Source / 本地只读数据源 | Policy-Safe Guarantee / 零风控保障 |
| :--- | :--- | :--- |
| **Antigravity** | `~/.gemini/antigravity/brain/*/.../transcript*.jsonl` | Never touches `state.vscdb` or app binaries |
| **Claude Code** | `~/.claude/projects/<project>/*.jsonl` | Never reads `.credentials.json` or tokens |
| **OpenAI Codex CLI** | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | Never reads `auth.json` or API keys |
| **WorkBuddy / CodeBuddy** | `%APPDATA%/CodeBuddyExtension/Data` / `~/.workbuddy/` | Hard-blocks `models.json`, `token*`, `auth*` |
| **Muse** | `~/agents/*/sessions/*.jsonl` / `$MUSE_AGENTS_DIR` | Append-only read of session logs only |
| **Custom / Future Clients** | Any custom path in `sourceDirs` | Loose JSONL/JSON parser, future-proof |

---

## Why This Tool? / 为什么做这个工具？

1. **Zero Risk & Zero Intrusion（绝对零风控、绝不碰本体）**
   - 100% local, **zero network requests**, **zero process injection**, **zero database modification**.
   - Hard-coded sensitive file blacklist blocks `auth*`, `token*`, `cred*`, `secret*`, `models.json`, `settings.json`, `state.vscdb`, `*.db*`, `*.env*`.
2. **100x Lighter Dehydrated Sync（脱水轻量，绝不复制大包）**
   - Saves clean Markdown transcripts in real time while recording **only original file paths & sizes** for heavy binaries (`.apk`, `.stl`, `.mp4`, `.docx`, recordings, datasets).
   - Real-world benchmark: **69 sessions → 2.59 MB** backup while skipping **1.09 GB+** of binary assets.
3. **Large-Project Lossless Handoff（大型工程无损换号/跨端交接）**
   - Automatically tracks and lists **Modified / Read project files** at the top of each Markdown transcript.
   - **One-Click Smart Handoff (`⚡`)**:
     - Regular chats → copies full text directly to clipboard (`Ctrl+V` in new account/client).
     - Large/long engineering sessions → automatically switches to **untruncated handoff file mode** (`handoff/*.md`) and copies a guided prompt so the new AI reads everything without missing details.
4. **Cloud-Drive Friendly Self-Healing Index（网盘多机同步防冲突）**
   - Point your backup directory to OneDrive / iCloud / Nutstore / private Git.
   - Even if `index.json` is deleted or conflicted, all `sessions/*.md` files are automatically recovered.

---

## Installation & Usage / 安装与使用

### Option 1: IDE Extension (`.vsix`) — Recommended
Works in **Antigravity, VS Code, Cursor, Windsurf**:
1. Download `antigravity-lite-sync-1.0.0.vsix` from GitHub Releases (or build locally via `npm run package`).
2. Open Extensions panel → `...` → **Install from VSIX...** → select the `.vsix` file.
3. Done! It runs silently whenever your IDE is open (no terminal popup). Click the bottom status bar **`AGY Sync`** or the sidebar feather icon for one-click cross-account / cross-client handoff.

### Option 2: Standalone Zero-Dependency CLI (for pure terminal Claude Code / Codex / Muse users)
```bash
npm install
npm run compile

# One-shot incremental sync for all detected clients
node cli/sync.js

# Silent background watch mode
node cli/sync.js --watch

# Specify a custom backup folder (e.g. OneDrive)
node cli/sync.js --watch --out /path/to/your/sync-folder
```

---

## Build from Source / 源码打包（零外网打包依赖，1 秒出包）

```bash
npm install
npm run package
```

---

## License

[MIT](./LICENSE)
