import * as fs from 'fs';
import * as vscode from 'vscode';
import { SyncConfig } from './types';
import { getDefaultBackupDir, formatBytes } from './adapters/common';
import { BackupStorage } from './core/storage';
import { LiteSyncEngine } from './core/watcher';
import { HistorySidebarProvider, HistoryTreeItem } from './ui/sidebarProvider';
import {
  buildClipboardHandoff,
  buildSmartHandoff,
  createFullHandoffFile
} from './utils/handoff';

/**
 * Antigravity Lite Sync 扩展主入口
 * 铁律：零侵入、全异常隔离、随 Antigravity 自动静默启停
 */

let engine: LiteSyncEngine | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Antigravity Lite Sync');
  const log = (msg: string) => {
    const time = new Date().toLocaleTimeString();
    output.appendLine(`[${time}] ${msg}`);
  };

  try {
    const config = readSyncConfig();
    const storage = new BackupStorage(config.backupDir);
    const sidebar = new HistorySidebarProvider(storage);
    engine = new LiteSyncEngine(config, storage, log);

    // 1. 注册侧边栏视图
    const treeView = vscode.window.createTreeView('antigravityLiteSync.historyView', {
      treeDataProvider: sidebar,
      showCollapseAll: false
    });
    context.subscriptions.push(treeView);

    // 2. 底部状态栏低调指示灯（点击直达懒人快捷菜单）
    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
    statusBar.command = 'antigravityLiteSync.quickMenu';
    const updateStatusBar = () => {
      const stats = engine?.getLastStats();
      const cfg = readSyncConfig();
      if (!cfg.enabled) {
        statusBar.text = '$(circle-slash) AGY Sync: 已暂停';
        statusBar.tooltip = '后台同步已关闭，点击打开快捷菜单';
      } else {
        const count = stats?.totalSessions ?? 0;
        statusBar.text = `$(sync) AGY Sync: ${count}`;
        statusBar.tooltip = [
          `Antigravity Lite Sync 后台静默守护中（纯只读不碰本体）`,
          `已同步对话：${count} 条`,
          `备份实际占用：${formatBytes(stats?.backupBytes ?? 0)}`,
          `已跳过大文件本体：${formatBytes(stats?.skippedAssetBytes ?? 0)}`,
          `备份目录：${storage.getBackupDir()}`,
          '',
          '点击打开快捷菜单（换号导入 / 搜索 / 同步 / 设置）'
        ].join('\n');
      }
      statusBar.show();
    };
    context.subscriptions.push(statusBar);

    let welcomeShown = context.globalState.get<boolean>('agyLiteSync.welcomeShown', false);
    engine.onDidSync((stats) => {
      sidebar.refresh(stats);
      updateStatusBar();

      // 首次安装同步完成后给一次克制的安全感提示，之后永不打扰
      if (!welcomeShown && stats.totalSessions > 0) {
        welcomeShown = true;
        void context.globalState.update('agyLiteSync.welcomeShown', true);
        void vscode.window
          .showInformationMessage(
            `Antigravity Lite Sync 已在后台静默守护您的聊天记录：已同步 ${stats.totalSessions} 条（仅占 ${formatBytes(
              stats.backupBytes
            )}，已跳过 ${formatBytes(stats.skippedAssetBytes)} 大文件）。`,
            '打开备份文件夹',
            '切换为网盘同步目录'
          )
          .then((choice) => {
            if (choice === '打开备份文件夹') {
              void vscode.commands.executeCommand('antigravityLiteSync.openBackupFolder');
            } else if (choice === '切换为网盘同步目录') {
              void vscode.commands.executeCommand('antigravityLiteSync.selectBackupFolder');
            }
          });
      }
    });

    // 3. 注册所有命令（均做异常兜底）
    context.subscriptions.push(
      vscode.commands.registerCommand('antigravityLiteSync.quickMenu', async () => {
        const stats = engine?.getLastStats();
        const picked = await vscode.window.showQuickPick(
          [
            {
              label: '$(rocket) 换新账号一键导入向导',
              description: '选一条历史对话 → 一键复制续聊包或生成 @引用 文件',
              cmd: 'antigravityLiteSync.handoffWizard'
            },
            {
              label: '$(search) 搜索历史聊天记录',
              description: `当前共 ${stats?.totalSessions ?? 0} 条，支持标题与正文检索`,
              cmd: 'antigravityLiteSync.searchHistory'
            },
            {
              label: '$(sync) 立即全量同步并校准',
              description: `仅占 ${formatBytes(stats?.backupBytes ?? 0)} · 已省 ${formatBytes(
                stats?.skippedAssetBytes ?? 0
              )}`,
              cmd: 'antigravityLiteSync.syncNow'
            },
            {
              label: '$(folder-opened) 打开本地备份文件夹',
              description: storage.getBackupDir(),
              cmd: 'antigravityLiteSync.openBackupFolder'
            },
            {
              label: '$(cloud-download) 切换 / 导入备份目录（网盘或旧号）',
              description: '支持指向 OneDrive / 坚果云 / iCloud / 私有 Git 目录',
              cmd: 'antigravityLiteSync.selectBackupFolder'
            },
            {
              label: '$(gear) 打开插件设置',
              description: '配置是否包含思考过程、轮询间隔、自定义数据目录等',
              cmd: 'antigravityLiteSync.openSettings'
            }
          ],
          {
            title: 'Antigravity Lite Sync · 快捷菜单',
            placeHolder: '纯本地静默守护中，选择要执行的操作...'
          }
        );
        if (picked) {
          await vscode.commands.executeCommand(picked.cmd);
        }
      }),

      vscode.commands.registerCommand('antigravityLiteSync.syncNow', async () => {
        try {
          statusBar.text = '$(sync~spin) AGY Sync: 同步中...';
          const stats = await engine?.syncAll(true);
          updateStatusBar();
          if (stats) {
            vscode.window.setStatusBarMessage(
              `AGY Lite Sync：已同步 ${stats.totalSessions} 条对话（本次更新 ${stats.syncedThisRun} 条）`,
              4000
            );
          }
        } catch (err) {
          log(`手动同步异常：${String(err)}`);
        }
      }),

      vscode.commands.registerCommand(
        'antigravityLiteSync.searchHistory',
        async (preset?: string) => {
          if (typeof preset === 'string') {
            sidebar.setSearchQuery(preset);
            return;
          }
          const keyword = await vscode.window.showInputBox({
            prompt: '输入关键词搜索历史聊天标题或正文（留空清除筛选）',
            value: sidebar.getSearchQuery(),
            placeHolder: '例如：部署、作品集、报错信息...'
          });
          if (keyword !== undefined) {
            sidebar.setSearchQuery(keyword);
          }
        }
      ),

      vscode.commands.registerCommand('antigravityLiteSync.openBackupFolder', async () => {
        try {
          storage.ensureDirectories();
          await vscode.env.openExternal(vscode.Uri.file(storage.getBackupDir()));
        } catch (err) {
          log(`打开备份目录失败：${String(err)}`);
        }
      }),

      vscode.commands.registerCommand('antigravityLiteSync.handoffWizard', async () => {
        try {
          const action = await vscode.window.showQuickPick(
            [
              {
                label: '$(zap) 1. 智能一键换号导入（推荐 · 自动识别长短对话）',
                description: '普通对话直拷全文；大型工程自动生成无截断交接文件防漏细节',
                id: 'pick-smart'
              },
              {
                label: '$(folder-opened) 2. 切换/指向旧账号的备份文件夹（换电脑或网盘同步用）',
                description: `当前目录：${storage.getBackupDir()}`,
                id: 'pick-dir'
              },
              {
                label: '$(gear) 3. 打开图形化设置面板',
                description: '默认已是最优配置，通常无需手动调整',
                id: 'open-settings'
              }
            ],
            {
              title: 'Antigravity Lite Sync · 换号无缝导入向导',
              placeHolder: '零配置自动匹配最优模式，选择操作即可...'
            }
          );
          if (!action) {
            return;
          }
          if (action.id === 'pick-dir') {
            await vscode.commands.executeCommand('antigravityLiteSync.selectBackupFolder');
            return;
          }
          if (action.id === 'open-settings') {
            await vscode.commands.executeCommand('antigravityLiteSync.openSettings');
            return;
          }

          const idx = storage.loadIndex();
          const sessions = Object.values(idx.sessions).sort((a, b) =>
            (b.updatedAt || '').localeCompare(a.updatedAt || '')
          );
          if (sessions.length === 0) {
            vscode.window.showInformationMessage(
              '当前备份目录暂无记录，请先选择旧账号的备份文件夹或等待同步完成。'
            );
            return;
          }

          const pickedSession = await vscode.window.showQuickPick(
            sessions.map((s) => ({
              label: s.title,
              description: `${s.messageCount} 条消息 · 附件引用 ${s.assetCount} 个`,
              detail: `最后更新：${s.updatedAt} · ID: ${s.id.slice(0, 8)}`,
              entry: s
            })),
            {
              title: '选择要导入新账号的历史对话（支持直接打字搜索）',
              placeHolder: '按回车后将自动匹配最优无损模式，直接去新号 Ctrl+V 即可...'
            }
          );
          if (!pickedSession) {
            return;
          }

          const fakeItem = new HistoryTreeItem(
            pickedSession.entry.title,
            vscode.TreeItemCollapsibleState.None,
            'session',
            pickedSession.entry
          );
          await vscode.commands.executeCommand('antigravityLiteSync.smartHandoff', fakeItem);
        } catch (err) {
          log(`换号向导执行异常：${String(err)}`);
        }
      }),

      vscode.commands.registerCommand(
        'antigravityLiteSync.smartHandoff',
        async (item?: HistoryTreeItem) => {
          const entry = item?.sessionEntry;
          if (!entry) {
            return;
          }
          const cfg = readSyncConfig();
          const res = buildSmartHandoff(storage, entry, cfg.handoffMaxChars);
          if (!res) {
            vscode.window.showWarningMessage('读取该会话内容失败，请先刷新同步。');
            return;
          }
          await vscode.env.clipboard.writeText(res.clipboardText);
          if (res.mode === 'file' && res.filePath) {
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(res.filePath));
            await vscode.window.showTextDocument(doc, { preview: true });
            vscode.window.showInformationMessage(
              `检测到「${entry.title}」为大型长对话（约 ${res.originalLength} 字），已自动切换无损交接文件模式并复制引导语！去新号按 Ctrl+V 发送即可完整承接，绝不漏细节。`
            );
          } else {
            vscode.window.showInformationMessage(
              `已自动复制「${entry.title}」完整无损续聊包（含触碰文件清单）！去新号对话框按 Ctrl+V 发送即可无缝接续。`
            );
          }
        }
      ),

      vscode.commands.registerCommand('antigravityLiteSync.selectBackupFolder', async () => {
        const picked = await vscode.window.showOpenDialog({
          canSelectFiles: false,
          canSelectFolders: true,
          canSelectMany: false,
          openLabel: '设为同步/导入目录',
          title: '选择备份目录（换新账号时直接指向旧备份文件夹即可一键导入全部历史）'
        });
        if (!picked || picked.length === 0) {
          return;
        }
        const newDir = picked[0].fsPath;
        await vscode.workspace
          .getConfiguration('antigravityLiteSync')
          .update('backupDir', newDir, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`已切换备份目录为：${newDir}，正在加载历史记录...`);
      }),

      vscode.commands.registerCommand('antigravityLiteSync.openSettings', () => {
        void vscode.commands.executeCommand(
          'workbench.action.openSettings',
          '@ext:wwh1314666.antigravity-lite-sync'
        );
      }),

      vscode.commands.registerCommand(
        'antigravityLiteSync.previewSession',
        async (item?: HistoryTreeItem) => {
          const entry = item?.sessionEntry;
          if (!entry) {
            return;
          }
          const filePath = storage.resolveSessionMarkdownPath(entry);
          if (!fs.existsSync(filePath)) {
            vscode.window.showWarningMessage('未找到该会话的 Markdown 文件，请先点击刷新同步。');
            return;
          }
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
          await vscode.window.showTextDocument(doc, { preview: true });
        }
      ),

      vscode.commands.registerCommand(
        'antigravityLiteSync.copyHandoff',
        async (item?: HistoryTreeItem) => {
          const entry = item?.sessionEntry;
          if (!entry) {
            return;
          }
          const cfg = readSyncConfig();
          const result = buildClipboardHandoff(storage, entry, cfg.handoffMaxChars);
          if (!result) {
            vscode.window.showWarningMessage('读取该会话内容失败，请先刷新同步。');
            return;
          }
          await vscode.env.clipboard.writeText(result.text);
          if (result.truncated) {
            const action = await vscode.window.showInformationMessage(
              `已复制「${entry.title}」精简续聊包（原对话较长已自动裁剪，直接去新账号 Ctrl+V 即可）。`,
              '改为生成完整交接文件'
            );
            if (action === '改为生成完整交接文件') {
              await vscode.commands.executeCommand(
                'antigravityLiteSync.exportHandoffFile',
                item
              );
            }
          } else {
            vscode.window.showInformationMessage(
              `已复制「${entry.title}」完整续聊包！切换到新账号对话框按 Ctrl+V 发送即可无缝接续。`
            );
          }
        }
      ),

      vscode.commands.registerCommand(
        'antigravityLiteSync.exportHandoffFile',
        async (item?: HistoryTreeItem) => {
          const entry = item?.sessionEntry;
          if (!entry) {
            return;
          }
          const exported = createFullHandoffFile(storage, entry);
          if (!exported) {
            vscode.window.showWarningMessage('导出交接文件失败，请先刷新同步。');
            return;
          }
          await vscode.env.clipboard.writeText(exported.promptText);
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(exported.filePath));
          await vscode.window.showTextDocument(doc, { preview: true });
          vscode.window.showInformationMessage(
            `已生成完整换号交接文件，并把引导语复制到剪贴板！直接去新账号对话框 Ctrl+V 发送即可让 AI 读取。`
          );
        }
      ),

      vscode.commands.registerCommand(
        'antigravityLiteSync.revealMarkdownFile',
        async (item?: HistoryTreeItem) => {
          const entry = item?.sessionEntry;
          if (!entry) {
            return;
          }
          const filePath = storage.resolveSessionMarkdownPath(entry);
          if (fs.existsSync(filePath)) {
            await vscode.commands.executeCommand(
              'revealFileInOS',
              vscode.Uri.file(filePath)
            );
          }
        }
      )
    );

    // 4. 监听插件配置变化，自动热重载
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('antigravityLiteSync')) {
          const updated = readSyncConfig();
          engine?.updateConfig(updated);
          sidebar.refresh();
          updateStatusBar();
          log('配置已更新并热重载同步引擎。');
        }
      })
    );

    // 5. 启动静默同步
    updateStatusBar();
    engine.start();
    context.subscriptions.push(output);
  } catch (err) {
    log(`插件初始化出现异常（已安全隔离，不影响 Antigravity 本体）：${String(err)}`);
  }
}

export function deactivate(): void {
  try {
    engine?.stop();
  } catch {
    // 忽略退出异常
  }
  engine = undefined;
}

function readSyncConfig(): SyncConfig {
  const cfg = vscode.workspace.getConfiguration('antigravityLiteSync');
  const rawBackupDir = (cfg.get<string>('backupDir') || '').trim();
  return {
    enabled: cfg.get<boolean>('enabled', true),
    backupDir: rawBackupDir || getDefaultBackupDir(),
    enabledClients: cfg.get<string[]>('enabledClients', ['auto']),
    sourceDirs: cfg.get<string[]>('sourceDirs', []),
    includeThinking: cfg.get<boolean>('includeThinking', false),
    includeToolSummary: cfg.get<boolean>('includeToolSummary', false),
    pollIntervalSeconds: cfg.get<number>('pollIntervalSeconds', 5),
    handoffMaxChars: cfg.get<number>('handoffMaxChars', 18000)
  };
}
