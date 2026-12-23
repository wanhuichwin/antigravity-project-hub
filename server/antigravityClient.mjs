import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseTranscriptJsonl } from './transcriptParser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONNECTION_FILE = path.resolve(__dirname, '../data/connection.json');
const BRAIN_DIR =
  process.env.ANTIGRAVITY_BRAIN_DIR ||
  path.join(os.homedir(), '.gemini', 'antigravity', 'brain');

let runtimeConfig = {
  lsAddress: process.env.ANTIGRAVITY_LS_ADDRESS || '',
  csrfToken: process.env.ANTIGRAVITY_CSRF_TOKEN || '',
};

async function loadSavedConnection() {
  if (runtimeConfig.lsAddress && runtimeConfig.csrfToken) {
    return runtimeConfig;
  }
  try {
    const raw = await fs.readFile(CONNECTION_FILE, 'utf8');
    const saved = JSON.parse(raw);
    if (!runtimeConfig.lsAddress && saved.lsAddress) {
      runtimeConfig.lsAddress = saved.lsAddress;
    }
    if (!runtimeConfig.csrfToken && saved.csrfToken) {
      runtimeConfig.csrfToken = saved.csrfToken;
    }
  } catch {
    // No saved connection file
  }
  return runtimeConfig;
}

export async function updateConnectionConfig({ lsAddress, csrfToken }) {
  runtimeConfig = {
    lsAddress: String(lsAddress || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''),
    csrfToken: String(csrfToken || '').trim(),
  };
  await fs.mkdir(path.dirname(CONNECTION_FILE), { recursive: true });
  await fs.writeFile(CONNECTION_FILE, JSON.stringify(runtimeConfig, null, 2), 'utf8');
  return getConnectionStatus();
}

export async function getConnectionConfig() {
  return loadSavedConnection();
}

