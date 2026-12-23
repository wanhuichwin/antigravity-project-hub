import type { Conversation } from './types';

export const PROJECT_COLORS = [
  '#2563eb',
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#10b981',
  '#14b8a6',
  '#06b6d4',
  '#64748b',
];

export const PROJECT_ICONS = [
  { id: 'folder', label: '文件夹' },
  { id: 'rocket', label: '发布' },
  { id: 'cpu', label: '算力' },
  { id: 'code', label: '代码' },
  { id: 'layers', label: '架构' },
  { id: 'sparkles', label: 'AI' },
  { id: 'terminal', label: '终端' },
  { id: 'book', label: '文档' },
  { id: 'globe', label: 'Web' },
  { id: 'shield', label: '安全' },
  { id: 'database', label: '数据' },
  { id: 'briefcase', label: '工作' },
];

export type DepthLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ModelDefinition {
  id: string;
  label: string;
  desc: string;
  group: 'gemini4' | 'claude' | 'alias';
  badge?: string;
  depths?: DepthLevel[];
  defaultDepth?: DepthLevel;
}

export const DEPTH_LABELS: Record<DepthLevel, { label: string; short: string; desc: string }> = {
  low: { label: 'Low', short: 'Low', desc: '快速响应 · 轻量思考' },
  medium: { label: 'Med', short: 'Medium', desc: '均衡速度与多步推理' },
  high: { label: 'High', short: 'High', desc: '深度分析 · 推荐主力' },
  xhigh: { label: 'XHigh', short: 'XHigh', desc: '极限推理预算 · 复杂攻关' },
  max: { label: 'Max', short: 'Max', desc: '最大思考深度' },
};

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    desc: '前沿旗舰均衡模型，日常主力与复杂开发首选',
    group: 'gemini4',
    badge: '推荐',
    depths: ['low', 'medium', 'high', 'xhigh'],
    defaultDepth: 'high',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    desc: '最重深度推理模型，适合长链路架构与疑难攻关',
    group: 'gemini4',
    badge: '重度推理',
    depths: ['low', 'medium', 'high', 'xhigh'],
    defaultDepth: 'high',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    desc: '极速高性价比执行，适合快速迭代与常规任务',
    group: 'gemini4',
    badge: '极速',
    depths: ['low', 'medium', 'high', 'xhigh'],
    defaultDepth: 'medium',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    desc: '高效前沿分析与数据处理',
    group: 'gemini4',
    depths: ['low', 'medium', 'high', 'xhigh'],
    defaultDepth: 'medium',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    desc: '超低延迟轻量执行',
    group: 'gemini4',
    depths: ['low', 'medium', 'high'],
    defaultDepth: 'low',
  },
  {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    desc: '顶级代码工程与长文深度推理（需账号开启）',
    group: 'claude',
    depths: ['low', 'medium', 'high', 'max'],
    defaultDepth: 'high',
  },
  {
    id: 'claude-sonnet-5-5',
    label: 'Claude Sonnet 5.5',
    desc: '高效均衡编程与任务执行（需账号开启）',
    group: 'claude',
    depths: ['low', 'medium', 'high', 'max'],
    defaultDepth: 'medium',
  },
  {
    id: 'pro',
    label: 'Auto Pro',
    desc: '反重力默认 Pro 档位别名',
    group: 'alias',
  },
  {
    id: 'flash',
    label: 'Auto Flash',
    desc: '反重力默认 Flash 档位别名',
    group: 'alias',
  },
  {
    id: 'flash_lite',
    label: 'Auto Flash Lite',
    desc: '反重力默认轻量档位别名',
    group: 'alias',
  },
];

export const DEFAULT_MODEL_ID = 'gemini-4-neon-high';

export function buildModelId(baseId: string, depth?: DepthLevel): string {
  if (!depth) return baseId;
  return `${baseId}-${depth}`;
}

export function parseModelId(modelId: string): {
  def: ModelDefinition | null;
  depth: DepthLevel | null;
} {
  if (!modelId) {
    return { def: MODEL_CATALOG[0], depth: 'high' };
  }
  const exact = MODEL_CATALOG.find((m) => m.id === modelId);
  if (exact) {
    return { def: exact, depth: exact.defaultDepth || null };
  }
  const depthSuffixes: DepthLevel[] = ['xhigh', 'medium', 'high', 'low', 'max'];
  for (const suffix of depthSuffixes) {
    if (modelId.endsWith(`-${suffix}`)) {
      const base = modelId.slice(0, -(suffix.length + 1));
      const matched = MODEL_CATALOG.find((m) => m.id === base);
      if (matched) {
        return { def: matched, depth: suffix };
      }
    }
  }
  return { def: null, depth: null };
}

export function getSavedModelId(): string {
  try {
    return localStorage.getItem('ag-ui-model') || DEFAULT_MODEL_ID;
  } catch {
    return DEFAULT_MODEL_ID;
  }
}

export function saveModelId(modelId: string) {
  try {
    localStorage.setItem('ag-ui-model', modelId);
  } catch {
    // ignore
  }
}

export function getConversationTitle(conv: Conversation): string {
  const custom = conv.annotations?.title?.trim();
  if (custom) return custom;
  const summary = conv.state?.summary?.trim();
  if (summary) return summary.slice(0, 48);
  return `会话 ${conv.id.slice(0, 8)}`;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay}天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatFullTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(37, 99, 235, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
