#!/usr/bin/env node
/**
 * Antigravity Lite Sync · 零依赖清爽本地可视化控制台
 * - 零黑框、零联网、极简高颜值暗色界面
 * - 内置图形化设置抽屉（备份目录、客户端勾选、精简/完整开关、自定义路径），保存即热生效
 * - 端口已被本工具占用时优雅退出复用，重复双击绝不报错
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { exec } = require('child_process');
const { formatBytes } = require('../out/adapters/common');
const { BackupStorage } = require('../out/core/storage');
const { LiteSyncEngine } = require('../out/core/watcher');
const { buildSmartHandoff } = require('../out/utils/handoff');
const {
  CONFIG_PATH,
  getDefaultConfig,
  loadSharedConfig,
  saveSharedConfig
} = require('./configStore');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const PORT = portIdx !== -1 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 3899;
const outIdx = args.indexOf('--out');
const overrideDir = outIdx !== -1 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : undefined;
const noSync = args.includes('--no-sync');

let currentConfig = loadSharedConfig(overrideDir);
const storage = new BackupStorage(currentConfig.backupDir);
const engine = new LiteSyncEngine(
  { ...currentConfig, enabled: !noSync && currentConfig.enabled },
  storage,
  () => {}
);

if (!noSync && currentConfig.enabled) {
  engine.start();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

    if (url.pathname === '/api/state') {
      const idx = storage.loadIndex();
      let dirty = storage.reconcileIndex(idx);
      if (storage.purgeSubagentNoise(idx)) {
        dirty = true;
      }
      if (dirty) {
        storage.saveIndex(idx);
      }
      const sessions = Object.values(idx.sessions).sort((a, b) =>
        (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
      const backupBytes = storage.measureBackupSizeBytes();
      const clients = Array.from(new Set(sessions.map((s) => s.clientLabel || 'Antigravity')));
      return sendJson(res, {
        backupDir: storage.getBackupDir(),
        totalSessions: sessions.length,
        backupBytes,
        backupSizeText: formatBytes(backupBytes),
        skippedBytes: idx.totalSkippedAssetBytes || 0,
        skippedSizeText: formatBytes(idx.totalSkippedAssetBytes || 0),
        lastSyncAt: idx.lastSyncAt,
        clients,
        sessions
      });
    }

    if (url.pathname === '/api/config' && req.method === 'GET') {
      return sendJson(res, {
        config: currentConfig,
        defaults: getDefaultConfig(),
        configPath: CONFIG_PATH
      });
    }

    if (url.pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      // 校验并尝试创建备份目录
      const nextBackupDir = String(body.backupDir || '').trim() || getDefaultConfig().backupDir;
      try {
        fs.mkdirSync(nextBackupDir, { recursive: true });
      } catch (err) {
        return sendJson(
          res,
          { ok: false, error: `无法访问或创建备份目录：${nextBackupDir} (${err.message})` },
          400
        );
      }

      currentConfig = saveSharedConfig({
        enabled: body.enabled !== false,
        backupDir: nextBackupDir,
        enabledClients: Array.isArray(body.enabledClients) ? body.enabledClients : ['auto'],
        sourceDirs: Array.isArray(body.sourceDirs)
          ? body.sourceDirs.map((s) => String(s).trim()).filter(Boolean)
          : [],
        includeThinking: Boolean(body.includeThinking),
        includeToolSummary: Boolean(body.includeToolSummary),
        pollIntervalSeconds: Number(body.pollIntervalSeconds) || 5,
        handoffMaxChars: Number(body.handoffMaxChars) || 18000
      });

      storage.setBackupDir(currentConfig.backupDir);
      engine.updateConfig({ ...currentConfig, enabled: !noSync && currentConfig.enabled });
      if (!noSync && currentConfig.enabled) {
        await engine.syncAll(false);
      }
      return sendJson(res, { ok: true, config: currentConfig });
    }

    if (url.pathname === '/api/open-folder' && req.method === 'POST') {
      storage.ensureDirectories();
      openLocalFolder(storage.getBackupDir());
      return sendJson(res, { ok: true });
    }

    if (url.pathname === '/api/session') {
      const id = url.searchParams.get('id') || '';
      const idx = storage.loadIndex();
      const entry = idx.sessions[id];
      if (!entry) {
        return sendJson(res, { error: 'not_found' }, 404);
      }
      const markdown = storage.readSessionMarkdown(entry) || '';
      return sendJson(res, { entry, markdown });
    }

    if (url.pathname === '/api/archive' && req.method === 'POST') {
      const body = await readBody(req);
      const ok = storage.setSessionArchived(String(body.id || ''), Boolean(body.archived));
      return sendJson(res, { ok });
    }

    if (url.pathname === '/api/delete' && req.method === 'POST') {
      const body = await readBody(req);
      const ok = storage.deleteSessionBackup(String(body.id || ''));
      return sendJson(res, { ok });
    }

    if (url.pathname === '/api/handoff' && req.method === 'POST') {
      const body = await readBody(req);
      const id = body.id || '';
      const idx = storage.loadIndex();
      const entry = idx.sessions[id];
      if (!entry) {
        return sendJson(res, { error: 'not_found' }, 404);
      }
      const result = buildSmartHandoff(storage, entry, currentConfig.handoffMaxChars || 18000);
      return sendJson(res, result || { error: 'failed' });
    }

    if (url.pathname === '/api/sync' && req.method === 'POST') {
      if (noSync) {
        return sendJson(res, { ok: true, demo: true });
      }
      const stats = await engine.syncAll(true);
      return sendJson(res, { ok: true, stats });
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderDashboardHtml());
  } catch (err) {
    sendJson(res, { ok: false, error: String(err) }, 500);
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    // 端口已被已有控制台实例占用：直接静默退出以复用旧实例，绝不弹窗报错
    console.log(`Dashboard already running on http://127.0.0.1:${PORT}, reusing existing instance.`);
    process.exit(0);
  }
  console.error(err);
  process.exit(1);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Antigravity Lite Sync Dashboard running at http://127.0.0.1:${PORT}`);
});

function openLocalFolder(dirPath) {
  if (process.platform === 'win32') {
    exec(`explorer.exe "${dirPath}"`);
  } else if (process.platform === 'darwin') {
    exec(`open "${dirPath}"`);
  } else {
    exec(`xdg-open "${dirPath}"`);
  }
}

function sendJson(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function renderDashboardHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Antigravity Lite Sync · 多端同步与换号控制台</title>
<style>
  :root {
    --bg: #0b0f17;
    --panel: #111827;
    --panel-2: #161f30;
    --border: #233047;
    --text: #e5edf9;
    --muted: #8ea1bd;
    --accent: #38bdf8;
    --green: #34d399;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    background: var(--bg);
    color: var(--text);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 13px 20px;
    background: linear-gradient(90deg, #0f172a, #111c33);
    border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 11px; }
  .logo {
    width: 32px; height: 32px; border-radius: 9px;
    background: linear-gradient(135deg, #0284c7, #6366f1);
    display: grid; place-items: center; font-weight: 800; font-size: 15px; color: #fff;
  }
  .brand h1 { font-size: 15.5px; font-weight: 700; }
  .brand p { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
  .stats-row { display: flex; align-items: center; gap: 10px; }
  .stat-pill {
    background: rgba(255,255,255,0.04);
    border: 1px solid var(--border);
    padding: 5px 11px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--muted);
    display: flex; align-items: center; gap: 5px;
  }
  .stat-pill b { color: var(--text); font-weight: 600; }
  .stat-pill.saved b { color: var(--green); }
  .btn {
    border: 1px solid var(--border);
    background: var(--panel-2);
    color: var(--text);
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12.5px;
    cursor: pointer;
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
    transition: all .14s;
  }
  .btn:hover { border-color: var(--accent); color: #fff; }
  .btn-primary {
    background: linear-gradient(135deg, #0284c7, #4f46e5);
    border: none; color: #fff;
    box-shadow: 0 4px 14px rgba(56, 189, 248, 0.2);
  }
  .btn-primary:hover { filter: brightness(1.1); }
  main {
    flex: 1;
    display: grid;
    grid-template-columns: 340px 1fr;
    overflow: hidden;
  }
  .sidebar {
    background: var(--panel);
    border-right: 1px solid var(--border);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .controls {
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
    display: flex; flex-direction: column; gap: 9px;
  }
  .search-input {
    width: 100%; padding: 8px 11px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--bg);
    color: var(--text); font-size: 13px; outline: none;
  }
  .search-input:focus { border-color: var(--accent); }
  .client-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    padding: 3px 9px; border-radius: 999px; font-size: 11.5px;
    background: rgba(255,255,255,0.04); border: 1px solid var(--border);
    color: var(--muted); cursor: pointer;
  }
  .chip.active {
    background: rgba(56, 189, 248, 0.16); border-color: var(--accent);
    color: var(--accent); font-weight: 600;
  }
  .session-list { flex: 1; overflow-y: auto; padding: 8px; }
  .group-label {
    font-size: 11px; color: var(--muted); font-weight: 600;
    padding: 8px 10px 4px; letter-spacing: 0.4px;
  }
  .session-item {
    position: relative;
    padding: 10px 11px; border-radius: 9px; border: 1px solid transparent;
    cursor: pointer; margin-bottom: 3px; transition: all .12s;
  }
  .session-item:hover { background: rgba(255,255,255,0.035); }
  .session-item.active {
    background: rgba(56, 189, 248, 0.1); border-color: rgba(56, 189, 248, 0.35);
  }
  .session-row-top {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .row-ops {
    display: none; align-items: center; gap: 4px; flex-shrink: 0;
  }
  .session-item:hover .row-ops, .session-item.active .row-ops { display: flex; }
  .icon-btn {
    border: 1px solid var(--border); background: var(--panel-2); color: var(--muted);
    width: 24px; height: 24px; border-radius: 6px; cursor: pointer;
    display: grid; place-items: center; font-size: 12px;
  }
  .icon-btn:hover { border-color: var(--accent); color: #fff; }
  .icon-btn.danger:hover { border-color: #f87171; color: #fca5a5; }
  .session-title {
    font-size: 13px; font-weight: 600; color: var(--text);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .session-meta {
    display: flex; align-items: center; gap: 7px; margin-top: 5px;
    font-size: 11px; color: var(--muted);
  }
  .badge {
    padding: 1px 6px; border-radius: 5px; font-size: 10.5px; font-weight: 600;
    background: rgba(129, 140, 248, 0.16); color: #a5b4fc;
  }
  .badge.antigravity { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
  .badge.claude { background: rgba(251, 191, 36, 0.16); color: #fcd34d; }
  .badge.codex { background: rgba(52, 211, 153, 0.16); color: #6ee7b7; }
  .badge.workbuddy { background: rgba(244, 114, 182, 0.16); color: #f9a8d4; }
  .viewer { display: flex; flex-direction: column; overflow: hidden; background: var(--bg); }
  .viewer-bar {
    padding: 11px 22px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between;
    background: rgba(17, 24, 39, 0.65);
  }
  .viewer-title { font-size: 14.5px; font-weight: 700; }
  .viewer-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .viewer-actions { display: flex; align-items: center; gap: 8px; }
  .viewer-body {
    flex: 1; overflow-y: auto; padding: 22px 28px;
    line-height: 1.72; font-size: 14px; color: #dbe6f7;
  }
  .md-h1 { font-size: 20px; font-weight: 700; margin-bottom: 12px; color: #fff; }
  .md-h2 {
    font-size: 14px; font-weight: 700; margin: 20px 0 8px; padding: 6px 10px;
    border-radius: 7px; background: rgba(255,255,255,0.04); color: #93c5fd;
  }
  .md-h3 { font-size: 13.5px; font-weight: 700; margin: 14px 0 6px; color: #fcd34d; }
  .md-hr { border: none; border-top: 1px solid var(--border); margin: 16px 0; }
  .md-code {
    background: #0f172a; border: 1px solid var(--border); border-radius: 8px;
    padding: 12px 14px; overflow-x: auto; margin: 10px 0;
    font-family: "Cascadia Code", "JetBrains Mono", monospace; font-size: 12.5px;
    white-space: pre;
  }
  .md-inline {
    background: rgba(56, 189, 248, 0.12); color: #7dd3fc;
    padding: 1px 5px; border-radius: 4px;
    font-family: "Cascadia Code", monospace; font-size: 12.5px;
  }
  .md-p { margin: 6px 0; white-space: pre-wrap; word-break: break-word; }
  .md-table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 12.5px; }
  .md-table th, .md-table td { border: 1px solid var(--border); padding: 6px 10px; text-align: left; }
  .md-table th { background: rgba(255,255,255,0.04); color: #93c5fd; }
  .raw-pre {
    white-space: pre-wrap; word-break: break-word;
    font-family: "Cascadia Code", monospace; font-size: 13px;
  }
  /* 图形化设置抽屉 */
  .modal-mask {
    position: fixed; inset: 0; background: rgba(4, 8, 16, 0.7);
    display: none; align-items: center; justify-content: flex-end; z-index: 50;
  }
  .modal-mask.open { display: flex; }
  .drawer {
    width: 440px; max-width: 92vw; height: 100vh;
    background: var(--panel); border-left: 1px solid var(--border);
    display: flex; flex-direction: column;
  }
  .drawer-head {
    padding: 16px 20px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between;
  }
  .drawer-head h2 { font-size: 15px; font-weight: 700; }
  .drawer-body {
    flex: 1; overflow-y: auto; padding: 18px 20px;
    display: flex; flex-direction: column; gap: 16px;
  }
  .field label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 6px; color: var(--text); }
  .field .hint { font-size: 11.5px; color: var(--muted); margin-top: 5px; line-height: 1.5; }
  .field input[type="text"], .field input[type="number"], .field textarea {
    width: 100%; padding: 8px 11px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--bg);
    color: var(--text); font-size: 13px; outline: none;
  }
  .field input:focus, .field textarea:focus { border-color: var(--accent); }
  .check-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .check-item {
    display: flex; align-items: center; gap: 8px; font-size: 12.5px;
    background: rgba(255,255,255,0.03); border: 1px solid var(--border);
    padding: 7px 10px; border-radius: 8px; cursor: pointer;
  }
  .drawer-foot {
    padding: 14px 20px; border-top: 1px solid var(--border);
    display: flex; justify-content: space-between; align-items: center;
  }
  .toast {
    position: fixed; right: 20px; bottom: 20px; background: #0f172a;
    border: 1px solid var(--green); color: #ecfdf5; padding: 11px 16px;
    border-radius: 10px; font-size: 13px; box-shadow: 0 10px 30px rgba(0,0,0,0.45);
    display: none; z-index: 60;
  }
