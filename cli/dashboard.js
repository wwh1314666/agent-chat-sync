#!/usr/bin/env node
/**
 * Antigravity Lite Sync · 零依赖本地可视化管理控制台
 * 专为 Antigravity 2.0 独立客户端及所有 CLI 用户提供极简图形界面：
 * - 实时查看同步统计与省下的大文件空间
 * - 按客户端筛选（Antigravity / Claude Code / Codex CLI / WorkBuddy / Muse）与全文搜索
 * - 预览纯净 Markdown 聊天记录与大工程触碰文件清单
 * - ⚡ 一键智能换号导入（自动匹配剪贴板极速模式或无截断大工程交接文件模式）
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { getDefaultBackupDir, formatBytes } = require('../out/adapters/common');
const { BackupStorage } = require('../out/core/storage');
const { LiteSyncEngine } = require('../out/core/watcher');
const { buildSmartHandoff } = require('../out/utils/handoff');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
const PORT = portIdx !== -1 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 3899;
const outIdx = args.indexOf('--out');
const backupDir =
  outIdx !== -1 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : getDefaultBackupDir();
const noSync = args.includes('--no-sync');

const storage = new BackupStorage(backupDir);
const engine = new LiteSyncEngine(
  {
    enabled: !noSync,
    backupDir,
    enabledClients: ['auto'],
    sourceDirs: [],
    includeThinking: false,
    includeToolSummary: false,
    pollIntervalSeconds: 5,
    handoffMaxChars: 18000
  },
  storage,
  () => {}
);

if (!noSync) {
  engine.start();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/api/state') {
    const idx = storage.loadIndex();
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

  if (url.pathname === '/api/handoff' && req.method === 'POST') {
    const body = await readBody(req);
    const id = body.id || '';
    const idx = storage.loadIndex();
    const entry = idx.sessions[id];
    if (!entry) {
      return sendJson(res, { error: 'not_found' }, 404);
    }
    const result = buildSmartHandoff(storage, entry, 18000);
    return sendJson(res, result || { error: 'failed' });
  }

  if (url.pathname === '/api/sync' && req.method === 'POST') {
    if (noSync) {
      return sendJson(res, { ok: true, demo: true });
    }
    const stats = await engine.syncAll(true);
    return sendJson(res, { ok: true, stats });
  }

  // 主界面 HTML
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(renderDashboardHtml());
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Antigravity Lite Sync Dashboard running at http://127.0.0.1:${PORT}`);
});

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
<title>Antigravity Lite Sync · 多端聊天同步与换号控制台</title>
<style>
  :root {
    --bg: #0b0f17;
    --panel: #111827;
    --panel-2: #161f30;
    --border: #233047;
    --text: #e5edf9;
    --muted: #8ea1bd;
    --accent: #38bdf8;
    --accent-2: #818cf8;
    --green: #34d399;
    --amber: #fbbf24;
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
    padding: 14px 22px;
    background: linear-gradient(90deg, #0f172a, #111c33);
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .logo {
    width: 34px; height: 34px; border-radius: 10px;
    background: linear-gradient(135deg, #0284c7, #6366f1);
    display: grid; place-items: center; font-weight: 800; font-size: 16px; color: #fff;
    box-shadow: 0 4px 16px rgba(56, 189, 248, 0.25);
  }
  .brand h1 { font-size: 16px; font-weight: 700; letter-spacing: 0.2px; }
  .brand p { font-size: 12px; color: var(--muted); margin-top: 2px; }
  .stats-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .stat-pill {
    background: rgba(255,255,255,0.04);
    border: 1px solid var(--border);
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .stat-pill b { color: var(--text); font-weight: 600; }
  .stat-pill.saved b { color: var(--green); }
  .btn {
    border: 1px solid var(--border);
    background: var(--panel-2);
    color: var(--text);
    padding: 7px 14px;
    border-radius: 8px;
    font-size: 12.5px;
    cursor: pointer;
    font-weight: 500;
    transition: all .15s;
  }
  .btn:hover { border-color: var(--accent); color: #fff; }
  .btn-primary {
    background: linear-gradient(135deg, #0284c7, #4f46e5);
    border: none;
    color: #fff;
    box-shadow: 0 4px 14px rgba(56, 189, 248, 0.22);
  }
  .btn-primary:hover { filter: brightness(1.1); }
  main {
    flex: 1;
    display: grid;
    grid-template-columns: 360px 1fr;
    overflow: hidden;
  }
  .sidebar {
    background: var(--panel);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .controls {
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .search-input {
    width: 100%;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font-size: 13px;
    outline: none;
  }
  .search-input:focus { border-color: var(--accent); }
  .client-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip {
    padding: 4px 10px;
    border-radius: 999px;
    font-size: 11.5px;
    background: rgba(255,255,255,0.04);
    border: 1px solid var(--border);
    color: var(--muted);
    cursor: pointer;
  }
  .chip.active {
    background: rgba(56, 189, 248, 0.16);
    border-color: var(--accent);
    color: var(--accent);
    font-weight: 600;
  }
  .session-list {
    flex: 1;
    overflow-y: auto;
    padding: 8px;
  }
  .session-item {
    padding: 11px 12px;
    border-radius: 10px;
    border: 1px solid transparent;
    cursor: pointer;
    margin-bottom: 4px;
    transition: all .12s;
  }
  .session-item:hover { background: rgba(255,255,255,0.035); }
  .session-item.active {
    background: rgba(56, 189, 248, 0.1);
    border-color: rgba(56, 189, 248, 0.35);
  }
  .session-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .session-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    font-size: 11.5px;
    color: var(--muted);
  }
  .badge {
    padding: 1px 7px;
    border-radius: 5px;
    font-size: 10.5px;
    font-weight: 600;
    background: rgba(129, 140, 248, 0.16);
    color: #a5b4fc;
  }
  .badge.antigravity { background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
  .badge.claude { background: rgba(251, 191, 36, 0.16); color: #fcd34d; }
  .badge.codex { background: rgba(52, 211, 153, 0.16); color: #6ee7b7; }
  .badge.workbuddy { background: rgba(244, 114, 182, 0.16); color: #f9a8d4; }
  .viewer {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--bg);
  }
  .viewer-bar {
    padding: 12px 22px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: rgba(17, 24, 39, 0.65);
  }
  .viewer-title { font-size: 15px; font-weight: 700; }
  .viewer-sub { font-size: 12px; color: var(--muted); margin-top: 3px; }
  .viewer-body {
    flex: 1;
    overflow-y: auto;
    padding: 22px 28px;
    line-height: 1.72;
    font-size: 14px;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: "Cascadia Code", "JetBrains Mono", "PingFang SC", "Microsoft YaHei", monospace;
    color: #d7e2f3;
  }
  .toast {
    position: fixed;
    right: 22px;
    bottom: 22px;
    background: #0f172a;
    border: 1px solid var(--green);
    color: #ecfdf5;
    padding: 12px 18px;
    border-radius: 10px;
    font-size: 13px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.45);
    display: none;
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
    <div class="stat-pill">已同步 <b id="statSessions">-</b> 条对话</div>
    <div class="stat-pill">仅占 <b id="statSize">-</b></div>
    <div class="stat-pill saved">已跳过大文件 <b id="statSkipped">-</b></div>
    <button class="btn" onclick="triggerSync()">↻ 立即同步</button>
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
        <div id="vSub" class="viewer-sub">所有大文件仅保留原始路径，绝不复制本体</div>
      </div>
      <div>
        <button id="handoffBtn" class="btn btn-primary" onclick="doSmartHandoff()" disabled>⚡ 一键智能换号导入</button>
      </div>
    </div>
    <div id="vBody" class="viewer-body">请在左侧点击任意一条已同步对话，即可预览纯净 Markdown 并一键生成换号交接包。</div>
  </section>
</main>
<div id="toast" class="toast"></div>
<script>
  let state = { sessions: [], clients: [] };
  let activeClient = 'ALL';
  let activeId = null;

  async function loadState() {
    const res = await fetch('/api/state');
    state = await res.json();
    document.getElementById('statSessions').textContent = state.totalSessions;
    document.getElementById('statSize').textContent = state.backupSizeText;
    document.getElementById('statSkipped').textContent = state.skippedSizeText;
    renderChips();
    renderList();
    if (!activeId && state.sessions.length > 0) {
      selectSession(state.sessions[0].id);
    }
  }

  function renderChips() {
    const el = document.getElementById('clientChips');
    const all = ['ALL', ...state.clients];
    el.innerHTML = all.map(c =>
      \`<span class="chip \${activeClient === c ? 'active' : ''}" onclick="setClient('\${c}')">\${c === 'ALL' ? '全部客户端' : c}</span>\`
    ).join('');
  }

  function setClient(c) { activeClient = c; renderChips(); renderList(); }

  function badgeClass(label) {
    const l = (label || '').toLowerCase();
    if (l.includes('claude')) return 'claude';
    if (l.includes('codex')) return 'codex';
    if (l.includes('workbuddy')) return 'workbuddy';
    return 'antigravity';
  }

  function renderList() {
    const q = document.getElementById('searchInput').value.trim().toLowerCase();
    const list = state.sessions.filter(s => {
      if (activeClient !== 'ALL' && (s.clientLabel || 'Antigravity') !== activeClient) return false;
      if (!q) return true;
      return (s.title || '').toLowerCase().includes(q) ||
        (s.clientLabel || '').toLowerCase().includes(q) ||
        (s.workspacePath || '').toLowerCase().includes(q);
    });
    const el = document.getElementById('sessionList');
    el.innerHTML = list.map(s => \`
      <div class="session-item \${s.id === activeId ? 'active' : ''}" onclick="selectSession('\${s.id}')">
        <div class="session-title">\${escapeHtml(s.title)}</div>
        <div class="session-meta">
          <span class="badge \${badgeClass(s.clientLabel)}">\${escapeHtml(s.clientLabel || 'Antigravity')}</span>
          <span>\${s.messageCount} 条消息</span>
          <span>\${(s.updatedAt || '').slice(5, 16).replace('T', ' ')}</span>
        </div>
      </div>
    \`).join('');
  }

  async function selectSession(id) {
    activeId = id;
    renderList();
    const res = await fetch('/api/session?id=' + encodeURIComponent(id));
    const data = await res.json();
    if (data.error) return;
    document.getElementById('vTitle').textContent = data.entry.title;
    document.getElementById('vSub').textContent =
      \`来源：\${data.entry.clientLabel || 'Antigravity'} · \${data.entry.messageCount} 条消息 · 附件路径引用 \${data.entry.assetCount} 个\`;
    document.getElementById('vBody').textContent = data.markdown;
    document.getElementById('handoffBtn').disabled = false;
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
        ? '已自动识别为大型工程对话！已生成无截断交接文件并复制引导语，去新账号 Ctrl+V 即可。'
        : '已复制完整无损续聊包（含触碰项目文件清单）！去新账号 Ctrl+V 即可无缝接续。');
    }
  }

  async function triggerSync() {
    await fetch('/api/sync', { method: 'POST' });
    await loadState();
    showToast('已完成全客户端增量同步！');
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
