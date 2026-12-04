/**
 * Antigravity Lite Sync (Multi-Client) 核心类型定义
 * 统一抽象多客户端聊天日志，确保零风控、纯本地只读、跨客户端无缝互导
 */

export type ClientId =
  | 'antigravity'
  | 'claude-code'
  | 'codex'
  | 'workbuddy'
  | 'muse'
  | 'custom';

export interface AssetReference {
  /** 文件原始绝对路径（仅记录路径，绝不复制文件本体） */
  path: string;
  /** 文件名 */
  name: string;
  /** 扩展名（小写，含点号） */
  ext: string;
  /** 文件体积（字节） */
  sizeBytes: number;
  /** 最后修改时间（ISO 字符串） */
  modifiedAt: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  timestamp: string;
  content: string;
  model?: string;
  thinking?: string;
  toolSummary?: string[];
}

export interface ParsedSession {
  /** 全局唯一会话 ID（带客户端前缀防跨端冲突，antigravity 保持兼容原 ID） */
  id: string;
  /** 来源客户端标识 */
  client: ClientId;
  /** 客户端友好显示名 */
  clientLabel: string;
  /** 所属项目工作区路径（如 Claude Code / Codex 可识别出项目路径） */
  workspacePath?: string;
  title: string;
  sourcePath: string;
  sessionDir: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  assets: AssetReference[];
  /** 本会话修改/创建过的项目文件路径（去重，用于大工程无损交接） */
  modifiedFiles: string[];
  /** 本会话查阅过的核心项目文件路径（去重） */
  readFiles: string[];
  /** 本会话跳过的二进制/附件总字节数 */
  skippedAssetBytes: number;
}

export interface SessionIndexEntry {
  id: string;
  client: ClientId;
  clientLabel: string;
  workspacePath?: string;
  title: string;
  markdownFile: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  assetCount: number;
  skippedAssetBytes: number;
  /** 是否已在备份面板中归档 */
  archived?: boolean;
  /** 源文件修改指纹，用于零开销增量跳过 */
  sourceFingerprint?: string;
}

export interface BackupIndex {
  schemaVersion: number;
  lastSyncAt: string;
  totalSessions: number;
  totalSkippedAssetBytes: number;
  /** 用户在备份中主动删除的会话 ID，后续同步将自动忽略（绝不改动原客户端数据） */
  ignoredIds?: string[];
  sessions: Record<string, SessionIndexEntry>;
}

export interface SyncConfig {
  enabled: boolean;
  backupDir: string;
  /** 启用的客户端列表（空数组或含 'auto' 表示自动探测本机全部主流客户端） */
  enabledClients: string[];
  sourceDirs: string[];
  includeThinking: boolean;
  includeToolSummary: boolean;
  pollIntervalSeconds: number;
  handoffMaxChars: number;
}

export interface SyncStats {
  totalSessions: number;
  syncedThisRun: number;
  backupBytes: number;
  skippedAssetBytes: number;
  lastSyncAt: string;
  detectedClients: string[];
}
