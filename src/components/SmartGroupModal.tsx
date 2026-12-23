import React, { useState } from 'react';
import { X, Wand2, Check, Sparkles } from 'lucide-react';
import type { GroupingSuggestion } from '../types';
import { ProjectIcon } from './ProjectIcon';

interface SmartGroupModalProps {
  open: boolean;
  suggestions: GroupingSuggestion[];
  onClose: () => void;
  onApply: (suggestion: GroupingSuggestion) => Promise<void>;
}

export const SmartGroupModal: React.FC<SmartGroupModalProps> = ({
  open,
  suggestions,
  onClose,
  onApply,
}) => {
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());

  if (!open) return null;

  async function handleApply(item: GroupingSuggestion) {
    setApplyingKey(item.key);
    try {
      await onApply(item);
      setAppliedKeys((prev) => new Set(prev).add(item.key));
    } finally {
      setApplyingKey(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        style={{
          background: 'var(--ag-bg-surface)',
          borderColor: 'var(--ag-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-6 py-4 border-b"
          style={{ borderColor: 'var(--ag-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
              <Wand2 className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-semibold">智能项目归类建议</h2>
              <p className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                根据反重力原生工作区 ID、会话标签和标题前缀自动发现可聚合的项目
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
            style={{ color: 'var(--ag-text-muted)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {suggestions.length === 0 ? (
            <div className="py-10 text-center space-y-2" style={{ color: 'var(--ag-text-muted)' }}>
              <Sparkles className="w-8 h-8 mx-auto opacity-40" />
              <p className="text-sm">当前未归类会话暂无新的自动聚合建议</p>
              <p className="text-xs">你可以直接在左侧点击「+」创建自定义项目，并把会话拖拽进去</p>
            </div>
          ) : (
            suggestions.map((item) => {
              const done = appliedKeys.has(item.key);
              const busy = applyingKey === item.key;
              return (
                <div
                  key={item.key}
                  className="p-4 rounded-xl border transition"
                  style={{
                    background: 'var(--ag-bg-canvas)',
                    borderColor: 'var(--ag-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <ProjectIcon icon={item.icon} color={item.color} size="md" />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{item.suggestedName}</div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--ag-text-muted)' }}>
                          {item.reason} · 共 {item.conversations.length} 个会话
                        </div>
                      </div>
                    </div>
                    <button
                      disabled={done || busy}
                      onClick={() => handleApply(item)}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition ${
                        done
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50'
                      }`}
                    >
                      {done ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          已归类
                        </>
                      ) : busy ? (
                        '创建中...'
                      ) : (
                        '一键建项目并归类'
                      )}
                    </button>
                  </div>

                  <div className="mt-3 pl-12 space-y-1">
                    {item.conversations.slice(0, 4).map((c) => (
                      <div
                        key={c.id}
                        className="text-xs truncate flex items-center gap-1.5"
                        style={{ color: 'var(--ag-text-secondary)' }}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400/60 shrink-0" />
                        <span className="truncate">{c.title}</span>
                      </div>
                    ))}
                    {item.conversations.length > 4 && (
                      <div className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                        还有 {item.conversations.length - 4} 个会话…
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
