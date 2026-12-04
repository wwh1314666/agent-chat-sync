import * as fs from 'fs';
import * as path from 'path';
import { BackupIndex, ClientId, ParsedSession, SessionIndexEntry } from '../types';
import { formatBytes, formatLocalTime } from '../adapters/common';

/**
 * 原子安全存储引擎
 * - 所有写入先写 .tmp 再原子 rename，断电或异常退出绝不损坏已有备份
 * - 输出结构对人类极其友好：sessions/*.md + index.json + handoff/*.md
 */

const INDEX_FILE_NAME = 'index.json';
const SESSIONS_SUBDIR = 'sessions';
const HANDOFF_SUBDIR = 'handoff';

export class BackupStorage {
  constructor(private backupDir: string) {}

  public getBackupDir(): string {
    return this.backupDir;
  }

  public setBackupDir(newDir: string): void {
    this.backupDir = newDir;
  }

  public getSessionsDir(): string {
    return path.join(this.backupDir, SESSIONS_SUBDIR);
  }

  public getHandoffDir(): string {
    return path.join(this.backupDir, HANDOFF_SUBDIR);
  }

  public getIndexPath(): string {
    return path.join(this.backupDir, INDEX_FILE_NAME);
  }

  public ensureDirectories(): void {
    fs.mkdirSync(this.backupDir, { recursive: true });
    fs.mkdirSync(this.getSessionsDir(), { recursive: true });
    fs.mkdirSync(this.getHandoffDir(), { recursive: true });
  }

  /** 读取备份索引（损坏或不存在时自动返回空索引，绝不崩溃） */
  public loadIndex(): BackupIndex {
    const empty: BackupIndex = {
      schemaVersion: 1,
      lastSyncAt: '',
      totalSessions: 0,
      totalSkippedAssetBytes: 0,
      ignoredIds: [],
      sessions: {}
    };

    const indexPath = this.getIndexPath();
    if (!fs.existsSync(indexPath)) {
      return empty;
    }

    try {
      const raw = fs.readFileSync(indexPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<BackupIndex>;
      return {
        schemaVersion: parsed.schemaVersion ?? 1,
        lastSyncAt: parsed.lastSyncAt ?? '',
        totalSessions: parsed.totalSessions ?? Object.keys(parsed.sessions ?? {}).length,
        totalSkippedAssetBytes: parsed.totalSkippedAssetBytes ?? 0,
        ignoredIds: Array.isArray(parsed.ignoredIds) ? parsed.ignoredIds : [],
        sessions: parsed.sessions ?? {}
      };
    } catch {
      return empty;
    }
  }

  /** 保存备份索引（原子写入） */
  public saveIndex(index: BackupIndex): void {
    this.ensureDirectories();
    const entries = Object.values(index.sessions);
    index.totalSessions = entries.length;
    index.totalSkippedAssetBytes = entries.reduce(
      (sum, item) => sum + (item.skippedAssetBytes || 0),
      0
    );
    index.lastSyncAt = new Date().toISOString();
    atomicWriteFile(this.getIndexPath(), JSON.stringify(index, null, 2));
  }

  /** 将解析好的会话写入干净的 Markdown 文件，并更新索引条目 */
  public writeSessionMarkdown(
    session: ParsedSession,
    fingerprint: string,
    previousEntry?: SessionIndexEntry
  ): SessionIndexEntry {
    this.ensureDirectories();

    const fileName = buildSafeFileName(session.createdAt, session.title, session.id);
    const fullPath = path.join(this.getSessionsDir(), fileName);
    const markdown = renderSessionMarkdown(session);

    atomicWriteFile(fullPath, markdown);

    // 若会话标题变更导致文件名改变，清理旧的重复文件
    if (previousEntry && previousEntry.markdownFile && previousEntry.markdownFile !== fileName) {
      const oldPath = path.join(this.getSessionsDir(), previousEntry.markdownFile);
      if (fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // 忽略删除失败
        }
      }
    }

    return {
      id: session.id,
      client: session.client,
      clientLabel: session.clientLabel,
      workspacePath: session.workspacePath,
      title: session.title,
      markdownFile: fileName,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messageCount: session.messages.length,
      assetCount: session.assets.length,
      skippedAssetBytes: session.skippedAssetBytes,
      archived: previousEntry?.archived ? true : undefined,
      sourceFingerprint: fingerprint
    };
  }

  /** 读取某个会话已保存的 Markdown 正文 */
  public readSessionMarkdown(entry: SessionIndexEntry): string | undefined {
    const fullPath = this.resolveSessionMarkdownPath(entry);
    try {
      return fs.readFileSync(fullPath, 'utf8');
    } catch {
      return undefined;
    }
  }

  public resolveSessionMarkdownPath(entry: SessionIndexEntry): string {
    return path.join(this.getSessionsDir(), entry.markdownFile);
  }

