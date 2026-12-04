import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChatMessage } from '../types';

/**
 * 多客户端公共安全工具模块
 * 硬红线：绝不读取任何凭据、Token、数据库或客户端配置文件，杜绝风控与隐私泄露
 */

const SENSITIVE_FILE_PATTERNS = [
  /^auth/i,
  /^token/i,
  /^cred/i,
  /^secret/i,
  /^key/i,
  /^\.env/i,
  /^settings\.json$/i,
  /^config\.json$/i,
  /^models\.json$/i,
  /^mcp_config\.json$/i,
  /^state\.vscdb/i,
  /\.sqlite/i,
  /\.db(-wal|-shm)?$/i,
  /\.lock$/i,
  /\.tmp$/i
];

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.cache',
  '__pycache__',
  'cache',
  'crashes',
  'bin',
  'lib'
]);

/** 严格过滤敏感凭据与配置文件，确保永远只读聊天日志 */
export function isSafeLogFile(fileName: string): boolean {
  const base = path.basename(fileName);
  return !SENSITIVE_FILE_PATTERNS.some((re) => re.test(base));
}

export function isIgnoredDir(dirName: string): boolean {
  return IGNORED_DIRS.has(dirName);
}

export function safeStat(targetPath: string): fs.Stats | undefined {
  try {
    return fs.statSync(targetPath);
  } catch {
    return undefined;
  }
}

export function safeIsDir(targetPath: string): boolean {
  const s = safeStat(targetPath);
  return Boolean(s && s.isDirectory());
}

export function safeIsFile(targetPath: string): boolean {
  const s = safeStat(targetPath);
  return Boolean(s && s.isFile());
}

/** 获取默认跨平台备份根目录 */
export function getDefaultBackupDir(): string {
  const home = os.homedir();
  const docsDir = path.join(home, 'Documents');
  if (safeIsDir(docsDir)) {
    return path.join(docsDir, 'Antigravity-Lite-Sync');
  }
  return path.join(home, 'Antigravity-Lite-Sync');
}

/** 递归查找指定扩展名的安全日志文件（带深度与文件数上限防卡顿） */
export function walkSafeFiles(
  rootDir: string,
  extensions: string[],
  maxDepth = 5,
  maxFiles = 2000
): string[] {
  const results: string[] = [];
  const extSet = new Set(extensions.map((e) => e.toLowerCase()));

  function walk(dir: string, depth: number): void {
    if (depth > maxDepth || results.length >= maxFiles) {
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) {
        break;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (isIgnoredDir(entry.name)) {
          continue;
        }
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        if (!isSafeLogFile(entry.name)) {
          continue;
        }
        const ext = path.extname(entry.name).toLowerCase();
        if (extSet.has(ext)) {
          results.push(full);
        }
      }
    }
  }

  walk(rootDir, 0);
  return results;
}

/** 从各种内容结构（字符串或 Anthropic/OpenAI 内容块数组）中提取纯文字与思考过程 */
export function extractTextAndThinking(
  rawContent: unknown,
  includeThinking: boolean
): { text: string; thinking?: string } {
  if (typeof rawContent === 'string') {
    return { text: rawContent.trim() };
  }
  if (!Array.isArray(rawContent)) {
    return { text: '' };
  }

  const textParts: string[] = [];
  const thinkingParts: string[] = [];

  for (const block of rawContent) {
    if (typeof block === 'string') {
      textParts.push(block);
      continue;
    }
    if (!block || typeof block !== 'object') {
      continue;
    }
    const obj = block as Record<string, unknown>;
    const bType = String(obj.type ?? '').toLowerCase();

    if (bType === 'thinking' || bType === 'reasoning') {
      if (includeThinking) {
        const t = String(obj.thinking ?? obj.text ?? obj.summary ?? '').trim();
        if (t) {
          thinkingParts.push(t);
        }
      }
      continue;
    }

    if (
      bType === 'text' ||
      bType === 'input_text' ||
      bType === 'output_text' ||
      (!bType && typeof obj.text === 'string')
    ) {
      const t = String(obj.text ?? '').trim();
      if (t) {
        textParts.push(t);
      }
    }
  }

  return {
    text: textParts.join('\n\n').trim(),
    thinking: thinkingParts.length > 0 ? thinkingParts.join('\n\n').trim() : undefined
  };
}

/** 清理并记录工具调用触碰的项目文件路径 */
export function recordTouchedPath(
  toolName: string,
  argsObj: Record<string, unknown> | undefined,
  modifiedSet: Set<string>,
  readSet: Set<string>
): void {
  if (!argsObj || typeof argsObj !== 'object') {
    return;
  }
  const lowerTool = toolName.toLowerCase();
  const writeTools = new Set([
    'write_file',
    'edit_file',
    'write_to_file',
    'replace_file_content',
    'multi_replace_file_content',
    'write',
    'edit',
    'multiedit',
    'str_replace_editor',
    'apply_patch',
    'create_file'
  ]);
  const readTools = new Set([
    'read_file',
    'view_file',
    'view_file_outline',
    'view_code_item',
    'read',
    'open_file'
  ]);

  const rawPath =
    argsObj.Path ??
    argsObj.path ??
    argsObj.file_path ??
    argsObj.filePath ??
    argsObj.TargetFile ??
    argsObj.AbsolutePath ??
    argsObj.filename;

  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return;
  }

  const cleaned = rawPath
    .trim()
    .replace(/^"+|"+$/g, '')
    .replace(/\\\\/g, '\\')
    .trim();
  if (!cleaned) {
    return;
  }

  const norm = cleaned.toLowerCase().replace(/\\/g, '/');
  if (
    norm.includes('/.gemini/antigravity/brain/') ||
    norm.includes('/.gemini/antigravity/builtin/') ||
    norm.includes('/.system_generated/')
  ) {
    return;
  }

  if (writeTools.has(lowerTool)) {
    modifiedSet.add(cleaned);
  } else if (readTools.has(lowerTool)) {
    readSet.add(cleaned);
  }
}

export function inferTitleFromMessages(messages: ChatMessage[], fallbackId: string): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim());
  if (!firstUser) {
    return `会话_${fallbackId.slice(0, 8)}`;
  }
  const singleLine = firstUser.content.replace(/\s+/g, ' ').trim();
  return singleLine.length > 36 ? `${singleLine.slice(0, 36)}…` : singleLine;
}

/** 格式化文件体积（B / KB / MB / GB） */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

/** 格式化本地可读时间 */
export function formatLocalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso || '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
