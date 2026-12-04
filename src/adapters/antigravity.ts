import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AssetReference, ChatMessage, ParsedSession } from '../types';
import {
  inferTitleFromMessages,
  recordTouchedPath,
  safeIsDir,
  safeIsFile,
  safeStat
} from './common';
import { ClientAdapter, DetectedClientSession, ParseOptions } from './types';

/**
 * Antigravity 官方客户端适配器（纯只读、零侵入）
 */

export class AntigravityAdapter implements ClientAdapter {
  public readonly id = 'antigravity' as const;
  public readonly displayName = 'Antigravity';

  public detectWatchRoots(customDirs: string[] = []): string[] {
    return this.detectRootsInternal(customDirs).map((r) => r.brainDir);
  }

  public scanSessions(customDirs: string[] = []): DetectedClientSession[] {
    const sessions: DetectedClientSession[] = [];
    for (const root of this.detectRootsInternal(customDirs)) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(root.brainDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) {
          continue;
        }
        const sessionId = entry.name;
        const sessionBrainDir = path.join(root.brainDir, sessionId);
        const transcriptFile = findBestTranscriptFile(sessionBrainDir);
        if (!transcriptFile) {
          continue;
        }
        const stat = safeStat(transcriptFile);
        if (!stat || stat.size === 0) {
          continue;
        }

        let annotationFile: string | undefined;
        if (root.annotationsDir) {
          const pbtxt = path.join(root.annotationsDir, `${sessionId}.pbtxt`);
          if (safeIsFile(pbtxt)) {
            annotationFile = pbtxt;
          }
        }

        sessions.push({
          sessionKey: sessionId,
          client: this.id,
          clientLabel: this.displayName,
          transcriptFile,
          sessionDir: sessionBrainDir,
          annotationFile,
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
    let rawText: string;
    try {
      rawText = fs.readFileSync(detected.transcriptFile, 'utf8');
    } catch {
      return undefined;
    }

    const lines = rawText.split(/\r?\n/);
    const messages: ChatMessage[] = [];
    const modifiedSet = new Set<string>();
    const readSet = new Set<string>();
    let firstTimestamp = '';
    let lastTimestamp = '';

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed || !trimmed.startsWith('{')) {
        continue;
      }
      let record: Record<string, unknown>;
      try {
        record = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        continue;
      }

      const ts = typeof record.created_at === 'string' ? record.created_at : '';
      if (ts) {
        if (!firstTimestamp) {
          firstTimestamp = ts;
        }
        lastTimestamp = ts;
      }

      if (Array.isArray(record.tool_calls)) {
        for (const tc of record.tool_calls) {
          if (tc && typeof tc === 'object') {
            const o = tc as Record<string, unknown>;
            recordTouchedPath(
              String(o.name ?? ''),
              o.args as Record<string, unknown> | undefined,
              modifiedSet,
              readSet
            );
          }
        }
      }

      const msg = extractAgyMessage(record, options);
      if (msg) {
        messages.push(msg);
      }
    }

    // 过滤内部子代理/系统任务会话（如 browser/research subagent 没有真实用户发言）
    const hasRealUserMessage = messages.some((m) => m.role === 'user');
    if (messages.length === 0 || !hasRealUserMessage) {
      return undefined;
    }

    const title =
      (detected.annotationFile ? readTitleFromPbtxt(detected.annotationFile) : undefined) ||
      inferTitleFromMessages(messages, detected.sessionKey);

    const assetScan = scanAgyAssets(detected.sessionDir);
    const fallbackIso = new Date(detected.mtimeMs).toISOString();
    const modifiedFiles = Array.from(modifiedSet).slice(0, 60);
    const readFiles = Array.from(readSet)
      .filter((f) => !modifiedSet.has(f))
      .slice(0, 40);

    return {
      id: detected.sessionKey,
      client: this.id,
      clientLabel: this.displayName,
      title,
      sourcePath: detected.transcriptFile,
      sessionDir: detected.sessionDir,
      createdAt: firstTimestamp || fallbackIso,
      updatedAt: lastTimestamp || fallbackIso,
      messages,
      assets: assetScan.assets,
      modifiedFiles,
      readFiles,
      skippedAssetBytes: assetScan.totalSkippedBytes
    };
  }

  private detectRootsInternal(
    customDirs: string[]
  ): Array<{ rootDir: string; brainDir: string; annotationsDir?: string }> {
    const home = os.homedir();
    const candidates = new Set<string>();
    for (const d of customDirs) {
      if (d && d.trim()) {
        candidates.add(path.resolve(d.trim()));
      }
    }
    for (const envKey of ['ANTIGRAVITY_HOME', 'ANTIGRAVITY_DATA_DIR', 'GEMINI_HOME']) {
      const val = process.env[envKey];
      if (val && val.trim()) {
        candidates.add(path.resolve(val.trim()));
      }
    }
    candidates.add(path.join(home, '.gemini', 'antigravity'));
    candidates.add(path.join(home, '.antigravity'));

    const results: Array<{ rootDir: string; brainDir: string; annotationsDir?: string }> = [];
    const seen = new Set<string>();

    for (const rootDir of candidates) {
      if (!safeIsDir(rootDir)) {
        continue;
      }
      const brainDir = path.join(rootDir, 'brain');
      if (safeIsDir(brainDir) && !seen.has(brainDir)) {
        seen.add(brainDir);
        const ann = path.join(rootDir, 'annotations');
        results.push({
          rootDir,
          brainDir,
          annotationsDir: safeIsDir(ann) ? ann : undefined
        });
      }
    }
    return results;
  }
}

