import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');

const DEFAULT_DATA = {
  projects: [],
  assignments: {},
  localConversations: [],
  preferences: {
    expandedProjectIds: [],
    unassignedExpanded: true,
  },
};

export const PROJECT_COLORS = [
  '#2563eb', // Cobalt Blue
  '#6366f1', // Indigo
  '#8b5cf6', // Violet
  '#ec4899', // Rose
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Amber
  '#10b981', // Emerald
  '#14b8a6', // Teal
  '#06b6d4', // Cyan
  '#64748b', // Slate
];

export const PROJECT_ICONS = [
  'folder',
  'rocket',
  'cpu',
  'code',
  'layers',
  'sparkles',
  'terminal',
  'book',
  'globe',
  'shield',
  'database',
  'briefcase',
];

async function ensureDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function loadStore() {
  await ensureDataDir();
  try {
    const raw = await fs.readFile(PROJECTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      assignments: parsed.assignments && typeof parsed.assignments === 'object' ? parsed.assignments : {},
      localConversations: Array.isArray(parsed.localConversations) ? parsed.localConversations : [],
      preferences: {
        ...DEFAULT_DATA.preferences,
        ...(parsed.preferences || {}),
      },
    };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      await saveStore(DEFAULT_DATA);
      return structuredClone(DEFAULT_DATA);
    }
    throw err;
  }
}

export async function saveStore(store) {
  await ensureDataDir();
  const tmpFile = `${PROJECTS_FILE}.tmp`;
  await fs.writeFile(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tmpFile, PROJECTS_FILE);
}

export async function listProjects() {
  const store = await loadStore();
  return store.projects;
}

export async function createProject({
  name,
  description = '',
  color = PROJECT_COLORS[0],
  icon = 'folder',
  workspacePath = '',
  nativeProjectId = '',
  systemHint = '',
}) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    throw new Error('项目名称不能为空');
  }
  const store = await loadStore();
  const now = new Date().toISOString();
  const project = {
    id: `proj_${crypto.randomBytes(6).toString('hex')}`,
    name: trimmed,
    description: String(description || '').trim(),
    color: color || PROJECT_COLORS[store.projects.length % PROJECT_COLORS.length],
    icon: PROJECT_ICONS.includes(icon) ? icon : 'folder',
    workspacePath: String(workspacePath || '').trim(),
    nativeProjectId: String(nativeProjectId || '').trim(),
    systemHint: String(systemHint || '').trim(),
    createdAt: now,
    updatedAt: now,
  };
  store.projects.push(project);
  await saveStore(store);
  return project;
}

export async function updateProject(projectId, patch) {
  const store = await loadStore();
  const idx = store.projects.findIndex((p) => p.id === projectId);
  if (idx === -1) {
    throw new Error('项目不存在');
  }
  const current = store.projects[idx];
  const updated = {
    ...current,
    ...(patch.name !== undefined ? { name: String(patch.name).trim() || current.name } : {}),
    ...(patch.description !== undefined ? { description: String(patch.description).trim() } : {}),
    ...(patch.color !== undefined ? { color: String(patch.color) } : {}),
    ...(patch.icon !== undefined && PROJECT_ICONS.includes(patch.icon) ? { icon: patch.icon } : {}),
    ...(patch.workspacePath !== undefined ? { workspacePath: String(patch.workspacePath).trim() } : {}),
    ...(patch.nativeProjectId !== undefined ? { nativeProjectId: String(patch.nativeProjectId).trim() } : {}),
    ...(patch.systemHint !== undefined ? { systemHint: String(patch.systemHint).trim() } : {}),
    updatedAt: new Date().toISOString(),
  };
  store.projects[idx] = updated;
  await saveStore(store);
  return updated;
}

export async function deleteProject(projectId) {
  const store = await loadStore();
  const existed = store.projects.some((p) => p.id === projectId);
  if (!existed) {
    throw new Error('项目不存在');
  }
  store.projects = store.projects.filter((p) => p.id !== projectId);
  const affectedConversationIds = [];
  for (const [convId, pid] of Object.entries(store.assignments)) {
    if (pid === projectId) {
      delete store.assignments[convId];
      affectedConversationIds.push(convId);
    }
  }
  await saveStore(store);
  return { deleted: true, affectedConversationIds };
}

export async function reorderProjects(orderedIds) {
  const store = await loadStore();
  const byId = new Map(store.projects.map((p) => [p.id, p]));
  const next = [];
  for (const id of orderedIds) {
    if (byId.has(id)) {
      next.push(byId.get(id));
      byId.delete(id);
    }
  }
  for (const rest of byId.values()) {
    next.push(rest);
  }
  store.projects = next;
  await saveStore(store);
  return next;
}

export async function setAssignment(conversationId, projectId) {
  const store = await loadStore();
  if (!projectId) {
    delete store.assignments[conversationId];
  } else {
    store.assignments[conversationId] = projectId;
  }
  await saveStore(store);
  return store.assignments;
}

export async function bulkAssign(conversationIds, projectId) {
  const store = await loadStore();
  for (const cid of conversationIds) {
    if (!projectId) {
      delete store.assignments[cid];
    } else {
      store.assignments[cid] = projectId;
    }
  }
  await saveStore(store);
  return store.assignments;
}

