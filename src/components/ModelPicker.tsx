import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Sparkles, Gauge, SlidersHorizontal } from 'lucide-react';
import {
  MODEL_CATALOG,
  DEPTH_LABELS,
  buildModelId,
  parseModelId,
  type DepthLevel,
  type ModelDefinition,
} from '../utils';
import { createTranslator, DEPTH_DESC_EN, MODEL_DESC_EN, type Lang } from '../i18n';

interface ModelPickerProps {
  value: string; // Resolved model ID, e.g. "gemini-4-neon-high"
  onChange: (modelId: string) => void;
  align?: 'up' | 'down';
  compact?: boolean;
  lang?: Lang;
}

const DEPTH_BADGE_COLORS: Record<DepthLevel, string> = {
  low: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
  medium: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
  high: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
  xhigh: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
  max: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
};

export const ModelPicker: React.FC<ModelPickerProps> = ({
  value,
  onChange,
  align = 'up',
  compact = false,
  lang = 'zh',
}) => {
  const L = createTranslator(lang);
  const [open, setOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [showCustom, setShowCustom] = useState(false);
  const [resolvedAlign, setResolvedAlign] = useState<'up' | 'down'>(align);
  const [listMaxHeight, setListMaxHeight] = useState(260);
  const containerRef = useRef<HTMLDivElement>(null);

  const parsed = parseModelId(value);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  function toggleOpen() {
    if (!open && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 16;
      const spaceAbove = rect.top - 16;
      const preferred =
        align === 'down'
          ? spaceBelow >= 380 || spaceBelow >= spaceAbove
            ? 'down'
            : 'up'
          : spaceAbove >= 380 || spaceAbove >= spaceBelow
            ? 'up'
            : 'down';
      setResolvedAlign(preferred);
      const avail = preferred === 'down' ? spaceBelow : spaceAbove;
      setListMaxHeight(Math.max(150, Math.min(280, avail - 155)));
    }
    setOpen((v) => !v);
  }

  const groups: { key: ModelDefinition['group']; label: string }[] = [
    { key: 'gemini4', label: L('Gemini 4 系列', 'Gemini 4 Series') },
    { key: 'claude', label: L('Claude 系列', 'Claude Series') },
    { key: 'alias', label: L('自动档位（默认别名）', 'Auto Tiers (Aliases)') },
  ];

  const badgeEn: Record<string, string> = {
    推荐: 'Recommended',
    重度推理: 'Deep',
    极速: 'Fast',
  };

  function selectModel(def: ModelDefinition) {
    if (!def.depths || def.depths.length === 0) {
      onChange(def.id);
      return;
    }
    // Preserve current depth if compatible, else use model's default depth
    const nextDepth =
      parsed.depth && def.depths.includes(parsed.depth)
        ? parsed.depth
        : parsed.depth === 'xhigh' && def.depths.includes('max')
          ? 'max'
          : parsed.depth === 'max' && def.depths.includes('xhigh')
            ? 'xhigh'
            : def.defaultDepth || def.depths[0];
    onChange(buildModelId(def.id, nextDepth));
  }

  function selectDepth(depth: DepthLevel) {
    if (!parsed.def) return;
    onChange(buildModelId(parsed.def.id, depth));
  }

  function applyCustomModel(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = customInput.trim();
    if (!trimmed) return;
    onChange(trimmed);
    setCustomInput('');
    setShowCustom(false);
    setOpen(false);
  }

  const displayName = parsed.def ? parsed.def.label : value;
  const activeDepths = parsed.def?.depths || [];

  return (
    <div ref={containerRef} className="relative inline-flex">
      {/* Trigger Pill */}
      <button
        type="button"
        onClick={toggleOpen}
        className={`inline-flex items-center gap-1.5 rounded-xl border font-medium transition hover:border-blue-500/50 ${
          compact ? 'px-2.5 py-1 text-[11.5px]' : 'px-3 py-1.5 text-xs'
        }`}
        style={{
          background: 'var(--ag-bg-subtle)',
          borderColor: open ? 'var(--ag-accent)' : 'var(--ag-border)',
          color: 'var(--ag-text-primary)',
        }}
        title={L(`当前模型 ID: ${value}`, `Current Model ID: ${value}`)}
      >
        <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0" />
        <span className="truncate max-w-[140px]">{displayName}</span>
        {parsed.depth && (
          <span
            className={`px-1.5 py-0.2 rounded-md text-[10px] font-semibold leading-tight shrink-0 ${DEPTH_BADGE_COLORS[parsed.depth]}`}
          >
            {DEPTH_LABELS[parsed.depth].short}
          </span>
        )}
        <ChevronDown
          className={`w-3 h-3 opacity-60 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Rich Popover */}
      {open && (
        <div
          className={`absolute left-0 z-50 w-[330px] rounded-2xl border shadow-2xl overflow-hidden ${
            resolvedAlign === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
          style={{
            background: 'var(--ag-bg-surface)',
            borderColor: 'var(--ag-border-strong)',
          }}
        >
          {/* Depth Selector Header (when current model supports depth) */}
          {activeDepths.length > 0 && (
            <div
              className="p-3 border-b space-y-2"
              style={{
                background: 'var(--ag-bg-subtle)',
                borderColor: 'var(--ag-border)',
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-semibold flex items-center gap-1.5"
                  style={{ color: 'var(--ag-text-secondary)' }}
                >
                  <Gauge className="w-3.5 h-3.5 text-indigo-500" />
                  {L('思考深度（Reasoning Depth）', 'Reasoning Depth')}
                </span>
                <span className="text-[10.5px]" style={{ color: 'var(--ag-text-muted)' }}>
                  {parsed.depth
                    ? lang === 'en'
                      ? DEPTH_DESC_EN[parsed.depth] || DEPTH_LABELS[parsed.depth].desc
                      : DEPTH_LABELS[parsed.depth].desc
                    : ''}
                </span>
              </div>

              <div
                className="grid gap-1 p-1 rounded-xl border"
                style={{
                  gridTemplateColumns: `repeat(${activeDepths.length}, minmax(0, 1fr))`,
                  background: 'var(--ag-bg-canvas)',
                  borderColor: 'var(--ag-border)',
                }}
              >
                {activeDepths.map((d) => {
                  const active = parsed.depth === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => selectDepth(d)}
                      className={`py-1.5 px-1 rounded-lg text-[11.5px] font-medium transition text-center ${
                        active
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                      style={{ color: active ? undefined : 'var(--ag-text-secondary)' }}
                    >
                      {DEPTH_LABELS[d].label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Model List */}
          <div
            className="overflow-y-auto p-2 space-y-2.5"
            style={{ maxHeight: `${listMaxHeight}px` }}
          >
            {groups.map((grp) => {
              const items = MODEL_CATALOG.filter((m) => m.group === grp.key);
              if (items.length === 0) return null;
              return (
                <div key={grp.key} className="space-y-0.5">
                  <div
                    className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ag-text-muted)' }}
                  >
                    {grp.label}
                  </div>
                  {items.map((def) => {
                    const isSelected = parsed.def?.id === def.id;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        onClick={() => selectModel(def)}
                        className="w-full px-2.5 py-2 rounded-xl flex items-start justify-between gap-2 text-left transition"
                        style={{
                          background: isSelected ? 'var(--ag-bg-active)' : 'transparent',
                        }}
                        onMouseEnter={(e) => {
                          if (!isSelected) e.currentTarget.style.background = 'var(--ag-bg-hover)';
                        }}
                        onMouseLeave={(e) => {
                          if (!isSelected) e.currentTarget.style.background = 'transparent';
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-xs font-semibold truncate"
                              style={{
                                color: isSelected ? 'var(--ag-accent)' : 'var(--ag-text-primary)',
                              }}
                            >
                              {def.label}
                            </span>
                            {def.badge && (
                              <span
                                className="text-[9.5px] px-1.5 py-0.2 rounded-full font-medium"
                                style={{
                                  background: 'var(--ag-bg-subtle)',
                                  color: 'var(--ag-text-secondary)',
                                }}
                              >
                                {lang === 'en' ? badgeEn[def.badge] || def.badge : def.badge}
                              </span>
                            )}
                          </div>
                          <div
                            className="text-[11px] mt-0.5 truncate"
                            style={{ color: 'var(--ag-text-muted)' }}
                          >
                            {lang === 'en' ? MODEL_DESC_EN[def.id] || def.desc : def.desc}
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Footer: Resolved Model ID & Custom Override */}
          <div
            className="px-3 py-2 border-t space-y-2"
            style={{
              background: 'var(--ag-bg-subtle)',
              borderColor: 'var(--ag-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-mono" style={{ color: 'var(--ag-text-muted)' }}>
                ID: <span style={{ color: 'var(--ag-text-secondary)' }}>{value}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowCustom((v) => !v)}
                className="shrink-0 inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                <SlidersHorizontal className="w-3 h-3" />
                {L('自定义 ID', 'Custom ID')}
              </button>
            </div>

            {showCustom && (
              <form onSubmit={applyCustomModel} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder={L('例如 gemini-4-neon-xhigh', 'e.g. gemini-4-neon-xhigh')}
                  className="flex-1 px-2.5 py-1 text-xs font-mono rounded-lg border outline-none focus:ring-2 focus:ring-blue-500/30"
                  style={{
                    background: 'var(--ag-bg-canvas)',
                    borderColor: 'var(--ag-border)',
                  }}
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                >
                  {L('应用', 'Apply')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
