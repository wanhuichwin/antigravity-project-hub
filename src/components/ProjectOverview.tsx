import React, { useState, useRef } from 'react';
import {
  Send,
  Pencil,
  FolderOpen,
  MessageSquare,
  Pin,
  Star,
  Clock,
  Sparkles,
  ArrowUpRight,
  ChevronDown,
  FolderMinus,
} from 'lucide-react';
import type { ApprovalPolicyMode, Conversation, Project, SdkStatus } from '../types';
import {
  formatRelativeTime,
  getConversationTitle,
  getSavedModelId,
  hexToRgba,
  saveModelId,
} from '../utils';
import { ProjectIcon } from './ProjectIcon';
import { ModelPicker } from './ModelPicker';

interface ProjectOverviewProps {
  project: Project;
  conversations: Conversation[];
  sdkStatus: SdkStatus | null;
  onEditProject: (project: Project) => void;
  onOpenConversation: (conversationId: string) => void;
  onStartConversation: (payload: {
    prompt: string;
    model: string;
    uiProjectId: string;
    engine?: 'sdk' | 'app';
    approvalPolicy?: ApprovalPolicyMode;
  }) => Promise<void>;
  onRemoveFromProject: (conversationId: string) => Promise<void>;
  onToggleFlag: (conversationId: string, patch: { pinned?: boolean; starred?: boolean }) => Promise<void>;
  onOpenSdkSettings: () => void;
}

