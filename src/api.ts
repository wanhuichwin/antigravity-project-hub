import type {
  ApprovalPolicyMode,
  ArtifactItem,
  ConnectionStatus,
  Conversation,
  PendingApprovalRequest,
  PendingQuestionRequest,
  Project,
  SdkStatus,
  ToolCallItem,
  TranscriptData,
  TranscriptMessage,
  WorkspacePayload,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export interface StreamHandlers {
  onUserMessage?: (msg: TranscriptMessage) => void;
  onThoughtDelta?: (text: string) => void;
  onTextDelta?: (text: string) => void;
  onToolCall?: (tc: ToolCallItem) => void;
  onToolResult?: (res: { id: string; name: string; output: string; status: string }) => void;
  onApprovalRequired?: (req: PendingApprovalRequest) => void;
  onApprovalResolved?: (res: { requestId: string; allow: boolean }) => void;
  onQuestionRequired?: (req: PendingQuestionRequest) => void;
  onQuestionResolved?: (res: { requestId: string; cancelled: boolean }) => void;
  onTurnDone?: (payload: { message: TranscriptMessage; conversation?: Conversation }) => void;
  onError?: (message: string) => void;
}

export const api = {
  getWorkspace(includeArchived = false) {
    return request<WorkspacePayload>(
      `/api/workspace?includeArchived=${includeArchived ? 'true' : 'false'}`
    );
  },

  updateConnection(lsAddress: string, csrfToken: string) {
    return request<ConnectionStatus>('/api/connection', {
      method: 'POST',
      body: JSON.stringify({ lsAddress, csrfToken }),
    });
  },

  getSdkStatus() {
    return request<SdkStatus>('/api/sdk/status');
  },

  updateSdkConfig(payload: {
    provider?: 'gemini' | 'vertex' | 'openai_compat';
    apiKey?: string;
    baseUrl?: string;
    vertexProject?: string;
    vertexLocation?: string;
    approvalPolicy?: ApprovalPolicyMode;
    preferChinese?: boolean;
  }) {
    return request<SdkStatus>('/api/sdk/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resolveApproval(requestId: string, allow: boolean) {
    return request<{ ok: boolean }>(`/api/sdk/approvals/${encodeURIComponent(requestId)}`, {
      method: 'POST',
      body: JSON.stringify({ allow }),
    });
  },

  resolveQuestion(
    requestId: string,
    responses: { selectedOptionIds?: string[]; freeformResponse?: string; skipped?: boolean }[],
    cancelled = false
  ) {
    return request<{ ok: boolean }>(`/api/sdk/questions/${encodeURIComponent(requestId)}`, {
      method: 'POST',
      body: JSON.stringify({ responses, cancelled }),
    });
  },

  createProject(payload: {
    name: string;
    description?: string;
    color?: string;
    icon?: string;
    workspacePath?: string;
    nativeProjectId?: string;
    systemHint?: string;
  }) {
    return request<{ project: Project }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateProject(
    id: string,
    payload: Partial<
      Pick<Project, 'name' | 'description' | 'color' | 'icon' | 'workspacePath' | 'systemHint'>
    >
  ) {
    return request<{ project: Project }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteProject(id: string) {
    return request<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  applySuggestion(payload: {
    name: string;
    color: string;
    icon: string;
    nativeProjectId?: string;
    conversationIds: string[];
  }) {
    return request<{ project: Project }>('/api/projects/apply-suggestion', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getConversationDetail(id: string) {
    return request<{
      conversation: Conversation;
      transcript: TranscriptData;
      artifacts: ArtifactItem[];
      pending?: {
        approvals: PendingApprovalRequest[];
        questions: PendingQuestionRequest[];
      };
    }>(`/api/conversations/${encodeURIComponent(id)}`);
  },

  getArtifactContent(conversationId: string, filename: string) {
    return request<{ name: string; content: string }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/artifacts/${encodeURIComponent(filename)}`
    );
  },

  createConversation(payload: {
    title?: string;
    prompt: string;
    model?: string;
    uiProjectId?: string | null;
    tags?: string[];
    engine?: 'sdk' | 'app';
    approvalPolicy?: ApprovalPolicyMode;
    workspacePath?: string;
  }) {
    return request<{ conversation: Conversation; mode: string }>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async streamSdkMessage(
    conversationId: string,
    payload: {
      prompt: string;
      model?: string;
      approvalPolicy?: ApprovalPolicyMode;
      workspacePath?: string;
    },
    handlers: StreamHandlers,
    signal?: AbortSignal
  ): Promise<void> {
    const res = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `流式对话失败 (${res.status})`);
    }

    const reader = res.body?.getReader();
    if (!reader) return;

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const block of parts) {
        const lines = block.split('\n');
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) continue;
        let parsed: any = {};
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch {
          continue;
        }

        switch (eventName) {
          case 'user_message':
            handlers.onUserMessage?.(parsed.message);
            break;
          case 'thought_delta':
            handlers.onThoughtDelta?.(parsed.text || '');
            break;
          case 'text_delta':
            handlers.onTextDelta?.(parsed.text || '');
            break;
          case 'tool_call':
            handlers.onToolCall?.(parsed);
            break;
          case 'tool_result':
            handlers.onToolResult?.(parsed);
            break;
          case 'approval_required':
            handlers.onApprovalRequired?.(parsed);
            break;
          case 'approval_resolved':
            handlers.onApprovalResolved?.(parsed);
            break;
          case 'question_required':
            handlers.onQuestionRequired?.(parsed);
            break;
          case 'question_resolved':
            handlers.onQuestionResolved?.(parsed);
            break;
          case 'turn_done':
            handlers.onTurnDone?.(parsed);
            break;
          case 'error':
            handlers.onError?.(parsed.message || '执行出错');
            break;
        }
      }
    }
  },

  cancelSdkTurn(conversationId: string) {
    return request<{ cancelled: boolean }>(
      `/api/conversations/${encodeURIComponent(conversationId)}/cancel`,
      { method: 'POST' }
    );
  },

  updateConversation(
    id: string,
    payload: {
      uiProjectId?: string | null;
      title?: string;
      pinned?: boolean;
      starred?: boolean;
      archived?: boolean;
      tags?: string[];
      model?: string;
      approvalPolicy?: ApprovalPolicyMode;
      workspacePath?: string;
    }
  ) {
    return request<{ conversation?: Conversation; ok?: boolean }>(
      `/api/conversations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  deleteConversation(id: string) {
    return request<{ deleted: boolean }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
