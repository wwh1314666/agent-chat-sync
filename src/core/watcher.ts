import * as fs from 'fs';
import { getActiveAdapters } from '../adapters';
import { SyncConfig, SyncStats } from '../types';
import { BackupStorage } from './storage';

/**
 * 多客户端静默实时增量同步引擎
 * - 统一调度 Antigravity / Claude Code / Codex / WorkBuddy / Muse / Custom 适配器
 * - 结合 fs.watch 实时触发 + 极轻量定时指纹兜底
 * - 全程纯只读访问各客户端日志，绝不触碰任何客户端本体、数据库或登录态（零风控）
 */

export type SyncListener = (stats: SyncStats) => void;

export class LiteSyncEngine {
  private watchers: fs.FSWatcher[] = [];
  private pollTimer: NodeJS.Timeout | undefined;
  private debounceTimer: NodeJS.Timeout | undefined;
  private isSyncing = false;
  private pendingResync = false;
  private lastStats: SyncStats;
  private listeners: SyncListener[] = [];

  constructor(
    private config: SyncConfig,
    private storage: BackupStorage,
    private log: (msg: string) => void
  ) {
    const idx = this.storage.loadIndex();
    this.lastStats = {
      totalSessions: Object.keys(idx.sessions).length,
      syncedThisRun: 0,
      backupBytes: this.storage.measureBackupSizeBytes(),
      skippedAssetBytes: idx.totalSkippedAssetBytes,
      lastSyncAt: idx.lastSyncAt,
      detectedClients: []
    };
  }

  public onDidSync(listener: SyncListener): void {
    this.listeners.push(listener);
  }

  public getLastStats(): SyncStats {
    return this.lastStats;
  }

  public updateConfig(newConfig: SyncConfig): void {
    this.config = newConfig;
    this.storage.setBackupDir(newConfig.backupDir);
    this.restart();
  }

  public start(): void {
    this.stop();
    if (!this.config.enabled) {
      this.log('后台实时同步已关闭（仅保留历史浏览与跨端导入）。');
      return;
    }

    void this.syncAll(false);

    const adapters = getActiveAdapters(this.config.enabledClients);
    const watchedRoots = new Set<string>();
    const detectedClientNames = new Set<string>();

    for (const adapter of adapters) {
      const roots = adapter.detectWatchRoots(this.config.sourceDirs);
      if (roots.length > 0) {
        detectedClientNames.add(adapter.displayName);
      }
      for (const rootDir of roots) {
        if (watchedRoots.has(rootDir)) {
          continue;
        }
        watchedRoots.add(rootDir);
        try {
          const watcher = fs.watch(rootDir, { recursive: true }, (_event, filename) => {
            if (!filename) {
              return;
            }
            const lower = filename.toLowerCase();
            if (lower.endsWith('.jsonl') || lower.endsWith('.json') || lower.endsWith('.pbtxt')) {
              this.scheduleDebouncedSync();
            }
          });
          watcher.on('error', () => {
            // 静默忽略监听错误，由定时兜底接管
          });
          this.watchers.push(watcher);
        } catch {
          // 平台不支持 recursive watch 时由定时兜底接管
        }
      }
    }

    const intervalMs = Math.max(2, this.config.pollIntervalSeconds) * 1000;
    this.pollTimer = setInterval(() => {
      void this.syncAll(false);
    }, intervalMs);

    this.log(
      `多客户端静默同步引擎已启动：探测到 [${
        Array.from(detectedClientNames).join(', ') || '无'
      }]，兜底间隔 ${this.config.pollIntervalSeconds}s。`
    );
  }

  public restart(): void {
    this.start();
  }

  public stop(): void {
    for (const w of this.watchers) {
      try {
        w.close();
      } catch {
        // 忽略
      }
    }
    this.watchers = [];
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
  }

  private scheduleDebouncedSync(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.syncAll(false);
    }, 1200);
  }

  public async syncAll(forceFull = false): Promise<SyncStats> {
    if (this.isSyncing) {
      this.pendingResync = true;
      return this.lastStats;
    }

    this.isSyncing = true;
    let syncedCount = 0;

    try {
      const adapters = getActiveAdapters(this.config.enabledClients);
      const index = this.storage.loadIndex();
      let indexDirty = this.storage.reconcileIndex(index);
      if (this.storage.purgeSubagentNoise(index)) {
        indexDirty = true;
      }
      const detectedClientNames = new Set<string>();

      for (const adapter of adapters) {
        const roots = adapter.detectWatchRoots(this.config.sourceDirs);
        if (roots.length > 0) {
          detectedClientNames.add(adapter.displayName);
        }
        const sessionFiles = adapter.scanSessions(this.config.sourceDirs);
        const ignoredSet = new Set(index.ignoredIds || []);
        for (const sf of sessionFiles) {
          if (ignoredSet.has(sf.sessionKey)) {
            continue;
          }
          const fingerprint = `v5:${sf.client}:${sf.size}:${Math.floor(sf.mtimeMs)}:${
            this.config.includeThinking ? 1 : 0
          }:${this.config.includeToolSummary ? 1 : 0}`;
          const prev = index.sessions[sf.sessionKey];

          if (!forceFull && prev && prev.sourceFingerprint === fingerprint) {
            continue;
          }

          const parsed = adapter.parseSession(sf, {
            includeThinking: this.config.includeThinking,
            includeToolSummary: this.config.includeToolSummary
          });
          if (!parsed) {
            continue;
          }

          const newEntry = this.storage.writeSessionMarkdown(parsed, fingerprint, prev);
          index.sessions[sf.sessionKey] = newEntry;
          indexDirty = true;
          syncedCount++;
        }
      }

      if (indexDirty || forceFull) {
        this.storage.saveIndex(index);
      }

      this.lastStats = {
        totalSessions: Object.keys(index.sessions).length,
        syncedThisRun: syncedCount,
        backupBytes: this.storage.measureBackupSizeBytes(),
        skippedAssetBytes: index.totalSkippedAssetBytes,
        lastSyncAt: index.lastSyncAt || new Date().toISOString(),
        detectedClients: Array.from(detectedClientNames)
      };

      if (syncedCount > 0) {
        this.log(
          `多端增量同步完成：本次更新 ${syncedCount} 条，总计 ${this.lastStats.totalSessions} 条。`
        );
      }

      this.emitStats();
    } catch (err) {
      this.log(`同步出现可恢复异常（已安全隔离，绝不影响客户端本体）：${String(err)}`);
    } finally {
      this.isSyncing = false;
      if (this.pendingResync) {
        this.pendingResync = false;
        this.scheduleDebouncedSync();
      }
    }

    return this.lastStats;
  }

  private emitStats(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.lastStats);
      } catch {
        // 忽略单个 UI 监听错误
      }
    }
  }
}
