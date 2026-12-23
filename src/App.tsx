import React, { useState, useEffect, useCallback, useRef } from 'react';
import { PanelLeftOpen, Sparkles } from 'lucide-react';
import { api } from './api';
import type {
  ActiveView,
  ApprovalPolicyMode,
  ArtifactItem,
  ConnectionStatus,
  Conversation,
  GroupingSuggestion,
  PendingApprovalRequest,
  PendingQuestionRequest,
  Project,
  SdkStatus,
  TranscriptData,
  TranscriptMessage,
} from './types';
import { getConversationTitle } from './utils';
import { getSavedLang, saveLang, type Lang } from './i18n';
import { Sidebar } from './components/Sidebar';
import { ProjectOverview } from './components/ProjectOverview';
import { ConversationListOverview } from './components/ConversationListOverview';
import { ChatCanvas } from './components/ChatCanvas';
import { AuxPane } from './components/AuxPane';
import { ProjectModal } from './components/ProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { SmartGroupModal } from './components/SmartGroupModal';

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [suggestions, setSuggestions] = useState<GroupingSuggestion[]>([]);
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [sdkStatus, setSdkStatus] = useState<SdkStatus | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [activeView, setActiveView] = useState<ActiveView>({ type: 'new', projectId: null });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [auxOpen, setAuxOpen] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);

  // Active conversation detail
  const [detailConversation, setDetailConversation] = useState<Conversation | null>(null);
  const [detailTranscript, setDetailTranscript] = useState<TranscriptData | null>(null);
  const [detailArtifacts, setDetailArtifacts] = useState<ArtifactItem[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Live SDK streaming & browser approval/question state
  const [streamingSessionId, setStreamingSessionId] = useState<string | null>(null);
  const [streamingMessage, setStreamingMessage] = useState<TranscriptMessage | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalRequest[]>([]);
  const [pendingQuestions, setPendingQuestions] = useState<PendingQuestionRequest[]>([]);
  const streamAbortRef = useRef<AbortController | null>(null);
  const streamingSessionIdRef = useRef<string | null>(null);

  // Modals
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'sdk' | 'desktop'>('sdk');
  const [smartGroupOpen, setSmartGroupOpen] = useState(false);

  // Toast
  const [toast, setToast] = useState<string | null>(null);

  // Theme & Language
  const [lang, setLang] = useState<Lang>(() => getSavedLang());
  const toggleLang = useCallback(() => {
    setLang((prev) => {
      const next: Lang = prev === 'zh' ? 'en' : 'zh';
      saveLang(next);
      return next;
    });
  }, []);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('ag-ui-theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('ag-ui-theme', theme);
  }, [theme]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => {
      setToast((curr) => (curr === text ? null : curr));
    }, 2800);
  }, []);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!silent) setSyncing(true);
      try {
        const data = await api.getWorkspace(includeArchived);
        setProjects(data.projects);
        setConversations(data.conversations);
        setSuggestions(data.suggestions || []);
        setStatus(data.status);
        if (data.sdkStatus) setSdkStatus(data.sdkStatus);
      } catch (err: any) {
        if (!silent) showToast(`同步失败：${err?.message || '未知错误'}`);
      } finally {
        if (!silent) setSyncing(false);
      }
    },
    [includeArchived, showToast]
  );

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const activeConvId = activeView.type === 'conversation' ? activeView.conversationId : null;

  const loadConversationDetail = useCallback(
    async (id: string, silent = false) => {
      if (!silent) setLoadingDetail(true);
      try {
        const data = await api.getConversationDetail(id);
        setDetailConversation(data.conversation);
        setDetailTranscript(data.transcript);
        setDetailArtifacts(data.artifacts || []);
        if (data.pending) {
          setPendingApprovals(data.pending.approvals || []);
          setPendingQuestions(data.pending.questions || []);
        } else {
          setPendingApprovals([]);
          setPendingQuestions([]);
        }
      } catch (err: any) {
        if (!silent) showToast(`加载会话失败：${err?.message || '未知错误'}`);
      } finally {
        if (!silent) setLoadingDetail(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!activeConvId) {
      setDetailConversation(null);
      setDetailTranscript(null);
      setDetailArtifacts([]);
      setPendingApprovals([]);
      setPendingQuestions([]);
      return;
    }
    if (streamingSessionIdRef.current === activeConvId) {
      return;
    }
    loadConversationDetail(activeConvId);
  }, [activeConvId, loadConversationDetail]);

  // Live poll ONLY for Desktop App sessions when running (SDK sessions use real SSE!)
  useEffect(() => {
    if (
      !activeConvId ||
      activeConvId.startsWith('sdk_') ||
      detailConversation?.state?.runState !== 'RUN_STATE_RUNNING'
    ) {
      return;
    }
    const timer = setInterval(() => {
      loadConversationDetail(activeConvId, true);
      loadWorkspace(true);
    }, 1500);
    return () => clearInterval(timer);
  }, [activeConvId, detailConversation?.state?.runState, loadConversationDetail, loadWorkspace]);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setActiveView({
          type: 'new',
          projectId: activeView.type === 'project' ? activeView.projectId : null,
        });
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeView]);

  // Send a multi-turn streaming message to an SDK session
  const handleSendSdkMessage = useCallback(
    async (
      conversationId: string,
      payload: {
        prompt: string;
        model: string;
        approvalPolicy?: ApprovalPolicyMode;
      }
    ) => {
      if (streamAbortRef.current) {
        streamAbortRef.current.abort();
      }
      const controller = new AbortController();
      streamAbortRef.current = controller;
      streamingSessionIdRef.current = conversationId;

      setStreamingSessionId(conversationId);
      setStreamingMessage({
        id: `streaming_${Date.now()}`,
        role: 'assistant',
        content: '',
        thinking: '',
        toolCalls: [],
        model: payload.model,
        timestamp: new Date().toISOString(),
      });
      setPendingApprovals([]);
      setPendingQuestions([]);

      try {
        await api.streamSdkMessage(
          conversationId,
          payload,
          {
            onUserMessage: (userMsg) => {
              setDetailTranscript((prev) => {
                const existing = prev?.messages || [];
                if (existing.some((m) => m.id === userMsg.id)) return prev;
                return {
                  messages: [...existing, userMsg],
                  timeline: prev?.timeline || [],
                  totalSteps: (prev?.totalSteps || 0) + 1,
                  source: 'sdk_runtime',
                };
              });
            },
            onThoughtDelta: (text) => {
              setStreamingMessage((prev) =>
                prev ? { ...prev, thinking: (prev.thinking || '') + text } : prev
              );
            },
            onTextDelta: (text) => {
              setStreamingMessage((prev) =>
                prev ? { ...prev, content: (prev.content || '') + text } : prev
              );
            },
            onToolCall: (tc) => {
              setStreamingMessage((prev) =>
                prev ? { ...prev, toolCalls: [...(prev.toolCalls || []), tc] } : prev
              );
            },
            onToolResult: (res) => {
              setStreamingMessage((prev) => {
                if (!prev) return prev;
                const updated = (prev.toolCalls || []).map((tc) =>
                  tc.id === res.id
                    ? { ...tc, output: res.output, status: res.status }
                    : tc
                );
                return { ...prev, toolCalls: updated };
              });
            },
            onApprovalRequired: (req) => {
              setPendingApprovals((prev) => [...prev, req]);
            },
            onApprovalResolved: (res) => {
              setPendingApprovals((prev) =>
                prev.map((item) =>
                  item.requestId === res.requestId
                    ? { ...item, resolved: res.allow ? 'allowed' : 'denied' }
                    : item
                )
              );
            },
            onQuestionRequired: (req) => {
              setPendingQuestions((prev) => [...prev, req]);
            },
            onQuestionResolved: (res) => {
              setPendingQuestions((prev) =>
                prev.map((item) =>
                  item.requestId === res.requestId ? { ...item, resolved: true } : item
                )
              );
            },
            onTurnDone: ({ message, conversation }) => {
              setDetailTranscript((prev) => {
                const existing = prev?.messages || [];
                if (existing.some((m) => m.id === message.id)) return prev;
                return {
                  messages: [...existing, message],
                  timeline: prev?.timeline || [],
                  totalSteps: (prev?.totalSteps || 0) + 1,
                  source: 'sdk_runtime',
                };
              });
              if (conversation) {
                setDetailConversation((prev) => ({
                  ...conversation,
                  uiProjectId: prev?.uiProjectId ?? conversation.uiProjectId,
                }));
              }
            },
            onError: (errText) => {
              showToast(`执行提示：${errText}`);
            },
          },
          controller.signal
        );
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          showToast(`对话失败：${err?.message || '未知错误'}`);
        }
      } finally {
        streamingSessionIdRef.current = null;
        setStreamingSessionId(null);
        setStreamingMessage(null);
        streamAbortRef.current = null;
        await Promise.all([
          loadConversationDetail(conversationId, true),
          loadWorkspace(true),
        ]);
      }
    },
    [loadConversationDetail, loadWorkspace, showToast]
  );

  async function handleCancelSdkTurn(conversationId: string) {
    try {
      await api.cancelSdkTurn(conversationId);
      streamAbortRef.current?.abort();
      showToast('已请求停止本轮生成');
    } catch (err: any) {
      showToast(`停止失败：${err?.message || '未知错误'}`);
    }
  }

  async function handleDecideApproval(requestId: string, allow: boolean) {
    await api.resolveApproval(requestId, allow);
    setPendingApprovals((prev) =>
      prev.map((item) =>
        item.requestId === requestId
          ? { ...item, resolved: allow ? 'allowed' : 'denied' }
          : item
      )
    );
  }

  async function handleAnswerQuestion(
    requestId: string,
    responses: { selectedOptionIds?: string[]; freeformResponse?: string; skipped?: boolean }[],
    cancelled = false
  ) {
    await api.resolveQuestion(requestId, responses, cancelled);
    setPendingQuestions((prev) =>
      prev.map((item) => (item.requestId === requestId ? { ...item, resolved: true } : item))
    );
  }

  async function handleSaveProject(payload: {
    name: string;
    description: string;
    color: string;
    icon: string;
    workspacePath: string;
    systemHint: string;
  }) {
    if (editingProject) {
      await api.updateProject(editingProject.id, payload);
      showToast(`已更新项目「${payload.name}」`);
    } else {
      const { project } = await api.createProject(payload);
      showToast(`已创建项目「${project.name}」`);
      setActiveView({ type: 'project', projectId: project.id });
    }
    await loadWorkspace(true);
  }

  async function handleDeleteProject(project: Project) {
    const ok = window.confirm(
      `确定删除项目「${project.name}」吗？\n\n项目内的会话不会被删除，它们会自动移回“未归类会话”。`
    );
    if (!ok) return;
    await api.deleteProject(project.id);
    if (activeView.type === 'project' && activeView.projectId === project.id) {
      setActiveView({ type: 'all' });
    }
    showToast(`已删除项目「${project.name}」`);
    await loadWorkspace(true);
  }

  async function handleMoveConversation(conversationId: string, projectId: string | null) {
    setConversations((prev) =>
      prev.map((c) => (c.id === conversationId ? { ...c, uiProjectId: projectId } : c))
    );
    if (detailConversation?.id === conversationId) {
      setDetailConversation((prev) => (prev ? { ...prev, uiProjectId: projectId } : prev));
    }

    await api.updateConversation(conversationId, { uiProjectId: projectId });
    const targetName = projects.find((p) => p.id === projectId)?.name || '未归类';
    showToast(`已移至「${targetName}」`);
    await loadWorkspace(true);
  }

  async function handleStartConversation(payload: {
    prompt: string;
    model: string;
    uiProjectId: string | null;
    title?: string;
    engine?: 'sdk' | 'app';
    approvalPolicy?: ApprovalPolicyMode;
  }) {
    const res = await api.createConversation(payload);
    await loadWorkspace(true);
    if (res.conversation?.id) {
      const newConv = res.conversation;
      setDetailConversation(newConv);
      setDetailTranscript({
        messages: [],
        timeline: [],
        totalSteps: 0,
        source: res.mode === 'sdk' ? 'sdk_runtime' : 'none',
      });
      if (res.mode === 'sdk') {
        streamingSessionIdRef.current = newConv.id;
        setActiveView({ type: 'conversation', conversationId: newConv.id });
        // Immediately stream the first turn inside the newly created SDK session!
        void handleSendSdkMessage(newConv.id, {
          prompt: payload.prompt,
          model: payload.model,
          approvalPolicy: payload.approvalPolicy,
        });
      } else {
        setActiveView({ type: 'conversation', conversationId: newConv.id });
        showToast(res.mode === 'live' ? '已在桌面端 Antigravity 启动会话' : '已在本地模式创建会话');
      }
    }
  }

  async function handleUpdateConversation(
    conversationId: string,
    patch: { title?: string; pinned?: boolean; starred?: boolean; archived?: boolean; tags?: string[] }
  ) {
    await api.updateConversation(conversationId, patch);
    await loadWorkspace(true);
    if (detailConversation?.id === conversationId) {
      await loadConversationDetail(conversationId, true);
    }
  }

  async function handleRenameConversationPrompt(conv: Conversation) {
    const nextTitle = window.prompt('输入新的会话标题：', getConversationTitle(conv));
    if (nextTitle === null) return;
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    await handleUpdateConversation(conv.id, { title: trimmed });
    showToast('已更新会话标题');
  }

  async function handleDeleteConversation(conv: Conversation) {
    const ok = window.confirm(`确定永久删除会话「${getConversationTitle(conv)}」吗？此操作无法撤销。`);
    if (!ok) return;
    await api.deleteConversation(conv.id);
    if (activeView.type === 'conversation' && activeView.conversationId === conv.id) {
      setActiveView({ type: 'new', projectId: null });
    }
    showToast('会话已删除');
    await loadWorkspace(true);
  }

  async function handleApplySuggestion(suggestion: GroupingSuggestion) {
    const { project } = await api.applySuggestion({
      name: suggestion.suggestedName,
      color: suggestion.color,
      icon: suggestion.icon,
      nativeProjectId: suggestion.nativeProjectId,
      conversationIds: suggestion.conversations.map((c) => c.id),
    });
    showToast(`已创建项目「${project.name}」并归类 ${suggestion.conversations.length} 个会话`);
    await loadWorkspace(true);
  }

  async function handleSaveConnection(lsAddress: string, csrfToken: string) {
    const nextStatus = await api.updateConnection(lsAddress, csrfToken);
    setStatus(nextStatus);
    await loadWorkspace(true);
  }

  async function handleSaveSdkConfig(payload: {
    provider: 'gemini' | 'vertex' | 'openai_compat';
    apiKey: string;
    baseUrl: string;
    vertexProject: string;
    vertexLocation: string;
    approvalPolicy: ApprovalPolicyMode;
    preferChinese: boolean;
  }) {
    const nextSdk = await api.updateSdkConfig(payload);
    setSdkStatus(nextSdk);
    await loadWorkspace(true);
  }

  const activeProjectForOverview =
    activeView.type === 'project'
      ? projects.find((p) => p.id === activeView.projectId) || null
      : null;

  const projectConversations = activeProjectForOverview
    ? conversations.filter((c) => c.uiProjectId === activeProjectForOverview.id)
    : [];

  const isStreamingActive = Boolean(activeConvId && streamingSessionId === activeConvId);

  return (
    <div
      className="h-screen w-screen overflow-hidden flex"
      style={{
        background: 'var(--ag-bg-canvas)',
        color: 'var(--ag-text-primary)',
      }}
    >
      {/* Left Navigation Sidebar */}
      {sidebarOpen ? (
        <Sidebar
          projects={projects}
          conversations={conversations}
          suggestions={suggestions}
          activeView={activeView}
          status={status}
          sdkStatus={sdkStatus}
          theme={theme}
          lang={lang}
          syncing={syncing}
          onSelectView={setActiveView}
          onCreateProject={() => {
            setEditingProject(null);
            setProjectModalOpen(true);
          }}
          onEditProject={(proj) => {
            setEditingProject(proj);
            setProjectModalOpen(true);
          }}
          onDeleteProject={handleDeleteProject}
          onMoveConversation={handleMoveConversation}
          onRenameConversation={handleRenameConversationPrompt}
          onUpdateConversationFlags={handleUpdateConversation}
          onDeleteConversation={handleDeleteConversation}
          onRefresh={() => loadWorkspace(false)}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onToggleLang={toggleLang}
          onOpenSettings={() => {
            setSettingsTab('sdk');
            setSettingsOpen(true);
          }}
          onOpenSmartGroup={() => setSmartGroupOpen(true)}
          onCollapseSidebar={() => setSidebarOpen(false)}
        />
      ) : (
        <div
          className="w-12 shrink-0 h-full border-r flex flex-col items-center py-3 gap-3"
          style={{
            background: 'var(--ag-bg-sidebar)',
            borderColor: 'var(--ag-border)',
          }}
        >
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            title="展开左侧导航 (⌘B)"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveView({ type: 'new', projectId: null })}
            className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-sm"
            title="新建会话"
          >
            <Sparkles className="w-4 h-4 text-white" />
          </button>
        </div>
      )}

      {/* Center Main Area */}
      <main className="flex-1 h-full flex min-w-0 relative">
        {activeView.type === 'project' && activeProjectForOverview ? (
          <ProjectOverview
            project={activeProjectForOverview}
            conversations={projectConversations}
            sdkStatus={sdkStatus}
            onEditProject={(proj) => {
              setEditingProject(proj);
              setProjectModalOpen(true);
            }}
            onOpenConversation={(id) => setActiveView({ type: 'conversation', conversationId: id })}
            onStartConversation={handleStartConversation}
            onRemoveFromProject={(cid) => handleMoveConversation(cid, null)}
            onToggleFlag={handleUpdateConversation}
            onOpenSdkSettings={() => {
              setSettingsTab('sdk');
              setSettingsOpen(true);
            }}
          />
        ) : activeView.type === 'all' || activeView.type === 'starred' ? (
          <ConversationListOverview
            mode={activeView.type}
            projects={projects}
            conversations={conversations}
            suggestions={suggestions}
            onOpenConversation={(id) => setActiveView({ type: 'conversation', conversationId: id })}
            onMoveConversation={handleMoveConversation}
            onOpenSmartGroup={() => setSmartGroupOpen(true)}
          />
        ) : (
          <ChatCanvas
            mode={activeView.type === 'conversation' ? 'conversation' : 'new'}
            projects={projects}
            defaultProjectId={activeView.type === 'new' ? activeView.projectId : null}
            conversation={detailConversation}
            transcript={detailTranscript}
            sdkStatus={sdkStatus}
            streamingMessage={isStreamingActive ? streamingMessage : null}
            isStreaming={isStreamingActive}
            pendingApprovals={pendingApprovals}
            pendingQuestions={pendingQuestions}
            loadingDetail={loadingDetail}
            auxOpen={auxOpen}
            onToggleAux={() => setAuxOpen((v) => !v)}
            onRefreshDetail={() => activeConvId && loadConversationDetail(activeConvId)}
            onStartConversation={handleStartConversation}
            onSendSdkMessage={handleSendSdkMessage}
            onCancelSdkTurn={handleCancelSdkTurn}
            onDecideApproval={handleDecideApproval}
            onAnswerQuestion={handleAnswerQuestion}
            onMoveConversation={handleMoveConversation}
            onUpdateConversation={handleUpdateConversation}
            onCreateProject={() => {
              setEditingProject(null);
              setProjectModalOpen(true);
            }}
            onOpenSdkSettings={() => {
              setSettingsTab('sdk');
              setSettingsOpen(true);
            }}
          />
        )}

        {/* Right Auxiliary Pane */}
        {activeView.type === 'conversation' && auxOpen && detailConversation && (
          <AuxPane
            conversation={detailConversation}
            projects={projects}
            transcript={detailTranscript}
            artifacts={detailArtifacts}
            onMoveConversation={handleMoveConversation}
            onUpdateTags={(cid, tags) => handleUpdateConversation(cid, { tags })}
            onArchiveConversation={(cid, archived) => handleUpdateConversation(cid, { archived })}
            onDeleteConversation={handleDeleteConversation}
          />
        )}
      </main>

      {/* Modals */}
      <ProjectModal
        open={projectModalOpen}
        editingProject={editingProject}
        onClose={() => setProjectModalOpen(false)}
        onSave={handleSaveProject}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        status={status}
        sdkStatus={sdkStatus}
        theme={theme}
        includeArchived={includeArchived}
        onClose={() => setSettingsOpen(false)}
        onSaveConnection={handleSaveConnection}
        onSaveSdkConfig={handleSaveSdkConfig}
        onToggleTheme={setTheme}
        onToggleArchived={setIncludeArchived}
      />

      <SmartGroupModal
        open={smartGroupOpen}
        suggestions={suggestions}
        onClose={() => setSmartGroupOpen(false)}
        onApply={handleApplySuggestion}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl text-xs font-medium text-white bg-slate-900/90 dark:bg-slate-100 dark:text-slate-900 shadow-lg backdrop-blur-sm">
          {toast}
        </div>
      )}
    </div>
  );
}
