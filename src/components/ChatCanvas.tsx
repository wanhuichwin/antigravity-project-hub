import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  Send,
  ChevronDown,
  ChevronRight,
  Brain,
  Wrench,
  Pin,
  Star,
  RefreshCw,
  PanelRight,
  Copy,
  Check,
  Pencil,
  GitBranch,
  Terminal,
  Loader2,
  FolderPlus,
  Zap,
  Monitor,
  Square,
  ShieldCheck,
  KeyRound,
} from 'lucide-react';
import type {
  ApprovalPolicyMode,
  Conversation,
  PendingApprovalRequest,
  PendingQuestionRequest,
  Project,
  SdkStatus,
  TranscriptData,
  TranscriptMessage,
} from '../types';
import {
  formatRelativeTime,
  getConversationTitle,
  getSavedModelId,
  hexToRgba,
  saveModelId,
} from '../utils';
import { ModelPicker } from './ModelPicker';
import { ApprovalCard, QuestionCard } from './ApprovalCard';

interface ChatCanvasProps {
  mode: 'new' | 'conversation';
  projects: Project[];
  defaultProjectId: string | null;
  conversation: Conversation | null;
  transcript: TranscriptData | null;
  sdkStatus: SdkStatus | null;
  streamingMessage: TranscriptMessage | null;
  isStreaming: boolean;
  pendingApprovals: PendingApprovalRequest[];
  pendingQuestions: PendingQuestionRequest[];
  loadingDetail: boolean;
  auxOpen: boolean;
  onToggleAux: () => void;
  onRefreshDetail: () => void;
  onStartConversation: (payload: {
    prompt: string;
    model: string;
    uiProjectId: string | null;
    title?: string;
    engine?: 'sdk' | 'app';
    approvalPolicy?: ApprovalPolicyMode;
  }) => Promise<void>;
  onSendSdkMessage: (
    conversationId: string,
    payload: {
      prompt: string;
      model: string;
      approvalPolicy?: ApprovalPolicyMode;
    }
  ) => Promise<void>;
  onCancelSdkTurn: (conversationId: string) => Promise<void>;
  onDecideApproval: (requestId: string, allow: boolean) => Promise<void>;
  onAnswerQuestion: (
    requestId: string,
    responses: { selectedOptionIds?: string[]; freeformResponse?: string; skipped?: boolean }[],
    cancelled?: boolean
  ) => Promise<void>;
  onMoveConversation: (conversationId: string, projectId: string | null) => Promise<void>;
  onUpdateConversation: (
    conversationId: string,
    patch: { title?: string; pinned?: boolean; starred?: boolean }
  ) => Promise<void>;
  onCreateProject: () => void;
  onOpenSdkSettings: () => void;
}

const STARTER_PROMPTS = [
  {
    title: '架构梳理与代码审查',
    prompt: '帮我梳理当前项目的核心模块结构，并指出潜在的性能瓶颈和重构建议。',
  },
  {
    title: '测试浏览器审批流',
    prompt: '请帮我列出当前工作目录下的文件，然后运行一条 ls -la 命令查看详细信息。',
  },
  {
    title: '撰写技术设计文档',
    prompt: '请帮我起草一份清晰的系统详细设计文档，包含架构图、接口定义与风险评估。',
  },
];

const APPROVAL_OPTIONS: { id: ApprovalPolicyMode; label: string }[] = [
  { id: 'safe_defaults', label: '安全确认' },
  { id: 'confirm_run_command', label: '仅确认命令' },
  { id: 'allow_all', label: '全自动' },
];

