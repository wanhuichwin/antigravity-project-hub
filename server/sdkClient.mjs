import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SDK_PORT = Number(process.env.SDK_PORT || 3848);
export const SDK_BASE_URL = `http://127.0.0.1:${SDK_PORT}`;

let childProcess = null;

function findPythonBinary() {
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(ROOT_DIR, '.venv', 'Scripts', 'python.exe'),
          path.join(ROOT_DIR, '.venv', 'bin', 'python'),
        ]
      : [
          path.join(ROOT_DIR, '.venv', 'bin', 'python'),
          path.join(ROOT_DIR, '.venv', 'Scripts', 'python.exe'),
        ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

export async function isSdkRuntimeUp() {
  try {
    const res = await fetch(`${SDK_BASE_URL}/sdk/status`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function ensureSdkRuntimeStarted() {
  if (await isSdkRuntimeUp()) {
    return true;
  }

  const pyBin = findPythonBinary();
  const scriptPath = path.join(__dirname, 'sdk_runtime.py');
  if (!fs.existsSync(scriptPath)) {
    return false;
  }

  childProcess = spawn(pyBin, [scriptPath], {
    cwd: ROOT_DIR,
    env: { ...process.env, SDK_PORT: String(SDK_PORT), PYTHONUNBUFFERED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  childProcess.stdout?.on('data', (chunk) => {
    process.stdout.write(`[sdk] ${chunk}`);
  });
  childProcess.stderr?.on('data', (chunk) => {
    process.stderr.write(`[sdk] ${chunk}`);
  });
  childProcess.on('exit', () => {
    childProcess = null;
  });

  // Wait up to 8 seconds for uvicorn to become healthy
  for (let i = 0; i < 40; i++) {
    if (await isSdkRuntimeUp()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

export function stopSdkRuntime() {
  if (childProcess && !childProcess.killed) {
    childProcess.kill('SIGTERM');
    childProcess = null;
  }
}

export async function sdkRequest(pathname, options = {}) {
  const res = await fetch(`${SDK_BASE_URL}${pathname}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(json.detail || json.error || `SDK Runtime error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function getSdkStatus() {
  try {
    return await sdkRequest('/sdk/status');
  } catch (err) {
    return {
      available: false,
      ready: false,
      error: err?.message || 'Python SDK 运行时未启动',
      provider: 'gemini',
      hasApiKey: false,
      baseUrl: '',
      vertexProject: '',
      vertexLocation: 'us-central1',
      approvalPolicy: 'safe_defaults',
      preferChinese: true,
      activeSessions: 0,
      pendingApprovals: 0,
      pendingQuestions: 0,
    };
  }
}

export async function listSdkSessions(includeArchived = false) {
  try {
    const data = await sdkRequest(
      `/sdk/sessions?includeArchived=${includeArchived ? 'true' : 'false'}`
    );
    return Array.isArray(data.conversations) ? data.conversations : [];
  } catch {
    return [];
  }
}