export const ProjectOverview: React.FC<ProjectOverviewProps> = ({
  project,
  conversations,
  sdkStatus,
  onEditProject,
  onOpenConversation,
  onStartConversation,
  onRemoveFromProject,
  onToggleFlag,
  onOpenSdkSettings,
}) => {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState(() => getSavedModelId());
  const [submitting, setSubmitting] = useState(false);
  const isComposingRef = useRef(false);
  const lastCompositionEndRef = useRef(0);

  function handleModelChange(nextModel: string) {
    setModel(nextModel);
    saveModelId(nextModel);
  }

  const runningCount = conversations.filter(
    (c) => c.state?.runState === 'RUN_STATE_RUNNING'
  ).length;
  const pinnedCount = conversations.filter((c) => c.annotations?.pinned).length;

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!prompt.trim() || submitting) return;
    if (!sdkStatus?.ready && !window.confirm('独立 SDK 引擎尚未配置 API Key，点击确定前往配置；点击取消则使用桌面 App 发起。')) {
      setSubmitting(true);
      try {
        await onStartConversation({
          prompt: prompt.trim(),
          model,
          uiProjectId: project.id,
          engine: 'app',
        });
        setPrompt('');
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!sdkStatus?.ready) {
      onOpenSdkSettings();
      return;
    }
    setSubmitting(true);
    try {
      await onStartConversation({
        prompt: prompt.trim(),
        model,
        uiProjectId: project.id,
        engine: 'sdk',
        approvalPolicy: sdkStatus.approvalPolicy,
      });
      setPrompt('');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex-1 h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-7">
        {/* Project Header Card */}
        <div
          className="rounded-2xl border p-6 relative overflow-hidden"
          style={{
            background: 'var(--ag-bg-surface)',
            borderColor: 'var(--ag-border)',
          }}
        >
          <div
            className="absolute inset-x-0 top-0 h-1"
            style={{ backgroundColor: project.color }}
          />

          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <ProjectIcon icon={project.icon} color={project.color} size="lg" />
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight">{project.name}</h1>
                {project.description ? (
                  <p className="text-sm mt-1" style={{ color: 'var(--ag-text-secondary)' }}>
                    {project.description}
                  </p>
                ) : (
                  <p className="text-xs mt-1" style={{ color: 'var(--ag-text-muted)' }}>
                    点击右侧「编辑项目」可添加项目说明、工作目录路径或默认上下文提示
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg font-medium"
                    style={{
                      backgroundColor: hexToRgba(project.color, 0.12),
                      color: project.color,
                    }}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {conversations.length} 个会话
                  </span>
                  {runningCount > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      {runningCount} 运行中
                    </span>
                  )}
                  {pinnedCount > 0 && (
                    <span
                      className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        color: 'var(--ag-text-secondary)',
                      }}
                    >
                      <Pin className="w-3 h-3" />
                      {pinnedCount} 置顶
                    </span>
                  )}
                  {project.workspacePath && (
                    <span
                      className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-lg max-w-md truncate"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        color: 'var(--ag-text-secondary)',
                      }}
                      title={project.workspacePath}
                    >
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{project.workspacePath}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onEditProject(project)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border hover:bg-black/5 dark:hover:bg-white/5 transition"
              style={{ borderColor: 'var(--ag-border)' }}
            >
              <Pencil className="w-3.5 h-3.5" />
              编辑项目
            </button>
          </div>

          {project.systemHint && (
            <div
              className="mt-4 px-3.5 py-2.5 rounded-xl border text-xs flex items-start gap-2"
              style={{
                background: 'var(--ag-bg-subtle)',
                borderColor: 'var(--ag-border)',
                color: 'var(--ag-text-secondary)',
              }}
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="font-medium" style={{ color: 'var(--ag-text-primary)' }}>
                  项目默认上下文：
                </span>
                {project.systemHint}
              </div>
            </div>
          )}
        </div>

        {/* Inline Antigravity Project Composer */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border p-3.5 transition-shadow focus-within:ring-2 focus-within:ring-blue-500/25"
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
                if (
                  e.nativeEvent.isComposing ||
                  e.keyCode === 229 ||
                  isComposingRef.current ||
                  Date.now() - lastCompositionEndRef.current < 80
                ) {
                  return;
                }
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={`在「${project.name}」项目中向 Antigravity 发起新对话... (Enter 发送，Shift+Enter 换行)`}
            className="w-full bg-transparent text-sm outline-none resize-none placeholder:text-slate-400"
          />
          <div className="mt-2.5 pt-2.5 border-t flex items-center justify-between gap-2" style={{ borderColor: 'var(--ag-border)' }}>
            <div className="flex items-center gap-2">
              <ModelPicker value={model} onChange={handleModelChange} align="down" />
              <span className="text-[11.5px]" style={{ color: 'var(--ag-text-muted)' }}>
                将自动归类至「{project.name}」
              </span>
            </div>

            <button
              type="submit"
              disabled={!prompt.trim() || submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 transition"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? '创建中...' : '发送'}
            </button>
          </div>
        </form>

        {/* Project Conversations List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ag-text-muted)' }}>
              项目内会话 ({conversations.length})
            </h2>
          </div>

          {conversations.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed py-12 text-center space-y-2"
              style={{
                borderColor: 'var(--ag-border-strong)',
                color: 'var(--ag-text-muted)',
              }}
            >
              <MessageSquare className="w-8 h-8 mx-auto opacity-30" />
              <p className="text-sm font-medium" style={{ color: 'var(--ag-text-secondary)' }}>
                此项目下还没有会话
              </p>
              <p className="text-xs">
                你可以在上方输入框直接发起新对话，或从左侧边栏拖拽任意历史会话到「{project.name}」
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5">
              {conversations.map((conv) => {
                const title = getConversationTitle(conv);
                const isRunning = conv.state?.runState === 'RUN_STATE_RUNNING';
                const tags = Array.from(
                  new Set([...(conv.annotations?.tags || []), ...(conv.metadata?.tags || [])])
                );

                return (
                  <div
                    key={conv.id}
                    onClick={() => onOpenConversation(conv.id)}
                    className="group p-4 rounded-xl border cursor-pointer hover:border-blue-500/40 transition-all"
                    style={{
                      background: 'var(--ag-bg-surface)',
                      borderColor: 'var(--ag-border)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {isRunning && (
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                          )}
                          <h3 className="text-sm font-medium truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {title}
                          </h3>
                          {conv.annotations?.pinned && (
                            <Pin className="w-3 h-3 text-blue-500 shrink-0" />
                          )}
                          {conv.annotations?.starred && (
                            <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                          )}
                        </div>
                        {conv.state?.summary && (
                          <p
                            className="text-xs mt-1.5 line-clamp-2 leading-relaxed"
                            style={{ color: 'var(--ag-text-secondary)' }}
                          >
                            {conv.state.summary}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-2.5">
                          <span
                            className="inline-flex items-center gap-1 text-[11px]"
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            <Clock className="w-3 h-3" />
                            {formatRelativeTime(conv.state?.updateTime || conv.metadata?.createTime)}
                          </span>
                          {tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="text-[10.5px] px-1.5 py-0.5 rounded-md"
                              style={{
                                background: 'var(--ag-bg-subtle)',
                                color: 'var(--ag-text-secondary)',
                              }}
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onToggleFlag(conv.id, { pinned: !conv.annotations?.pinned })
                          }
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                          title={conv.annotations?.pinned ? '取消置顶' : '置顶'}
                        >
                          <Pin className={`w-3.5 h-3.5 ${conv.annotations?.pinned ? 'text-blue-500' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onToggleFlag(conv.id, { starred: !conv.annotations?.starred })
                          }
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                          title={conv.annotations?.starred ? '取消星标' : '加星标'}
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              conv.annotations?.starred ? 'text-amber-400 fill-amber-400' : ''
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveFromProject(conv.id)}
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                          title="移出此项目"
                        >
                          <FolderMinus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenConversation(conv.id)}
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-blue-600 dark:text-blue-400"
                          title="打开会话"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
