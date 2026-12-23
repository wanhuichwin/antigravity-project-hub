import React, { useState, useEffect } from 'react';
import {
  StickyNote,
  FileCode2,
  Pencil,
  Save,
  Plus,
  Trash2,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { MarkdownWithCopy } from './MarkdownWithCopy';
import { createTranslator, type Lang } from '../../../src/i18n';

interface ProjectWorkbenchPanelProps {
  projectId: string;
  notes: string;
  pinnedFiles: string[];
  onSaveNotes: (notes: string) => Promise<void>;
  onSavePinnedFiles: (files: string[]) => Promise<void>;
  onCopy: (text: string) => Promise<boolean>;
  onOpenLink?: (href: string, label?: string) => void | Promise<void>;
  onOpenFileInAuxPane: (filePath: string) => Promise<void>;
  lang: Lang;
}

export const ProjectWorkbenchPanel: React.FC<ProjectWorkbenchPanelProps> = ({
  projectId,
  notes,
  pinnedFiles,
  onSaveNotes,
  onSavePinnedFiles,
  onCopy,
  onOpenLink,
  onOpenFileInAuxPane,
  lang,
}) => {
  const L = createTranslator(lang);
  const [tab, setTab] = useState<'notes' | 'files'>('notes');
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState(notes || '');
  const [savingNotes, setSavingNotes] = useState(false);

  const [newFilePath, setNewFilePath] = useState('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  useEffect(() => {
    setNotesDraft(notes || '');
    setEditingNotes(false);
  }, [projectId, notes]);

  async function commitNotes() {
    setSavingNotes(true);
    try {
      await onSaveNotes(notesDraft);
      setEditingNotes(false);
    } finally {
      setSavingNotes(false);
    }
  }

  async function addPinnedFile(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newFilePath.trim().replace(/^['"]|['"]$/g, '');
    if (!cleaned) return;
    const next = Array.from(new Set([...pinnedFiles, cleaned]));
    await onSavePinnedFiles(next);
    setNewFilePath('');
  }

  async function removePinnedFile(fp: string) {
    await onSavePinnedFiles(pinnedFiles.filter((x) => x !== fp));
  }

  async function handleCopyPath(fp: string) {
    const ok = await onCopy(fp);
    if (ok) {
      setCopiedPath(fp);
      setTimeout(() => setCopiedPath(null), 1500);
    }
  }

  return (
    <div
      className="rounded-2xl border overflow-hidden"
      style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
    >
      {/* Tabs */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between gap-2"
        style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('notes')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
              tab === 'notes' ? 'bg-blue-600 text-white shadow-sm' : 'hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            style={{ color: tab === 'notes' ? undefined : 'var(--ag-text-secondary)' }}
          >
            <StickyNote className="w-3.5 h-3.5" />
            {L('项目备忘录', 'Project Notes')}
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
              tab === 'files' ? 'bg-blue-600 text-white shadow-sm' : 'hover:bg-black/5 dark:hover:bg-white/5'
            }`}
            style={{ color: tab === 'files' ? undefined : 'var(--ag-text-secondary)' }}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {L(`常用文件 / 路径 (${pinnedFiles.length})`, `Pinned Files (${pinnedFiles.length})`)}
          </button>
        </div>

        {tab === 'notes' && (
          <div className="flex items-center gap-1.5">
            {editingNotes ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setNotesDraft(notes || '');
                    setEditingNotes(false);
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs border"
                  style={{ borderColor: 'var(--ag-border)' }}
                >
                  {L('取消', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={commitNotes}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  {savingNotes ? L('保存中…', 'Saving…') : L('保存备忘', 'Save Notes')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setEditingNotes(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/5"
                style={{ borderColor: 'var(--ag-border)' }}
              >
                <Pencil className="w-3 h-3" />
                {notes ? L('编辑备忘', 'Edit Notes') : L('添加备忘', 'Add Notes')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      <div className="p-4">
        {tab === 'notes' ? (
          editingNotes ? (
            <textarea
              rows={5}
              autoFocus
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder={L(
                '支持 Markdown：记录项目当前版本进度（如 v3.0.0）、核心约定、待办清单、常用部署命令等…',
                'Markdown supported: track milestones, architecture notes, TODOs, or common deploy commands…'
              )}
              className="w-full p-3 text-xs font-mono leading-relaxed rounded-xl border outline-none resize-y"
              style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
            />
          ) : notes ? (
            <MarkdownWithCopy content={notes} onCopy={onCopy} onOpenLink={onOpenLink} lang={lang} />
          ) : (
            <div
              onClick={() => setEditingNotes(true)}
              className="py-4 text-center ag-meta-text cursor-pointer rounded-xl border border-dashed hover:border-blue-500/40 transition"
              style={{ borderColor: 'var(--ag-border-strong)', color: 'var(--ag-text-muted)' }}
            >
              {L(
                '点击记录项目进度、架构约定或常用命令（支持 Markdown 与代码块一键复制）',
                'Click to add project notes, conventions, or commands (Markdown & code copy supported)'
              )}
            </div>
          )
        ) : (
          <div className="space-y-3">
            <form onSubmit={addPinnedFile} className="flex items-center gap-2">
              <input
                type="text"
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                placeholder={L(
                  '粘贴本地文件或目录路径，例如 /path/to/your/project/...',
                  'Paste a local file or folder path, e.g. /path/to/your/project/...'
                )}
                className="flex-1 px-3 py-1.5 text-xs font-mono rounded-xl border outline-none"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {L('添加', 'Add')}
              </button>
            </form>

            {pinnedFiles.length === 0 ? (
              <div className="py-4 text-center ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                {L(
                  '暂无固定路径。可把需求说明书、设计文档、代码目录路径收藏于此，一键复制或打开。',
                  'No pinned paths yet. Bookmark specs, design docs, or repo directories here for quick access.'
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                {pinnedFiles.map((fp) => {
                  const base = fp.split(/[\\/]/).filter(Boolean).pop() || fp;
                  return (
                    <div
                      key={fp}
                      className="px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs"
                      style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{base}</div>
                        <div
                          className="text-[11px] font-mono truncate"
                          style={{ color: 'var(--ag-text-muted)' }}
                          title={fp}
                        >
                          {fp}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyPath(fp)}
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
                          title={L('复制路径到剪贴板', 'Copy path to clipboard')}
                        >
                          {copiedPath === fp ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenFileInAuxPane(fp)}
                          className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-blue-600 dark:text-blue-400"
                          title={L(
                            '查看文件内容（对话侧栏直开或全局视图内嵌预览）',
                            'View file content (side pane or in-app preview)'
                          )}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePinnedFile(fp)}
                          className="p-1.5 rounded-lg hover:bg-red-500/15 text-red-500"
                          title={L('移除', 'Remove')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