function findBestTranscriptFile(sessionDir: string): string | undefined {
  const priorityPaths = [
    path.join(sessionDir, '.system_generated', 'logs', 'transcript_full.jsonl'),
    path.join(sessionDir, '.system_generated', 'logs', 'transcript.jsonl'),
    path.join(sessionDir, 'logs', 'transcript_full.jsonl'),
    path.join(sessionDir, 'logs', 'transcript.jsonl'),
    path.join(sessionDir, 'transcript_full.jsonl'),
    path.join(sessionDir, 'transcript.jsonl')
  ];
  for (const p of priorityPaths) {
    const stat = safeStat(p);
    if (stat && stat.isFile() && stat.size > 0) {
      return p;
    }
  }
  return undefined;
}

function extractAgyMessage(
  record: Record<string, unknown>,
  options: ParseOptions
): ChatMessage | undefined {
  const source = String(record.source ?? record.role ?? '').toUpperCase();
  const type = String(record.type ?? '').toUpperCase();
  const status = String(record.status ?? '').toUpperCase();
  const timestamp = String(record.created_at ?? record.timestamp ?? '');

  if (status === 'ERROR' || type === 'ERROR_MESSAGE' || type === 'SYSTEM_MESSAGE') {
    return undefined;
  }

  if (source === 'USER_EXPLICIT' || type === 'USER_INPUT' || source === 'USER') {
    const raw = String(record.content ?? record.text ?? record.message ?? '');
    const cleaned = cleanUserWrapper(raw);
    return cleaned ? { role: 'user', timestamp, content: cleaned } : undefined;
  }

  if (
    type === 'PLANNER_RESPONSE' ||
    source === 'ASSISTANT' ||
    (source === 'MODEL' && type !== 'GENERIC')
  ) {
    const content = String(record.content ?? record.text ?? record.message ?? '').trim();
    const thinking =
      options.includeThinking && typeof record.thinking === 'string'
        ? record.thinking.trim()
        : undefined;
    const toolSummary =
      options.includeToolSummary && Array.isArray(record.tool_calls)
        ? record.tool_calls
            .map((t) =>
              t && typeof t === 'object' ? String((t as Record<string, unknown>).name ?? '') : ''
            )
            .filter(Boolean)
        : undefined;

    if (!content && !thinking && (!toolSummary || toolSummary.length === 0)) {
      return undefined;
    }
    return {
      role: 'assistant',
      timestamp,
      content,
      model: typeof record.model === 'string' ? record.model : undefined,
      thinking: thinking || undefined,
      toolSummary: toolSummary && toolSummary.length > 0 ? toolSummary : undefined
    };
  }
  return undefined;
}

function cleanUserWrapper(raw: string): string {
  if (!raw) {
    return '';
  }
  const m = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (m && m[1]) {
    return m[1].trim();
  }
  return raw
    .replace(/The following is a <SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .replace(/<\/?USER_REQUEST>/g, '')
    .trim();
}

function readTitleFromPbtxt(pbtxtPath: string): string | undefined {
  try {
    const content = fs.readFileSync(pbtxtPath, 'utf8');
    const match = content.match(/title:\s*"((?:\\.|[^"\\])*)"/);
    if (!match || !match[1]) {
      return undefined;
    }
    return match[1]
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\n/g, ' ')
      .trim();
  } catch {
    return undefined;
  }
}

function scanAgyAssets(brainDir: string): {
  assets: AssetReference[];
  totalSkippedBytes: number;
} {
  const assets: AssetReference[] = [];
  let totalSkippedBytes = 0;
  let scanned = 0;
  const ignored = new Set(['node_modules', '.git', '.cache', '__pycache__']);

  function walk(dir: string, depth: number, inSys: boolean): void {
    if (depth > 4 || scanned >= 500) {
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned >= 500) {
        break;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) {
          continue;
        }
        walk(full, depth + 1, inSys || entry.name === '.system_generated');
      } else if (entry.isFile()) {
        scanned++;
        const lower = entry.name.toLowerCase();
        if (
          lower.endsWith('.lock') ||
          lower.endsWith('.tmp') ||
          lower === 'transcript.jsonl' ||
          lower === 'transcript_full.jsonl'
        ) {
          continue;
        }
        const stat = safeStat(full);
        if (!stat) {
          continue;
        }
        totalSkippedBytes += stat.size;
        if (inSys || lower.endsWith('.metadata.json') || /\.resolved(\.\d+)?$/.test(lower)) {
          continue;
        }
        assets.push({
          path: full,
          name: entry.name,
          ext: path.extname(entry.name).toLowerCase(),
          sizeBytes: stat.size,
          modifiedAt: new Date(stat.mtimeMs).toISOString()
        });
      }
    }
  }

  walk(brainDir, 0, false);
  assets.sort((a, b) => b.sizeBytes - a.sizeBytes);
  return { assets, totalSkippedBytes };
}
