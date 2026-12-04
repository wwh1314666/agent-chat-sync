/**
 * Antigravity Lite Sync · 独立控制台与 CLI 共享配置存储
 * 保存在 ~/.antigravity-lite-sync-config.json（纯本地，零联网，原子写入）
 * 任何在图形界面里修改的配置，后台静默同步与控制台均实时生效
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { getDefaultBackupDir } = require('../out/adapters/common');

const CONFIG_PATH = path.join(os.homedir(), '.antigravity-lite-sync-config.json');

function getDefaultConfig() {
  return {
    enabled: true,
    backupDir: getDefaultBackupDir(),
    enabledClients: ['auto'],
    sourceDirs: [],
    includeThinking: false,
    includeToolSummary: false,
    pollIntervalSeconds: 5,
    handoffMaxChars: 18000
  };
}

function loadSharedConfig(overrideBackupDir) {
  const defaults = getDefaultConfig();
  let saved = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) || {};
    }
  } catch {
    saved = {};
  }
  const merged = {
    ...defaults,
    ...saved,
    backupDir:
      overrideBackupDir ||
      (typeof saved.backupDir === 'string' && saved.backupDir.trim()) ||
      defaults.backupDir,
    enabledClients:
      Array.isArray(saved.enabledClients) && saved.enabledClients.length > 0
        ? saved.enabledClients
        : ['auto'],
    sourceDirs: Array.isArray(saved.sourceDirs) ? saved.sourceDirs : []
  };
  return merged;
}

function saveSharedConfig(partial) {
  const current = loadSharedConfig();
  const next = {
    ...current,
    ...partial
  };
  // 安全清洗
  next.backupDir = (String(next.backupDir || '').trim()) || getDefaultBackupDir();
  next.pollIntervalSeconds = Math.min(120, Math.max(2, Number(next.pollIntervalSeconds) || 5));
  next.handoffMaxChars = Math.min(120000, Math.max(4000, Number(next.handoffMaxChars) || 18000));
  if (!Array.isArray(next.enabledClients) || next.enabledClients.length === 0) {
    next.enabledClients = ['auto'];
  }
  if (!Array.isArray(next.sourceDirs)) {
    next.sourceDirs = [];
  }

  const tmp = `${CONFIG_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, CONFIG_PATH);
  } catch {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
    try {
      fs.unlinkSync(tmp);
    } catch {
      // 忽略
    }
  }
  return next;
}

module.exports = {
  CONFIG_PATH,
  getDefaultConfig,
  loadSharedConfig,
  saveSharedConfig
};
