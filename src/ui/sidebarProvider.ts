import * as vscode from 'vscode';
import { SessionIndexEntry, SyncStats } from '../types';
import { BackupStorage } from '../core/storage';
import { formatBytes, formatLocalTime } from '../adapters/common';

/**
 * 极简侧边栏视图（TreeView）
 * - 顶部：省空间统计 + 懒人一键换号向导入口
 * - 下方：按时间自动分组（今天 / 昨天 / 近 7 天 / 更早），清爽不杂乱
 * - 悬停单条对话：一键复制换号续聊包 / 生成完整交接文件
 */

export class HistoryTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly kind: 'stat' | 'wizard' | 'filter' | 'group' | 'session',
    public readonly sessionEntry?: SessionIndexEntry,
    public readonly groupSessions?: SessionIndexEntry[]
  ) {
    super(label, collapsibleState);
  }
}

export class HistorySidebarProvider implements vscode.TreeDataProvider<HistoryTreeItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<HistoryTreeItem | undefined>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private searchQuery = '';
  private latestStats: SyncStats | undefined;

  constructor(private readonly storage: BackupStorage) {}

  public refresh(stats?: SyncStats): void {
    if (stats) {
      this.latestStats = stats;
    }
    this._onDidChangeTreeData.fire(undefined);
  }

  public setSearchQuery(query: string): void {
    this.searchQuery = query.trim().toLowerCase();
    this._onDidChangeTreeData.fire(undefined);
  }

  public getSearchQuery(): string {
    return this.searchQuery;
  }

  public getTreeItem(element: HistoryTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(element?: HistoryTreeItem): HistoryTreeItem[] {
    // 子节点：展开时间分组下的会话列表
    if (element) {
      if (element.kind === 'group' && element.groupSessions) {
        return element.groupSessions.map((s) => this.buildSessionItem(s));
      }
      return [];
    }

    const items: HistoryTreeItem[] = [];
    const index = this.storage.loadIndex();
    const allSessions = Object.values(index.sessions).sort((a, b) =>
      (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );

    const backupBytes = this.latestStats?.backupBytes ?? this.storage.measureBackupSizeBytes();
    const skippedBytes =
      this.latestStats?.skippedAssetBytes ?? index.totalSkippedAssetBytes ?? 0;

    // 1. 顶部核心状态与省空间统计卡片
    const statItem = new HistoryTreeItem(
      `已同步 ${allSessions.length} 条 · 仅占 ${formatBytes(backupBytes)}`,
      vscode.TreeItemCollapsibleState.None,
      'stat'
    );
    statItem.description =
      skippedBytes > 0 ? `已省 ${formatBytes(skippedBytes)}` : '纯文字轻量备份';
    statItem.iconPath = new vscode.ThemeIcon('pass-filled');
    statItem.tooltip = [
      `备份目录：${this.storage.getBackupDir()}`,
      `已同步会话：${allSessions.length} 条`,
      `备份实际占用：${formatBytes(backupBytes)}`,
      `已跳过大文件本体：${formatBytes(skippedBytes)}（仅保留原路径）`,
      index.lastSyncAt ? `最后同步：${formatLocalTime(index.lastSyncAt)}` : '',
      '',
      '点击打开本地备份文件夹'
    ]
      .filter(Boolean)
      .join('\n');
    statItem.command = {
      command: 'antigravityLiteSync.openBackupFolder',
      title: '打开备份文件夹'
    };
    items.push(statItem);

    // 2. 懒人一键换号导入入口
    const wizardItem = new HistoryTreeItem(
      '换新账号？点我 2 步无缝导入',
      vscode.TreeItemCollapsibleState.None,
      'wizard'
    );
    wizardItem.iconPath = new vscode.ThemeIcon('rocket');
    wizardItem.tooltip = '换号或换电脑后，点此快速指向旧备份文件夹并选择要续聊的对话';
    wizardItem.command = {
      command: 'antigravityLiteSync.handoffWizard',
      title: '启动换号一键导入向导'
    };
    items.push(wizardItem);

    // 3. 搜索筛选状态条
    if (this.searchQuery) {
      const filtered = allSessions.filter((s) => this.matchesQuery(s, this.searchQuery));
      const filterItem = new HistoryTreeItem(
        `筛选“${this.searchQuery}”：共 ${filtered.length} 条（点击清除）`,
        vscode.TreeItemCollapsibleState.None,
        'filter'
      );
      filterItem.iconPath = new vscode.ThemeIcon('clear-all');
      filterItem.command = {
        command: 'antigravityLiteSync.searchHistory',
        title: '清除搜索',
        arguments: ['']
      };
      items.push(filterItem);

      if (filtered.length === 0) {
        const emptyItem = new HistoryTreeItem(
          '未找到匹配的对话记录',
          vscode.TreeItemCollapsibleState.None,
          'stat'
        );
        emptyItem.iconPath = new vscode.ThemeIcon('info');
        items.push(emptyItem);
        return items;
      }

      // 搜索模式下直接平铺展示匹配项，少点一次展开
      for (const s of filtered) {
        items.push(this.buildSessionItem(s));
      }
      return items;
    }

    if (allSessions.length === 0) {
      const emptyItem = new HistoryTreeItem(
        '暂无已同步对话（点右上角刷新或上方导入向导）',
        vscode.TreeItemCollapsibleState.None,
        'stat'
      );
      emptyItem.iconPath = new vscode.ThemeIcon('info');
      items.push(emptyItem);
      return items;
    }

    // 4. 按时间智能分组（今天 / 昨天 / 近 7 天 / 更早）
    const groups = groupSessionsByDate(allSessions);
    for (const g of groups) {
      const groupItem = new HistoryTreeItem(
        `${g.label} (${g.sessions.length})`,
        g.defaultExpanded
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed,
        'group',
        undefined,
        g.sessions
      );
      groupItem.iconPath = new vscode.ThemeIcon('calendar');
      items.push(groupItem);
    }

    return items;
  }

  private buildSessionItem(session: SessionIndexEntry): HistoryTreeItem {
    const item = new HistoryTreeItem(
      session.title || session.id.slice(0, 8),
      vscode.TreeItemCollapsibleState.None,
      'session',
      session
    );
    item.contextValue = 'session';
    item.iconPath = new vscode.ThemeIcon('comment-discussion');

    const shortDate = formatLocalTime(session.updatedAt).slice(5, 16);
    const clientTag =
      session.clientLabel && session.clientLabel !== 'Antigravity'
        ? `[${session.clientLabel}] `
        : '';
    item.description = `${clientTag}${shortDate} · ${session.messageCount}条`;
    item.tooltip = [
      `标题：${session.title}`,
      `来源客户端：${session.clientLabel || 'Antigravity'}`,
      session.workspacePath ? `项目工作区：${session.workspacePath}` : '',
      `会话 ID：${session.id}`,
      `最后更新：${formatLocalTime(session.updatedAt)}`,
      `消息数：${session.messageCount} 条`,
      `真实附件路径引用：${session.assetCount} 个（共跳过 ${formatBytes(
        session.skippedAssetBytes
      )} 本体）`,
      '',
      '单击预览 Markdown；悬停右侧闪电图标即可一键智能导入新账号/新客户端（自动匹配最优无损模式）。'
    ]
      .filter(Boolean)
      .join('\n');

    item.command = {
      command: 'antigravityLiteSync.previewSession',
      title: '预览聊天记录',
      arguments: [item]
    };

    return item;
  }

  private matchesQuery(entry: SessionIndexEntry, query: string): boolean {
    if (
      entry.title.toLowerCase().includes(query) ||
      entry.id.toLowerCase().includes(query) ||
      (entry.clientLabel && entry.clientLabel.toLowerCase().includes(query)) ||
      (entry.client && entry.client.toLowerCase().includes(query)) ||
      (entry.workspacePath && entry.workspacePath.toLowerCase().includes(query))
    ) {
      return true;
    }
    // 兜底匹配正文内容
    const content = this.storage.readSessionMarkdown(entry);
    return Boolean(content && content.toLowerCase().includes(query));
  }
}

function groupSessionsByDate(
  sessions: SessionIndexEntry[]
): Array<{ label: string; defaultExpanded: boolean; sessions: SessionIndexEntry[] }> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - dayMs;
  const startOfLast7Days = startOfToday - 7 * dayMs;

  const today: SessionIndexEntry[] = [];
  const yesterday: SessionIndexEntry[] = [];
  const last7Days: SessionIndexEntry[] = [];
  const earlier: SessionIndexEntry[] = [];

  for (const s of sessions) {
    const t = new Date(s.updatedAt || s.createdAt).getTime();
    if (!Number.isNaN(t) && t >= startOfToday) {
      today.push(s);
    } else if (!Number.isNaN(t) && t >= startOfYesterday) {
      yesterday.push(s);
    } else if (!Number.isNaN(t) && t >= startOfLast7Days) {
      last7Days.push(s);
    } else {
      earlier.push(s);
    }
  }

  const groups: Array<{ label: string; defaultExpanded: boolean; sessions: SessionIndexEntry[] }> =
    [];
  if (today.length > 0) {
    groups.push({ label: '今天', defaultExpanded: true, sessions: today });
  }
  if (yesterday.length > 0) {
    groups.push({ label: '昨天', defaultExpanded: true, sessions: yesterday });
  }
  if (last7Days.length > 0) {
    groups.push({ label: '近 7 天', defaultExpanded: today.length + yesterday.length < 5, sessions: last7Days });
  }
  if (earlier.length > 0) {
    groups.push({ label: '更早', defaultExpanded: groups.length === 0, sessions: earlier });
  }
  return groups;
}
