import { ClientId, ParsedSession } from '../types';

/**
 * 统一多客户端只读适配器接口
 * 所有适配器严守零风控红线：纯只读、零联网、不触碰客户端本体与凭据文件
 */

export interface DetectedClientSession {
  /** 跨客户端唯一键 */
  sessionKey: string;
  client: ClientId;
  clientLabel: string;
  transcriptFile: string;
  sessionDir: string;
  annotationFile?: string;
  workspacePath?: string;
  mtimeMs: number;
  size: number;
}

export interface ParseOptions {
  includeThinking: boolean;
  includeToolSummary: boolean;
}

export interface ClientAdapter {
  readonly id: ClientId;
  readonly displayName: string;
  /** 探测本机存在的只读监控目录 */
  detectWatchRoots(customDirs?: string[]): string[];
  /** 扫描该客户端所有可同步会话文件 */
  scanSessions(customDirs?: string[]): DetectedClientSession[];
  /** 将单个会话解析为统一脱水结构 */
  parseSession(
    detected: DetectedClientSession,
    options: ParseOptions
  ): ParsedSession | undefined;
}