async function callConversationService(method, payload = {}) {
  const cfg = await loadSavedConnection();
  if (!cfg.lsAddress || !cfg.csrfToken) {
    const err = new Error('Antigravity Language Server 未配置连接地址或 CSRF Token');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }

  const url = `http://${cfg.lsAddress}/product.v1.ConversationService/${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': cfg.csrfToken,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const err = new Error(json.message || `Antigravity API error (${res.status})`);
      err.status = res.status;
      err.details = json;
      throw err;
    }

    return json;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getConnectionStatus() {
  const cfg = await loadSavedConnection();
  const hasBrainDir = await fs
    .access(BRAIN_DIR)
    .then(() => true)
    .catch(() => false);

  if (!cfg.lsAddress || !cfg.csrfToken) {
    return {
      connected: false,
      mode: hasBrainDir ? 'local_brain' : 'offline',
      lsAddress: cfg.lsAddress || '',
      hasToken: Boolean(cfg.csrfToken),
      brainDir: BRAIN_DIR,
      hasBrainDir,
      error: '未设置 ANTIGRAVITY_LS_ADDRESS / ANTIGRAVITY_CSRF_TOKEN',
    };
  }

  try {
    await callConversationService('ListConversations', { pageSize: 1, includeArchived: false });
    return {
      connected: true,
      mode: 'live',
      lsAddress: cfg.lsAddress,
      hasToken: true,
      brainDir: BRAIN_DIR,
      hasBrainDir,
      error: null,
    };
  } catch (err) {
    return {
      connected: false,
      mode: hasBrainDir ? 'local_brain' : 'offline',
      lsAddress: cfg.lsAddress,
      hasToken: Boolean(cfg.csrfToken),
      brainDir: BRAIN_DIR,
      hasBrainDir,
      error: err?.message || '无法连接本机 Antigravity 服务',
    };
  }
}

export async function listAllLiveConversations({ includeArchived = false, maxPages = 4 } = {}) {
  const all = [];
  let pageToken = '';

  for (let i = 0; i < maxPages; i++) {
    const body = { pageSize: 100, includeArchived };
    if (pageToken) body.pageToken = pageToken;
    const data = await callConversationService('ListConversations', body);
    if (Array.isArray(data.conversations)) {
      all.push(...data.conversations);
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return all;
}

export async function getLiveConversation(conversationId) {
  return callConversationService('GetConversation', { conversationId });
}

export async function createLiveConversation({
  title,
  model,
  tags,
  prompt,
  projectId,
  environmentId,
}) {
  const payload = {};
  if (title) payload.title = title;
  if (model) payload.model = model;
  if (Array.isArray(tags) && tags.length > 0) payload.tags = tags;
  if (prompt && String(prompt).trim()) {
    payload.prompt = [{ text: String(prompt).trim() }];
  }
  if (projectId && projectId !== 'outside-of-project') {
    payload.projectId = projectId;
    if (environmentId) payload.environmentId = environmentId;
  }
  return callConversationService('CreateConversation', payload);
}

export async function updateLiveConversation(conversationId, annotations) {
  return callConversationService('UpdateConversation', {
    conversationId,
    annotations,
  });
}

export async function deleteLiveConversation(conversationId) {
  return callConversationService('DeleteConversation', { conversationId });
}

function isSafeConversationId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}

export async function readConversationTranscript(conversationId) {
  if (!isSafeConversationId(conversationId)) {
    return { messages: [], timeline: [], totalSteps: 0, source: 'none' };
  }
  const transcriptPath = path.join(
    BRAIN_DIR,
    conversationId,
    '.system_generated',
    'logs',
    'transcript.jsonl'
  );
  try {
    const raw = await fs.readFile(transcriptPath, 'utf8');
    const parsed = parseTranscriptJsonl(raw);
    return { ...parsed, source: 'transcript.jsonl' };
  } catch {
    return { messages: [], timeline: [], totalSteps: 0, source: 'none' };
  }
}

export async function listConversationArtifacts(conversationId) {
  if (!isSafeConversationId(conversationId)) return [];
  const convDir = path.join(BRAIN_DIR, conversationId);
  try {
    const entries = await fs.readdir(convDir, { withFileTypes: true });
    const artifacts = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'scratch' || entry.name === 'browser_sandbox') {
        continue;
      }
      if (entry.isFile()) {
        const fullPath = path.join(convDir, entry.name);
        const stat = await fs.stat(fullPath);
        artifacts.push({
          name: entry.name,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
          isMarkdown: entry.name.endsWith('.md'),
        });
      }
    }
    return artifacts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

export async function readConversationArtifact(conversationId, filename) {
  if (!isSafeConversationId(conversationId)) {
    throw new Error('Invalid conversation ID');
  }
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.startsWith('.')) {
    throw new Error('Invalid filename');
  }
  const fullPath = path.join(BRAIN_DIR, conversationId, filename);
  const content = await fs.readFile(fullPath, 'utf8');
  return { name: filename, content };
}

export async function scanBrainFallbackConversations() {
  try {
    const entries = await fs.readdir(BRAIN_DIR, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !isSafeConversationId(entry.name)) continue;
      const tPath = path.join(BRAIN_DIR, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const stat = await fs.stat(tPath);
        const raw = await fs.readFile(tPath, 'utf8');
        const firstLine = raw.split('\n').find((l) => l.trim());
        let summary = '';
        let createTime = stat.birthtime.toISOString();
        if (firstLine) {
          const parsed = parseTranscriptJsonl(firstLine);
          if (parsed.messages[0]) {
            summary = parsed.messages[0].content;
            if (parsed.messages[0].timestamp) createTime = parsed.messages[0].timestamp;
          }
        }
        results.push({
          id: entry.name,
          metadata: {
            createTime,
            projectId: 'outside-of-project',
            rootConversationId: entry.name,
          },
          annotations: {
            title: summary ? summary.slice(0, 48) : `会话 ${entry.name.slice(0, 8)}`,
          },
          state: {
            summary,
            runState: 'RUN_STATE_IDLE',
            updateTime: stat.mtime.toISOString(),
          },
        });
      } catch {
        // Ignore directories without transcript
      }
    }
    return results.sort((a, b) =>
      (b.state?.updateTime || '').localeCompare(a.state?.updateTime || '')
    );
  } catch {
    return [];
  }
}
