import React, { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Info,
  FileText,
  Activity,
  Tag,
  Plus,
  X,
  Archive,
  Trash2,
  FolderOpen,
  Inbox,
  Terminal,
  ArrowLeft,
} from 'lucide-react';
import type { ArtifactItem, Conversation, Project, TranscriptData } from '../types';
import { formatBytes, formatFullTime, hexToRgba } from '../utils';
import { ProjectIcon } from './ProjectIcon';
import { api } from '../api';

interface AuxPaneProps {
  conversation: Conversation;
  projects: Project[];
  transcript: TranscriptData | null;
  artifacts: ArtifactItem[];
  onMoveConversation: (conversationId: string, projectId: string | null) => Promise<void>;
  onUpdateTags: (conversationId: string, tags: string[]) => Promise<void>;
  onArchiveConversation: (conversationId: string, archived: boolean) => Promise<void>;
  onDeleteConversation: (conversation: Conversation) => void;
}

export const AuxPane: React.FC<AuxPaneProps> = ({
  conversation,
  projects,
  transcript,
  artifacts,
  onMoveConversation,
  onUpdateTags,
  onArchiveConversation,
  onDeleteConversation,
}) => {
  const [tab, setTab] = useState<'details' | 'artifacts' | 'steps'>('details');
  const [tagInput, setTagInput] = useState('');
  const [previewArtifact, setPreviewArtifact] = useState<{ name: string; content: string } | null>(
    null
  );
  const [loadingArtifact, setLoadingArtifact] = useState(false);

  useEffect(() => {
    setPreviewArtifact(null);
  }, [conversation.id]);

  const currentTags = Array.from(
    new Set([...(conversation.annotations?.tags || []), ...(conversation.metadata?.tags || [])])
  );

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = tagInput.trim();
    if (!cleaned) return;
    if (!currentTags.includes(cleaned)) {
      await onUpdateTags(conversation.id, [...currentTags, cleaned]);
    }
    setTagInput('');
  }

  async function handleRemoveTag(tag: string) {
    const next = (conversation.annotations?.tags || currentTags).filter((t) => t !== tag);
    await onUpdateTags(conversation.id, next);
  }

  async function openArtifact(item: ArtifactItem) {
    setLoadingArtifact(true);
    try {
      const data = await api.getArtifactContent(conversation.id, item.name);
      setPreviewArtifact(data);
    } finally {
      setLoadingArtifact(false);
    }
  }

  return (
    <aside
      className="w-[320px] shrink-0 h-full border-l flex flex-col"
      style={{
        background: 'var(--ag-bg-sidebar)',
        borderColor: 'var(--ag-border)',
      }}
    >
      {/* Tabs */}
      <div
        className="px-3 pt-2.5 pb-2 border-b flex items-center gap-1"
        style={{ borderColor: 'var(--ag-border)' }}
      >
        {[
          { id: 'details' as const, label: '归类与详情', icon: Info },
          { id: 'artifacts' as const, label: `产物 (${artifacts.length})`, icon: FileText },
          { id: 'steps' as const, label: `轨迹 (${transcript?.timeline?.length || 0})`, icon: Activity },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition ${
                active ? 'shadow-sm' : 'hover:bg-black/5 dark:hover:bg-white/5'
              }`}
              style={{
                background: active ? 'var(--ag-bg-surface)' : 'transparent',
                color: active ? 'var(--ag-accent)' : 'var(--ag-text-secondary)',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'details' && (
          <div className="space-y-5">
            {/* Project Assignment Grid */}
            <div className="space-y-2">
              <div
                className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5"
                style={{ color: 'var(--ag-text-muted)' }}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                所属项目
              </div>
              <div className="space-y-1">
                {projects.map((p) => {
                  const selected = conversation.uiProjectId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onMoveConversation(conversation.id, p.id)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left text-xs transition"
                      style={{
                        background: selected ? hexToRgba(p.color, 0.12) : 'var(--ag-bg-surface)',
                        borderColor: selected ? hexToRgba(p.color, 0.45) : 'var(--ag-border)',
                        color: selected ? p.color : 'var(--ag-text-primary)',
                      }}
                    >
                      <ProjectIcon icon={p.icon} color={p.color} size="xs" />
                      <span className="flex-1 truncate font-medium">{p.name}</span>
                      {selected && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/60 dark:bg-black/30">
                          当前
                        </span>
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => onMoveConversation(conversation.id, null)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl border text-left text-xs transition"
                  style={{
                    background: !conversation.uiProjectId
                      ? 'var(--ag-bg-active)'
                      : 'var(--ag-bg-surface)',
                    borderColor: !conversation.uiProjectId
                      ? 'var(--ag-accent)'
                      : 'var(--ag-border)',
                    color: !conversation.uiProjectId
                      ? 'var(--ag-accent)'
                      : 'var(--ag-text-secondary)',
                  }}
                >
                  <Inbox className="w-4 h-4 opacity-70" />
                  <span className="flex-1 font-medium">未归类</span>
                </button>
              </div>
            </div>

            {/* Editable Tags */}
            <div className="space-y-2">
              <div
                className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5"
                style={{ color: 'var(--ag-text-muted)' }}
              >
                <Tag className="w-3.5 h-3.5" />
                标签（同步至 Antigravity）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {currentTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs border"
                    style={{
                      background: 'var(--ag-bg-surface)',
                      borderColor: 'var(--ag-border)',
                    }}
                  >
                    #{tag}
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      className="hover:text-red-500 transition"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddTag} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="添加标签，回车确认..."
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border outline-none focus:ring-2 focus:ring-blue-500/25"
                  style={{
                    background: 'var(--ag-bg-canvas)',
                    borderColor: 'var(--ag-border)',
                  }}
                />
                <button
                  type="submit"
                  className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ borderColor: 'var(--ag-border)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>

            {/* Metadata */}
            <div
              className="p-3 rounded-xl border space-y-2 text-xs"
              style={{
                background: 'var(--ag-bg-surface)',
                borderColor: 'var(--ag-border)',
              }}
            >
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--ag-text-muted)' }}>会话 ID</span>
                <span className="font-mono truncate max-w-[160px]" title={conversation.id}>
                  {conversation.id}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--ag-text-muted)' }}>状态</span>
                <span>{conversation.state?.runState || 'IDLE'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--ag-text-muted)' }}>创建时间</span>
                <span>{formatFullTime(conversation.metadata?.createTime)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--ag-text-muted)' }}>最近更新</span>
                <span>{formatFullTime(conversation.state?.updateTime)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--ag-text-muted)' }}>原生 ProjectId</span>
                <span className="font-mono truncate max-w-[140px]">
                  {conversation.metadata?.projectId || '—'}
                </span>
              </div>
            </div>

            {/* Danger / Lifecycle Actions */}
            <div className="pt-2 border-t flex items-center gap-2" style={{ borderColor: 'var(--ag-border)' }}>
              <button
                type="button"
                onClick={() =>
                  onArchiveConversation(conversation.id, !conversation.annotations?.archived)
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border hover:bg-black/5 dark:hover:bg-white/5 transition"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                <Archive className="w-3.5 h-3.5" />
                {conversation.annotations?.archived ? '取消归档' : '归档'}
              </button>
              <button
                type="button"
                onClick={() => onDeleteConversation(conversation)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                删除
              </button>
            </div>
          </div>
        )}

        {tab === 'artifacts' && (
          <div className="space-y-3">
            {previewArtifact ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setPreviewArtifact(null)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  返回产物列表
                </button>
                <div className="font-mono text-xs font-semibold truncate">{previewArtifact.name}</div>
                <div
                  className="p-3 rounded-xl border ag-prose text-xs overflow-x-auto"
                  style={{
                    background: 'var(--ag-bg-canvas)',
                    borderColor: 'var(--ag-border)',
                  }}
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={(url) => {
                      const t = (url || '').trim();
                      if (/^(https?|mailto|file|conversation):/i.test(t) || t.startsWith('#') || t.startsWith('/')) {
                        return t;
                      }
                      return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(t) ? '' : t;
                    }}
                    components={{
                      a: ({ href, children, title }) => {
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
                    }}
                  >
                    {previewArtifact.content}
                  </ReactMarkdown>
                </div>
              </div>
            ) : artifacts.length === 0 ? (
              <div className="py-10 text-center text-xs space-y-1.5" style={{ color: 'var(--ag-text-muted)' }}>
                <FileText className="w-7 h-7 mx-auto opacity-30" />
                <div>该会话暂无独立 Artifacts 产物文件</div>
              </div>
            ) : (
              artifacts.map((art) => (
                <button
                  key={art.name}
                  type="button"
                  disabled={loadingArtifact}
                  onClick={() => openArtifact(art)}
                  className="w-full p-3 rounded-xl border text-left hover:border-blue-500/40 transition flex items-start gap-2.5"
                  style={{
                    background: 'var(--ag-bg-surface)',
                    borderColor: 'var(--ag-border)',
                  }}
                >
                  <FileText className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">{art.name}</div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--ag-text-muted)' }}>
                      {formatBytes(art.size)} · {formatFullTime(art.updatedAt)}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {tab === 'steps' && (
          <div className="space-y-2">
            {!transcript?.timeline?.length ? (
              <div className="py-10 text-center text-xs space-y-1.5" style={{ color: 'var(--ag-text-muted)' }}>
                <Activity className="w-7 h-7 mx-auto opacity-30" />
                <div>暂无工具调用轨迹</div>
              </div>
            ) : (
              transcript.timeline.map((step, idx) => (
                <div
                  key={`${step.stepIndex}_${idx}`}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl border text-xs"
                  style={{
                    background: 'var(--ag-bg-surface)',
                    borderColor: 'var(--ag-border)',
                  }}
                >
                  <Terminal className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11.5px] font-medium truncate">{step.name}</div>
                    <div className="text-[10.5px]" style={{ color: 'var(--ag-text-muted)' }}>
                      Step #{step.stepIndex ?? idx}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
