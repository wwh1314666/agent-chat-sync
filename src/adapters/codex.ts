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
 * OpenAI Codex CLI 适配器（纯只读监听 ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl）
 * 严格零风控：不读取 ~/.codex/auth.json 或任何 API Key，仅读会话流水
 */

export class CodexAdapter implements ClientAdapter {
  public readonly id = 'codex' as const;
  public readonly displayName = 'Codex CLI';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    const home = os.homedir();
    const roots = new Set<string>();

    if (process.env.CODEX_HOME) {
      const p = path.join(path.resolve(process.env.CODEX_HOME), 'sessions');
      if (safeIsDir(p)) {
        roots.add(p);
      }
    }
    const defaultSessions = path.join(home, '.codex', 'sessions');
    if (safeIsDir(defaultSessions)) {
      roots.add(defaultSessions);
    }

    for (const d of customDirs) {
      if (!d) {
        continue;
      }
      const p = path.join(path.resolve(d), 'sessions');
      if (safeIsDir(p) && d.toLowerCase().includes('codex')) {
        roots.add(p);
      }
    }
    return Array.from(roots);
  }

  public scanSessions(customDirs: string[] = []): DetectedClientSession[] {
    const sessions: DetectedClientSession[] = [];
    for (const sessionsDir of this.detectWatchRoots(customDirs)) {
      const files = walkSafeFiles(sessionsDir, ['.jsonl'], 5, 1500);
      for (const file of files) {
        const stat = safeStat(file);
        if (!stat || stat.size === 0) {
          continue;
        }
        const base = path.basename(file, '.jsonl').replace(/^rollout-/, '');
        sessions.push({
          sessionKey: `codex_${base}`,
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

      const ts = String(rec.timestamp ?? rec.created_at ?? '');
      if (ts) {
        if (!firstTs) {
          firstTs = ts;
        }
        lastTs = ts;
      }

      const topType = String(rec.type ?? '').toLowerCase();
      const payload = (rec.payload as Record<string, unknown>) || rec;
      const pType = String(payload.type ?? '').toLowerCase();

      if (topType === 'session_meta' && typeof payload.cwd === 'string') {
        workspacePath = payload.cwd;
        continue;
      }

      // 提取函数调用触碰的文件路径（兼容 write_file/edit 与 Codex 原生 apply_patch）
      if (pType === 'function_call' || pType === 'custom_tool_call') {
        const tName = String(payload.name ?? '');
        const rawArgs = payload.arguments ?? payload.input;
        if (tName.toLowerCase().includes('apply_patch') && typeof rawArgs === 'string') {
          extractCodexPatchFiles(rawArgs, modifiedSet);
          continue;
        }
        let argsObj: Record<string, unknown> | undefined;
        if (typeof rawArgs === 'string') {
          try {
            argsObj = JSON.parse(rawArgs) as Record<string, unknown>;
          } catch {
            // 忽略非 JSON 参数
          }
        } else if (rawArgs && typeof rawArgs === 'object') {
          argsObj = rawArgs as Record<string, unknown>;
        }
        recordTouchedPath(tName, argsObj, modifiedSet, readSet);
        continue;
      }

      // 兼容 Codex event_msg (user_message / agent_message) 与 response_item (message)
      if (pType === 'user_message') {
        const text = cleanCodexUserText(String(payload.message ?? payload.text ?? ''));
        if (text) {
          messages.push({ role: 'user', timestamp: ts, content: text });
        }
        continue;
      }

      if (pType === 'agent_message') {
        const text = String(payload.message ?? payload.text ?? '').trim();
        if (text) {
          messages.push({ role: 'assistant', timestamp: ts, content: text });
        }
        continue;
      }

      if (pType === 'message') {
        const role = String(payload.role ?? '').toLowerCase();
        const { text, thinking } = extractTextAndThinking(
          payload.content,
          options.includeThinking
        );
        if (role === 'user') {
          const cleaned = cleanCodexUserText(text);
          if (cleaned) {
            messages.push({ role: 'user', timestamp: ts, content: cleaned });
          }
        } else if (role === 'assistant' && (text || thinking)) {
          messages.push({ role: 'assistant', timestamp: ts, content: text, thinking });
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
      title: inferTitleFromMessages(messages, detected.sessionKey),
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

/** 过滤 Codex 自动注入的系统环境上下文块，只保留真实用户输入 */
function cleanCodexUserText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (
    trimmed.startsWith('<environment_context>') ||
    trimmed.startsWith('<permissions instructions>') ||
    trimmed.startsWith('<INSTRUCTIONS>') ||
    trimmed.startsWith('# AGENTS.md instructions')
  ) {
    return '';
  }
  return trimmed
    .replace(/<environment_context>[\s\S]*?<\/environment_context>/g, '')
    .trim();
}

/** 从 Codex apply_patch 补丁文本中提取被修改/新增的文件路径 */
function extractCodexPatchFiles(patchText: string, modifiedSet: Set<string>): void {
  const regex = /^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*(.+)$/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(patchText)) !== null) {
    const filePath = match[1].trim();
    if (filePath) {
      modifiedSet.add(filePath);
    }
  }
}