</style>
</head>
<body>
<header>
  <div class="brand">
    <div class="logo">⚡</div>
    <div>
      <h1>Antigravity Lite Sync</h1>
      <p>零风控 · 多客户端脱水实时同步 · 大工程无损换号交接</p>
    </div>
  </div>
  <div class="stats-row">
    <div class="stat-pill">已同步 <b id="statSessions">-</b> 条</div>
    <div class="stat-pill">仅占 <b id="statSize">-</b></div>
    <div class="stat-pill saved">已省大文件 <b id="statSkipped">-</b></div>
    <button class="btn" onclick="openFolder()">📁 目录</button>
    <button class="btn" onclick="triggerSync()">↻ 同步</button>
    <button class="btn" onclick="openSettings()">⚙ 设置</button>
  </div>
</header>
<main>
  <aside class="sidebar">
    <div class="controls">
      <input id="searchInput" class="search-input" placeholder="搜索标题、客户端、工作区路径..." oninput="renderList()" />
      <div id="clientChips" class="client-chips"></div>
    </div>
    <div id="sessionList" class="session-list"></div>
  </aside>
  <section class="viewer">
    <div class="viewer-bar">
      <div>
        <div id="vTitle" class="viewer-title">选择左侧任意对话预览</div>
        <div id="vSub" class="viewer-sub">默认最优配置，所有大文件仅保留原路径</div>
      </div>
      <div class="viewer-actions">
        <button id="archiveBtn" class="btn" onclick="toggleArchiveCurrent()" disabled>📦 归档</button>
        <button id="deleteBtn" class="btn" onclick="deleteCurrent()" disabled>🗑 删除</button>
        <button id="toggleRawBtn" class="btn" onclick="toggleRawMode()" disabled>切换原文</button>
        <button id="handoffBtn" class="btn btn-primary" onclick="doSmartHandoff()" disabled>⚡ 一键智能换号导入</button>
      </div>
    </div>
    <div id="vBody" class="viewer-body">请在左侧点击任意一条已同步对话，即可预览纯净 Markdown 并一键生成换号交接包。</div>
  </section>
