import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import {
  Plus,
  Search,
  ChevronRight,
  ChevronDown,
  MessageSquare,
  Star,
  Pin,
  FolderPlus,
  Pencil,
  Trash2,
  RefreshCw,
  Wand2,
  Send,
  Copy,
  Check,
  Clock,
  FolderOpen,
  Inbox,
  Sparkles,
  Paperclip,
  Loader2,
  X,
  ArrowDown,
  CornerDownRight,
  Tags,
  Folder,
  FolderInput,
  SlidersHorizontal,
  CheckSquare,
  Square,
  Archive,
  FileText,
  FileSearch,
  Tag,
  ArrowLeft,
  ArrowUp,
  ListTree,
  AlertTriangle,
  Globe,
} from 'lucide-react';
import type { Conversation, GroupingSuggestion, Project } from '../../src/types';
import {
  formatBytes,
  hexToRgba,
  PROJECT_COLORS,
  PROJECT_ICONS,
} from '../../src/utils';
import {
  createTranslator,
  detectDefaultLang,
  formatRelativeTimeLocalized,
  getConversationTitleLocalized,
  normalizeLang,
  type Lang,
} from '../../src/i18n';
import { ProjectIcon } from '../../src/components/ProjectIcon';
import { ModelPicker } from '../../src/components/ModelPicker';
import { MarkdownWithCopy } from './components/MarkdownWithCopy';
import { FulltextSearchView, type FulltextResultItem } from './components/FulltextSearchView';
import { ProjectWorkbenchPanel } from './components/ProjectWorkbenchPanel';
import { FileViewerModal, type LocalFilePayload, type LineRange } from './components/FileViewerModal';

type FontSizeKey = 'sm' | 'md' | 'lg' | 'xl';

const FONT_SIZE_ORDER: FontSizeKey[] = ['sm', 'md', 'lg', 'xl'];
const FONT_SIZE_LABELS_ZH: Record<FontSizeKey, string> = {
  sm: '小',
  md: '标准',
  lg: '大',
  xl: '特大',
};
const FONT_SIZE_LABELS_EN: Record<FontSizeKey, string> = {
  sm: 'Sm',
  md: 'Md',
  lg: 'Lg',
  xl: 'Xl',
};

interface KeywordRule {
  id: string;
  name: string;
  keywords: string[];
  color: string;
  autoProjectId?: string;
}

interface TitleCategory {
  id: string;
  name: string;
  nameEn?: string;
  source: 'rule' | 'auto_cluster' | 'auto_keyword' | 'builtin_topic' | 'other' | string;
  color: string;
  keywords: string[];
  conversationIds: string[];
}

interface McpWorkspace {
  connected: boolean;
  lsAddress?: string;
  error: string | null;
  mode: string;
  autoAssignedCount?: number;
  projects: Project[];
  conversations: Conversation[];
  suggestions: GroupingSuggestion[];
  keywordRules?: KeywordRule[];
  titleCategories?: TitleCategory[];
  unassignedTitleCategories?: TitleCategory[];
  preferences?: { fontSize?: FontSizeKey; language?: Lang };
}

interface PreviewMsg {
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  toolCount?: number;
  timestamp?: string;
}

interface ConvArtifact {
  name: string;
  size: number;
  updatedAt: string;
  isMarkdown: boolean;
  path?: string;
}

interface WaitingForUserInfo {
  waiting: boolean;
  kind: 'question' | 'approval' | 'stalled' | '' | string;
  toolName: string;
  message: string;
  messageEn?: string;
  secondsIdle: number;
}

type Selection =
  | { type: 'overview' }
  | { type: 'project'; projectId: string }
  | { type: 'category'; categoryId: string }
  | { type: 'conversation'; conversationId: string }
  | { type: 'fulltext' };

