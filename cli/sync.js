#!/usr/bin/env node
/**
 * Antigravity Lite Sync · 零依赖多客户端独立 CLI
 * 自动共享 ~/.antigravity-lite-sync-config.json，与图形控制台无缝联动
 */

const fs = require('fs');
const path = require('path');
const { formatBytes } = require('../out/adapters/common');
const { BackupStorage } = require('../out/core/storage');
const { LiteSyncEngine } = require('../out/core/watcher');
const { CONFIG_PATH, loadSharedConfig } = require('./configStore');

const args = process.argv.slice(2);
const watchMode = args.includes('--watch') || args.includes('-w');
const outIdx = args.indexOf('--out');
const overrideDir = outIdx !== -1 && args[outIdx + 1] ? path.resolve(args[outIdx + 1]) : undefined;

let config = loadSharedConfig(overrideDir);
const storage = new BackupStorage(config.backupDir);
const engine = new LiteSyncEngine(config, storage, (msg) => console.log(`[LiteSync] ${msg}`));

if (watchMode) {
  console.log(`[LiteSync] 启动多客户端后台静默同步，备份目录：${config.backupDir}`);
  engine.start();

  // 监听共享配置文件变化，用户在图形界面改完设置自动热重载
  let lastConfigMtime = 0;
  setInterval(() => {
    try {
      if (!fs.existsSync(CONFIG_PATH)) {
        return;
      }
      const stat = fs.statSync(CONFIG_PATH);
      if (stat.mtimeMs > lastConfigMtime) {
        lastConfigMtime = stat.mtimeMs;
        const updated = loadSharedConfig(overrideDir);
        engine.updateConfig(updated);
      }
    } catch {
      // 静默容错
    }
  }, 3000);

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
    console.log(`[LiteSync] 备份目录：${config.backupDir}`);
  });
}