const ThinkingBlock: React.FC<{
  thinking: string;
  defaultExpanded?: boolean;
  isLive?: boolean;
}> = ({ thinking, defaultExpanded = false, isLive = false }) => {
  const [open, setOpen] = useState(defaultExpanded);

  useEffect(() => {
    if (defaultExpanded) setOpen(true);
  }, [defaultExpanded]);

  const previewLine = thinking.replace(/\s+/g, ' ').trim();

  return (
    <div
      className="rounded-xl border overflow-hidden mb-3"
      style={{
        background: 'var(--ag-bg-subtle)',
        borderColor: 'var(--ag-border)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 transition text-left"
        style={{ color: 'var(--ag-text-secondary)' }}
      >
        <span className="flex items-center gap-2 min-w-0">
          {isLive ? (
            <Loader2 className="w-3.5 h-3.5 text-indigo-500 animate-spin shrink-0" />
          ) : (
            <Brain className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          )}
          <span className="shrink-0">{isLive ? '正在思考…' : '思考过程'}</span>
          <span className="text-[11px] font-normal shrink-0" style={{ color: 'var(--ag-text-muted)' }}>
            ({thinking.length} 字符)
          </span>
        </span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
      </button>
      {!open && previewLine && (
        <div
          onClick={() => setOpen(true)}
          className="px-3.5 pb-2.5 text-[11.5px] leading-relaxed line-clamp-2 cursor-pointer"
          style={{ color: 'var(--ag-text-muted)' }}
          title="点击展开完整思考过程"
        >
          {previewLine}
        </div>
      )}
      {open && (
        <div
          className="px-3.5 pb-3 pt-2 text-xs leading-relaxed whitespace-pre-wrap border-t max-h-80 overflow-y-auto"
          style={{
            borderColor: 'var(--ag-border)',
            color: 'var(--ag-text-secondary)',
          }}
        >
          {thinking}
        </div>
      )}
    </div>
  );
};

const ToolCallsBlock: React.FC<{
  toolCalls: NonNullable<TranscriptMessage['toolCalls']>;
  defaultExpanded?: boolean;
}> = ({ toolCalls, defaultExpanded = false }) => {
  const [open, setOpen] = useState(defaultExpanded);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (defaultExpanded) setOpen(true);
  }, [defaultExpanded]);

  const hasRunning = toolCalls.some((t) => t.status === 'running');

  return (
    <div
      className="rounded-xl border overflow-hidden mb-3"
      style={{
        background: 'var(--ag-bg-subtle)',
        borderColor: 'var(--ag-border)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 transition"
        style={{ color: 'var(--ag-text-secondary)' }}
      >
        <span className="flex items-center gap-2">
          {hasRunning ? (
            <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />
          ) : (
            <Wrench className="w-3.5 h-3.5 text-blue-500" />
          )}
          工具调用
          <span className="px-1.5 py-0.2 rounded-md text-[10.5px] bg-blue-500/12 text-blue-600 dark:text-blue-400">
            {toolCalls.length} 次
          </span>
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="divide-y border-t" style={{ borderColor: 'var(--ag-border)' }}>
          {toolCalls.map((tc, idx) => {
            const isExpanded = expandedIdx === idx;
            const running = tc.status === 'running';
            return (
              <div key={tc.id} className="text-xs">
                <button
                  type="button"
                  onClick={() => setExpandedIdx(isExpanded ? null : idx)}
                  className="w-full px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-black/5 dark:hover:bg-white/5 text-left"
                >
                  <span className="flex items-center gap-2 min-w-0 font-mono text-[11.5px]">
                    {running ? (
                      <Loader2 className="w-3 h-3 text-blue-500 animate-spin shrink-0" />
                    ) : (
                      <Terminal
                        className={`w-3 h-3 shrink-0 ${
                          tc.status === 'error' ? 'text-red-500' : 'text-emerald-500'
                        }`}
                      />
                    )}
                    <span className="font-semibold truncate">{tc.name}</span>
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
                  ) : (
                    <ChevronRight className="w-3 h-3 shrink-0 opacity-60" />
                  )}
                </button>
                {isExpanded && (
                  <div className="px-3.5 pb-3 space-y-2">
                    <div>
                      <div className="text-[10.5px] uppercase mb-1" style={{ color: 'var(--ag-text-muted)' }}>
                        参数
                      </div>
                      <pre
                        className="p-2.5 rounded-lg text-[11px] font-mono overflow-x-auto max-h-40"
                        style={{ background: 'var(--ag-bg-canvas)' }}
                      >
                        {JSON.stringify(tc.args, null, 2)}
                      </pre>
                    </div>
                    {tc.output && (
                      <div>
                        <div className="text-[10.5px] uppercase mb-1" style={{ color: 'var(--ag-text-muted)' }}>
                          输出
                        </div>
                        <pre
                          className="p-2.5 rounded-lg text-[11px] font-mono overflow-x-auto max-h-48 whitespace-pre-wrap"
                          style={{ background: 'var(--ag-bg-canvas)' }}
                        >
                          {tc.output.slice(0, 2400)}
                          {tc.output.length > 2400 ? '\n…（已截断）' : ''}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

const SAFE_WEB_PROTOCOLS = /^(https?|mailto|file|conversation):/i;

function webUrlTransform(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (SAFE_WEB_PROTOCOLS.test(trimmed) || trimmed.startsWith('#') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return '';
  return trimmed;
}

const webMarkdownComponents = {
  a: ({ href, children, title }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const rawHref = (href || '').trim();
    if (/^https?:|^mailto:/i.test(rawHref)) {
      return (
        <a href={rawHref} target="_blank" rel="noopener noreferrer" title={title || rawHref}>
          {children}
        </a>
      );
    }
    return (
      <a
        role="link"
        tabIndex={0}
        data-href={rawHref}
        title={title || rawHref}
        className="cursor-pointer"
        onClick={(e) => {
          e.preventDefault();
          if (!rawHref) return;
          let copyVal = rawHref;
          if (/^file:\/\//i.test(rawHref)) {
            copyVal = rawHref.split('#')[0].split('?')[0].replace(/^file:\/\//i, '');
            try {
              copyVal = decodeURIComponent(copyVal);
            } catch {
              // ignore
            }
          }
          navigator.clipboard?.writeText(copyVal).catch(() => {});
        }}
      >
        {children}
      </a>
    );
  },
};

export const ChatCanvas: React.FC<ChatCanvasProps> = ({
  mode,
  projects,
  defaultProjectId,
  conversation,
  transcript,
  sdkStatus,
  streamingMessage,
  isStreaming,
  pendingApprovals,
  pendingQuestions,
  loadingDetail,
  auxOpen,
  onToggleAux,
  onRefreshDetail,
  onStartConversation,
  onSendSdkMessage,
  onCancelSdkTurn,
  onDecideApproval,
  onAnswerQuestion,
  onMoveConversation,
  onUpdateConversation,
  onCreateProject,
  onOpenSdkSettings,
}) => {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(() => getSavedModelId());
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(defaultProjectId);
  const [engineChoice, setEngineChoice] = useState<'sdk' | 'app'>('sdk');
  const [approvalPolicy, setApprovalPolicy] = useState<ApprovalPolicyMode>(
    sdkStatus?.approvalPolicy || 'safe_defaults'
  );
  const [sending, setSending] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [expandThinking, setExpandThinking] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ag-ui-expand-thinking') === 'true';
    } catch {
      return false;
    }
  });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);
  const lastCompositionEndRef = useRef(0);

  function isImeEnter(e: React.KeyboardEvent): boolean {
    return (
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      isComposingRef.current ||
      Date.now() - lastCompositionEndRef.current < 80
    );
  }

  function handleModelChange(nextModel: string) {
    setModel(nextModel);
    saveModelId(nextModel);
  }

  function toggleExpandThinking() {
    setExpandThinking((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ag-ui-expand-thinking', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  useEffect(() => {
    setSelectedProjectId(defaultProjectId);
  }, [defaultProjectId]);

  useEffect(() => {
    if (sdkStatus?.approvalPolicy && !conversation) {
      setApprovalPolicy(sdkStatus.approvalPolicy);
    }
  }, [sdkStatus?.approvalPolicy, conversation]);

  useEffect(() => {
    if (conversation) {
      setTitleDraft(getConversationTitle(conversation));
      setEditingTitle(false);
      if (conversation.model) {
        setModel(conversation.model);
      }
      if (
        conversation.approvalPolicy === 'safe_defaults' ||
        conversation.approvalPolicy === 'confirm_run_command' ||
        conversation.approvalPolicy === 'allow_all'
      ) {
        setApprovalPolicy(conversation.approvalPolicy);
      }
    }
  }, [conversation?.id]);

  // Smoothly pin to bottom when new messages, streaming tokens, or approval cards appear
  useEffect(() => {
    if (mode === 'conversation' && scrollContainerRef.current) {
      requestAnimationFrame(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
        }
      });
    }
  }, [
    mode,
    conversation?.id,
    transcript?.messages?.length,
    streamingMessage?.content?.length,
    streamingMessage?.thinking?.length,
    streamingMessage?.toolCalls?.length,
    pendingApprovals.length,
    pendingQuestions.length,
  ]);

  const activeProject =
    mode === 'conversation'
      ? projects.find((p) => p.id === conversation?.uiProjectId) || null
      : projects.find((p) => p.id === selectedProjectId) || null;

  async function handleSendNew(e?: React.FormEvent) {
    e?.preventDefault();
    if (!prompt.trim() || sending) return;
    if (engineChoice === 'sdk' && !sdkStatus?.ready) {
      onOpenSdkSettings();
      return;
    }
    setSending(true);
    try {
      await onStartConversation({
        prompt: prompt.trim(),
        model,
        uiProjectId: selectedProjectId,
        engine: engineChoice,
        approvalPolicy,
      });
      setPrompt('');
    } finally {
      setSending(false);
    }
  }

  async function handleSendInConversation(e?: React.FormEvent) {
    e?.preventDefault();
    if (!prompt.trim() || sending || isStreaming || !conversation) return;

    const isSdkSession = conversation.engine === 'sdk' || conversation.id.startsWith('sdk_');

    if (isSdkSession) {
      if (!sdkStatus?.ready) {
        onOpenSdkSettings();
        return;
      }
      const text = prompt.trim();
      setPrompt('');
      await onSendSdkMessage(conversation.id, {
        prompt: text,
        model,
        approvalPolicy,
      });
      return;
    }

    // Desktop App session: linked continuation branch
    setSending(true);
    try {
      const parentTitle = getConversationTitle(conversation);
      const contextualPrompt = `基于历史会话「${parentTitle}」(ID: ${conversation.id}) 继续推进：\n\n${prompt.trim()}`;
      await onStartConversation({
        title: `${parentTitle} · 续`,
        prompt: contextualPrompt,
        model,
        uiProjectId: conversation.uiProjectId,
        engine: sdkStatus?.ready ? 'sdk' : 'app',
        approvalPolicy,
      });
      setPrompt('');
    } finally {
      setSending(false);
    }
  }

  async function commitTitleRename() {
    setEditingTitle(false);
    if (!conversation) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === getConversationTitle(conversation)) return;
    await onUpdateConversation(conversation.id, { title: trimmed });
  }

  function copyConversationUri() {
    if (!conversation) return;
    navigator.clipboard?.writeText(`conversation://${conversation.id}`).then(() => {
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    });
  }

  // NEW CONVERSATION VIEW
  if (mode === 'new') {
    const sdkNeedsKey = engineChoice === 'sdk' && !sdkStatus?.ready;

    return (
      <div className="flex-1 h-full flex flex-col items-center justify-center px-6 py-10 overflow-y-auto">
        <div className="w-full max-w-2xl space-y-6">
          {/* Hero */}
          <div className="text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center mx-auto shadow-lg shadow-blue-600/20">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {activeProject ? `在「${activeProject.name}」中开始新会话` : '有什么我可以帮你的？'}
            </h1>
            <p className="text-sm" style={{ color: 'var(--ag-text-muted)' }}>
              {engineChoice === 'sdk'
                ? '独立 SDK 引擎：完全脱离桌面 App · 同会话无限多轮续聊 · 浏览器内直接审批确认'
                : '桌面 App 引擎：直接写入本机 Antigravity 桌面客户端会话列表'}
            </p>
          </div>

          {/* Engine Mode Switcher */}
          <div className="flex items-center justify-center">
            <div
              className="inline-flex p-1 rounded-2xl border text-xs"
              style={{
                background: 'var(--ag-bg-subtle)',
                borderColor: 'var(--ag-border)',
              }}
            >
              <button
                type="button"
                onClick={() => setEngineChoice('sdk')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-medium transition ${
                  engineChoice === 'sdk'
                    ? 'bg-white dark:bg-[#232734] text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                独立多轮引擎 (SDK)
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    sdkStatus?.ready ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => setEngineChoice('app')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-medium transition ${
                  engineChoice === 'app'
                    ? 'bg-white dark:bg-[#232734] text-blue-600 dark:text-blue-400 shadow-sm'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                桌面 App 会话
              </button>
            </div>
          </div>

          {/* SDK Auth Prompt Banner if not yet configured */}
          {sdkNeedsKey && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/8 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs min-w-0">
                <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-amber-800 dark:text-amber-200">
                  独立 SDK 引擎只需配置一次 Gemini API Key（或 Vertex AI / 兼容接口），即可彻底脱离桌面 App 多轮续聊与浏览器内审批。
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenSdkSettings}
                className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 transition"
              >
                立即配置
              </button>
            </div>
          )}

          {/* Signature Antigravity Floating Composer */}
          <form
            onSubmit={handleSendNew}
            className="rounded-2xl border p-4 transition-shadow focus-within:ring-2 focus-within:ring-blue-500/25"
            style={{
              background: 'var(--ag-bg-surface)',
              borderColor: 'var(--ag-border-strong)',
              boxShadow: 'var(--ag-shadow-composer)',
            }}
          >
            <textarea
              rows={3}
              autoFocus
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
                lastCompositionEndRef.current = Date.now();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  if (isImeEnter(e)) return;
                  e.preventDefault();
                  handleSendNew();
                }
              }}
              placeholder="输入任务、问题或指令...（Enter 发送，Shift + Enter 换行）"
              className="w-full bg-transparent text-[15px] leading-relaxed outline-none resize-none placeholder:text-slate-400"
            />

            <div
              className="mt-3 pt-3 border-t flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: 'var(--ag-border)' }}
            >
              <div className="flex flex-wrap items-center gap-2">
                {/* Project picker pill */}
                <div className="relative flex items-center">
                  <select
                    value={selectedProjectId || ''}
                    onChange={(e) => setSelectedProjectId(e.target.value || null)}
                    className="text-xs font-medium px-3 py-1.5 rounded-xl border outline-none cursor-pointer"
                    style={{
                      background: activeProject
                        ? hexToRgba(activeProject.color, 0.12)
                        : 'var(--ag-bg-subtle)',
                      borderColor: activeProject
                        ? hexToRgba(activeProject.color, 0.3)
                        : 'var(--ag-border)',
                      color: activeProject ? activeProject.color : 'var(--ag-text-secondary)',
                    }}
                  >
                    <option value="">归属项目：未归类</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        项目：{p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {projects.length === 0 && (
                  <button
                    type="button"
                    onClick={onCreateProject}
                    className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-xl border hover:bg-black/5 dark:hover:bg-white/5 transition"
                    style={{ borderColor: 'var(--ag-border)', color: 'var(--ag-text-secondary)' }}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    新建项目
                  </button>
                )}

                {/* Model & Depth picker pill */}
                <ModelPicker value={model} onChange={handleModelChange} align="down" />

                {/* Approval Policy Selector for SDK */}
                {engineChoice === 'sdk' && (
                  <div className="inline-flex items-center gap-1 text-xs">
                    <select
                      value={approvalPolicy}
                      onChange={(e) => setApprovalPolicy(e.target.value as ApprovalPolicyMode)}
                      className="text-xs font-medium px-2.5 py-1.5 rounded-xl border outline-none cursor-pointer"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        borderColor: 'var(--ag-border)',
                        color: 'var(--ag-text-secondary)',
                      }}
                      title="浏览器审批策略"
                    >
                      {APPROVAL_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          审批：{opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={!prompt.trim() || sending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 transition shadow-sm"
              >
                {sending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {sending ? '启动中...' : '发送'}
              </button>
            </div>
          </form>

          {/* Starter Prompt Chips */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {STARTER_PROMPTS.map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => setPrompt(item.prompt)}
                className="text-left p-3.5 rounded-xl border hover:border-blue-500/40 transition-all group"
                style={{
                  background: 'var(--ag-bg-surface)',
                  borderColor: 'var(--ag-border)',
                }}
              >
                <div className="text-xs font-semibold group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {item.title}
                </div>
                <div
                  className="text-[11.5px] mt-1 line-clamp-2 leading-relaxed"
                  style={{ color: 'var(--ag-text-muted)' }}
                >
                  {item.prompt}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ACTIVE CONVERSATION VIEW
  if (!conversation) {
    return (
      <div className="flex-1 h-full flex items-center justify-center" style={{ color: 'var(--ag-text-muted)' }}>
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        正在加载会话...
      </div>
    );
  }

  const isSdkSession = conversation.engine === 'sdk' || conversation.id.startsWith('sdk_');
  const isRunning = isStreaming || conversation.state?.runState === 'RUN_STATE_RUNNING';
  const messages = transcript?.messages || [];

  return (
    <div className="flex-1 h-full flex flex-col min-w-0">
      {/* Top Conversation Header Bar */}
      <header
        className="h-13 shrink-0 px-5 py-2.5 border-b flex items-center justify-between gap-3"
        style={{
          background: 'var(--ag-bg-canvas)',
          borderColor: 'var(--ag-border)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {/* Inline Project Selector Pill */}
          <div className="relative shrink-0">
            <select
              value={conversation.uiProjectId || ''}
              onChange={(e) => onMoveConversation(conversation.id, e.target.value || null)}
              className="text-xs font-medium px-2.5 py-1 rounded-lg border outline-none cursor-pointer transition"
              style={{
                background: activeProject
                  ? hexToRgba(activeProject.color, 0.13)
                  : 'var(--ag-bg-subtle)',
                borderColor: activeProject
                  ? hexToRgba(activeProject.color, 0.28)
                  : 'var(--ag-border)',
                color: activeProject ? activeProject.color : 'var(--ag-text-secondary)',
              }}
              title="切换此会话所属项目"
            >
              <option value="">未归类</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <span style={{ color: 'var(--ag-text-muted)' }}>/</span>

          {/* Inline Editable Title */}
          {editingTitle ? (
            <input
              type="text"
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitleRename}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
                lastCompositionEndRef.current = Date.now();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (isImeEnter(e)) return;
                  commitTitleRename();
                }
                if (e.key === 'Escape') {
                  setEditingTitle(false);
                  setTitleDraft(getConversationTitle(conversation));
                }
              }}
              className="flex-1 min-w-0 px-2 py-0.5 text-sm font-semibold rounded-md border outline-none focus:ring-2 focus:ring-blue-500/30"
              style={{
                background: 'var(--ag-bg-surface)',
                borderColor: 'var(--ag-accent)',
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="group flex items-center gap-1.5 min-w-0 text-left"
              title="点击重命名会话"
            >
              <h2 className="text-sm font-semibold truncate">{getConversationTitle(conversation)}</h2>
              <Pencil className="w-3 h-3 opacity-0 group-hover:opacity-50 shrink-0 transition" />
            </button>
          )}

          {/* Engine Badge */}
          <span
            className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
              isSdkSession
                ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400'
                : 'bg-slate-500/12 text-slate-600 dark:text-slate-400'
            }`}
            title={
              isSdkSession
                ? '独立 SDK 多轮会话：支持同会话续聊与浏览器内直接审批'
                : '同步自桌面端 Antigravity App 的历史会话'
            }
          >
            {isSdkSession ? <Zap className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
            {isSdkSession ? 'SDK 多轮' : '桌面 App'}
          </span>

          {isRunning && (
            <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              运行中
            </span>
          )}
        </div>

        {/* Right Header Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={toggleExpandThinking}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition ${
              expandThinking
                ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400'
                : 'hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            style={{ color: expandThinking ? undefined : 'var(--ag-text-secondary)' }}
            title={expandThinking ? '思考过程已设为默认展开' : '点击默认展开所有思考过程'}
          >
            <Brain className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={copyConversationUri}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title="复制 conversation:// 链接"
          >
            {copiedId ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConversation(conversation.id, {
                pinned: !conversation.annotations?.pinned,
              })
            }
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{
              color: conversation.annotations?.pinned
                ? 'var(--ag-accent)'
                : 'var(--ag-text-secondary)',
            }}
            title={conversation.annotations?.pinned ? '取消置顶' : '置顶会话'}
          >
            <Pin className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateConversation(conversation.id, {
                starred: !conversation.annotations?.starred,
              })
            }
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title={conversation.annotations?.starred ? '取消星标' : '加星标'}
          >
            <Star
              className={`w-4 h-4 ${
                conversation.annotations?.starred ? 'text-amber-400 fill-amber-400' : ''
              }`}
            />
          </button>

          <button
            type="button"
            onClick={onRefreshDetail}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title="刷新对话记录"
          >
            <RefreshCw className={`w-4 h-4 ${loadingDetail ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleAux}
            className={`p-1.5 rounded-lg transition ${
              auxOpen
                ? 'bg-blue-500/12 text-blue-600 dark:text-blue-400'
                : 'hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            style={{ color: auxOpen ? undefined : 'var(--ag-text-secondary)' }}
            title="切换右侧辅助面板"
          >
            <PanelRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Message Stream */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto overflow-x-hidden px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-6 min-w-0">
          {loadingDetail && messages.length === 0 && !streamingMessage ? (
            <div className="py-16 flex items-center justify-center text-sm" style={{ color: 'var(--ag-text-muted)' }}>
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              正在加载会话记录...
            </div>
          ) : messages.length === 0 && !streamingMessage ? (
            <div
              className="rounded-2xl border p-6 space-y-2"
              style={{
                background: 'var(--ag-bg-subtle)',
                borderColor: 'var(--ag-border)',
              }}
            >
              <div className="text-sm font-medium">
                {isSdkSession ? '独立多轮会话已就绪' : '会话摘要'}
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--ag-text-secondary)' }}>
                {isSdkSession
                  ? '请在下方输入消息开始第一轮对话，后续所有追问都将保留在同一会话上下文中，并在浏览器内直接完成工具审批与确认。'
                  : conversation.state?.summary || '该会话暂无本地 transcript.jsonl 记录或尚未产生输出。'}
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div
                      className="max-w-[85%] rounded-2xl rounded-tr-md px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] border"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        borderColor: 'var(--ag-border)',
                      }}
                    >
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex items-start gap-3.5">
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                    <Sparkles className="w-3.5 h-3.5 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="text-xs font-semibold">Antigravity</span>
                      {msg.model && (
                        <span
                          className="text-[10.5px] px-1.5 py-0.5 rounded-md"
                          style={{
                            background: 'var(--ag-bg-subtle)',
                            color: 'var(--ag-text-muted)',
                          }}
                        >
                          {msg.model}
                        </span>
                      )}
                      {msg.timestamp && (
                        <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                          {formatRelativeTime(msg.timestamp)}
                        </span>
                      )}
                    </div>

                    {msg.thinking && (
                      <ThinkingBlock
                        thinking={msg.thinking}
                        defaultExpanded={expandThinking || (!isSdkSession && isRunning)}
                      />
                    )}
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <ToolCallsBlock toolCalls={msg.toolCalls} />
                    )}

                    {msg.content && (
                      <div className="ag-prose">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          urlTransform={webUrlTransform}
                          components={webMarkdownComponents}
                        >
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Live Streaming Assistant Turn (SDK Mode) */}
          {streamingMessage && (
            <div className="flex items-start gap-3.5">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-white animate-pulse" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold">Antigravity</span>
                  <span className="text-[10.5px] px-1.5 py-0.5 rounded-md bg-blue-500/12 text-blue-600 dark:text-blue-400">
                    {streamingMessage.model || model}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    实时输出中
                  </span>
                </div>

                {streamingMessage.thinking && (
                  <ThinkingBlock
                    thinking={streamingMessage.thinking}
                    defaultExpanded={true}
                    isLive={!streamingMessage.content}
                  />
                )}

                {streamingMessage.toolCalls && streamingMessage.toolCalls.length > 0 && (
                  <ToolCallsBlock toolCalls={streamingMessage.toolCalls} defaultExpanded={true} />
                )}

                {streamingMessage.content && (
                  <div className="ag-prose">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      urlTransform={webUrlTransform}
                      components={webMarkdownComponents}
                    >
                      {streamingMessage.content}
                    </ReactMarkdown>
                  </div>
                )}

                {!streamingMessage.thinking &&
                  !streamingMessage.content &&
                  (!streamingMessage.toolCalls || streamingMessage.toolCalls.length === 0) && (
                    <div className="text-xs flex items-center gap-2" style={{ color: 'var(--ag-text-muted)' }}>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                      正在连接模型并开始思考…
                    </div>
                  )}
              </div>
            </div>
          )}

          {/* Inline Browser Approval Cards */}
          {pendingApprovals.length > 0 && (
            <div className="pl-10 space-y-3">
              {pendingApprovals.map((req) => (
                <ApprovalCard key={req.requestId} request={req} onDecide={onDecideApproval} />
              ))}
            </div>
          )}

          {/* Inline Browser Interactive Question Cards */}
          {pendingQuestions.length > 0 && (
            <div className="pl-10 space-y-3">
              {pendingQuestions.map((req) => (
                <QuestionCard key={req.requestId} request={req} onAnswer={onAnswerQuestion} />
              ))}
            </div>
          )}

          {!isSdkSession && isRunning && (
            <div
              className="flex flex-wrap items-center gap-2 pl-10 text-xs"
              style={{ color: 'var(--ag-text-secondary)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin text-blue-500 shrink-0" />
              <span>桌面端 Antigravity 正在执行中，每 1.5 秒自动同步进度…</span>
              <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                （如需在浏览器内直接审批并同会话续聊，请新建「独立多轮 (SDK)」会话）
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="shrink-0 px-6 pb-5 pt-2">
        <form
          onSubmit={handleSendInConversation}
          className="max-w-3xl mx-auto rounded-2xl border p-3 transition-shadow focus-within:ring-2 focus-within:ring-blue-500/25"
          style={{
            background: 'var(--ag-bg-surface)',
            borderColor: 'var(--ag-border-strong)',
            boxShadow: 'var(--ag-shadow-composer)',
          }}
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
              lastCompositionEndRef.current = Date.now();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                if (isImeEnter(e)) return;
                e.preventDefault();
                handleSendInConversation();
              }
            }}
            placeholder={
              isSdkSession
                ? '在同一会话中继续对话…（Enter 发送，Shift + Enter 换行，工具执行将在浏览器内弹窗确认）'
                : '输入后续指令，将基于当前历史会话上下文在同项目中开启新会话…'
            }
            className="w-full bg-transparent text-sm outline-none resize-none placeholder:text-slate-400"
          />
          <div
            className="mt-2 pt-2 border-t flex items-center justify-between gap-2 min-w-0"
            style={{ borderColor: 'var(--ag-border)' }}
          >
            <div className="flex items-center gap-2 text-[11.5px] min-w-0 flex-1" style={{ color: 'var(--ag-text-muted)' }}>
              {isSdkSession ? (
                <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium shrink-0">
                  <Zap className="w-3.5 h-3.5" />
                  同会话续聊
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 truncate">
                  <GitBranch className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                  <span className="truncate">
                    延续 · 归入「{activeProject ? activeProject.name : '未归类'}」
                  </span>
                </span>
              )}

              <ModelPicker value={model} onChange={handleModelChange} align="up" compact />

              {isSdkSession && (
                <div className="inline-flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 hidden sm:block" />
                  <select
                    value={approvalPolicy}
                    onChange={(e) => setApprovalPolicy(e.target.value as ApprovalPolicyMode)}
                    className="text-[11px] px-2 py-0.5 rounded-lg border outline-none cursor-pointer"
                    style={{
                      background: 'var(--ag-bg-subtle)',
                      borderColor: 'var(--ag-border)',
                      color: 'var(--ag-text-secondary)',
                    }}
                    title="切换审批策略"
                  >
                    {APPROVAL_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {isSdkSession && isStreaming ? (
              <button
                type="button"
                onClick={() => onCancelSdkTurn(conversation.id)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-white bg-red-600 hover:bg-red-700 transition whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                停止生成
              </button>
            ) : (
              <button
                type="submit"
                disabled={!prompt.trim() || sending || isStreaming}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 transition whitespace-nowrap"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {isSdkSession ? '发送' : '发起延续会话'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