export default function McpProjectsApp() {
  const appRef = useRef<McpApp | null>(null);
  const [canUpdateContext, setCanUpdateContext] = useState(false);
  const [canSendMessage, setCanSendMessage] = useState(false);
  const [workspace, setWorkspace] = useState<McpWorkspace>({
    connected: false,
    error: null,
    mode: 'loading',
    projects: [],
    conversations: [],
    suggestions: [],
  });
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<FontSizeKey>('md');
  const [lang, setLang] = useState<Lang>(() => detectDefaultLang());
  const L = useMemo(() => createTranslator(lang), [lang]);
  const fontLabels = lang === 'en' ? FONT_SIZE_LABELS_EN : FONT_SIZE_LABELS_ZH;
  const convTitle = (c: Conversation) => getConversationTitleLocalized(c, lang);
  const relTime = (iso?: string | null) => formatRelativeTimeLocalized(iso, lang);
  const catName = (cat: TitleCategory) => (lang === 'en' && cat.nameEn ? cat.nameEn : cat.name);
  const isConvRunning = (c: Conversation) => c.state?.runState === 'RUN_STATE_RUNNING';
  const [includeArchived, setIncludeArchived] = useState(false);

  // Navigation & sidebar state
  const [search, setSearch] = useState('');
  const [sidebarMode, setSidebarMode] = useState<'projects' | 'keywords'>('projects');
  const [keywordScope, setKeywordScope] = useState<'all' | 'unassigned'>('all');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [selection, setSelection] = useState<Selection>({ type: 'overview' });
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [unassignedExpanded, setUnassignedExpanded] = useState(true);
  const [draggedConvId, setDraggedConvId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  // Feature 1: Batch multi-select state
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchMoveTarget, setBatchMoveTarget] = useState<string>('');
  const [confirmBatchDelete, setConfirmBatchDelete] = useState(false);

  // Feature 3: Full-text search state
  const [ftQuery, setFtQuery] = useState('');
  const [ftScopeProjectId, setFtScopeProjectId] = useState('');
  const [ftLoading, setFtLoading] = useState(false);
  const [ftResults, setFtResults] = useState<FulltextResultItem[]>([]);

  // Composer for creating a new Antigravity conversation (100% subscription quota)
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gemini-4-neon-high');
  const [creatingConv, setCreatingConv] = useState(false);
  const isComposingRef = useRef(false);
  const lastCompEndRef = useRef(0);

  // Preview detail + Feature 2 (inline rename, tags, delete) + Feature 7 (artifacts)
  const [previewMessages, setPreviewMessages] = useState<PreviewMsg[]>([]);
  const [previewArtifacts, setPreviewArtifacts] = useState<ConvArtifact[]>([]);
  const [convTab, setConvTab] = useState<'messages' | 'artifacts'>('messages');
  const [openedArtifact, setOpenedArtifact] = useState<{ name: string; content: string } | null>(null);
  const [loadingArtifact, setLoadingArtifact] = useState(false);
  const [previewRunState, setPreviewRunState] = useState<string>('RUN_STATE_IDLE');
  const [waitingForUser, setWaitingForUser] = useState<WaitingForUserInfo | null>(null);
  const [showTurnNav, setShowTurnNav] = useState(true);
  const [activeNavMsgIdx, setActiveNavMsgIdx] = useState<number | null>(null);
  const [highlightedMsgIdx, setHighlightedMsgIdx] = useState<number | null>(null);
  const [loadedConvId, setLoadedConvId] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedTitleId, setCopiedTitleId] = useState<string | null>(null);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null);
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const previewBottomRef = useRef<HTMLDivElement>(null);
  const msgRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const scrolledConvIdRef = useRef<string | null>(null);

  // Connection modal
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [connAddr, setConnAddr] = useState('');
  const [connToken, setConnToken] = useState('');
  const [savingConn, setSavingConn] = useState(false);

  // Project create/edit modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [pName, setPName] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pColor, setPColor] = useState(PROJECT_COLORS[0]);
  const [pIcon, setPIcon] = useState('folder');
  const [pPath, setPPath] = useState('');
  const [pHint, setPHint] = useState('');

  // Custom keyword rule modal (Feature 4: autoProjectId)
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<KeywordRule | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleKeywordsText, setRuleKeywordsText] = useState('');
  const [ruleColor, setRuleColor] = useState(PROJECT_COLORS[0]);
  const [ruleAutoProjectId, setRuleAutoProjectId] = useState('');

  // Smart group modal
  const [smartOpen, setSmartOpen] = useState(false);

  // In-app file / directory viewer modal (enables viewing local files directly in global view)
  const [fileViewerOpen, setFileViewerOpen] = useState(false);
  const [fileViewerLoading, setFileViewerLoading] = useState(false);
  const [fileViewerData, setFileViewerData] = useState<LocalFilePayload | null>(null);
  const [fileViewerError, setFileViewerError] = useState<string | null>(null);
  const [fileViewerLineRange, setFileViewerLineRange] = useState<LineRange | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }

  function applyWorkspaceData(data: any) {
    if (!data || !Array.isArray(data.projects)) return;
    setWorkspace({
      connected: Boolean(data.connected),
      lsAddress: data.lsAddress || '',
      error: data.error || null,
      mode: data.mode || 'live',
      autoAssignedCount: data.autoAssignedCount || 0,
      projects: data.projects || [],
      conversations: data.conversations || [],
      suggestions: data.suggestions || [],
      keywordRules: data.keywordRules || [],
      titleCategories: data.titleCategories || [],
      unassignedTitleCategories: data.unassignedTitleCategories || [],
      preferences: data.preferences,
    });
    if (data.autoAssignedCount && data.autoAssignedCount > 0) {
      notify(
        L(
          `已按自定义关键字规则自动归入 ${data.autoAssignedCount} 个新会话`,
          `Auto-assigned ${data.autoAssignedCount} conversation(s) via keyword rules`
        )
      );
    }
    const prefSize = data.preferences?.fontSize;
    if (prefSize && FONT_SIZE_ORDER.includes(prefSize)) {
      setFontSize(prefSize);
    }
    const prefLang = normalizeLang(data.preferences?.language);
    if (prefLang) {
      setLang(prefLang);
    }
    setExpandedProjects((prev) => {
      const next = { ...prev };
      for (const p of data.projects || []) {
        if (next[p.id] === undefined) next[p.id] = true;
      }
      return next;
    });
    setExpandedCategories((prev) => {
      const next = { ...prev };
      for (const cat of [...(data.titleCategories || []), ...(data.unassignedTitleCategories || [])]) {
        if (next[cat.id] === undefined) next[cat.id] = true;
      }
      return next;
    });
  }

  async function callTool(name: string, args: Record<string, unknown> = {}) {
    if (!appRef.current) {
      throw new Error(L('MCP App 尚未连接到 Antigravity 宿主', 'MCP App is not connected to Antigravity host yet'));
    }
    const res: any = await appRef.current.callServerTool({ name, arguments: args });
    if (res?.isError) {
      const errText =
        res?.content?.map((c: any) => c?.text).filter(Boolean).join(' ') ||
        L(`工具 ${name} 调用失败`, `Tool ${name} failed`);
      throw new Error(errText);
    }
    return res?.structuredContent || null;
  }

  async function refreshWorkspace(nextIncludeArchived = includeArchived) {
    setBusy(true);
    try {
      const data = await callTool('app_get_workspace', { include_archived: nextIncludeArchived });
      if (data) applyWorkspaceData(data);
    } catch (err: any) {
      notify(L(`刷新失败: ${err?.message || '未知错误'}`, `Refresh failed: ${err?.message || 'Unknown error'}`));
    } finally {
      setBusy(false);
    }
  }

  // Connect to Antigravity MCP Apps host on mount
  useEffect(() => {
    const app = new McpApp({ name: 'Antigravity Project Hub', version: '1.2.0' }, {});
    appRef.current = app;

    function syncHostContext(ctx: any) {
      if (!ctx) return;
      if (ctx.theme) {
        applyDocumentTheme(ctx.theme);
        document.documentElement.classList.toggle('dark', ctx.theme === 'dark');
      }
      if (ctx.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
    }

    app.ontoolresult = (result: any) => {
      const sc = result?.structuredContent;
      if (sc?.projects) {
        applyWorkspaceData(sc);
      }
    };

    app.onhostcontextchanged = (ctx: any) => {
      syncHostContext(ctx);
    };

    app
      .connect()
      .then(() => {
        const ctx = app.getHostContext();
        syncHostContext(ctx);
        const caps: any = app.getHostCapabilities() || {};
        setCanUpdateContext(Boolean(caps.updateModelContext));
        setCanSendMessage(Boolean(caps.message));
        return callTool('app_get_workspace', { include_archived: false });
      })
      .then((data) => {
        if (data) applyWorkspaceData(data);
      })
      .catch(() => {
        // Standalone preview fallback
      });
  }, []);

  // Global guard: never allow any <a> click inside the MCP App iframe to navigate away to a blank page
  useEffect(() => {
    function guardAnchorNavigation(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a');
      if (anchor) {
        e.preventDefault();
      }
    }
    document.addEventListener('click', guardAnchorNavigation, false);
    return () => document.removeEventListener('click', guardAnchorNavigation, false);
  }, []);

  // Load conversation preview & artifacts when selected + live poll
  useEffect(() => {
    if (selection.type !== 'conversation') {
      setPreviewMessages([]);
      setPreviewArtifacts([]);
      setPreviewRunState('RUN_STATE_IDLE');
      setWaitingForUser(null);
      setLoadedConvId(null);
      setConvTab('messages');
      setOpenedArtifact(null);
      setEditingTitle(false);
      setConfirmDeleteConvId(null);
      setActiveNavMsgIdx(null);
      msgRefs.current = {};
      scrolledConvIdRef.current = null;
      return;
    }
    let cancelled = false;
    const cid = selection.conversationId;
    setLoadedConvId(null);
    setPreviewMessages([]);
    setPreviewArtifacts([]);
    setWaitingForUser(null);
    setConvTab('messages');
    setOpenedArtifact(null);
    setEditingTitle(false);
    setConfirmDeleteConvId(null);
    setActiveNavMsgIdx(null);
    msgRefs.current = {};
    scrolledConvIdRef.current = null;

    let lastSeenTitle: string | null = null;

    async function fetchDetail(silent = false) {
      if (!silent) setLoadingPreview(true);
      try {
        const data = await callTool('app_get_conversation_detail', { conversation_id: cid });
        if (!cancelled && data) {
          setPreviewMessages(data.messages || []);
          setPreviewArtifacts(data.artifacts || []);
          setPreviewRunState(data.runState || 'RUN_STATE_IDLE');
          setWaitingForUser(data.waitingForUser || null);
          setLoadedConvId(cid);

          // Sync live conversation metadata (especially async native-generated title & runState)
          const rawConv = data.conversation?.conversation || data.conversation;
          if (rawConv && rawConv.id) {
            const newTitle = (rawConv.annotations?.title || '').trim();
            const titleJustGenerated =
              lastSeenTitle !== null && lastSeenTitle !== newTitle && Boolean(newTitle);
            lastSeenTitle = newTitle;

            setWorkspace((prev) => {
              const idx = prev.conversations.findIndex((c) => c.id === rawConv.id);
              if (idx === -1) return prev;
              const existing = prev.conversations[idx];
              const oldTitle = (existing.annotations?.title || '').trim();
              const oldSummary = existing.state?.summary || '';
              const newSummary = rawConv.state?.summary || '';
              const oldRun = existing.state?.runState || '';
              const newRun = rawConv.state?.runState || '';
              const oldUpdate = existing.state?.updateTime || '';
              const newUpdate = rawConv.state?.updateTime || '';
              if (
                oldTitle === newTitle &&
                oldSummary === newSummary &&
                oldRun === newRun &&
                oldUpdate === newUpdate
              ) {
                return prev;
              }
              const nextConvs = [...prev.conversations];
              nextConvs[idx] = {
                ...existing,
                ...rawConv,
                annotations: { ...(existing.annotations || {}), ...(rawConv.annotations || {}) },
                state: { ...(existing.state || {}), ...(rawConv.state || {}) },
                metadata: { ...(existing.metadata || {}), ...(rawConv.metadata || {}) },
                uiProjectId: existing.uiProjectId,
              };
              return { ...prev, conversations: nextConvs };
            });

            if (titleJustGenerated) {
              callTool('app_get_workspace', { include_archived: includeArchived })
                .then((ws) => {
                  if (!cancelled && ws) applyWorkspaceData(ws);
                })
                .catch(() => {});
            }
          }
        }
      } catch {
        if (!cancelled && !silent) setLoadedConvId(cid);
      } finally {
        if (!cancelled && !silent) setLoadingPreview(false);
      }
    }

    fetchDetail(false);
    const timer = setInterval(() => {
      if (!cancelled) fetchDetail(true);
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selection]);

  // Background workspace sync when any conversation is running or awaiting native title generation
  const hasPendingNativeTitles = useMemo(() => {
    if (!workspace.connected) return false;
    return workspace.conversations.some((c) => {
      if (c.annotations?.archived) return false;
      const running = c.state?.runState === 'RUN_STATE_RUNNING';
      const missingTitle = !(c.annotations?.title || '').trim();
      return running || missingTitle;
    });
  }, [workspace.connected, workspace.conversations]);

  useEffect(() => {
    if (!hasPendingNativeTitles) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (cancelled) return;
      callTool('app_get_workspace', { include_archived: includeArchived })
        .then((ws) => {
          if (!cancelled && ws) applyWorkspaceData(ws);
        })
        .catch(() => {});
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasPendingNativeTitles, includeArchived]);

  // Refresh workspace silently when panel regains focus so running indicators stay up-to-date
  useEffect(() => {
    let lastSync = 0;
    function syncOnActive() {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSync < 3000) return;
      lastSync = now;
      callTool('app_get_workspace', { include_archived: includeArchived })
        .then((ws) => {
          if (ws) applyWorkspaceData(ws);
        })
        .catch(() => {});
    }
    window.addEventListener('focus', syncOnActive);
    document.addEventListener('visibilitychange', syncOnActive);
    return () => {
      window.removeEventListener('focus', syncOnActive);
      document.removeEventListener('visibilitychange', syncOnActive);
    };
  }, [includeArchived]);

  // Auto-scroll to bottom (latest message) ONLY after the selected conversation finishes loading
  useEffect(() => {
    if (selection.type !== 'conversation' || convTab !== 'messages') return;
    const cid = selection.conversationId;
    if (loadedConvId !== cid || loadingPreview) return;
    if (scrolledConvIdRef.current === cid) return;
    scrolledConvIdRef.current = cid;

    const scrollNow = () => {
      const el = previewScrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
      previewBottomRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
    };
    requestAnimationFrame(() => requestAnimationFrame(scrollNow));
  }, [selection, convTab, loadedConvId, loadingPreview, previewMessages.length]);

  function scrollToBottomSmooth() {
    const el = previewScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }

  function scrollToTopSmooth() {
    const el = previewScrollRef.current;
    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handlePreviewScroll() {
    const container = previewScrollRef.current;
    if (!container || turnNavItems.length === 0) return;
    const containerTop = container.getBoundingClientRect().top;
    let currentIdx = turnNavItems[0].msgIdx;
    for (const item of turnNavItems) {
      const el = msgRefs.current[item.msgIdx];
      if (!el) continue;
      if (el.getBoundingClientRect().top - containerTop <= 72) {
        currentIdx = item.msgIdx;
      } else {
        break;
      }
    }
    setActiveNavMsgIdx((prev) => (prev === currentIdx ? prev : currentIdx));
  }

  function jumpToMessageIndex(idx: number) {
    setConvTab('messages');
    setActiveNavMsgIdx(idx);
    setHighlightedMsgIdx(idx);
    requestAnimationFrame(() => {
      const target = msgRefs.current[idx];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    setTimeout(() => {
      setHighlightedMsgIdx((cur) => (cur === idx ? null : cur));
    }, 1500);
  }

  // Build right-hand Turn Navigator entries from previewMessages
  const turnNavItems = useMemo(() => {
    const items: {
      turnNo: number;
      msgIdx: number;
      role: 'user' | 'assistant';
      label: string;
      timestamp?: string;
    }[] = [];
    let turnCounter = 0;
    previewMessages.forEach((m, idx) => {
      if (m.role === 'user') {
        turnCounter += 1;
        const clean = m.content.replace(/\s+/g, ' ').trim();
        items.push({
          turnNo: turnCounter,
          msgIdx: idx,
          role: 'user',
          label: clean.slice(0, 42) || L(`第 ${turnCounter} 轮提问`, `Turn #${turnCounter}`),
          timestamp: m.timestamp,
        });
      } else if (items.length === 0 && m.content) {
        turnCounter += 1;
        items.push({
          turnNo: turnCounter,
          msgIdx: idx,
          role: 'assistant',
          label: m.content.replace(/\s+/g, ' ').trim().slice(0, 42),
          timestamp: m.timestamp,
        });
      }
    });
    return items;
  }, [previewMessages]);

  const query = search.trim().toLowerCase();
  const normalizedIdQuery = query
    .replace(/^\[.*?\]\((conversation:\/\/[^)]+)\)$/i, '$1')
    .replace(/^conversation:\/\//i, '')
    .trim();

  const { grouped, unassigned } = useMemo(() => {
    const filtered = workspace.conversations.filter((c) => {
      if (!query) return true;
      const t = convTitle(c).toLowerCase();
      const s = (c.state?.summary || '').toLowerCase();
      const tags = [...(c.annotations?.tags || []), ...(c.metadata?.tags || [])]
        .join(' ')
        .toLowerCase();
      const idMatch = Boolean(normalizedIdQuery) && c.id.toLowerCase().includes(normalizedIdQuery);
      return idMatch || t.includes(query) || s.includes(query) || tags.includes(query);
    });

    const sortFn = (a: Conversation, b: Conversation) => {
      const pa = a.annotations?.pinned ? 1 : 0;
      const pb = b.annotations?.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      const ta = a.state?.updateTime || a.metadata?.createTime || '';
      const tb = b.state?.updateTime || b.metadata?.createTime || '';
      return tb.localeCompare(ta);
    };

    const map: Record<string, Conversation[]> = {};
    for (const p of workspace.projects) map[p.id] = [];
    const rest: Conversation[] = [];

    for (const c of filtered) {
      if (c.uiProjectId && map[c.uiProjectId]) {
        map[c.uiProjectId].push(c);
      } else {
        rest.push(c);
      }
    }
    for (const k of Object.keys(map)) map[k].sort(sortFn);
    rest.sort(sortFn);
    return { grouped: map, unassigned: rest };
  }, [workspace.conversations, workspace.projects, query]);

  const activeTitleCategories = useMemo(() => {
    const raw =
      keywordScope === 'unassigned'
        ? workspace.unassignedTitleCategories || []
        : workspace.titleCategories || [];
    if (!query) return raw;
    const convMap = new Map(workspace.conversations.map((c) => [c.id, c]));
    return raw
      .map((cat) => {
        const nameMatch =
          cat.name.toLowerCase().includes(query) ||
          (cat.nameEn || '').toLowerCase().includes(query) ||
          cat.keywords.some((k) => k.toLowerCase().includes(query));
        if (nameMatch) return cat;
        const matchedIds = cat.conversationIds.filter((cid) => {
          const c = convMap.get(cid);
          if (!c) return false;
          const idMatch = Boolean(normalizedIdQuery) && c.id.toLowerCase().includes(normalizedIdQuery);
          return (
            idMatch ||
            convTitle(c).toLowerCase().includes(query) ||
            (c.state?.summary || '').toLowerCase().includes(query)
          );
        });
        return { ...cat, conversationIds: matchedIds };
      })
      .filter((cat) => cat.conversationIds.length > 0);
  }, [
    workspace.titleCategories,
    workspace.unassignedTitleCategories,
    workspace.conversations,
    keywordScope,
    query,
  ]);

  const convById = useMemo(
    () => new Map(workspace.conversations.map((c) => [c.id, c])),
    [workspace.conversations]
  );

  // Reliable clipboard via macOS pbcopy MCP tool
  async function copyTextReliable(text: string): Promise<boolean> {
    try {
      await callTool('app_copy_to_clipboard', { text });
      return true;
    } catch {
      // fall through
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  // Feature 3: Trigger cross-conversation full-text search
  async function runFulltextSearch(qText = search, scopePid = ftScopeProjectId) {
    const cleaned = qText.trim();
    if (!cleaned) {
      notify(L('请先在搜索框输入要全文检索的关键词', 'Enter a keyword to search conversation transcripts'));
      return;
    }
    setFtQuery(cleaned);
    setFtScopeProjectId(scopePid);
    setSelection({ type: 'fulltext' });
    setFtLoading(true);
    try {
      const data = await callTool('app_fulltext_search', {
        query: cleaned,
        project_id: scopePid,
        include_archived: includeArchived,
        limit: 30,
      });
      setFtResults(data?.results || []);
    } catch (err: any) {
      notify(L(`全文检索失败: ${err?.message || '未知错误'}`, `Search failed: ${err?.message || 'Unknown error'}`));
    } finally {
      setFtLoading(false);
    }
  }

  // Feature 1: Batch actions
  function toggleSelectConv(cid: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
    setConfirmBatchDelete(false);
  }

  async function executeBatch(action: 'move' | 'archive' | 'unarchive' | 'delete', targetPid = '') {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (action === 'delete' && !confirmBatchDelete) {
      setConfirmBatchDelete(true);
      return;
    }
    setBusy(true);
    try {
      const data = await callTool('app_batch_conversations', {
        conversation_ids: ids,
        action,
        project_id: targetPid,
        include_archived: includeArchived,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      if (
        action === 'delete' &&
        selection.type === 'conversation' &&
        selectedIds.has(selection.conversationId)
      ) {
        setSelection({ type: 'overview' });
      }
      setSelectedIds(new Set());
      setConfirmBatchDelete(false);
      setBatchMode(false);
      const label =
        action === 'move'
          ? L('批量移动', 'Batch move')
          : action === 'archive'
            ? L('批量归档', 'Batch archive')
            : action === 'unarchive'
              ? L('批量取消归档', 'Batch unarchive')
              : L('批量删除', 'Batch delete');
      notify(
        L(
          `${label}完成 (${data?.done ?? ids.length}/${ids.length})`,
          `${label} completed (${data?.done ?? ids.length}/${ids.length})`
        )
      );
    } catch (err: any) {
      notify(L(`批量操作失败: ${err?.message || '未知错误'}`, `Batch action failed: ${err?.message || 'Unknown error'}`));
    } finally {
      setBusy(false);
    }
  }

  async function openLocalFileViewer(filePath: string, lineRange: LineRange | null = null) {
    setFileViewerOpen(true);
    setFileViewerLoading(true);
    setFileViewerError(null);
    setFileViewerLineRange(lineRange);
    try {
      const data = await callTool('app_read_local_file', { path: filePath });
      if (data) {
        setFileViewerData(data as LocalFilePayload);
      } else {
        setFileViewerData(null);
        setFileViewerError(L('未能获取文件内容', 'Failed to load file content'));
      }
    } catch (err: any) {
      setFileViewerData(null);
      setFileViewerError(err?.message || L('读取文件失败', 'Failed to read file'));
    } finally {
      setFileViewerLoading(false);
    }
  }

  async function openFileInSystem(filePath: string, reveal = false) {
    try {
      await callTool('app_open_local_file', { path: filePath, reveal });
      notify(
        reveal
          ? L('已在文件管理器中显示', 'Revealed in file manager')
          : L('已使用系统默认应用打开', 'Opened with default system app')
      );
    } catch (err: any) {
      notify(L(`系统打开失败: ${err?.message || '未知错误'}`, `Failed to open: ${err?.message || 'Unknown error'}`));
    }
  }

  // Feature 6: Open file via Antigravity side pane when available, or in-app File Viewer in global view
  async function openFileInAuxPane(filePath: string, lineRange: LineRange | null = null) {
    const isPosixAbs = filePath.startsWith('/');
    const isWinAbs = /^[A-Za-z]:[\\/]/.test(filePath);
    if (appRef.current && (isPosixAbs || isWinAbs)) {
      try {
        const normalized = isWinAbs ? `/${filePath.replace(/\\/g, '/')}` : filePath;
        const uri = `file://${encodeURI(normalized)}`;
        const result: any = await appRef.current.request(
          {
            method: 'com.google.antigravity/toggle-aux-pane',
            params: { tabType: 'fileView', uri },
          },
          z.object({ isError: z.boolean().optional() }).passthrough()
        );
        if (!result?.isError) {
          notify(L('已在 Antigravity 侧栏打开文件', 'Opened file in Antigravity side pane'));
          return;
        }
      } catch {
        // global view has no aux pane -> fall back to in-app File Viewer modal
      }
    }
    await openLocalFileViewer(filePath, lineRange);
  }

  function extractLocalPathFromFileUrl(rawUrl: string): string {
    const withoutFragment = rawUrl.split('#')[0].split('?')[0];
    let pathPart = withoutFragment.replace(/^file:\/\//i, '');
    if (pathPart.toLowerCase().startsWith('localhost/')) {
      pathPart = pathPart.slice('localhost'.length);
    }
    try {
      pathPart = decodeURIComponent(pathPart);
    } catch {
      // keep raw path if malformed encoding
    }
    if (/^\/[A-Za-z]:\//.test(pathPart)) {
      pathPart = pathPart.slice(1);
    }
    return pathPart;
  }

  function parseLineRangeFromUrl(rawUrl: string): LineRange | null {
    const hashIdx = rawUrl.indexOf('#');
    if (hashIdx < 0) return null;
    const hash = rawUrl.slice(hashIdx + 1).trim();
    const m = hash.match(/^L(\d+)(?:-L?(\d+))?$/i);
    if (!m) return null;
    const start = Math.max(1, parseInt(m[1], 10));
    const end = m[2] ? Math.max(start, parseInt(m[2], 10)) : start;
    return { start, end };
  }

  // Safely handle Markdown links inside conversations, artifacts & notes without navigating the iframe
  async function handleMarkdownLinkClick(rawHref: string) {
    const trimmed = (rawHref || '').trim();
    if (!trimmed) return;

    if (trimmed.startsWith('#')) {
      const anchorId = trimmed.slice(1);
      if (anchorId) {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }

    if (/^file:\/\//i.test(trimmed)) {
      const localPath = extractLocalPathFromFileUrl(trimmed);
      const lineRange = parseLineRangeFromUrl(trimmed);
      if (localPath) {
        await openFileInAuxPane(localPath, lineRange);
      }
      return;
    }

    if (trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmed)) {
      const localPath = trimmed.split('#')[0].split('?')[0];
      const lineRange = parseLineRangeFromUrl(trimmed);
      await openFileInAuxPane(localPath, lineRange);
      return;
    }

    if (/^conversation:\/\//i.test(trimmed)) {
      const cid = trimmed.replace(/^conversation:\/\//i, '').split(/[?#]/)[0].trim();
      if (cid && convById.has(cid)) {
        setSelection({ type: 'conversation', conversationId: cid });
        notify(L('已切换到对应会话', 'Switched to conversation'));
        return;
      }
      const ok = await copyTextReliable(trimmed);
      notify(
        ok
          ? L('已复制 conversation:// 会话链接到系统剪贴板', 'Copied conversation:// link')
          : L('复制失败', 'Copy failed')
      );
      return;
    }

    if (/^(https?|mailto):/i.test(trimmed)) {
      if (appRef.current) {
        try {
          const res: any = await appRef.current.openLink({ url: trimmed });
          if (!res?.isError) return;
        } catch {
          // fall through to copy
        }
      }
      const ok = await copyTextReliable(trimmed);
      notify(
        ok
          ? L('已复制链接到系统剪贴板', 'Copied link to clipboard')
          : L('无法打开该链接', 'Unable to open link')
      );
      return;
    }

    const ok = await copyTextReliable(trimmed);
    if (ok) {
      notify(L('已复制链接内容到系统剪贴板', 'Copied link to clipboard'));
    }
  }

  // Feature 7: Open artifact file content
  async function openArtifactFile(convId: string, filename: string) {
    setLoadingArtifact(true);
    try {
      const data = await callTool('app_read_artifact', {
        conversation_id: convId,
        filename,
      });
      if (data) {
        setOpenedArtifact({ name: data.name, content: data.content });
      }
    } catch (err: any) {
      notify(L(`读取产物失败: ${err?.message || '未知错误'}`, `Failed to read artifact: ${err?.message || 'Unknown error'}`));
    } finally {
      setLoadingArtifact(false);
    }
  }

  async function toggleLanguage() {
    const next: Lang = lang === 'zh' ? 'en' : 'zh';
    setLang(next);
    try {
      await callTool('app_set_preferences', { language: next });
    } catch {
      // ignore
    }
    notify(next === 'en' ? 'Switched language to English' : '已切换为简体中文');
  }

  async function stepFontSize(delta: -1 | 1) {
    const idx = FONT_SIZE_ORDER.indexOf(fontSize);
    const nextIdx = Math.max(0, Math.min(FONT_SIZE_ORDER.length - 1, idx + delta));
    const next = FONT_SIZE_ORDER[nextIdx];
    if (next === fontSize) return;
    setFontSize(next);
    try {
      await callTool('app_set_preferences', { font_size: next });
    } catch {
      // ignore
    }
    notify(L(`字号已切换为「${FONT_SIZE_LABELS_ZH[next]}」`, `Font size set to ${FONT_SIZE_LABELS_EN[next]}`));
  }

  function openProjectModal(proj: Project | null) {
    setEditingProject(proj);
    setPName(proj?.name || '');
    setPDesc(proj?.description || '');
    setPColor(proj?.color || PROJECT_COLORS[workspace.projects.length % PROJECT_COLORS.length]);
    setPIcon(proj?.icon || 'folder');
    setPPath(proj?.workspacePath || '');
    setPHint(proj?.systemHint || '');
    setProjectModalOpen(true);
  }

  async function saveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!pName.trim()) return;
    setBusy(true);
    try {
      const data = editingProject
        ? await callTool('app_update_project', {
            project_id: editingProject.id,
            name: pName.trim(),
            description: pDesc.trim(),
            color: pColor,
            icon: pIcon,
            workspace_path: pPath.trim(),
            system_hint: pHint.trim(),
          })
        : await callTool('app_create_project', {
            name: pName.trim(),
            description: pDesc.trim(),
            color: pColor,
            icon: pIcon,
            workspace_path: pPath.trim(),
            system_hint: pHint.trim(),
          });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      if (!editingProject && data?.project?.id) {
        setSelection({ type: 'project', projectId: data.project.id });
      }
      setProjectModalOpen(false);
      notify(
        editingProject
          ? L(`已更新项目「${pName.trim()}」`, `Updated project "${pName.trim()}"`)
          : L(`已创建项目「${pName.trim()}」`, `Created project "${pName.trim()}"`)
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateProjectWorkbench(
    projectId: string,
    patch: { notes?: string; pinned_files?: string[] }
  ) {
    const data = await callTool('app_update_project', {
      project_id: projectId,
      ...patch,
    });
    if (data?.workspace) applyWorkspaceData(data.workspace);
    notify(
      patch.notes !== undefined
        ? L('项目备忘录已保存', 'Project notes saved')
        : L('常用文件清单已更新', 'Pinned files updated')
    );
  }

  async function removeProject(proj: Project) {
    const data = await callTool('app_delete_project', { project_id: proj.id });
    if (data?.workspace) applyWorkspaceData(data.workspace);
    if (selection.type === 'project' && selection.projectId === proj.id) {
      setSelection({ type: 'overview' });
    }
    notify(L(`已删除项目「${proj.name}」`, `Deleted project "${proj.name}"`));
  }

  async function moveConversation(convId: string, targetProjectId: string) {
    setWorkspace((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId ? { ...c, uiProjectId: targetProjectId || null } : c
      ),
    }));
    const data = await callTool('app_move_conversation', {
      conversation_id: convId,
      project_id: targetProjectId,
    });
    if (data?.workspace) applyWorkspaceData(data.workspace);
    const targetName =
      workspace.projects.find((p) => p.id === targetProjectId)?.name || L('未归类', 'Unassigned');
    notify(L(`已移至「${targetName}」`, `Moved to "${targetName}"`));
  }

  async function updateConv(
    convId: string,
    patch: {
      title?: string;
      pinned?: boolean;
      starred?: boolean;
      archived?: boolean;
      tags?: string[];
    }
  ) {
    try {
      const data = await callTool('app_update_conversation', {
        conversation_id: convId,
        ...patch,
        include_archived: includeArchived,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      if (patch.title !== undefined) notify(L('已重命名会话', 'Conversation renamed'));
      else if (patch.archived !== undefined)
        notify(patch.archived ? L('已归档会话', 'Conversation archived') : L('已取消归档', 'Unarchived'));
    } catch (err: any) {
      notify(L(`更新失败: ${err?.message || '未知错误'}`, `Update failed: ${err?.message || 'Unknown error'}`));
    }
  }

  async function deleteSingleConversation(conv: Conversation) {
    if (confirmDeleteConvId !== conv.id) {
      setConfirmDeleteConvId(conv.id);
      return;
    }
    setBusy(true);
    try {
      const data = await callTool('app_delete_conversation', {
        conversation_id: conv.id,
        include_archived: includeArchived,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      setConfirmDeleteConvId(null);
      setSelection({ type: 'overview' });
      notify(L('已永久删除该会话', 'Conversation permanently deleted'));
    } catch (err: any) {
      notify(L(`删除失败: ${err?.message || '未知错误'}`, `Delete failed: ${err?.message || 'Unknown error'}`));
    } finally {
      setBusy(false);
    }
  }

  async function commitInlineTitle(conv: Conversation) {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === convTitle(conv)) return;
    await updateConv(conv.id, { title: trimmed });
  }

  async function handleAddTag(e: React.FormEvent, conv: Conversation) {
    e.preventDefault();
    const cleaned = tagDraft.trim();
    if (!cleaned) return;
    const current = Array.from(
      new Set([...(conv.annotations?.tags || []), ...(conv.metadata?.tags || [])])
    );
    if (!current.includes(cleaned)) {
      await updateConv(conv.id, { tags: [...current, cleaned] });
    }
    setTagDraft('');
  }

  async function handleRemoveTag(conv: Conversation, tag: string) {
    const current = conv.annotations?.tags || conv.metadata?.tags || [];
    await updateConv(conv.id, { tags: current.filter((t) => t !== tag) });
  }

  async function startNewConversation(projectId: string) {
    if (!prompt.trim() || creatingConv) return;
    if (!workspace.connected) {
      setConnAddr(workspace.lsAddress || '');
      setConnModalOpen(true);
      notify(L('当前为只读本地缓存模式，请先更新 Antigravity 连接凭据', 'Read-only cache mode — please configure Antigravity connection first'));
      return;
    }
    setCreatingConv(true);
    try {
      const data = await callTool('app_create_conversation', {
        prompt: prompt.trim(),
        model,
        project_id: projectId,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      setPrompt('');
      if (data?.conversation?.id) {
        setSelection({ type: 'conversation', conversationId: data.conversation.id });
      }
      notify(
        L(
          '已使用月会员额度发起新会话，可在 Antigravity 左侧会话列表继续多轮对话',
          'Started new conversation using your Antigravity subscription'
        )
      );
    } catch (err: any) {
      notify(L(`发起失败: ${err?.message || '未知错误'}`, `Failed to start: ${err?.message || 'Unknown error'}`));
    } finally {
      setCreatingConv(false);
    }
  }

  async function applySuggestion(item: GroupingSuggestion) {
    const data = await callTool('app_apply_suggestion', {
      name: item.suggestedName,
      color: item.color,
      icon: item.icon,
      native_project_id: item.nativeProjectId,
      conversation_ids: item.conversations.map((c) => c.id),
    });
    if (data?.workspace) applyWorkspaceData(data.workspace);
    notify(
      L(
        `已创建项目「${item.suggestedName}」并归类 ${item.conversations.length} 个会话`,
        `Created "${item.suggestedName}" and grouped ${item.conversations.length} conversation(s)`
      )
    );
  }

  async function attachContextToChat(conv: Conversation) {
    if (!appRef.current || !canUpdateContext) return;
    const title = convTitle(conv);
    await appRef.current.updateModelContext({
      content: [
        {
          type: 'text',
          text: L(
            `参考历史会话「${title}」(conversation://${conv.id})：\n${conv.state?.summary || ''}`,
            `Reference conversation "${title}" (conversation://${conv.id}):\n${conv.state?.summary || ''}`
          ),
        },
      ],
    });
    notify(L('已将该会话上下文附加到你的下一条对话消息', 'Attached conversation context to your next message'));
  }

  async function copyMessageContent(idx: number, content: string) {
    if (!content) return;
    const ok = await copyTextReliable(content);
    if (ok) {
      setCopiedMsgIdx(idx);
      setTimeout(() => setCopiedMsgIdx((cur) => (cur === idx ? null : cur)), 1600);
      notify(L('已复制该段对话内容到系统剪贴板', 'Copied message to clipboard'));
    } else {
      notify(L('复制失败', 'Copy failed'));
    }
  }

  async function attachMessageSnippetToChat(m: PreviewMsg) {
    if (!appRef.current || !canUpdateContext || !m.content) return;
    await appRef.current.updateModelContext({
      content: [
        {
          type: 'text',
          text: L(
            `引用历史对话片段（${m.role === 'user' ? '用户' : 'Antigravity'}）：\n${m.content}`,
            `Quoted message (${m.role === 'user' ? 'User' : 'Antigravity'}):\n${m.content}`
          ),
        },
      ],
    });
    notify(L('已将该段内容附加到你的下一条对话消息', 'Attached snippet to your next message'));
  }

  async function copyLink(convId: string) {
    const ok = await copyTextReliable(`conversation://${convId}`);
    if (ok) {
      setCopiedId(convId);
      setTimeout(() => setCopiedId(null), 1800);
      notify(
        L(
          '已复制 conversation:// 链接（供对话引用或本面板搜索；原生左侧搜索请用「复制标题」）',
          'Copied conversation:// link (for chat refs or Project Hub search; use Copy Title for native sidebar search)'
        )
      );
    } else {
      notify(L('复制失败', 'Copy failed'));
    }
  }

  async function copyTitle(conv: Conversation) {
    const title = convTitle(conv);
    const ok = await copyTextReliable(title);
    if (ok) {
      setCopiedTitleId(conv.id);
      setTimeout(() => setCopiedTitleId(null), 1800);
      notify(
        L(
          '已复制会话标题到系统剪贴板，可粘贴到左侧搜索框直达',
          'Copied title — paste into Antigravity sidebar search to jump'
        )
      );
    } else {
      notify(L('复制失败', 'Copy failed'));
    }
  }

  async function saveConnection(e: React.FormEvent) {
    e.preventDefault();
    if (!connAddr.trim() || !connToken.trim()) return;
    setSavingConn(true);
    try {
      const data = await callTool('app_save_connection', {
        ls_address: connAddr.trim(),
        csrf_token: connToken.trim(),
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      setConnToken('');
      setConnModalOpen(false);
      notify(L('已实时连接到 Antigravity', 'Connected to Antigravity live'));
    } catch (err: any) {
      notify(L(`连接失败: ${err?.message || '请检查地址与 Token'}`, `Connection failed: ${err?.message || 'Check address & token'}`));
    } finally {
      setSavingConn(false);
    }
  }

  async function sendJumpPromptToChat(conv: Conversation) {
    const title = convTitle(conv);
    if (appRef.current && canSendMessage) {
      try {
        await appRef.current.sendMessage({
          role: 'user',
          content: [
            {
              type: 'text',
              text: L(
                `请输出可直接点击跳转到会话「${title}」(conversation://${conv.id}) 的链接`,
                `Please output a clickable jump link to conversation "${title}" (conversation://${conv.id})`
              ),
            },
          ],
        });
        notify(L('已在当前对话发送跳转卡片，请点击对话中的蓝色链接直接进入', 'Sent jump link to chat — click it to open'));
        return;
      } catch {
        // fall through
      }
    }
    const ok = await copyTextReliable(title);
    if (ok) {
      setCopiedTitleId(conv.id);
      setTimeout(() => setCopiedTitleId(null), 1800);
      notify(
        L(
          '已复制会话标题到系统剪贴板：请在左侧搜索框粘贴直达，或在对话中输入 /projects 点击直达',
          'Copied title — paste in sidebar search or send /projects in chat to jump'
        )
      );
    } else {
      notify(L('复制失败', 'Copy failed'));
    }
  }

  function openRuleModal(rule: KeywordRule | null) {
    setEditingRule(rule);
    setRuleName(rule?.name || '');
    setRuleKeywordsText((rule?.keywords || []).join(', '));
    setRuleColor(
      rule?.color ||
        PROJECT_COLORS[(workspace.keywordRules?.length || 0) % PROJECT_COLORS.length]
    );
    setRuleAutoProjectId(rule?.autoProjectId || '');
    setRuleModalOpen(true);
  }

  async function saveKeywordRule(e: React.FormEvent) {
    e.preventDefault();
    const kws = ruleKeywordsText
      .split(/[,，、\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ruleName.trim() || kws.length === 0) {
      notify(L('请填写分类名称和至少一个关键字', 'Enter a category name and at least one keyword'));
      return;
    }
    setBusy(true);
    try {
      const data = await callTool('app_save_keyword_rule', {
        rule_id: editingRule?.id || '',
        name: ruleName.trim(),
        keywords: kws,
        color: ruleColor,
        auto_project_id: ruleAutoProjectId,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      setRuleModalOpen(false);
      notify(
        ruleAutoProjectId
          ? L(`已保存规则「${ruleName.trim()}」并启用自动归入项目`, `Saved rule "${ruleName.trim()}" with auto-assign enabled`)
          : L(`已保存关键字分类「${ruleName.trim()}」`, `Saved keyword rule "${ruleName.trim()}"`)
      );
    } catch (err: any) {
      notify(L(`保存失败: ${err?.message || '未知错误'}`, `Save failed: ${err?.message || 'Unknown error'}`));
    } finally {
      setBusy(false);
    }
  }

  async function deleteKeywordRule(ruleId: string, name: string) {
    setBusy(true);
    try {
      const data = await callTool('app_delete_keyword_rule', { rule_id: ruleId });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      if (selection.type === 'category' && selection.categoryId === ruleId) {
        setSelection({ type: 'overview' });
      }
      notify(L(`已删除关键字规则「${name}」`, `Deleted keyword rule "${name}"`));
    } finally {
      setBusy(false);
    }
  }

  async function promoteCategoryToProject(cat: TitleCategory) {
    const displayName = catName(cat);
    setBusy(true);
    try {
      const data = await callTool('app_promote_category_to_project', {
        name: displayName,
        color: cat.color,
        conversation_ids: cat.conversationIds,
      });
      if (data?.workspace) applyWorkspaceData(data.workspace);
      if (data?.project?.id) {
        setSidebarMode('projects');
        setSelection({ type: 'project', projectId: data.project.id });
      }
      notify(
        L(
          `已将「${displayName}」转为正式项目并归类 ${cat.conversationIds.length} 个会话`,
          `Promoted "${displayName}" to project (${cat.conversationIds.length} conversations)`
        )
      );
    } catch (err: any) {
      notify(L(`转换失败: ${err?.message || '未知错误'}`, `Failed to promote: ${err?.message || 'Unknown error'}`));
    } finally {
      setBusy(false);
    }
  }

  function isImeEnter(e: React.KeyboardEvent) {
    return (
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      isComposingRef.current ||
      Date.now() - lastCompEndRef.current < 80
    );
  }

  function renderRunningPill(compact = false) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full font-medium shrink-0 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ${
          compact ? 'px-1.5 py-0.5 text-[10px] leading-none' : 'px-2 py-0.5 text-[11px]'
        }`}
        title={L('该会话正在运行中', 'Conversation is currently running')}
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
        {L('运行中', 'Running')}
      </span>
    );
  }

  function renderSidebarConvRow(c: Conversation, nested: boolean) {
    const cActive = selection.type === 'conversation' && selection.conversationId === c.id;
    const isChecked = selectedIds.has(c.id);
    const running = isConvRunning(c);
    return (
      <div
        key={c.id}
        draggable={!batchMode}
        onDragStart={(e) => {
          if (batchMode) return;
          setDraggedConvId(c.id);
          e.dataTransfer.setData('text/plain', c.id);
        }}
        onDragEnd={() => {
          setDraggedConvId(null);
          setDropTarget(null);
        }}
        onClick={() => {
          if (batchMode) {
            toggleSelectConv(c.id);
          } else {
            setSelection({ type: 'conversation', conversationId: c.id });
          }
        }}
        className={`flex items-center gap-2 ${nested ? 'pl-7 pr-2' : 'px-2.5'} py-1.5 rounded-lg cursor-pointer`}
        style={{
          background: cActive || isChecked ? 'var(--ag-bg-active)' : undefined,
          color: cActive ? 'var(--ag-accent)' : undefined,
        }}
      >
        {batchMode ? (
          isChecked ? (
            <CheckSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          ) : (
            <Square className="w-3.5 h-3.5 opacity-45 shrink-0" />
          )
        ) : running ? (
          <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center" title={L('运行中', 'Running')}>
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
          </span>
        ) : c.annotations?.archived ? (
          <Archive className="w-3 h-3 opacity-55 shrink-0" />
        ) : c.annotations?.pinned ? (
          <Pin className="w-3 h-3 text-blue-500 shrink-0" />
        ) : c.annotations?.starred ? (
          <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
        ) : (
          <MessageSquare className="w-3 h-3 opacity-45 shrink-0" />
        )}
        <span className="flex-1 min-w-0 truncate ag-ui-text">{convTitle(c)}</span>
        {running && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium shrink-0 leading-none">
            {L('运行中', 'Live')}
          </span>
        )}
      </div>
    );
  }

  const selectedCategory =
    selection.type === 'category'
      ? activeTitleCategories.find((c) => c.id === selection.categoryId) ||
        (workspace.titleCategories || []).find((c) => c.id === selection.categoryId) ||
        (workspace.unassignedTitleCategories || []).find((c) => c.id === selection.categoryId) ||
        null
      : null;

  const selectedProject =
    selection.type === 'project'
      ? workspace.projects.find((p) => p.id === selection.projectId) || null
      : null;

  const selectedConv =
    selection.type === 'conversation'
      ? workspace.conversations.find((c) => c.id === selection.conversationId) || null
      : null;

  const selectedConvTags = selectedConv
    ? Array.from(
        new Set([...(selectedConv.annotations?.tags || []), ...(selectedConv.metadata?.tags || [])])
      )
    : [];

  return (
    <div className={`h-screen w-screen overflow-hidden flex ag-size-${fontSize} ag-ui-text`}>
      {/* Left Column: Projects & Title Categories Sidebar */}
      <aside
        className="w-[300px] shrink-0 h-full border-r flex flex-col select-none"
        style={{ background: 'var(--ag-bg-sidebar)', borderColor: 'var(--ag-border)' }}
      >
        <div className="p-3 space-y-2 border-b" style={{ borderColor: 'var(--ag-border)' }}>
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => setSelection({ type: 'overview' })}
              className="flex items-center gap-2 font-semibold text-sm truncate"
            >
              <span className="w-6 h-6 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-white" />
              </span>
              <span className="truncate">{L('项目工作台', 'Project Hub')}</span>
            </button>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const next = !batchMode;
                  setBatchMode(next);
                  setSelectedIds(new Set());
                  setConfirmBatchDelete(false);
                }}
                className={`px-1.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition ${
                  batchMode
                    ? 'bg-blue-600 text-white'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={L('开启/退出批量多选模式', 'Toggle batch multi-select')}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {L('批量', 'Batch')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !includeArchived;
                  setIncludeArchived(next);
                  refreshWorkspace(next);
                }}
                className={`p-1.5 rounded-lg transition ${
                  includeArchived
                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    : 'hover:bg-black/5 dark:hover:bg-white/10'
                }`}
                title={
                  includeArchived
                    ? L('当前包含已归档会话（点击隐藏）', 'Showing archived (click to hide)')
                    : L('显示已归档会话', 'Show archived conversations')
                }
              >
                <Archive className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => refreshWorkspace(includeArchived)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                title={L('刷新', 'Refresh')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => openProjectModal(null)}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-blue-600 dark:text-blue-400"
                title={L('新建项目', 'New Project')}
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Search Bar + Full-Text Search Button */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--ag-text-muted)' }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                  lastCompEndRef.current = Date.now();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && search.trim()) {
                    if (isImeEnter(e)) return;
                    e.preventDefault();
                    runFulltextSearch(search, '');
                  }
                }}
                placeholder={L('过滤标题，回车搜全文…', 'Filter titles, Enter for full-text…')}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border outline-none"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              />
            </div>
            <button
              type="button"
              onClick={() => runFulltextSearch(search, '')}
              disabled={!search.trim()}
              className="shrink-0 inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-medium border hover:border-blue-500/50 disabled:opacity-40 transition"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              title={L('跨所有会话历史正文进行全文检索', 'Full-text search across all transcripts')}
            >
              <FileSearch className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {L('全文', 'Full')}
            </button>
          </div>

          {/* Dual View Switcher: Projects vs Title Keyword Classification */}
          <div
            className="grid grid-cols-2 gap-1 p-1 rounded-xl border text-xs"
            style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
          >
            <button
              type="button"
              onClick={() => setSidebarMode('projects')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition ${
                sidebarMode === 'projects'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'hover:bg-black/5 dark:hover:bg-white/5'
              }`}
              style={{ color: sidebarMode === 'projects' ? undefined : 'var(--ag-text-secondary)' }}
            >
              <Folder className="w-3.5 h-3.5" />
              {L('项目', 'Projects')} ({workspace.projects.length})
            </button>
            <button
              type="button"
              onClick={() => setSidebarMode('keywords')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg font-medium transition ${
                sidebarMode === 'keywords'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'hover:bg-black/5 dark:hover:bg-white/5'
              }`}
              style={{ color: sidebarMode === 'keywords' ? undefined : 'var(--ag-text-secondary)' }}
            >
              <Tags className="w-3.5 h-3.5" />
              {L('标题分类', 'By Title')} ({(workspace.titleCategories || []).length})
            </button>
          </div>
        </div>

        {/* Scrollable Tree */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {sidebarMode === 'keywords' ? (
            <div className="space-y-2.5">
              {/* Keyword View Toolbar */}
              <div className="px-1 flex items-center justify-between gap-1.5">
                <div
                  className="inline-flex rounded-lg border p-0.5 text-[11px]"
                  style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => setKeywordScope('all')}
                    className={`px-2 py-0.5 rounded-md font-medium transition ${
                      keywordScope === 'all' ? 'bg-blue-600 text-white' : ''
                    }`}
                  >
                    {L('全部', 'All')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeywordScope('unassigned')}
                    className={`px-2 py-0.5 rounded-md font-medium transition ${
                      keywordScope === 'unassigned' ? 'bg-blue-600 text-white' : ''
                    }`}
                  >
                    {L('仅未归类', 'Unassigned')}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => openRuleModal(null)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20"
                  title={L('添加自定义标题关键字分类规则（可选自动归入正式项目）', 'Add custom keyword rule (optional auto-assign)')}
                >
                  <Plus className="w-3 h-3" />
                  {L('自定义规则', 'New Rule')}
                </button>
              </div>

              {/* Keyword Categories Tree */}
              <div className="space-y-1">
                {activeTitleCategories.length === 0 ? (
                  <div className="py-8 text-center ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                    {L('暂无匹配的标题分类', 'No matching title categories')}
                  </div>
                ) : (
                  activeTitleCategories.map((cat) => {
                    const expanded = query ? true : expandedCategories[cat.id] !== false;
                    const active = selection.type === 'category' && selection.categoryId === cat.id;
                    const isRule = cat.source === 'rule';
                    const ruleObj = isRule
                      ? (workspace.keywordRules || []).find((r) => r.id === cat.id)
                      : null;
                    const sourceBadge =
                      cat.source === 'rule'
                        ? ruleObj?.autoProjectId
                          ? L('自动归项', 'Auto')
                          : L('规则', 'Rule')
                        : cat.source === 'auto_cluster'
                          ? L('去续聚类', 'Cluster')
                          : cat.source === 'auto_keyword'
                            ? L('关键词', 'Keyword')
                            : cat.source === 'builtin_topic'
                              ? L('主题', 'Topic')
                              : '';

                    return (
                      <div key={cat.id} className="rounded-xl">
                        <div
                          onClick={() => setSelection({ type: 'category', categoryId: cat.id })}
                          className="group flex items-center gap-1.5 px-1.5 py-1.5 rounded-lg cursor-pointer"
                          style={{ background: active ? 'var(--ag-bg-active)' : undefined }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedCategories((prev) => ({ ...prev, [cat.id]: !expanded }));
                            }}
                            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                            )}
                          </button>
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="flex-1 min-w-0 truncate font-medium ag-ui-text">
                            {catName(cat)}
                          </span>
                          {sourceBadge && (
                            <span
                              className="text-[10px] px-1.5 py-0.2 rounded-md shrink-0 group-hover:hidden"
                              style={{
                                background: hexToRgba(cat.color, 0.13),
                                color: cat.color,
                              }}
                            >
                              {sourceBadge}
                            </span>
                          )}
                          <span
                            className="text-[11px] shrink-0 group-hover:hidden"
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            {cat.conversationIds.length}
                          </span>
                          {isRule && ruleObj && (
                            <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openRuleModal(ruleObj);
                                }}
                                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                                title={L('编辑关键字规则', 'Edit keyword rule')}
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteKeywordRule(cat.id, catName(cat));
                                }}
                                className="p-1 rounded hover:bg-red-500/15 text-red-500"
                                title={L('删除关键字规则', 'Delete keyword rule')}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>

                        {expanded && (
                          <div className="mt-0.5 space-y-0.5 pb-1">
                            {cat.conversationIds.length === 0 ? (
                              <div className="pl-8 py-1 text-[11px] italic" style={{ color: 'var(--ag-text-muted)' }}>
                                {L('暂无命中该关键字的会话', 'No conversations match this rule')}
                              </div>
                            ) : (
                              cat.conversationIds.map((cid) => {
                                const c = convById.get(cid);
                                return c ? renderSidebarConvRow(c, true) : null;
                              })
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Projects */}
              <div>
                <div className="px-2 pb-1.5 flex items-center justify-between">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ag-text-muted)' }}
                  >
                    {L('项目', 'Projects')} ({workspace.projects.length})
                  </span>
                  {workspace.suggestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSmartOpen(true)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-medium bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
                    >
                      <Wand2 className="w-3 h-3" />
                      {L('智能归类', 'Smart Group')} ({workspace.suggestions.length})
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  {workspace.projects.map((proj) => {
                    const items = grouped[proj.id] || [];
                    const runningCount = items.filter(isConvRunning).length;
                    const expanded = query ? true : expandedProjects[proj.id] !== false;
                    const active = selection.type === 'project' && selection.projectId === proj.id;
                    const dropHere = dropTarget === proj.id;

                    return (
                      <div
                        key={proj.id}
                        onDragOver={(e) => {
                          if (batchMode) return;
                          e.preventDefault();
                          setDropTarget(proj.id);
                        }}
                        onDragLeave={() => {
                          if (dropTarget === proj.id) setDropTarget(null);
                        }}
                        onDrop={(e) => {
                          if (batchMode) return;
                          e.preventDefault();
                          const cid = draggedConvId || e.dataTransfer.getData('text/plain');
                          setDropTarget(null);
                          setDraggedConvId(null);
                          if (cid) moveConversation(cid, proj.id);
                        }}
                        className={`rounded-xl transition ${dropHere ? 'drop-zone-active' : ''}`}
                      >
                        <div
                          onClick={() => setSelection({ type: 'project', projectId: proj.id })}
                          className="group flex items-center gap-1.5 px-1.5 py-1.5 rounded-lg cursor-pointer"
                          style={{ background: active ? 'var(--ag-bg-active)' : undefined }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedProjects((prev) => ({ ...prev, [proj.id]: !expanded }));
                            }}
                            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                            )}
                          </button>
                          <ProjectIcon icon={proj.icon} color={proj.color} size="xs" />
                          <span className="flex-1 min-w-0 truncate font-medium">{proj.name}</span>
                          {runningCount > 0 && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0 group-hover:hidden leading-none"
                              title={L(`该项目有 ${runningCount} 个会话正在运行`, `${runningCount} running conversation(s)`)}
                            >
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              {runningCount}
                            </span>
                          )}
                          <span className="text-[11px] group-hover:hidden" style={{ color: 'var(--ag-text-muted)' }}>
                            {items.length}
                          </span>
                          <div className="hidden group-hover:flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openProjectModal(proj);
                              }}
                              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                              title={L('编辑项目', 'Edit project')}
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeProject(proj);
                              }}
                              className="p-1 rounded hover:bg-red-500/15 text-red-500"
                              title={L('删除项目', 'Delete project')}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="mt-0.5 space-y-0.5 pb-1">
                            {items.length === 0 ? (
                              <div className="pl-8 py-1 text-[11px] italic" style={{ color: 'var(--ag-text-muted)' }}>
                                {L('拖拽会话到此归类', 'Drop conversations here')}
                              </div>
                            ) : (
                              items.map((c) => renderSidebarConvRow(c, true))
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Unassigned */}
              <div
                onDragOver={(e) => {
                  if (batchMode) return;
                  e.preventDefault();
                  setDropTarget('__unassigned__');
                }}
                onDragLeave={() => {
                  if (dropTarget === '__unassigned__') setDropTarget(null);
                }}
                onDrop={(e) => {
                  if (batchMode) return;
                  e.preventDefault();
                  const cid = draggedConvId || e.dataTransfer.getData('text/plain');
                  setDropTarget(null);
                  setDraggedConvId(null);
                  if (cid) moveConversation(cid, '');
                }}
                className={`rounded-xl transition ${dropTarget === '__unassigned__' ? 'drop-zone-active' : ''}`}
              >
                <div className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ag-text-muted)' }}>
                  <button
                    type="button"
                    onClick={() => setUnassignedExpanded((v) => !v)}
                    className="flex items-center gap-1"
                  >
                    {unassignedExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    {L('未归类会话', 'Unassigned')} ({unassigned.length})
                  </button>
                  {batchMode && unassigned.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          for (const c of unassigned) next.add(c.id);
                          return next;
                        });
                      }}
                      className="text-[10.5px] font-normal text-blue-600 dark:text-blue-400 hover:underline normal-case"
                    >
                      {L('全选', 'Select all')}
                    </button>
                  )}
                </div>

                {unassignedExpanded && (
                  <div className="space-y-0.5">
                    {unassigned.map((c) => renderSidebarConvRow(c, false))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Feature 1: Sticky Batch Operations Bar */}
        {batchMode && (
          <div
            className="p-2.5 border-t space-y-2 text-xs"
            style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border-strong)' }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                {L(`已选 ${selectedIds.size} 条会话`, `${selectedIds.size} selected`)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setConfirmBatchDelete(false);
                }}
                className="text-[11px] hover:underline"
                style={{ color: 'var(--ag-text-muted)' }}
              >
                {L('清空选择', 'Clear')}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <select
                value={batchMoveTarget}
                onChange={(e) => setBatchMoveTarget(e.target.value)}
                className="flex-1 min-w-0 text-[11px] px-2 py-1 rounded-lg border outline-none"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              >
                <option value="">{L('移出至未归类', 'Move to Unassigned')}</option>
                {workspace.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {L(`移入：${p.name}`, `Move to: ${p.name}`)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={selectedIds.size === 0 || busy}
                onClick={() => executeBatch('move', batchMoveTarget)}
                className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40"
              >
                {L('移动', 'Move')}
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={selectedIds.size === 0 || busy}
                onClick={() => executeBatch('archive')}
                className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg text-[11px] border hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                <Archive className="w-3 h-3" />
                {L('批量归档', 'Archive')}
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0 || busy}
                onClick={() => executeBatch('delete')}
                className={`flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-lg text-[11px] font-medium transition disabled:opacity-40 ${
                  confirmBatchDelete
                    ? 'bg-red-600 text-white'
                    : 'border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                }`}
              >
                <Trash2 className="w-3 h-3" />
                {confirmBatchDelete
                  ? L(`确认删除 ${selectedIds.size} 条`, `Confirm (${selectedIds.size})`)
                  : L('批量删除', 'Delete')}
              </button>
            </div>
          </div>
        )}

        {/* Footer: Connection Settings + Language Toggle + Font Size Adjuster */}
        <div
          className="px-3 py-2 border-t ag-meta-text flex items-center justify-between gap-1.5"
          style={{ borderColor: 'var(--ag-border)', color: 'var(--ag-text-muted)' }}
        >
          <div className="flex items-center gap-1 min-w-0">
            {!workspace.connected ? (
              <button
                type="button"
                onClick={() => {
                  setConnAddr(workspace.lsAddress || '');
                  setConnModalOpen(true);
                }}
                className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 hover:underline truncate"
                title={workspace.error || L('点击更新本机连接', 'Configure local Antigravity connection')}
              >
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <span className="truncate">{L('未连接 · 配置', 'Offline · Setup')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConnAddr(workspace.lsAddress || '');
                  setConnModalOpen(true);
                }}
                className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 transition opacity-60 hover:opacity-100"
                title={L(`连接配置 (${workspace.lsAddress || '已连接'})`, `Connection (${workspace.lsAddress || 'Connected'})`)}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 transition shrink-0"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)', color: 'var(--ag-text-secondary)' }}
              title={L('切换界面语言 (中文 / English)', 'Switch language (English / 中文)')}
            >
              <Globe className="w-3 h-3 opacity-70" />
              {lang === 'zh' ? 'EN' : '中文'}
            </button>
          </div>

          <div
            className="inline-flex items-center rounded-lg border shrink-0 overflow-hidden"
            style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            title={L('调整页面字体大小', 'Adjust font size')}
          >
            <button
              type="button"
              disabled={fontSize === 'sm'}
              onClick={() => stepFontSize(-1)}
              className="px-2 py-0.5 text-[11px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
              title={L('缩小字体', 'Decrease font size')}
            >
              A-
            </button>
            <span
              className="px-2 py-0.5 text-[10.5px] border-x"
              style={{ borderColor: 'var(--ag-border)', color: 'var(--ag-text-secondary)' }}
            >
              {fontLabels[fontSize]}
            </span>
            <button
              type="button"
              disabled={fontSize === 'xl'}
              onClick={() => stepFontSize(1)}
              className="px-2 py-0.5 text-[11px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
              title={L('放大字体', 'Increase font size')}
            >
              A+
            </button>
          </div>
        </div>
      </aside>

      {/* Right Column: Detail Workspace */}
      <main className="flex-1 h-full overflow-y-auto p-6">
        {selection.type === 'fulltext' ? (
          <FulltextSearchView
            query={ftQuery}
            loading={ftLoading}
            results={ftResults}
            projects={workspace.projects}
            scopeProjectId={ftScopeProjectId}
            onChangeScope={(pid) => runFulltextSearch(ftQuery, pid)}
            onSelectConversation={(cid) => setSelection({ type: 'conversation', conversationId: cid })}
            onClose={() => setSelection({ type: 'overview' })}
            lang={lang}
          />
        ) : selection.type === 'project' && selectedProject ? (
          <div className="max-w-3xl mx-auto space-y-5">
            {/* Project Banner */}
            <div
              className="rounded-2xl border p-5 relative overflow-hidden"
              style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
            >
              <div className="absolute inset-x-0 top-0 h-1" style={{ background: selectedProject.color }} />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <ProjectIcon icon={selectedProject.icon} color={selectedProject.color} size="lg" />
                  <div className="min-w-0">
                    <h1 className="text-lg font-semibold truncate">{selectedProject.name}</h1>
                    {selectedProject.description && (
                      <p className="ag-meta-text mt-1" style={{ color: 'var(--ag-text-secondary)' }}>
                        {selectedProject.description}
                      </p>
                    )}
                    {selectedProject.workspacePath && (
                      <button
                        type="button"
                        onClick={() => openFileInAuxPane(selectedProject.workspacePath)}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md hover:opacity-80"
                        style={{ background: 'var(--ag-bg-subtle)' }}
                        title={L('点击浏览目录或查看文件', 'Click to browse folder or view file')}
                      >
                        <FolderOpen className="w-3 h-3 shrink-0" />
                        <span className="truncate">{selectedProject.workspacePath}</span>
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openProjectModal(selectedProject)}
                  className="shrink-0 px-3 py-1.5 text-xs rounded-xl border hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ borderColor: 'var(--ag-border)' }}
                >
                  {L('编辑项目', 'Edit Project')}
                </button>
              </div>
            </div>

            {/* Feature 6: Project Notes & Pinned Files Workbench */}
            <ProjectWorkbenchPanel
              projectId={selectedProject.id}
              notes={selectedProject.notes || ''}
              pinnedFiles={selectedProject.pinnedFiles || []}
              onSaveNotes={(notes) => updateProjectWorkbench(selectedProject.id, { notes })}
              onSavePinnedFiles={(pinned_files) =>
                updateProjectWorkbench(selectedProject.id, { pinned_files })
              }
              onCopy={copyTextReliable}
              onOpenLink={handleMarkdownLinkClick}
              onOpenFileInAuxPane={openFileInAuxPane}
              lang={lang}
            />

            {/* Project New Conversation Composer */}
            <div
              className="rounded-2xl border p-3.5"
              style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border-strong)' }}
            >
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                  lastCompEndRef.current = Date.now();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    if (isImeEnter(e)) return;
                    e.preventDefault();
                    startNewConversation(selectedProject.id);
                  }
                }}
                placeholder={L(
                  `在「${selectedProject.name}」中使用月会员额度发起新会话…`,
                  `Start a new conversation in "${selectedProject.name}" using your subscription…`
                )}
                className="w-full bg-transparent text-sm outline-none resize-none"
              />
              <div className="mt-2 pt-2 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--ag-border)' }}>
                <ModelPicker value={model} onChange={setModel} align="down" compact lang={lang} />
                <button
                  type="button"
                  disabled={!prompt.trim() || creatingConv}
                  onClick={() => startNewConversation(selectedProject.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40"
                >
                  {creatingConv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  {L('发起新会话', 'New Chat')}
                </button>
              </div>
            </div>

            {/* Conversations inside Project */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="ag-meta-text font-semibold uppercase" style={{ color: 'var(--ag-text-muted)' }}>
                  {L('项目内会话', 'Project Conversations')} ({(grouped[selectedProject.id] || []).length})
                </span>
                {(() => {
                  const runningInProj = (grouped[selectedProject.id] || []).filter(isConvRunning).length;
                  return runningInProj > 0 ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {L(`${runningInProj} 个运行中`, `${runningInProj} running`)}
                    </span>
                  ) : null;
                })()}
              </div>
              {(grouped[selectedProject.id] || []).map((c) => {
                const running = isConvRunning(c);
                return (
                  <div
                    key={c.id}
                    onClick={() => setSelection({ type: 'conversation', conversationId: c.id })}
                    className={`p-3.5 rounded-xl border cursor-pointer transition flex items-start justify-between gap-3 ${
                      running ? 'hover:border-emerald-500/70' : 'hover:border-blue-500/40'
                    }`}
                    style={{
                      background: 'var(--ag-bg-surface)',
                      borderColor: running ? 'rgba(16, 185, 129, 0.45)' : 'var(--ag-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium ag-ui-text truncate">{convTitle(c)}</span>
                        {running && renderRunningPill()}
                      </div>
                      {c.state?.summary && (
                        <p className="ag-meta-text mt-1 line-clamp-2" style={{ color: 'var(--ag-text-secondary)' }}>
                          {c.state.summary}
                        </p>
                      )}
                      <div className="mt-1.5 text-[11px] flex items-center gap-2" style={{ color: 'var(--ag-text-muted)' }}>
                        <Clock className="w-3 h-3" />
                        {relTime(c.state?.updateTime || c.metadata?.createTime)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyTitle(c);
                      }}
                      className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                      title={L('复制会话标题', 'Copy conversation title')}
                    >
                      {copiedTitleId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : selection.type === 'conversation' && selectedConv ? (
          <div className="max-w-5xl mx-auto h-full flex flex-col gap-3">
            {/* Top Header Bar: Project Select + Inline Rename + Actions */}
            <div className="shrink-0 space-y-2 pb-3 border-b" style={{ borderColor: 'var(--ag-border)' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <select
                    value={selectedConv.uiProjectId || ''}
                    onChange={(e) => moveConversation(selectedConv.id, e.target.value)}
                    className="text-xs px-2.5 py-1 rounded-lg border outline-none cursor-pointer shrink-0"
                    style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
                  >
                    <option value="">{L('未归类', 'Unassigned')}</option>
                    {workspace.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  {/* Feature 2: Inline Editable Title */}
                  {editingTitle ? (
                    <input
                      type="text"
                      autoFocus
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={() => commitInlineTitle(selectedConv)}
                      onCompositionStart={() => {
                        isComposingRef.current = true;
                      }}
                      onCompositionEnd={() => {
                        isComposingRef.current = false;
                        lastCompEndRef.current = Date.now();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (isImeEnter(e)) return;
                          commitInlineTitle(selectedConv);
                        }
                        if (e.key === 'Escape') setEditingTitle(false);
                      }}
                      className="flex-1 min-w-0 px-2 py-0.5 text-sm font-semibold rounded-md border outline-none focus:ring-2 focus:ring-blue-500/30"
                      style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-accent)' }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTitleDraft(convTitle(selectedConv));
                        setEditingTitle(true);
                      }}
                      className="group flex items-center gap-1.5 min-w-0 text-left"
                      title={L('点击行内重命名会话', 'Click to rename conversation')}
                    >
                      <h2 className="text-sm font-semibold truncate">{convTitle(selectedConv)}</h2>
                      <Pencil className="w-3 h-3 opacity-0 group-hover:opacity-60 shrink-0 transition" />
                    </button>
                  )}
                  {(previewRunState === 'RUN_STATE_RUNNING' || isConvRunning(selectedConv)) &&
                    renderRunningPill(true)}
                </div>

                <div className="flex items-center gap-1 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => sendJumpPromptToChat(selectedConv)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition"
                  >
                    <CornerDownRight className="w-3 h-3" />
                    {canSendMessage
                      ? L('发跳转链接', 'Send Jump Link')
                      : copiedTitleId === selectedConv.id
                        ? L('已复制 ✓', 'Copied ✓')
                        : L('复制标题', 'Copy Title')}
                  </button>
                  {canUpdateContext && (
                    <button
                      type="button"
                      onClick={() => attachContextToChat(selectedConv)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/5"
                      style={{ borderColor: 'var(--ag-border)' }}
                      title={L('引用此会话摘要到当前对话', 'Attach summary to current chat')}
                    >
                      <Paperclip className="w-3 h-3" />
                      {L('引用', 'Attach')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowTurnNav((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border transition ${
                      showTurnNav
                        ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/35'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                    style={{ borderColor: showTurnNav ? undefined : 'var(--ag-border)' }}
                    title={L('显示/隐藏右侧对话导航目录', 'Toggle right-hand turn navigator')}
                  >
                    <ListTree className="w-3.5 h-3.5" />
                    {L('目录', 'Outline')}
                  </button>
                  <button
                    type="button"
                    onClick={scrollToBottomSmooth}
                    className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={L('滚到最新一条', 'Scroll to latest')}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateConv(selectedConv.id, { pinned: !selectedConv.annotations?.pinned })}
                    className="p-1.5 rounded-lg border"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={selectedConv.annotations?.pinned ? L('取消置顶', 'Unpin') : L('置顶', 'Pin')}
                  >
                    <Pin className={`w-3.5 h-3.5 ${selectedConv.annotations?.pinned ? 'text-blue-500' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateConv(selectedConv.id, { starred: !selectedConv.annotations?.starred })}
                    className="p-1.5 rounded-lg border"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={selectedConv.annotations?.starred ? L('取消星标', 'Unstar') : L('加星标', 'Star')}
                  >
                    <Star className={`w-3.5 h-3.5 ${selectedConv.annotations?.starred ? 'text-amber-400 fill-amber-400' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateConv(selectedConv.id, { archived: !selectedConv.annotations?.archived })
                    }
                    className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/5"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={selectedConv.annotations?.archived ? L('取消归档', 'Unarchive') : L('归档会话', 'Archive')}
                  >
                    <Archive
                      className={`w-3.5 h-3.5 ${
                        selectedConv.annotations?.archived ? 'text-amber-500' : ''
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSingleConversation(selectedConv)}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs transition ${
                      confirmDeleteConvId === selectedConv.id
                        ? 'bg-red-600 text-white font-medium'
                        : 'border text-red-500 hover:bg-red-500/10'
                    }`}
                    style={{
                      borderColor: confirmDeleteConvId === selectedConv.id ? undefined : 'var(--ag-border)',
                    }}
                    title={L('删除此会话（需二次点击确认）', 'Delete conversation (click twice to confirm)')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {confirmDeleteConvId === selectedConv.id && L('确认删?', 'Confirm?')}
                  </button>
                </div>
              </div>

              {/* Feature 2 (Tags) + Feature 7 (Messages vs Artifacts Tabs) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag className="w-3 h-3 opacity-50" />
                  {selectedConvTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border"
                      style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(selectedConv, tag)}
                        className="hover:text-red-500"
                        title={L('移除标签', 'Remove tag')}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                  <form onSubmit={(e) => handleAddTag(e, selectedConv)} className="inline-flex">
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      placeholder={L('+ 标签(回车)', '+ tag (Enter)')}
                      className="w-24 px-2 py-0.5 text-[11px] rounded-md border outline-none bg-transparent focus:w-32 transition-all"
                      style={{ borderColor: 'var(--ag-border)' }}
                    />
                  </form>
                </div>

                {/* Messages / Artifacts Tabs */}
                <div
                  className="inline-flex p-0.5 rounded-lg border text-[11.5px]"
                  style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConvTab('messages');
                      setOpenedArtifact(null);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-medium transition ${
                      convTab === 'messages' ? 'bg-blue-600 text-white' : ''
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    {L('对话记录', 'Messages')} ({previewMessages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConvTab('artifacts')}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-medium transition ${
                      convTab === 'artifacts' ? 'bg-blue-600 text-white' : ''
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    {L('产物文件', 'Artifacts')} ({previewArtifacts.length})
                  </button>
                </div>
              </div>
            </div>

            {/* Waiting-for-User Alert Banner (avoids silent waiting when App needs confirmation/input) */}
            {waitingForUser?.waiting && (
              <div className="shrink-0 rounded-xl border-2 border-amber-500/60 bg-amber-500/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                      {L('需要你在 Antigravity 原生会话窗口确认操作', 'Action required in native Antigravity conversation')}
                      {waitingForUser.toolName ? ` (${waitingForUser.toolName})` : ''}
                    </div>
                    <div className="text-[11.5px] text-amber-700/90 dark:text-amber-300/90 mt-0.5">
                      {lang === 'en' && waitingForUser.messageEn ? waitingForUser.messageEn : waitingForUser.message}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => sendJumpPromptToChat(selectedConv)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 transition"
                  >
                    <CornerDownRight className="w-3.5 h-3.5" />
                    {canSendMessage
                      ? L('发跳转链接立即去确认', 'Send Jump Link')
                      : L('复制标题去原生会话确认', 'Copy Title to Open')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextReliable('/projects');
                      notify(
                        ok
                          ? L('已复制 /projects，粘贴到任意对话发送即可一键跳转原会话', 'Copied /projects — send in any chat to jump')
                          : L('复制失败', 'Copy failed')
                      );
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs border border-amber-500/40 text-amber-800 dark:text-amber-200 hover:bg-amber-500/15"
                  >
                    {L('复制 /projects', 'Copy /projects')}
                  </button>
                </div>
              </div>
            )}

            {/* Body: Messages (+ Right-hand Turn Navigator) OR Artifacts */}
            {convTab === 'artifacts' ? (
              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {openedArtifact ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setOpenedArtifact(null)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        {L('返回产物列表', 'Back to Artifacts')}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextReliable(openedArtifact.content);
                          notify(ok ? L('已复制产物全文到剪贴板', 'Copied full artifact to clipboard') : L('复制失败', 'Copy failed'));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/5"
                        style={{ borderColor: 'var(--ag-border)' }}
                      >
                        <Copy className="w-3 h-3" />
                        {L('复制全文', 'Copy All')}
                      </button>
                    </div>
                    <div className="font-mono text-xs font-semibold">{openedArtifact.name}</div>
                    <div
                      className="p-4 rounded-xl border"
                      style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                    >
                      <MarkdownWithCopy content={openedArtifact.content} onCopy={copyTextReliable} onOpenLink={handleMarkdownLinkClick} lang={lang} />
                    </div>
                  </div>
                ) : previewArtifacts.length === 0 ? (
                  <div
                    className="py-14 rounded-2xl border border-dashed text-center space-y-2"
                    style={{ borderColor: 'var(--ag-border-strong)', color: 'var(--ag-text-muted)' }}
                  >
                    <FileText className="w-7 h-7 mx-auto opacity-30" />
                    <div className="ag-ui-text">{L('该会话暂无独立生成的产物文档（Artifacts）', 'No artifacts generated in this conversation')}</div>
                  </div>
                ) : (
                  previewArtifacts.map((art) => (
                    <button
                      key={art.name}
                      type="button"
                      disabled={loadingArtifact}
                      onClick={() => openArtifactFile(selectedConv.id, art.name)}
                      className="w-full p-3.5 rounded-xl border text-left hover:border-blue-500/45 transition flex items-center justify-between gap-3"
                      style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium ag-ui-text truncate">{art.name}</div>
                          <div className="ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                            {formatBytes(art.size)} · {relTime(art.updatedAt)}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs text-blue-600 dark:text-blue-400 shrink-0">{L('查看 →', 'View →')}</span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex gap-4 overflow-hidden">
                <div
                  ref={previewScrollRef}
                  onScroll={handlePreviewScroll}
                  className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden space-y-3 pr-1"
                >
                  {loadingPreview || loadedConvId !== selectedConv.id ? (
                    <div className="py-12 flex items-center justify-center gap-2 text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {L('正在加载对话预览…', 'Loading conversation…')}
                    </div>
                  ) : previewMessages.length === 0 ? (
                    <div className="p-4 rounded-xl border text-xs" style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}>
                      {selectedConv.state?.summary || L('暂无对话预览内容', 'No messages to preview')}
                    </div>
                  ) : (
                    previewMessages.map((m, idx) => (
                      <div
                        key={idx}
                        ref={(el) => {
                          msgRefs.current[idx] = el;
                        }}
                        className={`group scroll-mt-3 ${m.role === 'user' ? 'ml-8' : 'mr-1'}`}
                      >
                        <div
                          className={`p-3.5 rounded-xl border transition-all ${
                            highlightedMsgIdx === idx ? 'ring-2 ring-blue-500/70' : ''
                          }`}
                          style={{
                            background: m.role === 'user' ? 'var(--ag-bg-subtle)' : 'var(--ag-bg-surface)',
                            borderColor: 'var(--ag-border)',
                          }}
                        >
                          <div className="text-[10.5px] font-semibold mb-1.5 flex items-center justify-between" style={{ color: 'var(--ag-text-muted)' }}>
                            <span>
                              {m.role === 'user'
                                ? L('你', 'You')
                                : `Antigravity${
                                    m.toolCount
                                      ? L(` · 调用 ${m.toolCount} 次工具`, ` · ${m.toolCount} tool call${m.toolCount === 1 ? '' : 's'}`)
                                      : ''
                                  }`}
                            </span>
                            {m.timestamp && (
                              <span className="font-normal">{relTime(m.timestamp)}</span>
                            )}
                          </div>
                          {m.role === 'user' ? (
                            <div className="ag-user-bubble whitespace-pre-wrap break-words">
                              {m.content}
                            </div>
                          ) : m.content ? (
                            <MarkdownWithCopy content={m.content} onCopy={copyTextReliable} onOpenLink={handleMarkdownLinkClick} lang={lang} />
                          ) : (
                            <div className="text-xs italic" style={{ color: 'var(--ag-text-muted)' }}>
                              {L('（仅工具执行步骤）', '(Tool execution only)')}
                            </div>
                          )}
                        </div>

                        {/* Native-style bottom action bar under each message */}
                        {m.content && (
                          <div
                            className={`mt-1 px-1 flex items-center gap-1 ${
                              m.role === 'user' ? 'justify-end' : 'justify-start'
                            }`}
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            <button
                              type="button"
                              onClick={() => copyMessageContent(idx, m.content)}
                              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition"
                              title={L('复制本段对话内容', 'Copy message')}
                            >
                              {copiedMsgIdx === idx ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  <span className="text-emerald-600 dark:text-emerald-400">{L('已复制', 'Copied')}</span>
                                </>
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {canUpdateContext && (
                              <button
                                type="button"
                                onClick={() => attachMessageSnippetToChat(m)}
                                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] opacity-65 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition"
                                title={L('引用本段内容到当前对话', 'Attach message snippet to chat')}
                              >
                                <Paperclip className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}

                  {previewRunState === 'RUN_STATE_RUNNING' && !waitingForUser?.waiting && (
                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {L('Antigravity 正在生成回复，自动同步中…', 'Antigravity is generating, auto-syncing…')}
                    </div>
                  )}
                  <div ref={previewBottomRef} />
                </div>

                {/* Right-hand Conversation Turn Navigator */}
                {showTurnNav && turnNavItems.length > 0 && (
                  <nav
                    className="w-[188px] lg:w-[220px] shrink-0 flex flex-col rounded-xl border overflow-hidden"
                    style={{ background: 'var(--ag-bg-sidebar)', borderColor: 'var(--ag-border)' }}
                  >
                    <div
                      className="px-3 py-2 border-b flex items-center justify-between text-[11px] font-semibold"
                      style={{ borderColor: 'var(--ag-border)', color: 'var(--ag-text-secondary)' }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ListTree className="w-3.5 h-3.5 text-blue-500" />
                        {L('对话导航', 'Outline')} ({turnNavItems.length})
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={scrollToTopSmooth}
                          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                          title={L('回到顶部', 'Scroll to top')}
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={scrollToBottomSmooth}
                          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                          title={L('跳到最新', 'Scroll to latest')}
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                      {turnNavItems.map((item) => {
                        const isSelected = activeNavMsgIdx === item.msgIdx;
                        return (
                          <button
                            key={item.msgIdx}
                            type="button"
                            onClick={() => jumpToMessageIndex(item.msgIdx)}
                            className="w-full text-left px-2 py-1.5 rounded-lg transition flex items-start gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                            style={{
                              background: isSelected ? 'var(--ag-bg-active)' : undefined,
                              color: isSelected ? 'var(--ag-accent)' : 'var(--ag-text-primary)',
                            }}
                            title={item.label}
                          >
                            <span
                              className="shrink-0 text-[10px] font-mono px-1 py-0.2 rounded mt-0.5"
                              style={{
                                background: isSelected
                                  ? 'rgba(37, 99, 235, 0.16)'
                                  : 'var(--ag-bg-subtle)',
                                color: isSelected ? 'var(--ag-accent)' : 'var(--ag-text-muted)',
                              }}
                            >
                              #{item.turnNo}
                            </span>
                            <span className="min-w-0 flex-1 text-[11.5px] leading-snug line-clamp-2">
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </nav>
                )}
              </div>
            )}

            {/* Bottom Footer Bar */}
            <div
              className="shrink-0 rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
            >
              <div className="text-[11.5px] min-w-0 flex-1 leading-relaxed" style={{ color: 'var(--ag-text-secondary)' }}>
                {lang === 'en' ? (
                  <>
                    To <strong>continue chatting in the original session</strong>: copy the title to search in the sidebar, or send{' '}
                    <code className="font-mono font-semibold">/projects</code> in any chat for clickable links.
                  </>
                ) : (
                  <>
                    要在<strong>原会话继续追问</strong>：复制标题去左侧搜索，或在任意对话发送{' '}
                    <code className="font-mono font-semibold">/projects</code> 一键点击直达。
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyLink(selectedConv.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs border hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                  title={L(
                    '复制 conversation:// 协议链接（供对话引用或本面板搜索；原生左侧搜索框请使用右侧「复制标题」）',
                    'Copy conversation:// link (for chat refs or Project Hub search; use Copy Title for native sidebar search)'
                  )}
                >
                  {copiedId === selectedConv.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {L('复制链接', 'Copy Link')}
                </button>
                <button
                  type="button"
                  onClick={() => sendJumpPromptToChat(selectedConv)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition"
                >
                  <CornerDownRight className="w-3.5 h-3.5" />
                  {canSendMessage
                    ? L('发跳转链接到对话', 'Send Jump Link')
                    : copiedTitleId === selectedConv.id
                      ? L('已复制标题 ✓', 'Title Copied ✓')
                      : L('复制标题直达原会话', 'Copy Title to Jump')}
                </button>
              </div>
            </div>
          </div>
        ) : selection.type === 'category' && selectedCategory ? (
          <div className="max-w-3xl mx-auto space-y-5">
            <div
              className="rounded-2xl border p-5 relative overflow-hidden"
              style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
            >
              <div className="absolute inset-x-0 top-0 h-1" style={{ background: selectedCategory.color }} />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ background: selectedCategory.color }} />
                    <h1 className="text-lg font-semibold truncate">{catName(selectedCategory)}</h1>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                      style={{
                        background: hexToRgba(selectedCategory.color, 0.14),
                        color: selectedCategory.color,
                      }}
                    >
                      {selectedCategory.source === 'rule'
                        ? L('自定义关键字规则', 'Custom Keyword Rule')
                        : selectedCategory.source === 'auto_cluster'
                          ? L('自动去「续」聚合', 'Auto Base-Title Cluster')
                          : selectedCategory.source === 'auto_keyword'
                            ? L('自动关键词聚类', 'Auto Keyword Cluster')
                            : selectedCategory.source === 'builtin_topic'
                              ? L('内置语义主题', 'Built-in Topic')
                              : L('其他', 'Other')}
                    </span>
                    {(() => {
                      const r = (workspace.keywordRules || []).find((x) => x.id === selectedCategory.id);
                      const autoProj = r?.autoProjectId
                        ? workspace.projects.find((p) => p.id === r.autoProjectId)
                        : null;
                      return autoProj ? (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 font-medium">
                          ⚡ {L(`自动归入项目：${autoProj.name}`, `Auto-assign: ${autoProj.name}`)}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  {selectedCategory.keywords.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                        {L('命中关键词：', 'Matched keywords:')}
                      </span>
                      {selectedCategory.keywords.map((kw) => (
                        <span
                          key={kw}
                          className="text-xs px-2 py-0.5 rounded-md border"
                          style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {selectedCategory.source === 'rule' && (
                    <button
                      type="button"
                      onClick={() => {
                        const r = (workspace.keywordRules || []).find((item) => item.id === selectedCategory.id);
                        if (r) openRuleModal(r);
                      }}
                      className="px-3 py-1.5 text-xs rounded-xl border hover:bg-black/5 dark:hover:bg-white/5"
                      style={{ borderColor: 'var(--ag-border)' }}
                    >
                      {L('编辑规则', 'Edit Rule')}
                    </button>
                  )}
                  {selectedCategory.conversationIds.length > 0 && selectedCategory.source !== 'other' && (
                    <button
                      type="button"
                      onClick={() => promoteCategoryToProject(selectedCategory)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      {L('一键转为正式项目', 'Promote to Project')}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="ag-meta-text font-semibold uppercase" style={{ color: 'var(--ag-text-muted)' }}>
                {L('分类内会话', 'Conversations')} ({selectedCategory.conversationIds.length})
              </div>
              {selectedCategory.conversationIds.map((cid) => {
                const c = convById.get(cid);
                if (!c) return null;
                const proj = c.uiProjectId
                  ? workspace.projects.find((p) => p.id === c.uiProjectId)
                  : null;
                return (
                  <div
                    key={c.id}
                    onClick={() => setSelection({ type: 'conversation', conversationId: c.id })}
                    className={`p-3.5 rounded-xl border cursor-pointer transition flex items-start justify-between gap-3 ${
                      isConvRunning(c) ? 'hover:border-emerald-500/70' : 'hover:border-blue-500/40'
                    }`}
                    style={{
                      background: 'var(--ag-bg-surface)',
                      borderColor: isConvRunning(c) ? 'rgba(16, 185, 129, 0.45)' : 'var(--ag-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium ag-ui-text truncate">{convTitle(c)}</span>
                        {isConvRunning(c) && renderRunningPill()}
                        {proj && (
                          <span
                            className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                            style={{ background: hexToRgba(proj.color, 0.14), color: proj.color }}
                          >
                            📁 {proj.name}
                          </span>
                        )}
                      </div>
                      {c.state?.summary && (
                        <p className="ag-meta-text mt-1 line-clamp-2" style={{ color: 'var(--ag-text-secondary)' }}>
                          {c.state.summary}
                        </p>
                      )}
                      <div className="mt-1.5 ag-meta-text flex items-center gap-2" style={{ color: 'var(--ag-text-muted)' }}>
                        <Clock className="w-3 h-3" />
                        {relTime(c.state?.updateTime || c.metadata?.createTime)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        copyTitle(c);
                      }}
                      className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                      title={L('复制会话标题', 'Copy conversation title')}
                    >
                      {copiedTitleId === c.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Overview */
          <div className="max-w-3xl mx-auto space-y-6">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h1 className="text-xl font-semibold">{L('项目会话工作台', 'Antigravity Project Hub')}</h1>
                <p className="ag-meta-text mt-1" style={{ color: 'var(--ag-text-muted)' }}>
                  {L(
                    '支持项目分组、标题关键字分类、跨会话全文检索、批量清理、项目备忘与产物文档预览',
                    'Organize conversations by projects & keywords, search transcripts, manage notes, and preview artifacts'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openProjectModal(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
              >
                <Plus className="w-3.5 h-3.5" />
                {L('新建项目', 'New Project')}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { label: L('项目总数', 'Projects'), value: workspace.projects.length },
                { label: L('会话总数', 'Conversations'), value: workspace.conversations.length },
                { label: L('未归类会话', 'Unassigned'), value: unassigned.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-4 rounded-xl border"
                  style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                >
                  <div className="ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                    {stat.label}
                  </div>
                  <div className="text-2xl font-semibold mt-1">{stat.value}</div>
                </div>
              ))}
            </div>

            {workspace.projects.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {workspace.projects.map((p) => {
                  const pItems = grouped[p.id] || [];
                  const pRunning = pItems.filter(isConvRunning).length;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelection({ type: 'project', projectId: p.id })}
                      className="p-4 rounded-xl border cursor-pointer hover:border-blue-500/40 transition flex items-start gap-3"
                      style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                    >
                      <ProjectIcon icon={p.icon} color={p.color} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm truncate">{p.name}</div>
                        <div className="ag-meta-text mt-0.5 line-clamp-1" style={{ color: 'var(--ag-text-muted)' }}>
                          {p.description || L('点击查看项目会话、备忘录与常用文件', 'Click to open project conversations, notes & files')}
                        </div>
                        <div className="mt-2 flex items-center gap-2 flex-wrap">
                          <span
                            className="text-[11px] px-2 py-0.5 rounded-full font-medium"
                            style={{ background: hexToRgba(p.color, 0.14), color: p.color }}
                          >
                            {L(`${pItems.length} 个会话`, `${pItems.length} chats`)}
                          </span>
                          {pRunning > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              {L(`${pRunning} 运行中`, `${pRunning} running`)}
                            </span>
                          )}
                          {(p.pinnedFiles?.length || 0) > 0 && (
                            <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                              📌 {L(`${p.pinnedFiles!.length} 个文件`, `${p.pinnedFiles!.length} files`)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className="p-8 rounded-2xl border border-dashed text-center space-y-2"
                style={{ borderColor: 'var(--ag-border-strong)' }}
              >
                <Inbox className="w-8 h-8 mx-auto opacity-30" />
                <div className="text-sm font-medium">{L('开始按项目整理你的会话', 'Start organizing your conversations')}</div>
                <p className="ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                  {L(
                    '点击右上角「新建项目」，然后把左侧的会话直接拖拽到对应项目即可完成归类。',
                    'Click "New Project" above, then drag conversations from the sidebar onto any project.'
                  )}
                </p>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Project Create/Edit Modal */}
      {projectModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setProjectModalOpen(false)}
        >
          <form
            onSubmit={saveProject}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border p-5 space-y-3.5 shadow-2xl"
            style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-sm">
                {editingProject ? L('编辑项目', 'Edit Project') : L('新建项目', 'New Project')}
              </div>
              <button type="button" onClick={() => setProjectModalOpen(false)}>
                <X className="w-4 h-4 opacity-60" />
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              value={pName}
              onChange={(e) => setPName(e.target.value)}
              placeholder={L('项目名称 *', 'Project name *')}
              className="w-full px-3 py-2 text-xs rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <input
              type="text"
              value={pDesc}
              onChange={(e) => setPDesc(e.target.value)}
              placeholder={L('项目简介（可选）', 'Description (optional)')}
              className="w-full px-3 py-2 text-xs rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <div className="flex flex-wrap gap-1.5">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setPColor(c)}
                  className={`w-5 h-5 rounded-full ${pColor === c ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="grid grid-cols-6 gap-1">
              {PROJECT_ICONS.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setPIcon(it.id)}
                  className={`p-1.5 rounded-lg flex justify-center border ${
                    pIcon === it.id ? 'border-blue-500 bg-blue-500/10' : 'border-transparent'
                  }`}
                >
                  <ProjectIcon icon={it.id} color={pIcon === it.id ? pColor : '#64748b'} size="xs" withBadge={false} />
                </button>
              ))}
            </div>
            <input
              type="text"
              value={pPath}
              onChange={(e) => setPPath(e.target.value)}
              placeholder={L('绑定本地目录（可选）', 'Local workspace path (optional)')}
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <textarea
              rows={2}
              value={pHint}
              onChange={(e) => setPHint(e.target.value)}
              placeholder={L('项目默认上下文提示（可选）', 'Default project context prompt (optional)')}
              className="w-full px-3 py-2 text-xs rounded-xl border outline-none resize-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setProjectModalOpen(false)}
                className="px-3.5 py-1.5 text-xs rounded-xl border"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                {L('取消', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
              >
                {L('保存', 'Save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Smart Grouping Modal */}
      {smartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setSmartOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border p-5 space-y-3 shadow-2xl max-h-[80vh] overflow-y-auto"
            style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-sm flex items-center gap-1.5">
                <Wand2 className="w-4 h-4 text-indigo-500" />
                {L('智能归类建议', 'Smart Grouping Suggestions')}
              </div>
              <button type="button" onClick={() => setSmartOpen(false)}>
                <X className="w-4 h-4 opacity-60" />
              </button>
            </div>
            {workspace.suggestions.length === 0 ? (
              <div className="py-6 text-center text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                {L('暂无新的归类建议', 'No new grouping suggestions')}
              </div>
            ) : (
              workspace.suggestions.map((s) => (
                <div
                  key={s.key}
                  className="p-3 rounded-xl border flex items-center justify-between gap-2"
                  style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
                >
                  <div className="min-w-0">
                    <div className="font-medium text-xs truncate">{s.suggestedName}</div>
                    <div className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                      {s.reason} · {L(`${s.conversations.length} 个会话`, `${s.conversations.length} chats`)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => applySuggestion(s)}
                    className="shrink-0 px-2.5 py-1 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
                  >
                    {L('一键归类', 'Apply')}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Custom Keyword Rule Modal (with Feature 4 Auto-Assign to Project) */}
      {ruleModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setRuleModalOpen(false)}
        >
          <form
            onSubmit={saveKeywordRule}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border p-5 space-y-3.5 shadow-2xl"
            style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-sm flex items-center gap-1.5">
                <Tags className="w-4 h-4 text-indigo-500" />
                {editingRule
                  ? L('编辑标题关键字规则', 'Edit Keyword Rule')
                  : L('新建标题关键字分类', 'New Keyword Rule')}
              </div>
              <button type="button" onClick={() => setRuleModalOpen(false)}>
                <X className="w-4 h-4 opacity-60" />
              </button>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--ag-text-muted)' }}>
              {L(
                '标题包含下方任一关键字（不区分大小写）的会话会自动命中此规则；如绑定正式项目，新会话还将自动归入该项目。',
                'Conversations whose title matches any keyword (case-insensitive) group under this rule; optionally auto-assign to a project.'
              )}
            </p>
            <input
              type="text"
              required
              autoFocus
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder={L('分类名称，例如：推理优化、浏览器调研', 'Category name, e.g. Inference, Research')}
              className="w-full px-3 py-2 text-xs rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <textarea
              rows={2}
              required
              value={ruleKeywordsText}
              onChange={(e) => setRuleKeywordsText(e.target.value)}
              placeholder={L('关键字列表（逗号分隔），例如：Kubernetes, Docker, React, LLM', 'Comma-separated keywords, e.g. Kubernetes, Docker, CI/CD')}
              className="w-full px-3 py-2 text-xs rounded-xl border outline-none resize-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <div>
              <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ag-text-secondary)' }}>
                {L('命中后自动归入正式项目（可选）', 'Auto-assign matching conversations to project (optional)')}
              </label>
              <select
                value={ruleAutoProjectId}
                onChange={(e) => setRuleAutoProjectId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border outline-none cursor-pointer"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              >
                <option value="">{L('不自动归入（仅用于「标题分类」视图）', 'Do not auto-assign ("By Title" view only)')}</option>
                {workspace.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    ⚡ {L(`自动归入项目：${p.name}`, `Auto-assign to: ${p.name}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setRuleColor(c)}
                  className={`w-5 h-5 rounded-full ${ruleColor === c ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                className="px-3.5 py-1.5 text-xs rounded-xl border"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                {L('取消', 'Cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
              >
                {L('保存规则', 'Save Rule')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Connection Config Modal (with Feature 5 auto-sync hint) */}
      {connModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => setConnModalOpen(false)}
        >
          <form
            onSubmit={saveConnection}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border p-5 space-y-3 shadow-2xl"
            style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-sm">{L('Antigravity 实时连接配置', 'Antigravity Live Connection')}</div>
              <button type="button" onClick={() => setConnModalOpen(false)}>
                <X className="w-4 h-4 opacity-60" />
              </button>
            </div>
            <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--ag-text-muted)' }}>
              {workspace.connected
                ? L(`当前已实时连接 (${workspace.lsAddress})。`, `Connected live (${workspace.lsAddress}). `)
                : L('当前为只读缓存模式。', 'Currently in read-only local cache mode. ')}
              {lang === 'en' ? (
                <>
                  After restarting Antigravity, send <code className="font-mono font-semibold">/projects sync</code> in any chat to auto-update credentials, or enter them manually below.
                </>
              ) : (
                <>
                  重启 Antigravity 后，在任意对话输入 <code className="font-mono font-semibold">/projects 同步连接</code> 即可自动更新端口与 Token，也支持在此手动填写。
                </>
              )}
            </p>
            <input
              type="text"
              required
              value={connAddr}
              onChange={(e) => setConnAddr(e.target.value)}
              placeholder={L('ANTIGRAVITY_LS_ADDRESS (例如 localhost:xxxxx)', 'ANTIGRAVITY_LS_ADDRESS (e.g. localhost:xxxxx)')}
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <input
              type="password"
              required
              value={connToken}
              onChange={(e) => setConnToken(e.target.value)}
              placeholder="ANTIGRAVITY_CSRF_TOKEN"
              className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConnModalOpen(false)}
                className="px-3 py-1.5 text-xs rounded-xl border"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                {L('取消', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={savingConn}
                className="px-4 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-50"
              >
                {savingConn ? L('连接中…', 'Connecting…') : L('保存并连接', 'Save & Connect')}
              </button>
            </div>
          </form>
        </div>
      )}

      <FileViewerModal
        open={fileViewerOpen}
        loading={fileViewerLoading}
        fileData={fileViewerData}
        error={fileViewerError}
        lineRange={fileViewerLineRange}
        fontSize={fontSize}
        lang={lang}
        onClose={() => setFileViewerOpen(false)}
        onNavigatePath={(p, range) => void openLocalFileViewer(p, range ?? null)}
        onCopy={copyTextReliable}
        onOpenInSystem={openFileInSystem}
        onOpenLink={handleMarkdownLinkClick}
      />

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-xl text-xs font-medium text-white bg-slate-900/90 dark:bg-slate-100 dark:text-slate-900 shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
