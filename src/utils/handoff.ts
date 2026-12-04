import { SessionIndexEntry } from '../types';
import { BackupStorage } from '../core/storage';

/**
 * 双模式换号续聊交接包生成器
 * 模式 1：剪贴板一键续聊包（按完整消息轮次边界智能裁剪，绝不腰斩代码块/段落）
 * 模式 2：完整交接文件（写入 handoff/*.md，适合超长对话直接 @引用）
 */

export interface HandoffBuildResult {
  text: string;
  truncated: boolean;
  originalLength: number;
  omittedTurns: number;
}

const HANDOFF_HEADER = [
  '以下是我在上一个 AI 编程客户端/账号中保存的历史对话记录（由 Antigravity Lite Sync 同步，仅含纯文字、触碰项目文件清单与附件原路径）。',
  '请你先阅读并承接这些上下文，确认已理解当前背景与进度后，直接等待我接下来的指令继续推进：',
  ''
].join('\n');

export interface SmartHandoffResult {
  mode: 'clipboard' | 'file';
  clipboardText: string;
  filePath?: string;
  originalLength: number;
}

/**
 * 零配置智能换号导入（自动匹配最优模式）：
 * - 普通/中等对话（<= maxChars）：完整无删减直接复制剪贴板，去新号 Ctrl+V 即聊
 * - 大型/超长工程对话（> maxChars）：自动生成完整无截断交接文件，并复制带分段通读指引的提示词到剪贴板，防漏细节
 */
export function buildSmartHandoff(
  storage: BackupStorage,
  entry: SessionIndexEntry,
  maxChars: number
): SmartHandoffResult | undefined {
  const rawMd = storage.readSessionMarkdown(entry);
  if (!rawMd) {
    return undefined;
  }

  const fullText = `${HANDOFF_HEADER}\n${rawMd}`;
  if (fullText.length <= maxChars) {
    return {
      mode: 'clipboard',
      clipboardText: fullText,
      originalLength: fullText.length
    };
  }

  // 大工程超长对话：自动切换完整无截断交接文件模式
  const filePath = storage.writeHandoffFile(entry.id, entry.title, fullText);
  const promptText = [
    `请先完整读取我从上一个 Antigravity 账号导出的大型工程历史交接文件：\`${filePath}\`（共约 ${rawMd.length} 字，包含完整对话记录、触碰过的项目文件清单与附件原路径）。`,
    '请先查看文件头部的「本会话触碰的项目文件清单」并分段通读关键上下文，确认已完整承接全部背景、决策与未完成事项后，直接衔接进度继续协助我。'
  ].join('\n');

  return {
    mode: 'file',
    clipboardText: promptText,
    filePath,
    originalLength: fullText.length
  };
}

/** 生成适合直接粘贴到新账号对话框的续聊交接包 */
export function buildClipboardHandoff(
  storage: BackupStorage,
  entry: SessionIndexEntry,
  maxChars: number
): HandoffBuildResult | undefined {
  const rawMd = storage.readSessionMarkdown(entry);
  if (!rawMd) {
    return undefined;
  }

  const fullText = `${HANDOFF_HEADER}\n${rawMd}`;
  if (fullText.length <= maxChars) {
    return {
      text: fullText,
      truncated: false,
      originalLength: fullText.length,
      omittedTurns: 0
    };
  }

  // 按结构拆分：元信息头 / 完整对话轮次数组 / 末尾附件路径清单
  const { metaHeader, turns, assetSection } = splitMarkdownStructure(rawMd);

  // 预算分配：优先保证元信息头 + 完整附件路径清单 + 开头最初 2 轮 + 尽可能多的最新完整轮次
  const fixedCost = HANDOFF_HEADER.length + metaHeader.length + assetSection.length + 260;
  let remaining = Math.max(1500, maxChars - fixedCost);

  const keptHead: string[] = [];
  const keptTail: string[] = [];

  // 1. 保留开头最多 2 轮（确立项目目标与初始背景）
  const headLimit = Math.min(2, turns.length);
  const headMaxBudget = Math.floor(remaining * 0.35);
  let headUsed = 0;
  for (let i = 0; i < headLimit; i++) {
    const turn = turns[i];
    if (headUsed + turn.length <= headMaxBudget || keptHead.length === 0) {
      keptHead.push(turn);
      headUsed += turn.length;
    } else {
      break;
    }
  }
  remaining -= headUsed;

  // 2. 从末尾倒推保留尽可能多的最新完整轮次（衔接最新进度）
  for (let i = turns.length - 1; i >= keptHead.length; i--) {
    const turn = turns[i];
    if (turn.length <= remaining) {
      keptTail.unshift(turn);
      remaining -= turn.length;
    } else if (keptTail.length === 0) {
      // 极端情况：最后一条本身超长，则在行边界安全截取末尾
      keptTail.unshift(safeLineTrimTail(turn, Math.max(1200, remaining)));
      break;
    } else {
      break;
    }
  }

  const omittedTurns = Math.max(0, turns.length - keptHead.length - keptTail.length);
  const parts: string[] = [HANDOFF_HEADER, metaHeader];

  if (keptHead.length > 0) {
    parts.push(keptHead.join('\n\n'));
  }
  if (omittedTurns > 0) {
    parts.push(
      `\n> ...（为适配对话框长度，中间已按完整轮次省略 ${omittedTurns} 条历史消息；完整记录可使用插件「生成换号交接文件」后 @引用）...\n`
    );
  }
  if (keptTail.length > 0) {
    parts.push(keptTail.join('\n\n'));
  }
  if (assetSection) {
    parts.push(assetSection);
  }

  return {
    text: parts.filter(Boolean).join('\n\n'),
    truncated: true,
    originalLength: fullText.length,
    omittedTurns
  };
}

/** 生成完整无截断的换号交接文件（供超长对话 @引用） */
export function createFullHandoffFile(
  storage: BackupStorage,
  entry: SessionIndexEntry
): { filePath: string; promptText: string } | undefined {
  const rawMd = storage.readSessionMarkdown(entry);
  if (!rawMd) {
    return undefined;
  }

  const content = `${HANDOFF_HEADER}\n${rawMd}`;
  const filePath = storage.writeHandoffFile(entry.id, entry.title, content);
  const promptText = `请先读取我从旧账号导入的完整历史对话交接文件：\`${filePath}\`，消化其中的上下文与附件路径清单后，继续衔接之前的进度协助我。`;

  return { filePath, promptText };
}

function splitMarkdownStructure(rawMd: string): {
  metaHeader: string;
  turns: string[];
  assetSection: string;
} {
  let body = rawMd;
  let assetSection = '';

  const assetMarker = '\n---\n\n## 📎 附件与数据包路径清单';
  const assetIdx = body.indexOf(assetMarker);
  if (assetIdx !== -1) {
    assetSection = body.slice(assetIdx).trim();
    body = body.slice(0, assetIdx).trim();
  }

  // 按消息标题边界切分（兼容所有客户端名称）
  const turnRegex = /(?=^## (?:👤 用户|🤖 ))/m;
  const segments = body.split(turnRegex);
  const metaHeader = (segments.shift() || '').trim();
  const turns = segments.map((s) => s.trim()).filter(Boolean);

  return { metaHeader, turns, assetSection };
}

function safeLineTrimTail(text: string, maxLen: number): string {
  if (text.length <= maxLen) {
    return text;
  }
  const sliced = text.slice(text.length - maxLen);
  const firstNewline = sliced.indexOf('\n');
  return firstNewline > 0 ? `…\n${sliced.slice(firstNewline + 1)}` : sliced;
}
