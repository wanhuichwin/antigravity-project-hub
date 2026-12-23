import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  loadStore,
  listProjects,
  createProject,
  updateProject,
  deleteProject,
  reorderProjects,
  setAssignment,
  bulkAssign,
  createLocalConversation,
  updateLocalConversation,
  deleteLocalConversation,
  resolveConversationProjectId,
  buildGroupingSuggestions,
  PROJECT_COLORS,
  PROJECT_ICONS,
} from './projectStore.mjs';
import {
  getConnectionStatus,
  updateConnectionConfig,
  listAllLiveConversations,
  getLiveConversation,
  createLiveConversation,
  updateLiveConversation,
  deleteLiveConversation,
  readConversationTranscript,
  listConversationArtifacts,
  readConversationArtifact,
  scanBrainFallbackConversations,
} from './antigravityClient.mjs';
import {
  SDK_BASE_URL,
  ensureSdkRuntimeStarted,
  stopSdkRuntime,
  sdkRequest,
  getSdkStatus,
  listSdkSessions,
} from './sdkClient.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT || 3847);

const app = express();
app.use(cors());
app.use(express.json({ limit: '4mb' }));

// Health & connection status
app.get('/api/status', async (_req, res) => {
  try {
    const [status, sdkStatus] = await Promise.all([
      getConnectionStatus(),
      getSdkStatus(),
    ]);
    res.json({
      ...status,
      sdkStatus,
      colors: PROJECT_COLORS,
      icons: PROJECT_ICONS,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/connection', async (req, res) => {
  try {
    const { lsAddress, csrfToken } = req.body || {};
    const status = await updateConnectionConfig({ lsAddress, csrfToken });
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SDK config & interactive approval/question endpoints
app.get('/api/sdk/status', async (_req, res) => {
  res.json(await getSdkStatus());
});

app.post('/api/sdk/config', async (req, res) => {
  try {
    const updated = await sdkRequest('/sdk/config', {
      method: 'POST',
      body: JSON.stringify(req.body || {}),
    });
    res.json(updated);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/sdk/approvals/:requestId', async (req, res) => {
  try {
    const result = await sdkRequest(
      `/sdk/approvals/${encodeURIComponent(req.params.requestId)}`,
      {
        method: 'POST',
        body: JSON.stringify(req.body || {}),
      }
    );
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/sdk/questions/:requestId', async (req, res) => {
  try {
    const result = await sdkRequest(
      `/sdk/questions/${encodeURIComponent(req.params.requestId)}`,
      {
        method: 'POST',
        body: JSON.stringify(req.body || {}),
      }
    );
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Unified bootstrap/sync endpoint: projects + SDK sessions + App conversations + suggestions
app.get('/api/workspace', async (req, res) => {
  try {
    const includeArchived = req.query.includeArchived === 'true';
    const [store, status, sdkStatus, sdkSessions] = await Promise.all([
      loadStore(),
      getConnectionStatus(),
      getSdkStatus(),
      listSdkSessions(includeArchived),
    ]);

    let appConversations = [];
    let source = 'live';

    if (status.connected) {
      appConversations = await listAllLiveConversations({ includeArchived });
    } else {
      source = 'local_fallback';
      appConversations = await scanBrainFallbackConversations();
    }

    const taggedAppConvs = appConversations.map((c) => ({
      ...c,
      engine: 'app',
    }));

    const conversations = [...sdkSessions, ...taggedAppConvs];

    // Merge any legacy local-only offline conversations
    for (const localConv of store.localConversations) {
      if (!includeArchived && localConv.annotations?.archived) continue;
      if (!conversations.some((c) => c.id === localConv.id)) {
        conversations.push({ ...localConv, engine: 'local' });
      }
    }

    const enriched = conversations.map((c) => ({
      ...c,
      uiProjectId: resolveConversationProjectId(c, store.projects, store.assignments),
    }));

    enriched.sort((a, b) => {
      const timeA = a.state?.updateTime || a.metadata?.createTime || '';
      const timeB = b.state?.updateTime || b.metadata?.createTime || '';
      return timeB.localeCompare(timeA);
    });

    const suggestions = buildGroupingSuggestions(enriched, store.projects, store.assignments);

    res.json({
      status,
      sdkStatus,
      source,
      projects: store.projects,
      conversations: enriched,
      suggestions,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Projects CRUD
app.get('/api/projects', async (_req, res) => {
  try {
    const projects = await listProjects();
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const project = await createProject(req.body || {});
    res.status(201).json({ project });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/projects/reorder', async (req, res) => {
  try {
    const { orderedIds } = req.body || {};
    const projects = await reorderProjects(Array.isArray(orderedIds) ? orderedIds : []);
    res.json({ projects });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/projects/:id', async (req, res) => {
  try {
    const project = await updateProject(req.params.id, req.body || {});
    res.json({ project });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  try {
    const projectId = req.params.id;
    const { affectedConversationIds } = await deleteProject(projectId);

    // Clear SDK session project assignments
    const sdkConvs = await listSdkSessions(true);
    await Promise.allSettled(
      sdkConvs
        .filter((c) => c.uiProjectId === projectId)
        .map((c) =>
          sdkRequest(`/sdk/sessions/${encodeURIComponent(c.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ uiProjectId: null }),
          })
        )
    );

    // Clear native App conversationGroupId best-effort
    const status = await getConnectionStatus();
    if (status.connected) {
      const liveConvs = await listAllLiveConversations({ includeArchived: true });
      const toClear = new Set(affectedConversationIds.filter((id) => !id.startsWith('sdk_')));
      for (const c of liveConvs) {
        if (c.annotations?.conversationGroupId === projectId) {
          toClear.add(c.id);
        }
      }
      await Promise.allSettled(
        Array.from(toClear).map((cid) =>
          updateLiveConversation(cid, { conversationGroupId: '' })
        )
      );
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Apply smart grouping suggestion in one click
app.post('/api/projects/apply-suggestion', async (req, res) => {
  try {
    const { name, color, icon, nativeProjectId, conversationIds = [] } = req.body || {};
    const project = await createProject({
      name,
      color,
      icon,
      nativeProjectId,
      description: `智能归类创建的项目（包含 ${conversationIds.length} 个会话）`,
    });
    await bulkAssign(conversationIds, project.id);

    const status = await getConnectionStatus();
    await Promise.allSettled(
      conversationIds.map((cid) => {
        if (cid.startsWith('sdk_')) {
          return sdkRequest(`/sdk/sessions/${encodeURIComponent(cid)}`, {
            method: 'PATCH',
            body: JSON.stringify({ uiProjectId: project.id }),
          });
        }
        if (status.connected) {
          return updateLiveConversation(cid, { conversationGroupId: project.id });
        }
        return Promise.resolve();
      })
    );
    res.status(201).json({ project });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Conversations CRUD & Transcript (Hybrid: SDK + App)
app.get('/api/conversations/:id', async (req, res) => {
  try {
    const cid = req.params.id;
    const store = await loadStore();

    if (cid.startsWith('sdk_')) {
      const data = await sdkRequest(`/sdk/sessions/${encodeURIComponent(cid)}`);
      return res.json({
        ...data,
        conversation: {
          ...data.conversation,
          engine: 'sdk',
          uiProjectId: resolveConversationProjectId(
            data.conversation,
            store.projects,
            store.assignments
          ),
        },
      });
    }

    if (cid.startsWith('local_')) {
      const conversation = store.localConversations.find((c) => c.id === cid) || null;
      if (!conversation) {
        return res.status(404).json({ error: '会话不存在' });
      }
      return res.json({
        conversation: {
          ...conversation,
          engine: 'local',
          uiProjectId: resolveConversationProjectId(conversation, store.projects, store.assignments),
        },
        transcript: {
          messages: conversation.messages || [],
          timeline: [],
          totalSteps: (conversation.messages || []).length,
          source: 'local',
        },
        artifacts: [],
        pending: { approvals: [], questions: [] },
      });
    }

    const status = await getConnectionStatus();
    let conversation = null;
    if (status.connected) {
      try {
        conversation = await getLiveConversation(cid);
      } catch {
        // fallback below
      }
    }

    const [transcript, artifacts] = await Promise.all([
      readConversationTranscript(cid),
      listConversationArtifacts(cid),
    ]);

    if (!conversation) {
      conversation = {
        id: cid,
        metadata: { projectId: 'outside-of-project' },
        annotations: {
          title: transcript.messages[0]?.content?.slice(0, 48) || `会话 ${cid.slice(0, 8)}`,
        },
        state: {
          summary: transcript.messages[0]?.content || '',
          runState: 'RUN_STATE_IDLE',
          updateTime: transcript.messages.at(-1)?.timestamp || new Date().toISOString(),
        },
      };
    }

    res.json({
      conversation: {
        ...conversation,
        engine: 'app',
        uiProjectId: resolveConversationProjectId(conversation, store.projects, store.assignments),
      },
      transcript,
      artifacts,
      pending: { approvals: [], questions: [] },
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.get('/api/conversations/:id/artifacts/:filename', async (req, res) => {
  try {
    const data = await readConversationArtifact(req.params.id, req.params.filename);
    res.json(data);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.post('/api/conversations', async (req, res) => {
  try {
    const {
      title,
      prompt,
      model = 'gemini-4-neon-high',
      uiProjectId = '',
      tags = [],
      engine,
      approvalPolicy,
      workspacePath,
    } = req.body || {};
    const store = await loadStore();
    const project = store.projects.find((p) => p.id === uiProjectId) || null;

    const finalTags = Array.from(
      new Set([
        ...(Array.isArray(tags) ? tags : []),
        ...(project ? [project.name] : []),
      ])
    );

    const sdkStatus = await getSdkStatus();
    const targetEngine = engine || (sdkStatus.available && sdkStatus.ready ? 'sdk' : 'app');

    // Standalone SDK multi-turn session
    if (targetEngine === 'sdk') {
      const created = await sdkRequest('/sdk/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: title || '',
          prompt: prompt || '',
          model,
          uiProjectId: project?.id || null,
          workspacePath: workspacePath || project?.workspacePath || '',
          systemHint: project?.systemHint || '',
          approvalPolicy: approvalPolicy || '',
          tags: finalTags,
        }),
      });
      const conv = created.conversation;
      if (conv?.id && project) {
        await setAssignment(conv.id, project.id);
      }
      return res.status(201).json({
        conversation: {
          ...conv,
          engine: 'sdk',
          uiProjectId: project?.id || null,
        },
        mode: 'sdk',
      });
    }

    // Desktop App ConversationService session
    const status = await getConnectionStatus();
    const finalPrompt =
      project?.systemHint && prompt
        ? `[项目上下文: ${project.name}${project.workspacePath ? ` | 路径: ${project.workspacePath}` : ''}]\n${project.systemHint}\n\n---\n${prompt}`
        : prompt;

    if (status.connected) {
      const created = await createLiveConversation({
        title: title || undefined,
        model,
        tags: finalTags,
        prompt: finalPrompt,
        projectId: project?.nativeProjectId || undefined,
      });
      const conv = created.conversation || created;
      if (conv?.id && project) {
        await setAssignment(conv.id, project.id);
        await updateLiveConversation(conv.id, {
          conversationGroupId: project.id,
          ...(finalTags.length > 0 ? { tags: finalTags } : {}),
        }).catch(() => {});
      }
      return res.status(201).json({
        conversation: {
          ...conv,
          engine: 'app',
          uiProjectId: project?.id || null,
        },
        mode: 'live',
      });
    }

    const localConv = await createLocalConversation({
      title,
      prompt,
      model,
      projectId: project?.id || '',
      tags: finalTags,
    });
    res.status(201).json({
      conversation: {
        ...localConv,
        engine: 'local',
        uiProjectId: project?.id || null,
      },
      mode: 'local',
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Stream multi-turn message on an SDK session (SSE passthrough)
app.post('/api/conversations/:id/messages', async (req, res) => {
  const cid = req.params.id;
  if (!cid.startsWith('sdk_')) {
    return res.status(400).json({ error: '仅 SDK 独立会话支持同会话多轮流式续聊' });
  }

  try {
    const upstream = await fetch(
      `${SDK_BASE_URL}/sdk/sessions/${encodeURIComponent(cid)}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body || {}),
      }
    );

    if (!upstream.ok) {
      const text = await upstream.text();
      let detail = `SDK 请求失败 (${upstream.status})`;
      try {
        const parsed = JSON.parse(text);
        detail = parsed.detail || parsed.error || detail;
      } catch {
        if (text) detail = text;
      }
      return res.status(upstream.status).json({ error: detail });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const reader = upstream.body?.getReader();
    if (!reader) {
      res.end();
      return;
    }

    req.on('close', () => {
      reader.cancel().catch(() => {});
    });

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`event: error\ndata: ${JSON.stringify({ message: err.message })}\n\n`);
      res.end();
    }
  }
});

app.post('/api/conversations/:id/cancel', async (req, res) => {
  try {
    const cid = req.params.id;
    if (!cid.startsWith('sdk_')) {
      return res.json({ cancelled: false });
    }
    const result = await sdkRequest(`/sdk/sessions/${encodeURIComponent(cid)}/cancel`, {
      method: 'POST',
    });
    res.json(result);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.patch('/api/conversations/:id', async (req, res) => {
  try {
    const cid = req.params.id;
    const { uiProjectId, title, pinned, starred, archived, tags, model, approvalPolicy, workspacePath } =
      req.body || {};

    if (uiProjectId !== undefined) {
      await setAssignment(cid, uiProjectId || null);
    }

    if (cid.startsWith('sdk_')) {
      const patch = {};
      if (title !== undefined) patch.title = title;
      if (pinned !== undefined) patch.pinned = Boolean(pinned);
      if (starred !== undefined) patch.starred = Boolean(starred);
      if (archived !== undefined) patch.archived = Boolean(archived);
      if (Array.isArray(tags)) patch.tags = tags;
      if (uiProjectId !== undefined) patch.uiProjectId = uiProjectId || null;
      if (model !== undefined) patch.model = model;
      if (approvalPolicy !== undefined) patch.approvalPolicy = approvalPolicy;
      if (workspacePath !== undefined) patch.workspacePath = workspacePath;

      const updated = await sdkRequest(`/sdk/sessions/${encodeURIComponent(cid)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      return res.json(updated);
    }

    const annotations = {};
    if (title !== undefined) annotations.title = title;
    if (pinned !== undefined) annotations.pinned = Boolean(pinned);
    if (starred !== undefined) annotations.starred = Boolean(starred);
    if (archived !== undefined) annotations.archived = Boolean(archived);
    if (Array.isArray(tags)) annotations.tags = tags;
    if (uiProjectId !== undefined) {
      annotations.conversationGroupId = uiProjectId || '';
    }

    if (cid.startsWith('local_')) {
      const updated = await updateLocalConversation(cid, annotations);
      if (!updated) return res.status(404).json({ error: '会话不存在' });
      return res.json({ conversation: { ...updated, engine: 'local', uiProjectId: uiProjectId ?? null } });
    }

    const status = await getConnectionStatus();
    if (status.connected && Object.keys(annotations).length > 0) {
      const updated = await updateLiveConversation(cid, annotations);
      const store = await loadStore();
      return res.json({
        conversation: {
          ...updated,
          engine: 'app',
          uiProjectId: resolveConversationProjectId(updated, store.projects, store.assignments),
        },
      });
    }

    res.json({ ok: true, id: cid, uiProjectId: uiProjectId ?? null });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.delete('/api/conversations/:id', async (req, res) => {
  try {
    const cid = req.params.id;
    await setAssignment(cid, null);
    if (cid.startsWith('sdk_')) {
      await sdkRequest(`/sdk/sessions/${encodeURIComponent(cid)}`, { method: 'DELETE' });
      return res.json({ deleted: true });
    }
    if (cid.startsWith('local_')) {
      await deleteLocalConversation(cid);
      return res.json({ deleted: true });
    }
    const status = await getConnectionStatus();
    if (status.connected) {
      await deleteLiveConversation(cid);
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// Serve built SPA in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

process.on('SIGINT', () => {
  stopSdkRuntime();
  process.exit(0);
});
process.on('SIGTERM', () => {
  stopSdkRuntime();
  process.exit(0);
});

app.listen(PORT, '127.0.0.1', async () => {
  const sdkUp = await ensureSdkRuntimeStarted();
  const [status, sdkStatus] = await Promise.all([
    getConnectionStatus(),
    getSdkStatus(),
  ]);
  console.log(`\n🚀 Antigravity Projects UI server running at http://127.0.0.1:${PORT}`);
  console.log(
    `   Python SDK Runtime: ${sdkUp ? (sdkStatus.ready ? 'Ready (Standalone Multi-Turn + Approvals)' : 'Running (API Key needed in Settings)') : 'Unavailable'}`
  );
  console.log(
    `   Desktop App LS:     ${status.connected ? `Connected (${status.lsAddress})` : `Standalone / Fallback (${status.mode})`}\n`
  );
});
