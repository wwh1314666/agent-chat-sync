import { AntigravityAdapter } from './antigravity';
import { ClaudeCodeAdapter } from './claudeCode';
import { CodexAdapter } from './codex';
import { CustomAdapter, MuseAdapter, WorkBuddyAdapter } from './otherClients';
import { ClientAdapter } from './types';

/**
 * 统一多客户端适配器注册表
 * 默认全自动探测本机所有已安装的客户端，用户零配置开箱即用
 */

const ALL_ADAPTERS: ClientAdapter[] = [
  new AntigravityAdapter(),
  new ClaudeCodeAdapter(),
  new CodexAdapter(),
  new WorkBuddyAdapter(),
  new MuseAdapter(),
  new CustomAdapter()
];

export function getActiveAdapters(enabledClients: string[] = []): ClientAdapter[] {
  if (!enabledClients || enabledClients.length === 0 || enabledClients.includes('auto')) {
    return ALL_ADAPTERS;
  }
  const set = new Set(enabledClients.map((c) => c.toLowerCase().trim()));
  return ALL_ADAPTERS.filter((a) => set.has(a.id) || a.id === 'custom');
}
