import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChatMessage, ClientId, ParsedSession } from '../types';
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
 * 通用 JSONL / JSON 会话解析基类
 * 复用于 WorkBuddy (CodeBuddy)、Muse 以及用户自定义的任意未来客户端
 * 严格遵守黑名单过滤，绝不读取任何凭据或配置文件
 */

abstract class GenericJsonAdapter implements ClientAdapter {
  public abstract readonly id: ClientId;
  public abstract readonly displayName: string;
  protected abstract readonly keyPrefix: string;

  public abstract detectWatchRoots(customDirs?: string[]): string[];

  public scanSessions(customDirs: string[] = []): DetectedClientSession[] {
    const sessions: DetectedClientSession[] = [];
    for (const root of this.detectWatchRoots(customDirs)) {
      const files = walkSafeFiles(root, ['.jsonl', '.json'], 4, 1000);
      for (const file of files) {
        const stat = safeStat(file);
        // 跳过空文件与超大非聊天单文件（> 25MB）
        if (!stat || stat.size === 0 || stat.size > 25 * 1024 * 1024) {
          continue;
        }
        const base = path.basename(file, path.extname(file));
        if (base.toLowerCase() === 'sessions' || base.toLowerCase() === 'index') {
          continue;
        }
        sessions.push({
          sessionKey: `${this.keyPrefix}_${base}`,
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

    const records: Record<string, unknown>[] = [];
    const ext = path.extname(detected.transcriptFile).toLowerCase();

    if (ext === '.json') {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item === 'object') {
              records.push(item as Record<string, unknown>);
            }
          }
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>;
          const arr = obj.messages ?? obj.history ?? obj.items ?? obj.turns;
          if (Array.isArray(arr)) {
            for (const item of arr) {
              if (item && typeof item === 'object') {
                records.push(item as Record<string, unknown>);
              }
            }
          }
        }
      } catch {
        return undefined;
      }
    } else {
      for (const line of raw.split(/\r?\n/)) {
        const t = line.trim();
        if (!t || !t.startsWith('{')) {
          continue;
        }
        try {
          records.push(JSON.parse(t) as Record<string, unknown>);
        } catch {
          continue;
        }
      }
    }

    const messages: ChatMessage[] = [];
    const modifiedSet = new Set<string>();
    const readSet = new Set<string>();
    let firstTs = '';
    let lastTs = '';

    for (const rec of records) {
      const payload =
        rec.payload && typeof rec.payload === 'object'
          ? (rec.payload as Record<string, unknown>)
          : rec.message && typeof rec.message === 'object'
            ? (rec.message as Record<string, unknown>)
            : rec;

      const ts = String(rec.timestamp ?? rec.created_at ?? payload.timestamp ?? '');
      if (ts) {
        if (!firstTs) {
          firstTs = ts;
        }
        lastTs = ts;
      }

      if (Array.isArray(payload.tool_calls)) {
        for (const tc of payload.tool_calls) {
          if (tc && typeof tc === 'object') {
            const o = tc as Record<string, unknown>;
            recordTouchedPath(
              String(o.name ?? ''),
              (o.args ?? o.input ?? o.arguments) as Record<string, unknown> | undefined,
              modifiedSet,
              readSet
            );
          }
        }
      }

      const roleRaw = String(payload.role ?? rec.role ?? rec.source ?? rec.type ?? '').toLowerCase();
      const contentRaw = payload.content ?? payload.text ?? payload.message ?? rec.content ?? rec.text;

      if (roleRaw.includes('user') || roleRaw === 'human') {
        const { text } = extractTextAndThinking(contentRaw, false);
        if (text) {
          messages.push({ role: 'user', timestamp: ts, content: text });
        }
      } else if (
        roleRaw.includes('assistant') ||
        roleRaw.includes('model') ||
        roleRaw.includes('agent') ||
        roleRaw === 'ai'
      ) {
        const { text, thinking } = extractTextAndThinking(contentRaw, options.includeThinking);
        if (text || thinking) {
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

/** WorkBuddy / Tencent CodeBuddy 适配器 */
export class WorkBuddyAdapter extends GenericJsonAdapter {
  public readonly id = 'workbuddy' as const;
  public readonly displayName = 'WorkBuddy';
  protected readonly keyPrefix = 'workbuddy';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    const home = os.homedir();
    const candidates = [
      process.env.WORKBUDDY_HOME,
      path.join(home, '.workbuddy', 'sessions'),
      path.join(home, '.workbuddy'),
      path.join(home, '.codebuddy', 'sessions'),
      path.join(home, 'WorkBuddy'),
      process.env.APPDATA ? path.join(process.env.APPDATA, 'CodeBuddyExtension', 'Data') : undefined,
      path.join(home, 'Library', 'Application Support', 'CodeBuddyExtension', 'Data'),
      ...customDirs.filter((d) => /workbuddy|codebuddy/i.test(d))
    ];
    return Array.from(new Set(candidates.filter((p): p is string => Boolean(p && safeIsDir(p)))));
  }
}

/** Muse (Muse Code) 适配器 */
export class MuseAdapter extends GenericJsonAdapter {
  public readonly id = 'muse' as const;
  public readonly displayName = 'Muse';
  protected readonly keyPrefix = 'muse';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    const home = os.homedir();
    const candidates = [
      process.env.MUSE_AGENTS_DIR,
      path.join(home, 'agents'),
      path.join(home, '.muse', 'sessions'),
      ...customDirs.filter((d) => /muse/i.test(d))
    ];
    return Array.from(new Set(candidates.filter((p): p is string => Boolean(p && safeIsDir(p)))));
  }
}

/** 自定义/未来客户端通用适配器 */
export class CustomAdapter extends GenericJsonAdapter {
  public readonly id = 'custom' as const;
  public readonly displayName = 'Custom';
  protected readonly keyPrefix = 'custom';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    return Array.from(
      new Set(
        customDirs
          .filter((d) => d && !/antigravity|claude|codex|workbuddy|codebuddy|muse/i.test(d))
          .map((d) => path.resolve(d.trim()))
          .filter((p) => safeIsDir(p))
      )
    );
  }
}
