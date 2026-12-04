#!/usr/bin/env node
/**
 * Antigravity Lite Sync · 零依赖多客户端独立 CLI
 * 面向纯终端用户（如仅使用 Claude Code CLI / OpenAI Codex CLI / Muse 的场景）
 * 用法：
 *   node cli/sync.js           # 执行一次多客户端增量同步
 *   node cli/sync.js --watch   # 后台静默实时监听同步
 *   node cli/sync.js --out <目录> # 指定备份目录
 */

const path = require('path');
const { getDefaultBackupDir, formatBytes } = require('../out/adapters/common');
const { BackupStorage } = require('../out/core/storage');
const { LiteSyncEngine } = require('../out/core/watcher');

const args = process.argv.slice(2);
const watchMode = args.includes('--watch') || args.includes('-w');
const outIdx = args.indexOf('--out');
const backupDir = outIdx !== -1 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : getDefaultBackupDir();

const storage = new BackupStorage(backupDir);
const engine = new LiteSyncEngine(
  {
    enabled: true,
    backupDir,
    enabledClients: ['auto'],
    sourceDirs: [],
    includeThinking: false,
    includeToolSummary: false,
    pollIntervalSeconds: 5,
    handoffMaxChars: 18000
  },
  storage,
  (msg) => console.log(`[LiteSync] ${msg}`)
);

if (watchMode) {
  console.log(`[LiteSync] 启动多客户端后台静默同步，备份目录：${backupDir}`);
  engine.start();
  process.on('SIGINT', () => {
    engine.stop();
    process.exit(0);
  });
} else {
  engine.syncAll(false).then((stats) => {
    console.log(
      `[LiteSync] 完成！探测到客户端：[${stats.detectedClients.join(', ') || '无'}]，共 ${
        stats.totalSessions
      } 条会话，占用 ${formatBytes(stats.backupBytes)}，已跳过 ${formatBytes(
        stats.skippedAssetBytes
      )} 大文件本体。`
    );
    console.log(`[LiteSync] 备份目录：${backupDir}`);
  });
}