export async function createLocalConversation({ title, prompt, model, projectId, tags = [] }) {
  const store = await loadStore();
  const id = `local_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const conv = {
    id,
    isLocalOnly: true,
    metadata: {
      createTime: now,
      projectId: 'outside-of-project',
      rootConversationId: id,
      tags,
    },
    annotations: {
      title: title || (prompt ? prompt.slice(0, 40) : '未命名会话'),
      tags,
      archived: false,
      pinned: false,
      starred: false,
      conversationGroupId: projectId || '',
    },
    state: {
      summary: prompt || '',
      runState: 'RUN_STATE_IDLE',
      updateTime: now,
    },
    messages: prompt
      ? [
          {
            id: `msg_${Date.now()}_u`,
            role: 'user',
            content: prompt,
            timestamp: now,
          },
          {
            id: `msg_${Date.now()}_a`,
            role: 'assistant',
            content:
              '当前处于本地离线模式（未检测到运行中的 Antigravity Language Server 连接）。\n\n请在左下角 **设置** 中填入 `ANTIGRAVITY_LS_ADDRESS` 和 `ANTIGRAVITY_CSRF_TOKEN`（或通过 Antigravity 终端运行启动脚本），即可直接驱动本机 Antigravity 实时创建并执行对话。',
            model: model || 'flash',
            timestamp: now,
          },
        ]
      : [],
  };
  store.localConversations.unshift(conv);
  if (projectId) {
    store.assignments[id] = projectId;
  }
  await saveStore(store);
  return conv;
}

export async function updateLocalConversation(conversationId, annotations) {
  const store = await loadStore();
  const conv = store.localConversations.find((c) => c.id === conversationId);
  if (!conv) return null;
  conv.annotations = {
    ...conv.annotations,
    ...annotations,
  };
  conv.state.updateTime = new Date().toISOString();
  if (annotations.conversationGroupId !== undefined) {
    if (annotations.conversationGroupId) {
      store.assignments[conversationId] = annotations.conversationGroupId;
    } else {
      delete store.assignments[conversationId];
    }
  }
  await saveStore(store);
  return conv;
}

export async function deleteLocalConversation(conversationId) {
  const store = await loadStore();
  const prevLen = store.localConversations.length;
  store.localConversations = store.localConversations.filter((c) => c.id !== conversationId);
  delete store.assignments[conversationId];
  await saveStore(store);
  return store.localConversations.length < prevLen;
}

export function resolveConversationProjectId(conversation, projects, assignments) {
  const projectIds = new Set(projects.map((p) => p.id));
  const groupId = conversation?.annotations?.conversationGroupId;
  if (groupId && projectIds.has(groupId)) {
    return groupId;
  }
  const assigned = assignments?.[conversation.id];
  if (assigned && projectIds.has(assigned)) {
    return assigned;
  }
  const nativePid = conversation?.metadata?.projectId;
  if (nativePid && nativePid !== 'outside-of-project') {
    const matched = projects.find((p) => p.nativeProjectId === nativePid);
    if (matched) return matched.id;
  }
  return null;
}

export function buildGroupingSuggestions(conversations, projects, assignments) {
  const unassigned = conversations.filter(
    (c) => !resolveConversationProjectId(c, projects, assignments) && !c.annotations?.archived
  );

  const buckets = new Map();

  for (const conv of unassigned) {
    const title = conv.annotations?.title || conv.state?.summary || '';
    const tags = [
      ...(conv.annotations?.tags || []),
      ...(conv.metadata?.tags || []),
    ].filter(Boolean);
    const nativePid = conv.metadata?.projectId;

    let key = null;
    let label = null;
    let reason = '';
    let nativeProjectId = '';

    if (nativePid && nativePid !== 'outside-of-project') {
      key = `native:${nativePid}`;
      label = title ? `${title.slice(0, 14)} (工作区)` : `工作区 ${nativePid.slice(0, 8)}`;
      reason = `来自 Antigravity 原生项目 (${nativePid.slice(0, 8)}…)`;
      nativeProjectId = nativePid;
    } else if (tags.length > 0) {
      const primaryTag = tags[0];
      key = `tag:${primaryTag.toLowerCase()}`;
      label = primaryTag;
      reason = `按会话标签「${primaryTag}」自动聚合`;
    } else if (title.includes(' - ')) {
      const prefix = title.split(' - ')[0].trim();
      if (prefix.length >= 2 && prefix.length <= 24) {
        key = `prefix:${prefix.toLowerCase()}`;
        label = prefix;
        reason = `按标题前缀「${prefix}」识别`;
      }
    }

    if (key) {
      if (!buckets.has(key)) {
        buckets.set(key, {
          key,
          suggestedName: label,
          reason,
          nativeProjectId,
          color: PROJECT_COLORS[(projects.length + buckets.size) % PROJECT_COLORS.length],
          icon: nativeProjectId ? 'code' : 'layers',
          conversations: [],
        });
      }
      buckets.get(key).conversations.push({
        id: conv.id,
        title: conv.annotations?.title || conv.state?.summary?.slice(0, 50) || conv.id,
      });
    }
  }

  return Array.from(buckets.values()).sort(
    (a, b) => b.conversations.length - a.conversations.length
  );
}