</main>

<!-- 清爽图形化设置抽屉 -->
<div id="settingsMask" class="modal-mask" onclick="if(event.target===this) closeSettings()">
  <div class="drawer">
    <div class="drawer-head">
      <h2>⚙ 插件与后台同步设置</h2>
      <button class="btn" onclick="closeSettings()">✕</button>
    </div>
    <div class="drawer-body">
      <div class="field">
        <label>备份目录（可指向 OneDrive / 坚果云 / iCloud 自动上云）</label>
        <input id="cfgBackupDir" type="text" placeholder="留空则使用默认文档目录" />
        <div class="hint">换新电脑或新账号时，直接把这里指向旧备份文件夹即可一键找回全部历史。</div>
      </div>

      <div class="field">
        <label>监听的客户端（默认全自动探测，零配置开箱即用）</label>
        <div class="check-grid" id="clientCheckGrid">
          <label class="check-item"><input type="checkbox" value="auto" onchange="onClientCheckChange(this)" /> 全自动探测（推荐）</label>
          <label class="check-item"><input type="checkbox" value="antigravity" onchange="onClientCheckChange(this)" /> Antigravity</label>
          <label class="check-item"><input type="checkbox" value="claude-code" onchange="onClientCheckChange(this)" /> Claude Code</label>
          <label class="check-item"><input type="checkbox" value="codex" onchange="onClientCheckChange(this)" /> Codex CLI</label>
          <label class="check-item"><input type="checkbox" value="workbuddy" onchange="onClientCheckChange(this)" /> WorkBuddy</label>
          <label class="check-item"><input type="checkbox" value="muse" onchange="onClientCheckChange(this)" /> Muse</label>
        </div>
      </div>

      <div class="field">
        <label>同步内容选项</label>
        <div class="check-grid">
          <label class="check-item"><input id="cfgEnabled" type="checkbox" /> 启用后台实时同步</label>
          <label class="check-item"><input id="cfgThinking" type="checkbox" /> 保存 AI 思考过程</label>
          <label class="check-item"><input id="cfgTools" type="checkbox" /> 保存工具调用摘要</label>
        </div>
        <div class="hint">注：大工程「触碰的项目文件清单」默认自动追踪，无需额外开启。</div>
      </div>

      <div class="field">
        <label>自定义额外客户端数据目录（每行一个，留空自动探测）</label>
        <textarea id="cfgSourceDirs" rows="3" placeholder="未来新客户端可在此填入日志目录路径..."></textarea>
      </div>

      <div class="field">
        <label>智能导入自动切分阈值（字符数，默认 18000）</label>
        <input id="cfgMaxChars" type="number" min="4000" max="120000" step="1000" />
        <div class="hint">小于此值直接复制完整剪贴板；超过此值自动生成无截断大工程交接文件。</div>
      </div>
    </div>
    <div class="drawer-foot">
      <button class="btn" onclick="resetDefaults()">恢复默认最优</button>
      <div style="display:flex;gap:8px;">
        <button class="btn" onclick="closeSettings()">取消</button>
        <button class="btn btn-primary" onclick="saveSettings()">保存并立即生效</button>
      </div>
    </div>
  </div>
