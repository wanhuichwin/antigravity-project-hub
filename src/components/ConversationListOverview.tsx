import React, { useState } from 'react';
import {
  MessageSquare,
  Star,
  Pin,
  Clock,
  FolderInput,
  Search,
  Wand2,
} from 'lucide-react';
import type { Conversation, GroupingSuggestion, Project } from '../types';
import { formatRelativeTime, getConversationTitle, hexToRgba } from '../utils';
import { ProjectIcon } from './ProjectIcon';

interface ConversationListOverviewProps {
  mode: 'all' | 'starred';
  projects: Project[];
  conversations: Conversation[];
  suggestions: GroupingSuggestion[];
  onOpenConversation: (id: string) => void;
  onMoveConversation: (conversationId: string, projectId: string | null) => Promise<void>;
  onOpenSmartGroup: () => void;
}

export const ConversationListOverview: React.FC<ConversationListOverviewProps> = ({
  mode,
  projects,
  conversations,
  suggestions,
  onOpenConversation,
  onMoveConversation,
  onOpenSmartGroup,
}) => {
  const [filterText, setFilterText] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');

  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const list = conversations.filter((c) => {
    if (mode === 'starred' && !c.annotations?.starred && !c.annotations?.pinned) {
      return false;
    }
    if (projectFilter === '__UNASSIGNED__' && c.uiProjectId) return false;
    if (projectFilter !== 'ALL' && projectFilter !== '__UNASSIGNED__' && c.uiProjectId !== projectFilter) {
      return false;
    }
    if (filterText.trim()) {
      const q = filterText.trim().toLowerCase();
      const t = getConversationTitle(c).toLowerCase();
      const s = (c.state?.summary || '').toLowerCase();
      if (!t.includes(q) && !s.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="flex-1 h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2.5">
              {mode === 'starred' ? (
                <>
                  <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
                  置顶与星标会话
                </>
              ) : (
                <>
                  <MessageSquare className="w-5 h-5 text-blue-500" />
                  全部会话
                </>
              )}
              <span
                className="text-xs font-normal px-2 py-0.5 rounded-full"
                style={{
                  background: 'var(--ag-bg-subtle)',
                  color: 'var(--ag-text-muted)',
                }}
              >
                {list.length}
              </span>
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--ag-text-muted)' }}>
              直接为任意会话选择所属项目，或拖动左侧会话条目到对应项目分组
            </p>
          </div>

          {suggestions.length > 0 && mode === 'all' && (
            <button
              type="button"
              onClick={onOpenSmartGroup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition"
            >
              <Wand2 className="w-3.5 h-3.5" />
              智能归类建议 ({suggestions.length})
            </button>
          )}
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--ag-text-muted)' }}
            />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="按标题或摘要过滤会话..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/25"
              style={{
                background: 'var(--ag-bg-surface)',
                borderColor: 'var(--ag-border)',
              }}
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="text-xs px-3 py-2 rounded-xl border outline-none cursor-pointer"
            style={{
              background: 'var(--ag-bg-surface)',
              borderColor: 'var(--ag-border)',
            }}
          >
            <option value="ALL">所有项目</option>
            <option value="__UNASSIGNED__">仅未归类</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                项目：{p.name}
              </option>
            ))}
          </select>
        </div>

        {/* Conversations Table/Cards */}
        <div className="space-y-2">
          {list.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed py-14 text-center text-sm"
              style={{
                borderColor: 'var(--ag-border-strong)',
                color: 'var(--ag-text-muted)',
              }}
            >
              没有符合条件的会话
            </div>
          ) : (
            list.map((conv) => {
              const proj = conv.uiProjectId ? projectMap.get(conv.uiProjectId) : null;
              const isRunning = conv.state?.runState === 'RUN_STATE_RUNNING';

              return (
                <div
                  key={conv.id}
                  onClick={() => onOpenConversation(conv.id)}
                  className="group p-4 rounded-xl border cursor-pointer hover:border-blue-500/40 transition-all flex items-start justify-between gap-4"
                  style={{
                    background: 'var(--ag-bg-surface)',
                    borderColor: 'var(--ag-border)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {isRunning && (
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      )}
                      <span className="text-sm font-medium group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {getConversationTitle(conv)}
                      </span>
                      {conv.annotations?.pinned && <Pin className="w-3 h-3 text-blue-500" />}
                      {conv.annotations?.starred && (
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                      )}
                      {proj && (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                          style={{
                            backgroundColor: hexToRgba(proj.color, 0.14),
                            color: proj.color,
                          }}
                        >
                          <ProjectIcon icon={proj.icon} color={proj.color} size="xs" withBadge={false} />
                          {proj.name}
                        </span>
                      )}
                    </div>
                    {conv.state?.summary && (
                      <p
                        className="text-xs mt-1.5 line-clamp-2"
                        style={{ color: 'var(--ag-text-secondary)' }}
                      >
                        {conv.state.summary}
                      </p>
                    )}
                    <div className="flex items-center gap-3 mt-2 text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatRelativeTime(conv.state?.updateTime || conv.metadata?.createTime)}
                      </span>
                      <span className="font-mono opacity-60">{conv.id.slice(0, 8)}</span>
                    </div>
                  </div>

                  {/* Quick inline project selector */}
                  <div
                    className="shrink-0 flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <FolderInput className="w-3.5 h-3.5 opacity-50" />
                    <select
                      value={conv.uiProjectId || ''}
                      onChange={(e) => onMoveConversation(conv.id, e.target.value || null)}
                      className="text-xs px-2.5 py-1.5 rounded-lg border outline-none cursor-pointer max-w-[160px]"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        borderColor: 'var(--ag-border)',
                      }}
                    >
                      <option value="">未归类</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
