import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChatMessage, ParsedSession } from '../types';
import {
  extractTextAndThinking,
  inferTitleFromMessages,
  recordTouchedPath,
  safeIsDir,
  safeStat,
  walkSafeFiles
} from './common';
import { ClientAdapter, DetectedClientSession, ParseOptions } from './types';

/**
 * Claude Code 适配器（纯只读监听 ~/.claude/projects/<project>/<session>.jsonl）
 * 严格零风控：不读取 ~/.claude/.credentials.json 或任何登录凭据，只读会话对话日志
 */

export class ClaudeCodeAdapter implements ClientAdapter {
  public readonly id = 'claude-code' as const;
  public readonly displayName = 'Claude Code';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    const home = os.homedir();
    const roots = new Set<string>();

    if (process.env.CLAUDE_CONFIG_DIR) {
      const p = path.join(path.resolve(process.env.CLAUDE_CONFIG_DIR), 'projects');
      if (safeIsDir(p)) {
        roots.add(p);
      }
    }
    const defaultProjects = path.join(home, '.claude', 'projects');
    if (safeIsDir(defaultProjects)) {
      roots.add(defaultProjects);
    }

    for (const d of customDirs) {
      if (!d) {
        continue;
      }
      const p = path.join(path.resolve(d), 'projects');
      if (safeIsDir(p) && d.toLowerCase().includes('claude')) {
        roots.add(p);
      }
    }
    return Array.from(roots);
  }

  public scanSessions(customDirs: string[] = []): DetectedClientSession[] {
    const sessions: DetectedClientSession[] = [];
    for (const projectsDir of this.detectWatchRoots(customDirs)) {
      const jsonlFiles = walkSafeFiles(projectsDir, ['.jsonl'], 3, 1500);
      for (const file of jsonlFiles) {
        const stat = safeStat(file);
        if (!stat || stat.size === 0) {
          continue;
        }
        const base = path.basename(file, '.jsonl');
        // 跳过纯 agent 内部极短子日志（保留主会话与有价值的记录）
        const sessionKey = `claude_${base}`;
        sessions.push({
          sessionKey,
          client: this.id,
          clientLabel: this.displayName,
          transcriptFile: file,
          sessionDir: path.dirname(file),
          mtimeMs: stat.mtimeMs,
          size: stat.size
        });
      }
    }
    return sessions;
  }

  public parseSession(
    detected: DetectedClientSession,
    options: ParseOptions
  ): ParsedSession | undefined {
    let raw: string;
    try {
      raw = fs.readFileSync(detected.transcriptFile, 'utf8');
    } catch {
      return undefined;
    }

    const lines = raw.split(/\r?\n/);
    const messages: ChatMessage[] = [];
    const modifiedSet = new Set<string>();
    const readSet = new Set<string>();
    let firstTs = '';
    let lastTs = '';
    let workspacePath: string | undefined;
    let explicitTitle: string | undefined;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('{')) {
        continue;
      }
      let rec: Record<string, unknown>;
      try {
        rec = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (!workspacePath && typeof rec.cwd === 'string' && rec.cwd.trim()) {
        workspacePath = rec.cwd.trim();
      }
      if (!explicitTitle && typeof rec.summary === 'string' && rec.summary.trim()) {
        explicitTitle = rec.summary.trim();
      }

      const ts = String(rec.timestamp ?? rec.created_at ?? '');
      if (ts) {
        if (!firstTs) {
          firstTs = ts;
        }
        lastTs = ts;
      }

      const type = String(rec.type ?? '').toLowerCase();
      const messageObj = (rec.message as Record<string, unknown>) || rec;
      const role = String(messageObj.role ?? type).toLowerCase();

      // 跳过纯 meta / tool_result 噪音行
      if (rec.isMeta === true || type === 'system' || type === 'file-history-snapshot') {
        continue;
      }

      // 提取工具调用涉及的项目文件
      const contentField = messageObj.content ?? rec.content;
      const toolsUsed: string[] = [];
      if (Array.isArray(contentField)) {
        for (const block of contentField) {
          if (block && typeof block === 'object') {
            const b = block as Record<string, unknown>;
            if (String(b.type ?? '').toLowerCase() === 'tool_use') {
              const tName = String(b.name ?? '');
              if (tName) {
                toolsUsed.push(tName);
                recordTouchedPath(
                  tName,
                  b.input as Record<string, unknown> | undefined,
                  modifiedSet,
                  readSet
                );
              }
            }
          }
        }
      }

      if (role === 'user') {
        const { text } = extractTextAndThinking(contentField, false);
        if (text) {
          messages.push({ role: 'user', timestamp: ts, content: text });
        }
      } else if (role === 'assistant') {
        const { text, thinking } = extractTextAndThinking(contentField, options.includeThinking);
        const toolSummary =
          options.includeToolSummary && toolsUsed.length > 0 ? toolsUsed : undefined;
        if (text || thinking || toolSummary) {
          messages.push({
            role: 'assistant',
            timestamp: ts,
            content: text,
            model: typeof messageObj.model === 'string' ? messageObj.model : undefined,
            thinking,
            toolSummary
          });
        }
      }
    }

    if (messages.length === 0) {
      return undefined;
    }

    const fallbackIso = new Date(detected.mtimeMs).toISOString();
    const modifiedFiles = Array.from(modifiedSet).slice(0, 60);
    const readFiles = Array.from(readSet)
      .filter((f) => !modifiedSet.has(f))
      .slice(0, 40);

    return {
      id: detected.sessionKey,
      client: this.id,
      clientLabel: this.displayName,
      workspacePath,
      title: explicitTitle || inferTitleFromMessages(messages, detected.sessionKey),
      sourcePath: detected.transcriptFile,
      sessionDir: detected.sessionDir,
      createdAt: firstTs || fallbackIso,
      updatedAt: lastTs || fallbackIso,
      messages,
      assets: [],
      modifiedFiles,
      readFiles,
      skippedAssetBytes: 0
    };
  }
}
