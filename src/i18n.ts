import type { Conversation } from './types';

export type Lang = 'zh' | 'en';

const STORAGE_KEY = 'ag-ui-lang';

export function detectDefaultLang(): Lang {
  try {
    const raw =
      (typeof navigator !== 'undefined' && (navigator.language || navigator.languages?.[0])) || '';
    return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  } catch {
    return 'en';
  }
}

export function normalizeLang(raw?: string | null): Lang | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'zh' || v.startsWith('zh-') || v.startsWith('zh_')) return 'zh';
  if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en';
  return null;
}

export function getSavedLang(): Lang {
  try {
    const saved = normalizeLang(localStorage.getItem(STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // ignore (e.g. sandboxed iframe)
  }
  return detectDefaultLang();
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export type Translator = (zh: string, en: string) => string;

export function createTranslator(lang: Lang): Translator {
  return (zh: string, en: string) => (lang === 'en' ? en : zh);
}

export function getConversationTitleLocalized(conv: Conversation, lang: Lang): string {
  const custom = conv.annotations?.title?.trim();
  if (custom) return custom;
  const summary = conv.state?.summary?.trim();
  if (summary) return summary.slice(0, 48);
  return lang === 'en' ? `Chat ${conv.id.slice(0, 8)}` : `会话 ${conv.id.slice(0, 8)}`;
}

export function formatRelativeTimeLocalized(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (lang === 'en') {
    if (diffSec < 60) return 'just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay === 1) return 'Yesterday';
    if (diffDay < 7) return `${diffDay}d ago`;
    const d = new Date(ts);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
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

export function formatFullTimeLocalized(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const PROJECT_ICON_LABELS_EN: Record<string, string> = {
  folder: 'Folder',
  rocket: 'Launch',
  cpu: 'Compute',
  code: 'Code',
  layers: 'Architecture',
  sparkles: 'AI',
  terminal: 'Terminal',
  book: 'Docs',
  globe: 'Web',
  shield: 'Security',
  database: 'Data',
  briefcase: 'Work',
};

export const MODEL_DESC_EN: Record<string, string> = {
  'gemini-4-neon': 'Flagship balanced model for daily & complex engineering',
  'gemini-4-carbon': 'Heavyweight deep reasoning for architecture & hard bugs',
  'gemini-4-hydrogen': 'Ultra-fast cost-efficient execution for quick iterations',
  'gemini-4-argon': 'Fast frontier analysis & data processing',
  'gemini-helium': 'Ultra-low latency lightweight execution',
  'claude-opus-5-5': 'Top-tier coding & long-context reasoning (if enabled)',
  'claude-sonnet-5-5': 'Fast balanced coding & task execution (if enabled)',
  pro: 'Default Antigravity Pro alias',
  flash: 'Default Antigravity Flash alias',
  flash_lite: 'Default Antigravity Flash Lite alias',
};

export const DEPTH_DESC_EN: Record<string, string> = {
  low: 'Fast response · Light reasoning',
  medium: 'Balanced speed & multi-step reasoning',
  high: 'Deep analysis · Recommended default',
  xhigh: 'Maximum reasoning budget · Complex tasks',
  max: 'Maximum thinking depth',
};
