import React, { useState } from 'react';
import {
  ShieldAlert,
  Check,
  X,
  Terminal,
  FileEdit,
  HelpCircle,
  Loader2,
} from 'lucide-react';
import type { PendingApprovalRequest, PendingQuestionRequest } from '../types';

interface ApprovalCardProps {
  request: PendingApprovalRequest;
  onDecide: (requestId: string, allow: boolean) => Promise<void>;
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ request, onDecide }) => {
  const [submitting, setSubmitting] = useState<'allow' | 'deny' | null>(null);

  const isCommand = request.toolName === 'run_command';
  const commandStr =
    typeof request.args?.command === 'string'
      ? request.args.command
      : typeof request.args?.CommandLine === 'string'
        ? request.args.CommandLine
        : null;

  async function handleClick(allow: boolean) {
    if (submitting || request.resolved) return;
    setSubmitting(allow ? 'allow' : 'deny');
    try {
      await onDecide(request.requestId, allow);
    } finally {
      setSubmitting(null);
    }
  }

  if (request.resolved) {
    const allowed = request.resolved === 'allowed';
    return (
      <div
        className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 ${
          allowed
            ? 'border-emerald-500/30 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
            : 'border-red-500/30 bg-red-500/8 text-red-700 dark:text-red-300'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {allowed ? <Check className="w-3.5 h-3.5 shrink-0" /> : <X className="w-3.5 h-3.5 shrink-0" />}
          <span className="font-mono font-semibold">{request.toolName}</span>
          <span className="truncate opacity-80">
            {commandStr ? commandStr : allowed ? '已允许执行' : '已拒绝执行'}
          </span>
        </span>
        <span className="shrink-0 font-medium">{allowed ? '已允许' : '已拒绝'}</span>
      </div>
    );
  }

  return (
    <div
      className="rounded-2xl border-2 border-amber-500/50 p-4 space-y-3 shadow-lg"
      style={{ background: 'var(--ag-bg-surface)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            {isCommand ? <Terminal className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold flex items-center gap-2">
              需要你的审批确认
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
                {request.toolName}
              </span>
            </div>
            {request.reason && (
              <p className="text-xs mt-0.5" style={{ color: 'var(--ag-text-secondary)' }}>
                {request.reason}
              </p>
            )}
          </div>
        </div>
      </div>

      {commandStr ? (
        <pre
          className="p-3 rounded-xl text-xs font-mono overflow-x-auto border"
          style={{
            background: '#12151d',
            color: '#e5e7eb',
            borderColor: 'var(--ag-border)',
          }}
        >
          $ {commandStr}
        </pre>
      ) : (
        <pre
          className="p-3 rounded-xl text-[11.5px] font-mono overflow-x-auto max-h-44 border"
          style={{
            background: 'var(--ag-bg-subtle)',
            borderColor: 'var(--ag-border)',
            color: 'var(--ag-text-secondary)',
          }}
        >
          {JSON.stringify(request.args, null, 2)}
        </pre>
      )}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={Boolean(submitting)}
          onClick={() => handleClick(false)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border border-red-500/35 text-red-600 dark:text-red-400 hover:bg-red-500/10 disabled:opacity-50 transition"
        >
          {submitting === 'deny' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <X className="w-3.5 h-3.5" />
          )}
          拒绝
        </button>
        <button
          type="button"
          disabled={Boolean(submitting)}
          onClick={() => handleClick(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-sm transition"
        >
          {submitting === 'allow' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          允许执行
        </button>
      </div>
    </div>
  );
};

interface QuestionCardProps {
  request: PendingQuestionRequest;
  onAnswer: (
    requestId: string,
    responses: { selectedOptionIds?: string[]; freeformResponse?: string; skipped?: boolean }[],
    cancelled?: boolean
  ) => Promise<void>;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({ request, onAnswer }) => {
  const [selections, setSelections] = useState<Record<number, string[]>>({});
  const [freeforms, setFreeforms] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);

  if (request.resolved) {
    return (
      <div className="rounded-xl border border-blue-500/30 bg-blue-500/8 px-3.5 py-2.5 text-xs text-blue-700 dark:text-blue-300 flex items-center gap-2">
        <Check className="w-3.5 h-3.5" />
        已提交你的选择，Agent 正在继续执行…
      </div>
    );
  }

  function toggleOption(qIdx: number, optId: string, isMulti: boolean) {
    setSelections((prev) => {
      const current = prev[qIdx] || [];
      if (isMulti) {
        return {
          ...prev,
          [qIdx]: current.includes(optId)
            ? current.filter((x) => x !== optId)
            : [...current, optId],
        };
      }
      return { ...prev, [qIdx]: [optId] };
    });
  }

  async function handleSubmit() {
    setSubmitting(true);
    try {
      const responses = request.questions.map((_q, idx) => ({
        selectedOptionIds: selections[idx]?.length ? selections[idx] : undefined,
        freeformResponse: freeforms[idx]?.trim() || '',
        skipped: !selections[idx]?.length && !freeforms[idx]?.trim(),
      }));
      await onAnswer(request.requestId, responses, false);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    setSubmitting(true);
    try {
      await onAnswer(request.requestId, [], true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="rounded-2xl border-2 border-blue-500/45 p-4 space-y-4 shadow-lg"
      style={{ background: 'var(--ag-bg-surface)' }}
    >
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
          <HelpCircle className="w-4 h-4" />
        </span>
        <div>
          <div className="text-sm font-semibold">Agent 需要你的确认与选择</div>
          <div className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
            选择选项或填写补充说明后，Agent 将在同一会话中立即继续
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {request.questions.map((q, qIdx) => {
          const picked = selections[qIdx] || [];
          return (
            <div key={qIdx} className="space-y-2">
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <span>
                  {request.questions.length > 1 ? `${qIdx + 1}. ` : ''}
                  {q.question}
                </span>
                {q.isMultiSelect && (
                  <span
                    className="text-[10px] font-normal px-1.5 py-0.2 rounded"
                    style={{ background: 'var(--ag-bg-subtle)', color: 'var(--ag-text-muted)' }}
                  >
                    可多选
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                {q.options.map((opt) => {
                  const active = picked.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(qIdx, opt.id, q.isMultiSelect)}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs transition flex items-center justify-between gap-2 ${
                        active
                          ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                      style={{ borderColor: active ? undefined : 'var(--ag-border)' }}
                    >
                      <span>{opt.text}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={freeforms[qIdx] || ''}
                onChange={(e) => setFreeforms((prev) => ({ ...prev, [qIdx]: e.target.value }))}
                placeholder="其他补充说明（可选）..."
                className="w-full px-3 py-1.5 text-xs rounded-xl border outline-none focus:ring-2 focus:ring-blue-500/25"
                style={{
                  background: 'var(--ag-bg-canvas)',
                  borderColor: 'var(--ag-border)',
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={handleCancel}
          className="px-3.5 py-2 rounded-xl text-xs border hover:bg-black/5 dark:hover:bg-white/5 transition"
          style={{ borderColor: 'var(--ag-border)' }}
        >
          跳过 / 取消
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition"
        >
          {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileEdit className="w-3.5 h-3.5" />}
          提交并继续
        </button>
      </div>
    </div>
  );
};