  /** 写入换号交接文件（供 @引用） */
  public writeHandoffFile(sessionId: string, title: string, content: string): string {
    this.ensureDirectories();
    const safeTitle = sanitizeFilePart(title, 28);
    const fileName = `handoff_${safeTitle}_${sessionId.slice(0, 8)}.md`;
    const fullPath = path.join(this.getHandoffDir(), fileName);
    atomicWriteFile(fullPath, content);
    return fullPath;
  }

  /** 归档或取消归档单条备份会话（仅更新本地索引，绝不改动原软件） */
  public setSessionArchived(id: string, archived: boolean): boolean {
    const index = this.loadIndex();
    const entry = index.sessions[id];
    if (!entry) {
      return false;
    }
    entry.archived = archived || undefined;
    this.saveIndex(index);
    return true;
  }

  /** 从备份目录删除单条会话并加入忽略列表（绝不删除原客户端里的任何原始数据） */
  public deleteSessionBackup(id: string): boolean {
    const index = this.loadIndex();
    const entry = index.sessions[id];
    if (!entry) {
      return false;
    }
    const fullPath = this.resolveSessionMarkdownPath(entry);
    if (fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // 忽略删除异常
      }
    }
    delete index.sessions[id];
    const ignored = new Set(index.ignoredIds || []);
    ignored.add(id);
    index.ignoredIds = Array.from(ignored);
    this.saveIndex(index);
    return true;
  }

  /** 清理旧版本误同步进来的内部子代理会话（无真实用户发言的 会话_xxxxxxxx） */
  public purgeSubagentNoise(index: BackupIndex): boolean {
    let changed = false;
    for (const [id, entry] of Object.entries(index.sessions)) {
      if (!/^会话_[a-f0-9]{8}$/i.test(entry.title)) {
        continue;
      }
      const md = this.readSessionMarkdown(entry) || '';
      if (!md.includes('## 👤 用户')) {
        const fullPath = this.resolveSessionMarkdownPath(entry);
        try {
          if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
          }
        } catch {
          // 忽略
        }
        delete index.sessions[id];
        changed = true;
      }
    }
    return changed;
  }

  /**
   * 磁盘自愈校准：
   * 1. 哪怕 index.json 丢失、损坏或网盘同步冲突，也能自动扫描 sessions/*.md 找回全部历史
   * 2. 自动清理用户已手动删除的孤立索引项，防止点击预览报错
   */
  public reconcileIndex(index: BackupIndex): boolean {
    let changed = false;
    const sessionsDir = this.getSessionsDir();
    if (!fs.existsSync(sessionsDir)) {
      return false;
    }

    let diskFiles: string[];
    try {
      diskFiles = fs.readdirSync(sessionsDir).filter((f) => f.toLowerCase().endsWith('.md'));
    } catch {
      return false;
    }

    const diskFileSet = new Set(diskFiles);
    const knownFiles = new Set<string>();

    // 1. 清理磁盘上已不存在的幽灵索引
    for (const [id, entry] of Object.entries(index.sessions)) {
      if (!diskFileSet.has(entry.markdownFile)) {
        delete index.sessions[id];
        changed = true;
      } else {
        knownFiles.add(entry.markdownFile);
      }
    }

    // 2. 自动收编磁盘上存在但索引缺失的 .md（支持直接拖入旧号文件或多机网盘合并）
    for (const fileName of diskFiles) {
      if (knownFiles.has(fileName)) {
        continue;
      }
      const fullPath = path.join(sessionsDir, fileName);
      const recovered = recoverEntryFromMarkdown(fullPath, fileName);
      if (recovered && !index.sessions[recovered.id]) {
        index.sessions[recovered.id] = recovered;
        changed = true;
      }
    }

    return changed;
  }

  /** 计算备份目录实际占用空间（不含大文件，通常极小） */
  public measureBackupSizeBytes(): number {
    let total = 0;
    const dirs = [this.getSessionsDir(), this.getHandoffDir()];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) {
        continue;
      }
      try {
        for (const name of fs.readdirSync(dir)) {
          const stat = fs.statSync(path.join(dir, name));
          if (stat.isFile()) {
            total += stat.size;
          }
        }
      } catch {
        // 忽略统计异常
      }
    }
    try {
      const idxStat = fs.statSync(this.getIndexPath());
      total += idxStat.size;
    } catch {
      // 忽略
    }
    return total;
  }
}

