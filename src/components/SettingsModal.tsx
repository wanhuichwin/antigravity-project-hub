import React, { useState, useEffect } from 'react';
import {
  X,
  Wifi,
  WifiOff,
  RefreshCw,
  Sun,
  Moon,
  Archive,
  Cpu,
  ShieldCheck,
  KeyRound,
  Languages,
} from 'lucide-react';
import type { ApprovalPolicyMode, ConnectionStatus, SdkStatus } from '../types';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'sdk' | 'desktop';
  status: ConnectionStatus | null;
  sdkStatus: SdkStatus | null;
  theme: 'light' | 'dark';
  includeArchived: boolean;
  onClose: () => void;
  onSaveConnection: (lsAddress: string, csrfToken: string) => Promise<void>;
  onSaveSdkConfig: (payload: {
    provider: 'gemini' | 'vertex' | 'openai_compat';
    apiKey: string;
    baseUrl: string;
    vertexProject: string;
    vertexLocation: string;
    approvalPolicy: ApprovalPolicyMode;
    preferChinese: boolean;
  }) => Promise<void>;
  onToggleTheme: (next: 'light' | 'dark') => void;
  onToggleArchived: (next: boolean) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'sdk',
  status,
  sdkStatus,
  theme,
  includeArchived,
  onClose,
  onSaveConnection,
  onSaveSdkConfig,
  onToggleTheme,
  onToggleArchived,
}) => {
  const [tab, setTab] = useState<'sdk' | 'desktop'>(initialTab);

  // SDK config state
  const [provider, setProvider] = useState<'gemini' | 'vertex' | 'openai_compat'>('gemini');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [vertexProject, setVertexProject] = useState('');
  const [vertexLocation, setVertexLocation] = useState('us-central1');
  const [approvalPolicy, setApprovalPolicy] = useState<ApprovalPolicyMode>('safe_defaults');
  const [preferChinese, setPreferChinese] = useState(true);
  const [savingSdk, setSavingSdk] = useState(false);
  const [sdkMsg, setSdkMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Desktop LS config state
  const [lsAddress, setLsAddress] = useState('');
  const [csrfToken, setCsrfToken] = useState('');
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setProvider(sdkStatus?.provider || 'gemini');
    setApiKey('');
    setBaseUrl(sdkStatus?.baseUrl || '');
    setVertexProject(sdkStatus?.vertexProject || '');
    setVertexLocation(sdkStatus?.vertexLocation || 'us-central1');
    setApprovalPolicy(sdkStatus?.approvalPolicy || 'safe_defaults');
    setPreferChinese(sdkStatus?.preferChinese ?? true);
    setSdkMsg(null);

    setLsAddress(status?.lsAddress || '');
    setCsrfToken('');
    setMsg(null);
  }, [open, initialTab, status, sdkStatus]);

  if (!open) return null;

  async function handleSaveSdk(e: React.FormEvent) {
    e.preventDefault();
    setSavingSdk(true);
    setSdkMsg(null);
    try {
      await onSaveSdkConfig({
        provider,
        apiKey: apiKey.trim() ? apiKey.trim() : sdkStatus?.hasApiKey ? '__KEEP__' : '',
        baseUrl: baseUrl.trim(),
        vertexProject: vertexProject.trim(),
        vertexLocation: vertexLocation.trim() || 'us-central1',
        approvalPolicy,
        preferChinese,
      });
      setApiKey('');
      setSdkMsg({ type: 'ok', text: 'SDK 独立引擎配置已保存并立即生效' });
    } catch (err: any) {
      setSdkMsg({ type: 'err', text: err?.message || '保存失败' });
    } finally {
      setSavingSdk(false);
    }
  }

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    if (!lsAddress.trim() || !csrfToken.trim()) {
      setMsg({ type: 'err', text: '请同时填写本机地址与 CSRF Token' });
      return;
    }
    setTesting(true);
    setMsg(null);
    try {
      await onSaveConnection(lsAddress.trim(), csrfToken.trim());
      setMsg({ type: 'ok', text: '连接配置已更新并重新检测状态' });
    } catch (err: any) {
      setMsg({ type: 'err', text: err?.message || '更新失败' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        style={{
          background: 'var(--ag-bg-surface)',
          borderColor: 'var(--ag-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-6 py-4 border-b"
          style={{ borderColor: 'var(--ag-border)' }}
        >
          <div>
            <h2 className="text-base font-semibold">引擎设置与外观</h2>
            <p className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
              配置独立多轮 SDK 引擎（浏览器审批）、桌面 App 同步与界面偏好
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="px-6 pt-3 pb-2 border-b flex items-center gap-2"
          style={{ borderColor: 'var(--ag-border)' }}
        >
          <button
            type="button"
            onClick={() => setTab('sdk')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
              tab === 'sdk'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            style={{ color: tab === 'sdk' ? undefined : 'var(--ag-text-secondary)' }}
          >
            <Cpu className="w-3.5 h-3.5" />
            独立 SDK 引擎（同会话多轮 + 浏览器审批）
          </button>
          <button
            type="button"
            onClick={() => setTab('desktop')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition ${
              tab === 'desktop'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            style={{ color: tab === 'desktop' ? undefined : 'var(--ag-text-secondary)' }}
          >
            <Wifi className="w-3.5 h-3.5" />
            桌面 App 同步与外观
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {tab === 'sdk' ? (
            <form onSubmit={handleSaveSdk} className="space-y-4">
              {/* SDK Status Banner */}
              <div
                className="flex items-start gap-3 p-3.5 rounded-xl border"
                style={{
                  background: 'var(--ag-bg-subtle)',
                  borderColor: 'var(--ag-border)',
                }}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ${
                    sdkStatus?.ready
                      ? 'bg-emerald-500'
                      : sdkStatus?.available
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                />
                <div className="text-xs space-y-1 min-w-0 flex-1">
                  <div className="font-semibold text-sm flex items-center gap-2">
                    {sdkStatus?.ready
                      ? '独立 SDK 引擎已就绪'
                      : sdkStatus?.available
                        ? 'SDK 运行时已启动，等待填写认证凭据'
                        : 'SDK 运行时未连接'}
                  </div>
                  <p style={{ color: 'var(--ag-text-secondary)' }}>
                    {sdkStatus?.ready
                      ? '可完全脱离桌面 App 运行：支持同会话无限多轮流式续聊、模型深度调节、浏览器内工具审批与选择题交互。'
                      : sdkStatus?.error || '请填写下方 Gemini API Key 或 Vertex AI / 兼容接口配置。'}
                  </p>
                </div>
              </div>

              {/* Provider Selector */}
              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--ag-text-secondary)' }}>
                  模型后端 Provider
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'gemini' as const, label: 'Gemini API', sub: 'API Key / 代理' },
                    { id: 'vertex' as const, label: 'Vertex AI', sub: 'GCP / Express' },
                    { id: 'openai_compat' as const, label: 'OpenAI 兼容', sub: '自定义 Base URL' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setProvider(item.id)}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        provider === item.id
                          ? 'border-blue-500 bg-blue-500/10'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                      style={{ borderColor: provider === item.id ? undefined : 'var(--ag-border)' }}
                    >
                      <div className="text-xs font-semibold">{item.label}</div>
                      <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--ag-text-muted)' }}>
                        {item.sub}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Credentials */}
              <div className="space-y-2.5">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium mb-1" style={{ color: 'var(--ag-text-secondary)' }}>
                    <KeyRound className="w-3.5 h-3.5" />
                    API Key {sdkStatus?.hasApiKey && <span className="text-emerald-600 dark:text-emerald-400">（已配置，留空保持不变）</span>}
                  </label>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      sdkStatus?.hasApiKey
                        ? '••••••••••••••••（如需更换请输入新 Key）'
                        : provider === 'gemini'
                          ? '输入 GEMINI_API_KEY (AIza...)'
                          : '输入 API Key（可选）'
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                    style={{
                      background: 'var(--ag-bg-canvas)',
                      borderColor: 'var(--ag-border)',
                    }}
                  />
                </div>

                {provider === 'vertex' && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ag-text-secondary)' }}>
                        GCP Project ID
                      </label>
                      <input
                        type="text"
                        value={vertexProject}
                        onChange={(e) => setVertexProject(e.target.value)}
                        placeholder="my-gcp-project"
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                        style={{
                          background: 'var(--ag-bg-canvas)',
                          borderColor: 'var(--ag-border)',
                        }}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ag-text-secondary)' }}>
                        Location
                      </label>
                      <input
                        type="text"
                        value={vertexLocation}
                        onChange={(e) => setVertexLocation(e.target.value)}
                        placeholder="us-central1 / global"
                        className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                        style={{
                          background: 'var(--ag-bg-canvas)',
                          borderColor: 'var(--ag-border)',
                        }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ag-text-secondary)' }}>
                    自定义 Base URL（{provider === 'openai_compat' ? '必填' : '可选，使用中转网关时填写'}）
                  </label>
                  <input
                    type="text"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={
                      provider === 'openai_compat'
                        ? 'http://127.0.0.1:8000/v1'
                        : '留空使用官方默认地址'
                    }
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                    style={{
                      background: 'var(--ag-bg-canvas)',
                      borderColor: 'var(--ag-border)',
                    }}
                  />
                </div>
              </div>

              {/* Approval Policy */}
              <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--ag-border)' }}>
                <label className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--ag-text-secondary)' }}>
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  默认工具审批策略（浏览器内弹窗确认）
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'safe_defaults' as const, label: '安全确认', desc: '写文件与命令均确认' },
                    { id: 'confirm_run_command' as const, label: '仅确认命令', desc: '仅终端命令需确认' },
                    { id: 'allow_all' as const, label: '全自动放行', desc: '不弹窗直接执行' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setApprovalPolicy(p.id)}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        approvalPolicy === p.id
                          ? 'border-blue-500 bg-blue-500/10'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                      style={{ borderColor: approvalPolicy === p.id ? undefined : 'var(--ag-border)' }}
                    >
                      <div className="text-xs font-semibold">{p.label}</div>
                      <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--ag-text-muted)' }}>
                        {p.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Prefer Chinese Thinking & Reply */}
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2 text-xs">
                  <Languages className="w-4 h-4 text-indigo-500" />
                  <span>默认要求模型使用简体中文思考与回复</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPreferChinese((v) => !v)}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                    preferChinese ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                      preferChinese ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {sdkMsg && (
                <div
                  className={`text-xs px-3 py-2 rounded-lg ${
                    sdkMsg.type === 'ok'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-red-500/10 text-red-600 dark:text-red-400'
                  }`}
                >
                  {sdkMsg.text}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSdk}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-50 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${savingSdk ? 'animate-spin' : ''}`} />
                  保存 SDK 配置
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              {/* Desktop Status Banner */}
              <div
                className="flex items-start gap-3 p-3.5 rounded-xl border"
                style={{
                  background: 'var(--ag-bg-subtle)',
                  borderColor: 'var(--ag-border)',
                }}
              >
                {status?.connected ? (
                  <Wifi className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                ) : (
                  <WifiOff className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 text-xs space-y-1">
                  <div className="font-medium text-sm flex items-center gap-2">
                    {status?.connected ? '已同步 Antigravity 桌面 App' : '桌面 App 未连接（独立 SDK 模式仍可正常使用）'}
                  </div>
                  {status?.lsAddress && (
                    <div className="font-mono" style={{ color: 'var(--ag-text-secondary)' }}>
                      地址: {status.lsAddress}
                    </div>
                  )}
                </div>
              </div>

              {/* Desktop Connection Override Form */}
              <form onSubmit={handleConnect} className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ag-text-muted)' }}>
                  桌面端 Language Server 同步凭据（可选）
                </div>
                <div className="grid grid-cols-1 gap-2.5">
                  <input
                    type="text"
                    value={lsAddress}
                    onChange={(e) => setLsAddress(e.target.value)}
                    placeholder="ANTIGRAVITY_LS_ADDRESS (例如 127.0.0.1:xxxxx)"
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                    style={{
                      background: 'var(--ag-bg-canvas)',
                      borderColor: 'var(--ag-border)',
                    }}
                  />
                  <input
                    type="password"
                    value={csrfToken}
                    onChange={(e) => setCsrfToken(e.target.value)}
                    placeholder="ANTIGRAVITY_CSRF_TOKEN"
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/30"
                    style={{
                      background: 'var(--ag-bg-canvas)',
                      borderColor: 'var(--ag-border)',
                    }}
                  />
                </div>
                {msg && (
                  <div
                    className={`text-xs px-3 py-2 rounded-lg ${
                      msg.type === 'ok'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'bg-red-500/10 text-red-600 dark:text-red-400'
                    }`}
                  >
                    {msg.text}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={testing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl disabled:opacity-50 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                  保存并测试桌面连接
                </button>
              </form>

              {/* Appearance & Preferences */}
              <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--ag-border)' }}>
                <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ag-text-muted)' }}>
                  外观与显示
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">界面主题</span>
                  <div
                    className="inline-flex p-1 rounded-xl border"
                    style={{
                      background: 'var(--ag-bg-subtle)',
                      borderColor: 'var(--ag-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTheme('light')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs rounded-lg transition ${
                        theme === 'light' ? 'bg-white text-slate-900 shadow-sm font-medium' : 'text-slate-500'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      浅色
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTheme('dark')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs rounded-lg transition ${
                        theme === 'dark' ? 'bg-[#262b38] text-white shadow-sm font-medium' : 'text-slate-500'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      深色
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm">
                    <Archive className="w-4 h-4" style={{ color: 'var(--ag-text-muted)' }} />
                    显示已归档会话
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleArchived(!includeArchived)}
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                      includeArchived ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        includeArchived ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
