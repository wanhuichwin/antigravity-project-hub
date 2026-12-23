import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus,
  Search,
  ChevronRight,
  ChevronDown,
  MessageSquare,
  Star,
  Pin,
  MoreHorizontal,
  FolderPlus,
  FolderInput,
  Pencil,
  Trash2,
  Archive,
  Settings,
  Sun,
  Moon,
  RefreshCw,
  PanelLeftClose,
  Wand2,
  Inbox,
  Sparkles,
  ChevronsUpDown,
  Zap,
  Globe,
} from 'lucide-react';
import type {
  ActiveView,
  ConnectionStatus,
  Conversation,
  GroupingSuggestion,
  Project,
  SdkStatus,
} from '../types';
import { formatRelativeTime, getConversationTitle } from '../utils';
import { createTranslator, formatRelativeTimeLocalized, getConversationTitleLocalized, type Lang } from '../i18n';
import { ProjectIcon } from './ProjectIcon';

interface SidebarProps {
  projects: Project[];
  conversations: Conversation[];
  suggestions: GroupingSuggestion[];
  activeView: ActiveView;
  status: ConnectionStatus | null;
  sdkStatus: SdkStatus | null;
  theme: 'light' | 'dark';
  lang?: Lang;
  syncing: boolean;
  onSelectView: (view: ActiveView) => void;
  onCreateProject: () => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
  onMoveConversation: (conversationId: string, projectId: string | null) => Promise<void>;
  onRenameConversation: (conversation: Conversation) => void;
  onUpdateConversationFlags: (
    conversationId: string,
    patch: { pinned?: boolean; starred?: boolean; archived?: boolean }
  ) => Promise<void>;
  onDeleteConversation: (conversation: Conversation) => void;
  onRefresh: () => void;
  onToggleTheme: () => void;
  onToggleLang?: () => void;
  onOpenSettings: () => void;
  onOpenSmartGroup: () => void;
  onCollapseSidebar: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  conversations,
  suggestions,
  activeView,
  status,
  sdkStatus,
  theme,
  lang = 'zh',
  syncing,
  onSelectView,
  onCreateProject,
  onEditProject,
  onDeleteProject,
  onMoveConversation,
  onRenameConversation,
  onUpdateConversationFlags,
  onDeleteConversation,
  onRefresh,
  onToggleTheme,
  onToggleLang,
  onOpenSettings,
  onOpenSmartGroup,
  onCollapseSidebar,
}) => {
  const L = createTranslator(lang);
  void formatRelativeTime;
  void getConversationTitle;
  void formatRelativeTimeLocalized;
  void getConversationTitleLocalized;
  const [search, setSearch] = useState('');
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [unassignedExpanded, setUnassignedExpanded] = useState(true);
  const [draggedConvId, setDraggedConvId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null); // projectId or '__unassigned__'
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [openProjectMenuId, setOpenProjectMenuId] = useState<string | null>(null);
  const [moveSubmenuFor, setMoveSubmenuFor] = useState<string | null>(null);

  const sidebarRef = useRef<HTMLDivElement>(null);

  // Auto-expand newly created projects
  useEffect(() => {
    setExpandedProjects((prev) => {
      const next = { ...prev };
      for (const p of projects) {
        if (next[p.id] === undefined) {
          next[p.id] = true;
        }
      }
      return next;
    });
  }, [projects]);

  // Close menus on outside click
  useEffect(() => {
    function handleDocClick(e: MouseEvent) {
      if (sidebarRef.current && !sidebarRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
        setOpenProjectMenuId(null);
        setMoveSubmenuFor(null);
      }
    }
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const query = search.trim().toLowerCase();

  const filteredConversations = useMemo(() => {
    if (!query) return conversations;
    return conversations.filter((c) => {
      const title = getConversationTitle(c).toLowerCase();
      const summary = (c.state?.summary || '').toLowerCase();
      const tags = [...(c.annotations?.tags || []), ...(c.metadata?.tags || [])]
        .join(' ')
        .toLowerCase();
      return title.includes(query) || summary.includes(query) || tags.includes(query);
    });
  }, [conversations, query]);

  const sortConversations = (list: Conversation[]) =>
    [...list].sort((a, b) => {
      const pinA = a.annotations?.pinned ? 1 : 0;
      const pinB = b.annotations?.pinned ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;
      const tA = a.state?.updateTime || a.metadata?.createTime || '';
      const tB = b.state?.updateTime || b.metadata?.createTime || '';
      return tB.localeCompare(tA);
    });

  const conversationsByProject = useMemo(() => {
    const map: Record<string, Conversation[]> = {};
    for (const p of projects) {
      map[p.id] = [];
    }
    const unassigned: Conversation[] = [];

    for (const conv of filteredConversations) {
      if (conv.uiProjectId && map[conv.uiProjectId]) {
        map[conv.uiProjectId].push(conv);
      } else {
        unassigned.push(conv);
      }
    }

    for (const pid of Object.keys(map)) {
      map[pid] = sortConversations(map[pid]);
    }
    return { map, unassigned: sortConversations(unassigned) };
  }, [filteredConversations, projects]);

  const starredCount = useMemo(
    () => conversations.filter((c) => c.annotations?.starred || c.annotations?.pinned).length,
    [conversations]
  );

  const runningCount = useMemo(
    () => conversations.filter((c) => c.state?.runState === 'RUN_STATE_RUNNING').length,
    [conversations]
  );

  const allExpanded = projects.length > 0 && projects.every((p) => expandedProjects[p.id] !== false);

  function toggleAllProjects() {
    const nextState = !allExpanded;
    const next: Record<string, boolean> = {};
    for (const p of projects) next[p.id] = nextState;
    setExpandedProjects(next);
  }

  function handleDragStart(e: React.DragEvent, convId: string) {
    setDraggedConvId(convId);
    e.dataTransfer.setData('text/plain', convId);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDragEnd() {
    setDraggedConvId(null);
    setDropTarget(null);
  }

  function handleDragOver(e: React.DragEvent, targetKey: string) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTarget !== targetKey) {
      setDropTarget(targetKey);
    }
  }

  async function handleDrop(e: React.DragEvent, targetProjectId: string | null) {
    e.preventDefault();
    const convId = draggedConvId || e.dataTransfer.getData('text/plain');
    setDropTarget(null);
    setDraggedConvId(null);
    if (!convId) return;
    if (targetProjectId) {
      setExpandedProjects((prev) => ({ ...prev, [targetProjectId]: true }));
    }
    await onMoveConversation(convId, targetProjectId);
  }

  function renderConversationRow(conv: Conversation, nested = true) {
    const isActive =
      activeView.type === 'conversation' && activeView.conversationId === conv.id;
    const isRunning = conv.state?.runState === 'RUN_STATE_RUNNING';
    const isPinned = Boolean(conv.annotations?.pinned);
    const isStarred = Boolean(conv.annotations?.starred);
    const title = getConversationTitle(conv);
    const relTime = formatRelativeTime(conv.state?.updateTime || conv.metadata?.createTime);
    const menuOpen = openMenuId === conv.id;

    return (
      <div
        key={conv.id}
        draggable
        onDragStart={(e) => handleDragStart(e, conv.id)}
        onDragEnd={handleDragEnd}
        onClick={() => {
          setOpenMenuId(null);
          setMoveSubmenuFor(null);
          onSelectView({ type: 'conversation', conversationId: conv.id });
        }}
        className={`group relative flex items-center gap-2 rounded-lg cursor-pointer select-none transition-colors ${
          nested ? 'pl-7 pr-2 py-1.5' : 'px-2.5 py-1.5'
        } ${draggedConvId === conv.id ? 'opacity-40' : ''}`}
        style={{
          background: isActive ? 'var(--ag-bg-active)' : undefined,
          color: isActive ? 'var(--ag-accent)' : 'var(--ag-text-primary)',
        }}
        onMouseEnter={(e) => {
          if (!isActive) e.currentTarget.style.background = 'var(--ag-bg-hover)';
        }}
        onMouseLeave={(e) => {
          if (!isActive) e.currentTarget.style.background = 'transparent';
        }}
      >
        {/* Status / micro icon */}
        <span className="shrink-0 w-3.5 h-3.5 flex items-center justify-center">
          {isRunning ? (
            <span className="relative flex h-2 w-2" title="运行中">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
          ) : isPinned ? (
            <Pin className="w-3 h-3 text-blue-500" />
          ) : isStarred ? (
            <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
          ) : conv.engine === 'sdk' || conv.id.startsWith('sdk_') ? (
            <Zap className="w-3 h-3 text-indigo-500" />
          ) : (
            <MessageSquare
              className="w-3 h-3 opacity-50"
              style={{ color: isActive ? 'var(--ag-accent)' : 'var(--ag-text-muted)' }}
            />
          )}
        </span>

        <span className="flex-1 min-w-0 truncate text-[13px] leading-snug font-normal">
          {title}
        </span>

        {/* Time (hidden on hover when action button appears) */}
        <span
          className="text-[10.5px] shrink-0 group-hover:hidden"
          style={{ color: 'var(--ag-text-muted)' }}
        >
          {relTime}
        </span>

        {/* Quick menu trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenProjectMenuId(null);
            setMoveSubmenuFor(null);
            setOpenMenuId(menuOpen ? null : conv.id);
          }}
          className={`p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 transition ${
            menuOpen ? 'opacity-100' : 'hidden group-hover:flex'
          }`}
          style={{ color: 'var(--ag-text-secondary)' }}
          title="更多操作"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>

        {/* Conversation context dropdown */}
        {menuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-2 top-8 z-40 w-48 rounded-xl border shadow-xl py-1.5 text-xs"
            style={{
              background: 'var(--ag-bg-surface)',
              borderColor: 'var(--ag-border-strong)',
              color: 'var(--ag-text-primary)',
            }}
          >
            <button
              type="button"
              onClick={() => setMoveSubmenuFor(moveSubmenuFor === conv.id ? null : conv.id)}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span className="flex items-center gap-2">
                <FolderInput className="w-3.5 h-3.5 text-blue-500" />
                移动到项目
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-60" />
            </button>

            {moveSubmenuFor === conv.id && (
              <div
                className="mx-1.5 my-1 p-1 rounded-lg border space-y-0.5 max-h-44 overflow-y-auto"
                style={{
                  background: 'var(--ag-bg-subtle)',
                  borderColor: 'var(--ag-border)',
                }}
              >
                {projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={async () => {
                      setOpenMenuId(null);
                      setMoveSubmenuFor(null);
                      await onMoveConversation(conv.id, p.id);
                    }}
                    className={`w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-black/5 dark:hover:bg-white/10 ${
                      conv.uiProjectId === p.id ? 'font-semibold text-blue-600 dark:text-blue-400' : ''
                    }`}
                  >
                    <ProjectIcon icon={p.icon} color={p.color} size="xs" />
                    <span className="truncate flex-1">{p.name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={async () => {
                    setOpenMenuId(null);
                    setMoveSubmenuFor(null);
                    await onMoveConversation(conv.id, null);
                  }}
                  className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ color: 'var(--ag-text-muted)' }}
                >
                  <Inbox className="w-3.5 h-3.5" />
                  <span>移出项目（未归类）</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onRenameConversation(conv);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Pencil className="w-3.5 h-3.5 opacity-70" />
              重命名
            </button>

            <button
              type="button"
              onClick={async () => {
                setOpenMenuId(null);
                await onUpdateConversationFlags(conv.id, { pinned: !isPinned });
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Pin className="w-3.5 h-3.5 opacity-70" />
              {isPinned ? '取消置顶' : '置顶会话'}
            </button>

            <button
              type="button"
              onClick={async () => {
                setOpenMenuId(null);
                await onUpdateConversationFlags(conv.id, { starred: !isStarred });
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Star className="w-3.5 h-3.5 opacity-70" />
              {isStarred ? '取消星标' : '加星标'}
            </button>

            <div className="my-1 border-t" style={{ borderColor: 'var(--ag-border)' }} />

            <button
              type="button"
              onClick={async () => {
                setOpenMenuId(null);
                await onUpdateConversationFlags(conv.id, {
                  archived: !conv.annotations?.archived,
                });
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
            >
              <Archive className="w-3.5 h-3.5 opacity-70" />
              {conv.annotations?.archived ? '取消归档' : '归档会话'}
            </button>

            <button
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onDeleteConversation(conv);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-red-600 dark:text-red-400 hover:bg-red-500/10"
            >
              <Trash2 className="w-3.5 h-3.5" />
              删除会话
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <aside
      ref={sidebarRef}
      className="w-[292px] shrink-0 h-full flex flex-col border-r select-none"
      style={{
        background: 'var(--ag-bg-sidebar)',
        borderColor: 'var(--ag-border)',
      }}
    >
      {/* Top Brand Header */}
      <div className="px-3.5 pt-3.5 pb-2.5 flex items-center justify-between">
        <div
          onClick={() => onSelectView({ type: 'new', projectId: null })}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-tight flex items-center gap-1.5">
              Antigravity
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400">
                Projects
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onCollapseSidebar}
          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
          style={{ color: 'var(--ag-text-muted)' }}
          title="收起侧边栏"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      {/* Primary New Chat + Search */}
      <div className="px-3 pb-2.5 space-y-2">
        <button
          type="button"
          onClick={() =>
            onSelectView({
              type: 'new',
              projectId: activeView.type === 'project' ? activeView.projectId : null,
            })
          }
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl border text-[13px] font-medium shadow-sm hover:border-blue-500/50 transition"
          style={{
            background: 'var(--ag-bg-surface)',
            borderColor: 'var(--ag-border)',
          }}
        >
          <span className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            {L('新建会话', 'New Chat')}
          </span>
          <kbd
            className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
            style={{
              background: 'var(--ag-bg-subtle)',
              borderColor: 'var(--ag-border)',
              color: 'var(--ag-text-muted)',
            }}
          >
            ⌘N
          </kbd>
        </button>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ag-text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={L('搜索项目、会话或标签...', 'Search projects, chats, tags...')}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border outline-none focus:ring-2 focus:ring-blue-500/25 transition"
            style={{
              background: 'var(--ag-bg-canvas)',
              borderColor: 'var(--ag-border)',
            }}
          />
        </div>
      </div>

      {/* Quick Navigation Pills */}
      <div className="px-2.5 pb-2 space-y-0.5">
        <button
          type="button"
          onClick={() => onSelectView({ type: 'all' })}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition"
          style={{
            background: activeView.type === 'all' ? 'var(--ag-bg-active)' : 'transparent',
            color: activeView.type === 'all' ? 'var(--ag-accent)' : 'var(--ag-text-secondary)',
          }}
        >
          <span className="flex items-center gap-2 font-medium">
            <MessageSquare className="w-3.5 h-3.5" />
            {L('全部会话', 'All Chats')}
          </span>
          <span className="flex items-center gap-1.5">
            {runningCount > 0 && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {runningCount}
              </span>
            )}
            <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
              {conversations.length}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectView({ type: 'starred' })}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition"
          style={{
            background: activeView.type === 'starred' ? 'var(--ag-bg-active)' : 'transparent',
            color: activeView.type === 'starred' ? 'var(--ag-accent)' : 'var(--ag-text-secondary)',
          }}
        >
          <span className="flex items-center gap-2 font-medium">
            <Star className="w-3.5 h-3.5" />
            {L('置顶与星标', 'Pinned & Starred')}
          </span>
          <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
            {starredCount}
          </span>
        </button>
      </div>

      <div className="mx-3 border-t" style={{ borderColor: 'var(--ag-border)' }} />

      {/* Main Scrollable Projects Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3">
        {/* Projects Section Header */}
        <div>
          <div className="px-2 pb-1.5 flex items-center justify-between">
            <span
              className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5"
              style={{ color: 'var(--ag-text-muted)' }}
            >
              {L('项目', 'Projects')}
              <span className="px-1.5 py-0.2 rounded-full bg-black/5 dark:bg-white/10 text-[10px]">
                {projects.length}
              </span>
            </span>
            <div className="flex items-center gap-0.5">
              {suggestions.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenSmartGroup}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] font-medium bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 transition"
                  title={L('发现可自动归类的项目', 'Discover auto-grouping suggestions')}
                >
                  <Wand2 className="w-3 h-3" />
                  {L('智能归类', 'Smart Group')}
                </button>
              )}
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAllProjects}
                  className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 transition"
                  style={{ color: 'var(--ag-text-muted)' }}
                  title={allExpanded ? L('全部折叠', 'Collapse all') : L('全部展开', 'Expand all')}
                >
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onCreateProject}
                className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 transition"
                style={{ color: 'var(--ag-text-secondary)' }}
                title={L('新建项目', 'New Project')}
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Project Nodes */}
          {projects.length === 0 ? (
            <div
              className="mx-1 p-3 rounded-xl border border-dashed text-center space-y-2"
              style={{
                borderColor: 'var(--ag-border-strong)',
                background: 'var(--ag-bg-canvas)',
              }}
            >
              <p className="text-xs" style={{ color: 'var(--ag-text-secondary)' }}>
                {L('还没有创建项目', 'No projects yet')}
              </p>
              <div className="flex items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={onCreateProject}
                  className="px-2.5 py-1 text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition"
                >
                  {L('+ 新建项目', '+ New Project')}
                </button>
                {suggestions.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenSmartGroup}
                    className="px-2.5 py-1 text-[11px] font-medium bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/25 rounded-lg transition"
                  >
                    ✨ {L('自动发现', 'Discover')} ({suggestions.length})
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-0.5">
              {projects.map((project) => {
                const items = conversationsByProject.map[project.id] || [];
                const isExpanded = query ? true : expandedProjects[project.id] !== false;
                const isProjectActive =
                  activeView.type === 'project' && activeView.projectId === project.id;
                const isDropHere = dropTarget === project.id;
                const pMenuOpen = openProjectMenuId === project.id;

                return (
                  <div
                    key={project.id}
                    onDragOver={(e) => handleDragOver(e, project.id)}
                    onDragLeave={() => {
                      if (dropTarget === project.id) setDropTarget(null);
                    }}
                    onDrop={(e) => handleDrop(e, project.id)}
                    className={`rounded-xl transition-all ${isDropHere ? 'drop-zone-active' : ''}`}
                  >
                    {/* Project Header Row */}
                    <div
                      className="group relative flex items-center gap-1.5 px-1.5 py-1.5 rounded-lg cursor-pointer transition-colors"
                      style={{
                        background: isProjectActive ? 'var(--ag-bg-active)' : undefined,
                      }}
                      onClick={() => onSelectView({ type: 'project', projectId: project.id })}
                      onMouseEnter={(e) => {
                        if (!isProjectActive) e.currentTarget.style.background = 'var(--ag-bg-hover)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isProjectActive) e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedProjects((prev) => ({
                            ...prev,
                            [project.id]: !isExpanded,
                          }));
                        }}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                        style={{ color: 'var(--ag-text-muted)' }}
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <ProjectIcon icon={project.icon} color={project.color} size="xs" />

                      <span
                        className="flex-1 min-w-0 truncate text-[13px] font-medium"
                        style={{
                          color: isProjectActive ? 'var(--ag-accent)' : 'var(--ag-text-primary)',
                        }}
                      >
                        {project.name}
                      </span>

                      {isDropHere ? (
                        <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded bg-blue-500/15">
                          松开归入
                        </span>
                      ) : (
                        <>
                          <span
                            className="text-[11px] px-1.5 py-0.2 rounded-full group-hover:hidden"
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            {items.length}
                          </span>
                          <div
                            className={`items-center gap-0.5 ${
                              pMenuOpen ? 'flex' : 'hidden group-hover:flex'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectView({ type: 'new', projectId: project.id });
                              }}
                              className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
                              style={{ color: 'var(--ag-text-secondary)' }}
                              title={`在「${project.name}」中新建会话`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId(null);
                                setOpenProjectMenuId(pMenuOpen ? null : project.id);
                              }}
                              className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
                              style={{ color: 'var(--ag-text-secondary)' }}
                              title="项目设置"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}

                      {pMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-2 top-8 z-40 w-40 rounded-xl border shadow-xl py-1 text-xs"
                          style={{
                            background: 'var(--ag-bg-surface)',
                            borderColor: 'var(--ag-border-strong)',
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenProjectMenuId(null);
                              onEditProject(project);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <Pencil className="w-3.5 h-3.5 opacity-70" />
                            编辑项目
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenProjectMenuId(null);
                              onSelectView({ type: 'new', projectId: project.id });
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                          >
                            <Plus className="w-3.5 h-3.5 opacity-70" />
                            在此新建会话
                          </button>
                          <div className="my-1 border-t" style={{ borderColor: 'var(--ag-border)' }} />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenProjectMenuId(null);
                              onDeleteProject(project);
                            }}
                            className="w-full flex items-center gap-2 px-3 py-1.5 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            删除项目
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Nested conversations */}
                    {isExpanded && (
                      <div className="mt-0.5 space-y-0.5 pb-1">
                        {items.length === 0 ? (
                          <div
                            className="pl-8 pr-2 py-1 text-[11.5px] italic"
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            拖拽会话到此处归类
                          </div>
                        ) : (
                          items.map((conv) => renderConversationRow(conv, true))
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Unassigned Conversations Section */}
        <div
          onDragOver={(e) => handleDragOver(e, '__unassigned__')}
          onDragLeave={() => {
            if (dropTarget === '__unassigned__') setDropTarget(null);
          }}
          onDrop={(e) => handleDrop(e, null)}
          className={`rounded-xl transition-all ${
            dropTarget === '__unassigned__' ? 'drop-zone-active' : ''
          }`}
        >
          <button
            type="button"
            onClick={() => setUnassignedExpanded((v) => !v)}
            className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition"
            style={{ color: 'var(--ag-text-muted)' }}
          >
            <span className="flex items-center gap-1.5">
              {unassignedExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              {L('未归类会话', 'Unassigned')}
            </span>
            <span className="px-1.5 py-0.2 rounded-full bg-black/5 dark:bg-white/10 text-[10px]">
              {conversationsByProject.unassigned.length}
            </span>
          </button>

          {unassignedExpanded && (
            <div className="mt-0.5 space-y-0.5">
              {conversationsByProject.unassigned.length === 0 ? (
                <div
                  className="px-3 py-2 text-[11.5px] text-center"
                  style={{ color: 'var(--ag-text-muted)' }}
                >
                  {query ? L('无匹配会话', 'No matches') : L('所有会话均已归类 ✨', 'All organized ✨')}
                </div>
              ) : (
                conversationsByProject.unassigned.map((conv) => renderConversationRow(conv, false))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer: Sync Status, Language, Theme, Settings */}
      <div
        className="px-3 py-2.5 border-t flex items-center justify-between gap-1.5"
        style={{ borderColor: 'var(--ag-border)' }}
      >
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-2 min-w-0 px-2 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition text-left"
          title={
            sdkStatus?.ready
              ? L('独立 SDK 多轮引擎已就绪', 'Standalone SDK engine ready')
              : sdkStatus?.error || L('点击配置独立 SDK API Key', 'Configure Standalone SDK API Key')
          }
        >
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              sdkStatus?.ready
                ? 'bg-emerald-500'
                : status?.connected
                  ? 'bg-amber-500'
                  : 'bg-slate-400'
            }`}
          />
          <span className="text-[11.5px] font-medium truncate" style={{ color: 'var(--ag-text-secondary)' }}>
            {sdkStatus?.ready
              ? L('SDK 独立就绪', 'SDK Ready')
              : status?.connected
                ? L('SDK 待配 Key', 'SDK Key Needed')
                : L('离线 / 待配置', 'Offline / Setup')}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {onToggleLang && (
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition text-[10.5px] font-medium"
              style={{ color: 'var(--ag-text-secondary)' }}
              title={L('切换语言 (中文 / English)', 'Switch language (English / 中文)')}
            >
              <Globe className="w-3 h-3 opacity-75" />
              {lang === 'zh' ? 'EN' : '中'}
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={syncing}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title={L('立即刷新会话', 'Refresh conversations')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title={theme === 'dark' ? L('切换浅色模式', 'Switch to light mode') : L('切换深色模式', 'Switch to dark mode')}
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-secondary)' }}
            title={L('连接与外观设置', 'Settings')}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