/** 将会话渲染为结构清晰、人类与 AI 均易读的 Markdown */
function renderSessionMarkdown(session: ParsedSession): string {
  const lines: string[] = [];

  lines.push(`# ${session.title}`);
  lines.push('');
  lines.push(`- **来源客户端**：${session.clientLabel} (\`${session.client}\`)`);
  lines.push(`- **会话 ID**：\`${session.id}\``);
  if (session.workspacePath) {
    lines.push(`- **项目工作区**：\`${session.workspacePath}\``);
  }
  lines.push(`- **创建时间**：${formatLocalTime(session.createdAt)}`);
  lines.push(`- **最后更新**：${formatLocalTime(session.updatedAt)}`);
  lines.push(`- **对话轮数**：${session.messages.length} 条消息`);
  lines.push(
    `- **附件/数据包引用**：${session.assets.length} 个（仅记录原路径，已跳过 ${formatBytes(
      session.skippedAssetBytes
    )} 本体）`
  );

  // 大工程交接核心：自动列出本会话修改与查阅过的项目文件，让新号 AI 瞬间掌握改动全貌
  if (session.modifiedFiles.length > 0 || session.readFiles.length > 0) {
    lines.push('');
    lines.push('### 🛠 本会话触碰的项目文件清单（大工程交接索引）');
    if (session.modifiedFiles.length > 0) {
      lines.push('- **修改 / 创建的文件**：');
      for (const f of session.modifiedFiles) {
        lines.push(`  - \`${f}\``);
      }
    }
    if (session.readFiles.length > 0) {
      lines.push('- **查阅过的核心文件**：');
      for (const f of session.readFiles) {
        lines.push(`  - \`${f}\``);
      }
    }
  }

  lines.push('');
  lines.push('---');
  lines.push('');

  for (const msg of session.messages) {
    const roleLabel = msg.role === 'user' ? '## 👤 用户' : `## 🤖 ${session.clientLabel}`;
    const timeSuffix = msg.timestamp ? ` · \`${formatLocalTime(msg.timestamp)}\`` : '';
    lines.push(`${roleLabel}${timeSuffix}`);
    lines.push('');

    if (msg.thinking) {
      lines.push('<details>');
      lines.push('<summary>思考过程 (Thinking)</summary>');
      lines.push('');
      lines.push(msg.thinking);
      lines.push('');
      lines.push('</details>');
      lines.push('');
    }

    if (msg.content) {
      lines.push(msg.content);
      lines.push('');
    }

    if (msg.toolSummary && msg.toolSummary.length > 0) {
      lines.push(`> 调用工具：\`${msg.toolSummary.join('`, `')}\``);
      lines.push('');
    }
  }

  if (session.assets.length > 0) {
    const maxListed = 50;
    const listed = session.assets.slice(0, maxListed);
    lines.push('---');
    lines.push('');
    lines.push('## 📎 附件与数据包路径清单（仅记录路径，未复制本体）');
    lines.push('');
    lines.push('| 文件名 | 体积 | 原始路径 |');
    lines.push('| :--- | :--- | :--- |');
    for (const asset of listed) {
      const safeName = asset.name.replace(/\|/g, '\\|');
      const safePath = asset.path.replace(/\|/g, '\\|');
      lines.push(`| ${safeName} | ${formatBytes(asset.sizeBytes)} | \`${safePath}\` |`);
    }
    if (session.assets.length > maxListed) {
      lines.push('');
      lines.push(
        `> 其余 ${session.assets.length - maxListed} 个较小文件已省略，原始目录：\`${session.sessionDir}\``
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function buildSafeFileName(createdAt: string, title: string, id: string): string {
  const datePrefix = formatDatePrefix(createdAt);
  const safeTitle = sanitizeFilePart(title, 36);
  return `${datePrefix}_${safeTitle}_${id.slice(0, 8)}.md`;
}

function formatDatePrefix(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '0000-00-00';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function sanitizeFilePart(input: string, maxLen: number): string {
  const cleaned = input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const trimmed = cleaned.slice(0, maxLen) || 'session';
  return trimmed;
}

/** 从孤立的 Markdown 备份文件中自愈恢复索引条目 */
function recoverEntryFromMarkdown(
  fullPath: string,
  fileName: string
): SessionIndexEntry | undefined {
  try {
    const stat = fs.statSync(fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const titleMatch = content.match(/^#\s+(.+)$/m);
    const idMatch = content.match(/\*\*会话 ID\*\*：`([^`]+)`/);
    const clientMatch = content.match(/\*\*来源客户端\*\*：([^\s(]+(?:\s+[^\s(]+)?)\s*\(`([^`]+)`\)/);
    const msgMatches = content.match(/^## (?:👤 用户|🤖 .+)/gm);

    const fallbackId =
      fileName.match(/_([a-zA-Z0-9-]{8,})\.md$/)?.[1] ||
      fileName.replace(/\.md$/i, '');
    const isoTime = new Date(stat.mtimeMs).toISOString();

    return {
      id: idMatch ? idMatch[1].trim() : fallbackId,
      client: (clientMatch ? clientMatch[2].trim() : 'antigravity') as ClientId,
      clientLabel: clientMatch ? clientMatch[1].trim() : 'Antigravity',
      title: titleMatch ? titleMatch[1].trim() : fileName.replace(/\.md$/i, ''),
      markdownFile: fileName,
      createdAt: isoTime,
      updatedAt: isoTime,
      messageCount: msgMatches ? msgMatches.length : 1,
      assetCount: 0,
      skippedAssetBytes: 0
    };
  } catch {
    return undefined;
  }
}

/** 原子写入：先写临时文件，再 rename 覆盖目标文件 */
function atomicWriteFile(targetPath: string, content: string): void {
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    // 极端情况下（跨盘符或杀软短暂占用）降级为直接覆盖并清理 tmp
    fs.writeFileSync(targetPath, content, 'utf8');
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // 忽略
    }
  }
}