</div>

<div id="toast" class="toast"></div>
<script>
  let state = { sessions: [], clients: [] };
  let activeClient = 'ALL';
  let showArchived = false;
  let activeId = null;
  let activeEntry = null;
  let currentMarkdown = '';
  let rawMode = false;
  let defaultConfigCache = null;

  async function loadState() {
    const res = await fetch('/api/state');
    state = await res.json();
    const activeCount = state.sessions.filter(s => !s.archived).length;
    document.getElementById('statSessions').textContent = activeCount;
    document.getElementById('statSize').textContent = state.backupSizeText;
    document.getElementById('statSkipped').textContent = state.skippedSizeText;
    renderChips();
    renderList();
    const visible = getFilteredSessions();
    if ((!activeId || !visible.some(s => s.id === activeId)) && visible.length > 0) {
      selectSession(visible[0].id);
    } else if (visible.length === 0) {
      activeId = null;
      activeEntry = null;
      document.getElementById('vTitle').textContent = showArchived ? '暂无已归档对话' : '暂无已同步对话';
      document.getElementById('vSub').textContent = '可点击右上角「同步」或切换视图';
      document.getElementById('vBody').innerHTML = '';
      ['handoffBtn', 'toggleRawBtn', 'archiveBtn', 'deleteBtn'].forEach(id => (document.getElementById(id).disabled = true));
    }
  }

  function renderChips() {
    const el = document.getElementById('clientChips');
    const archivedCount = state.sessions.filter(s => s.archived).length;
    const all = ['ALL', ...state.clients];
    const clientHtml = all.map(c =>
      \`<span class="chip \${!showArchived && activeClient === c ? 'active' : ''}" onclick="setClient('\${c}')">\${c === 'ALL' ? '全部' : c}</span>\`
    ).join('');
    const archiveChip = \`<span class="chip \${showArchived ? 'active' : ''}" onclick="toggleArchivedView()">📦 已归档 (\${archivedCount})</span>\`;
    el.innerHTML = clientHtml + archiveChip;
  }

  function setClient(c) { showArchived = false; activeClient = c; renderChips(); renderList(); }
  function toggleArchivedView() { showArchived = !showArchived; renderChips(); renderList(); }

  function badgeClass(label) {
    const l = (label || '').toLowerCase();
    if (l.includes('claude')) return 'claude';
    if (l.includes('codex')) return 'codex';
    if (l.includes('workbuddy')) return 'workbuddy';
    return 'antigravity';
  }

  function groupLabelForDate(iso) {
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return '更早';
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const day = 86400000;
    if (t >= today) return '今天';
    if (t >= today - day) return '昨天';
    if (t >= today - 7 * day) return '近 7 天';
    return '更早';
  }

  function getFilteredSessions() {
    const q = document.getElementById('searchInput').value.trim().toLowerCase();
    return state.sessions.filter(s => {
      if (showArchived ? !s.archived : Boolean(s.archived)) return false;
      if (!showArchived && activeClient !== 'ALL' && (s.clientLabel || 'Antigravity') !== activeClient) return false;
      if (!q) return true;
      return (s.title || '').toLowerCase().includes(q) ||
        (s.clientLabel || '').toLowerCase().includes(q) ||
        (s.workspacePath || '').toLowerCase().includes(q);
    });
  }

  function renderList() {
    const list = getFilteredSessions();
    const el = document.getElementById('sessionList');
    let lastGroup = '';
    el.innerHTML = list.map(s => {
      const grp = groupLabelForDate(s.updatedAt || s.createdAt);
      const header = grp !== lastGroup ? \`<div class="group-label">\${grp}</div>\` : '';
      lastGroup = grp;
      const archTitle = s.archived ? '取消归档' : '归档此对话';
      const archIcon = s.archived ? '↩' : '📦';
      return header + \`
      <div class="session-item \${s.id === activeId ? 'active' : ''}" onclick="selectSession('\${s.id}')">
        <div class="session-row-top">
          <div class="session-title">\${escapeHtml(s.title)}</div>
          <div class="row-ops" onclick="event.stopPropagation()">
            <button class="icon-btn" title="\${archTitle}" onclick="archiveSession('\${s.id}', \${!s.archived})">\${archIcon}</button>
            <button class="icon-btn danger" title="删除备份（不删原软件数据）" onclick="deleteSession('\${s.id}', '\${escapeHtml(s.title).replace(/'/g, '')}')">🗑</button>
          </div>
        </div>
        <div class="session-meta">
          <span class="badge \${badgeClass(s.clientLabel)}">\${escapeHtml(s.clientLabel || 'Antigravity')}</span>
          <span>\${s.messageCount}条</span>
          <span>\${(s.updatedAt || '').slice(5, 16).replace('T', ' ')}</span>
        </div>
      </div>\`;
    }).join('');
  }

  async function selectSession(id) {
    activeId = id;
    renderList();
    const res = await fetch('/api/session?id=' + encodeURIComponent(id));
    const data = await res.json();
    if (data.error) return;
    activeEntry = data.entry;
    currentMarkdown = data.markdown || '';
    document.getElementById('vTitle').textContent = data.entry.title;
    document.getElementById('vSub').textContent =
      \`来源：\${data.entry.clientLabel || 'Antigravity'} · \${data.entry.messageCount} 条消息 · 附件路径引用 \${data.entry.assetCount} 个\`;
    renderViewerBody();
    document.getElementById('handoffBtn').disabled = false;
    document.getElementById('toggleRawBtn').disabled = false;
    const archBtn = document.getElementById('archiveBtn');
    archBtn.disabled = false;
    archBtn.textContent = data.entry.archived ? '↩ 取消归档' : '📦 归档';
    document.getElementById('deleteBtn').disabled = false;
  }

  async function archiveSession(id, archived) {
    await fetch('/api/archive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, archived })
    });
    if (id === activeId) activeId = null;
    await loadState();
    showToast(archived ? '已归档！随时可点左侧「📦 已归档」找回。' : '已取消归档并恢复到主列表。');
  }

  function toggleArchiveCurrent() {
    if (!activeEntry) return;
    archiveSession(activeEntry.id, !activeEntry.archived);
  }

  async function deleteSession(id, title) {
    if (!confirm(\`确认从本地备份中删除「\${title}」吗？\\n（仅删除备份 .md 文件，绝不会删除原客户端软件里的任何数据）\`)) {
      return;
    }
    await fetch('/api/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id })
    });
    if (id === activeId) activeId = null;
    await loadState();
    showToast('已从备份中删除（原客户端数据不受影响）。');
  }

  function deleteCurrent() {
    if (!activeEntry) return;
    deleteSession(activeEntry.id, activeEntry.title);
  }

  function toggleRawMode() {
    rawMode = !rawMode;
    document.getElementById('toggleRawBtn').textContent = rawMode ? '清爽排版' : '切换原文';
    renderViewerBody();
  }

  function renderViewerBody() {
    const body = document.getElementById('vBody');
    if (rawMode) {
      body.innerHTML = \`<div class="raw-pre">\${escapeHtml(currentMarkdown)}</div>\`;
      return;
    }
    body.innerHTML = renderSimpleMarkdown(currentMarkdown);
  }

  function renderSimpleMarkdown(md) {
    const lines = md.split(/\\r?\\n/);
    let html = '';
    let inCode = false;
    let codeBuf = [];
    let tableRows = [];

    const flushTable = () => {
      if (tableRows.length === 0) return;
      const head = tableRows[0];
      const body = tableRows.slice(2);
      html += '<table class="md-table"><thead><tr>' +
        head.map(c => \`<th>\${formatInline(c)}</th>\`).join('') +
        '</tr></thead><tbody>' +
        body.map(r => '<tr>' + r.map(c => \`<td>\${formatInline(c)}</td>\`).join('') + '</tr>').join('') +
        '</tbody></table>';
      tableRows = [];
    };

    for (const line of lines) {
      if (line.trim().startsWith('\`\`\`')) {
        flushTable();
        if (inCode) {
          html += \`<div class="md-code">\${escapeHtml(codeBuf.join('\\n'))}</div>\`;
          codeBuf = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
        const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
        tableRows.push(cells);
        continue;
      }
      flushTable();
      if (line.startsWith('# ')) { html += \`<div class="md-h1">\${formatInline(line.slice(2))}</div>\`; continue; }
      if (line.startsWith('## ')) { html += \`<div class="md-h2">\${formatInline(line.slice(3))}</div>\`; continue; }
      if (line.startsWith('### ')) { html += \`<div class="md-h3">\${formatInline(line.slice(4))}</div>\`; continue; }
      if (line.trim() === '---') { html += '<hr class="md-hr" />'; continue; }
      if (!line.trim()) { continue; }
      html += \`<div class="md-p">\${formatInline(line)}</div>\`;
    }
    flushTable();
    if (inCode && codeBuf.length > 0) {
      html += \`<div class="md-code">\${escapeHtml(codeBuf.join('\\n'))}</div>\`;
    }
    return html;
  }

  function formatInline(text) {
    return escapeHtml(text)
      .replace(/\`([^\`]+)\`/g, '<span class="md-inline">$1</span>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, '<b>$1</b>');
  }

  async function doSmartHandoff() {
    if (!activeId) return;
    const res = await fetch('/api/handoff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: activeId })
    });
    const data = await res.json();
    if (data.clipboardText) {
      await navigator.clipboard.writeText(data.clipboardText);
      showToast(data.mode === 'file'
        ? '已自动识别为大型工程对话！已生成无截断交接文件并复制引导语，去新号 Ctrl+V 即可。'
        : '已复制完整无损续聊包（含触碰项目文件清单）！去新号 Ctrl+V 即可无缝接续。');
    }
  }

  async function triggerSync() {
    await fetch('/api/sync', { method: 'POST' });
    await loadState();
    showToast('已完成全客户端增量同步！');
  }

  async function openFolder() {
    await fetch('/api/open-folder', { method: 'POST' });
  }

  async function openSettings() {
    const res = await fetch('/api/config');
    const data = await res.json();
    defaultConfigCache = data.defaults;
    fillConfigForm(data.config);
    document.getElementById('settingsMask').classList.add('open');
  }

  function fillConfigForm(cfg) {
    document.getElementById('cfgBackupDir').value = cfg.backupDir || '';
    document.getElementById('cfgEnabled').checked = cfg.enabled !== false;
    document.getElementById('cfgThinking').checked = Boolean(cfg.includeThinking);
    document.getElementById('cfgTools').checked = Boolean(cfg.includeToolSummary);
    document.getElementById('cfgSourceDirs').value = (cfg.sourceDirs || []).join('\\n');
    document.getElementById('cfgMaxChars').value = cfg.handoffMaxChars || 18000;
    const enabledSet = new Set(cfg.enabledClients || ['auto']);
    document.querySelectorAll('#clientCheckGrid input[type="checkbox"]').forEach(cb => {
      cb.checked = enabledSet.has(cb.value);
    });
  }

  function onClientCheckChange(changedCb) {
    const allCbs = Array.from(document.querySelectorAll('#clientCheckGrid input[type="checkbox"]'));
    const autoCb = allCbs.find(c => c.value === 'auto');
    if (changedCb.value === 'auto' && changedCb.checked) {
      allCbs.forEach(cb => { if (cb.value !== 'auto') cb.checked = false; });
    } else if (changedCb.value !== 'auto' && changedCb.checked && autoCb) {
      autoCb.checked = false;
    }
  }

  function resetDefaults() {
    if (defaultConfigCache) {
      fillConfigForm(defaultConfigCache);
      showToast('已恢复默认最优配置，点击「保存并立即生效」即可应用。');
    }
  }

  function closeSettings() {
    document.getElementById('settingsMask').classList.remove('open');
  }

  async function saveSettings() {
    const clients = [];
    document.querySelectorAll('#clientCheckGrid input[type="checkbox"]').forEach(cb => {
      if (cb.checked) clients.push(cb.value);
    });
    const payload = {
      backupDir: document.getElementById('cfgBackupDir').value.trim(),
      enabled: document.getElementById('cfgEnabled').checked,
      includeThinking: document.getElementById('cfgThinking').checked,
      includeToolSummary: document.getElementById('cfgTools').checked,
      enabledClients: clients.length > 0 ? clients : ['auto'],
      sourceDirs: document.getElementById('cfgSourceDirs').value.split(/\\r?\\n/).map(s => s.trim()).filter(Boolean),
      handoffMaxChars: Number(document.getElementById('cfgMaxChars').value) || 18000
    };
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data.ok) {
      showToast('保存失败：' + (data.error || '未知错误'));
      return;
    }
    closeSettings();
    activeId = null;
    await loadState();
    showToast('设置已保存并热生效！后台静默同步也将自动应用新配置。');
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.style.display = 'block';
    setTimeout(() => (t.style.display = 'none'), 4000);
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  }

  loadState();
</script>
</body>
</html>`;
}
