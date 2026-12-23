export interface Project {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  workspacePath: string;
  nativeProjectId: string;
  systemHint: string;
  notes?: string;
  pinnedFiles?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMetadata {
  createTime?: string;
  projectId?: string;
  environmentId?: string;
  parentConversationId?: string;
  rootConversationId?: string;
  tags?: string[];
}

export interface ConversationAnnotations {
  title?: string;
  tags?: string[];
  archived?: boolean;
  pinned?: boolean;
  starred?: boolean;
  conversationGroupId?: string;
}

export interface ConversationState {
  summary?: string;
  runState?: 'RUN_STATE_IDLE' | 'RUN_STATE_RUNNING' | 'RUN_STATE_CANCELLING' | string;
  updateTime?: string;
}

export type ApprovalPolicyMode = 'safe_defaults' | 'confirm_run_command' | 'allow_all';

export interface Conversation {
  id: string;
  engine?: 'sdk' | 'app' | 'local';
  model?: string;
  workspacePath?: string;
  approvalPolicy?: ApprovalPolicyMode | string;
  isLocalOnly?: boolean;
  metadata?: ConversationMetadata;
  annotations?: ConversationAnnotations;
  state?: ConversationState;
  uiProjectId: string | null;
}

export interface ToolCallItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
  output: string;
  status: 'running' | 'done' | 'error' | string;
  timestamp: string | null;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  toolCalls?: ToolCallItem[];
  model?: string;
  timestamp: string | null;
  tokens?: {
    input: number;
    output: number;
    cacheRead: number;
  };
  stepIndex?: number;
}

export interface TimelineItem {
  stepIndex?: number;
  type: string;
  name: string;
  timestamp: string | null;
}

export interface TranscriptData {
  messages: TranscriptMessage[];
  timeline: TimelineItem[];
  totalSteps: number;
  source: string;
}

export interface ArtifactItem {
  name: string;
  size: number;
  updatedAt: string;
  isMarkdown: boolean;
}

export interface ConnectionStatus {
  connected: boolean;
  mode: 'live' | 'local_brain' | 'offline';
  lsAddress: string;
  hasToken: boolean;
  brainDir?: string;
  hasBrainDir?: boolean;
  error: string | null;
}

export interface SdkStatus {
  available: boolean;
  ready: boolean;
  error: string | null;
  provider: 'gemini' | 'vertex' | 'openai_compat';
  hasApiKey: boolean;
  baseUrl: string;
  vertexProject: string;
  vertexLocation: string;
  approvalPolicy: ApprovalPolicyMode;
  preferChinese: boolean;
  activeSessions: number;
  pendingApprovals: number;
  pendingQuestions: number;
}

export interface PendingApprovalRequest {
  requestId: string;
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
  createdAt?: string;
  resolved?: 'allowed' | 'denied';
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface QuestionEntry {
  question: string;
  isMultiSelect: boolean;
  options: QuestionOption[];
}

export interface PendingQuestionRequest {
  requestId: string;
  sessionId: string;
  questions: QuestionEntry[];
  createdAt?: string;
  resolved?: boolean;
}

export interface GroupingSuggestion {
  key: string;
  suggestedName: string;
  reason: string;
  nativeProjectId: string;
  color: string;
  icon: string;
  conversations: { id: string; title: string }[];
}

export interface WorkspacePayload {
  status: ConnectionStatus;
  sdkStatus?: SdkStatus;
  source: string;
  projects: Project[];
  conversations: Conversation[];
  suggestions: GroupingSuggestion[];
}

export type ActiveView =
  | { type: 'new'; projectId: string | null }
  | { type: 'project'; projectId: string }
  | { type: 'conversation'; conversationId: string }
  | { type: 'all' }
  | { type: 'starred' };
