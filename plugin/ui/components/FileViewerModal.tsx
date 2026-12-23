import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Copy,
  Check,
  FileText,
  Folder,
  FolderOpen,
  ExternalLink,
  Loader2,
  ArrowUp,
  Eye,
  Code2,
  AlertCircle,
  Image as ImageIcon,
  File,
} from 'lucide-react';
import { MarkdownWithCopy } from './MarkdownWithCopy';
import { formatBytes } from '../../../src/utils';
import { createTranslator, formatRelativeTimeLocalized, type Lang } from '../../../src/i18n';

export interface LocalDirEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  updatedAt?: string;
}

export interface LocalFilePayload {
  kind: 'text' | 'image' | 'binary' | 'directory';
  name: string;
  path: string;
  parentPath?: string;
  size?: number;
  updatedAt?: string;
  extension?: string;
  isMarkdown?: boolean;
  content?: string;
  lineCount?: number;
  truncated?: boolean;
  dataUrl?: string;
  mimeType?: string;
  entries?: LocalDirEntry[];
  entriesTruncated?: boolean;
}

export interface LineRange {
  start: number;
  end: number;
}

interface FileViewerModalProps {
  open: boolean;
  loading: boolean;
  fileData: LocalFilePayload | null;
  error: string | null;
  lineRange: LineRange | null;
  fontSize?: 'sm' | 'md' | 'lg' | 'xl';
  lang: Lang;
  onClose: () => void;
  onNavigatePath: (path: string, lineRange?: LineRange | null) => void;
  onCopy: (text: string) => Promise<boolean>;
  onOpenInSystem: (path: string, reveal?: boolean) => Promise<void>;
  onOpenLink: (href: string) => void | Promise<void>;
}

const DEFAULT_VIEWER_FONT_PX: Record<'sm' | 'md' | 'lg' | 'xl', number> = {
  sm: 13,
  md: 14,
  lg: 16,
  xl: 18,
};
const MIN_VIEWER_FONT_PX = 11;
const MAX_VIEWER_FONT_PX = 24;
const VIEWER_FONT_STORAGE_KEY = 'ag-file-viewer-font-px';

function loadSavedViewerFontPx(fallback: number): number {
  try {
    const raw = localStorage.getItem(VIEWER_FONT_STORAGE_KEY);
    if (raw) {
      const n = parseInt(raw, 10);
      if (!Number.isNaN(n) && n >= MIN_VIEWER_FONT_PX && n <= MAX_VIEWER_FONT_PX) {
        return n;
      }
    }
  } catch {
    // ignore in sandboxed iframe
  }
  return fallback;
}

function resolveRelativePath(baseFilePath: string, relHref: string): string | null {
  const cleanRel = relHref.split('#')[0].split('?')[0].trim();
  if (!cleanRel || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanRel) || cleanRel.startsWith('#')) {
    return null;
  }
  if (cleanRel.startsWith('/') || /^[A-Za-z]:[\\/]/.test(cleanRel)) {
    return cleanRel;
  }
  const sep = baseFilePath.includes('\\') && !baseFilePath.includes('/') ? '\\' : '/';
  const parts = baseFilePath.split(/[\\/]/);
  parts.pop(); // remove filename
  for (const seg of cleanRel.split(/[\\/]/)) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join(sep) || sep;
}

export const FileViewerModal: React.FC<FileViewerModalProps> = ({
  open,
  loading,
  fileData,
  error,
  lineRange,
  fontSize = 'md',
  lang,
  onClose,
  onNavigatePath,
  onCopy,
  onOpenInSystem,
  onOpenLink,
}) => {
  const L = createTranslator(lang);
  const baseFontPx = DEFAULT_VIEWER_FONT_PX[fontSize] ?? 14;
  const [viewerFontPx, setViewerFontPx] = useState<number>(() => loadSavedViewerFontPx(baseFontPx));
  const [hasCustomFontPx, setHasCustomFontPx] = useState<boolean>(() => {
    try {
      return localStorage.getItem(VIEWER_FONT_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  });
  const [viewMode, setViewMode] = useState<'rendered' | 'source'>('rendered');
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedContent, setCopiedContent] = useState(false);
  const [dirFilter, setDirFilter] = useState('');
  const targetLineRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (!hasCustomFontPx) {
      setViewerFontPx(baseFontPx);
    }
  }, [baseFontPx, hasCustomFontPx]);

  function updateViewerFontPx(next: number) {
    const clamped = Math.max(MIN_VIEWER_FONT_PX, Math.min(MAX_VIEWER_FONT_PX, next));
    setViewerFontPx(clamped);
    setHasCustomFontPx(true);
    try {
      localStorage.setItem(VIEWER_FONT_STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
  }

  function resetViewerFontPx() {
    setViewerFontPx(baseFontPx);
    setHasCustomFontPx(false);
    try {
      localStorage.removeItem(VIEWER_FONT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          updateViewerFontPx(viewerFontPx + 1);
        } else if (e.key === '-') {
          e.preventDefault();
          updateViewerFontPx(viewerFontPx - 1);
        } else if (e.key === '0') {
          e.preventDefault();
          resetViewerFontPx();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, viewerFontPx, baseFontPx]);

  useEffect(() => {
    if (!fileData) return;
    setDirFilter('');
    if (fileData.kind === 'text' && fileData.isMarkdown && !lineRange) {
      setViewMode('rendered');
    } else {
      setViewMode('source');
    }
  }, [fileData?.path, fileData?.kind, fileData?.isMarkdown, lineRange?.start, lineRange?.end]);

  useEffect(() => {
    if (!open || loading || viewMode !== 'source' || !lineRange) return;
    const id = requestAnimationFrame(() => {
      targetLineRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => cancelAnimationFrame(id);
  }, [open, loading, viewMode, fileData?.path, lineRange?.start]);

  if (!open) return null;

  async function handleCopyPath() {
    if (!fileData?.path) return;
    const ok = await onCopy(fileData.path);
    if (ok) {
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1600);
    }
  }

  async function handleCopyContent() {
    if (!fileData?.content) return;
    const ok = await onCopy(fileData.content);
    if (ok) {
      setCopiedContent(true);
      setTimeout(() => setCopiedContent(false), 1600);
    }
  }

  function handleMarkdownLink(href: string) {
    const trimmed = (href || '').trim();
    if (!trimmed) return;
    if (
      fileData?.path &&
      !trimmed.startsWith('#') &&
      !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ) {
      const resolved = resolveRelativePath(fileData.path, trimmed);
      if (resolved) {
        const hash = trimmed.includes('#') ? trimmed.slice(trimmed.indexOf('#') + 1) : '';
        const lm = hash.match(/^L(\d+)(?:-L?(\d+))?$/i);
        const range = lm
          ? {
              start: Math.max(1, parseInt(lm[1], 10)),
              end: lm[2] ? Math.max(parseInt(lm[1], 10), parseInt(lm[2], 10)) : Math.max(1, parseInt(lm[1], 10)),
            }
          : null;
        onNavigatePath(resolved, range);
        return;
      }
    }
    void onOpenLink(trimmed);
  }

  const lines = fileData?.kind === 'text' ? (fileData.content ?? '').split(/\r?\n/) : [];
  const filteredEntries = (fileData?.entries || []).filter((ent) => {
    if (!dirFilter.trim()) return true;
    return ent.name.toLowerCase().includes(dirFilter.trim().toLowerCase());
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[86vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
        style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border-strong)' }}
      >
        {/* Header */}
        <div
          className="shrink-0 px-4 py-3 border-b flex items-center justify-between gap-3"
          style={{ background: 'var(--ag-bg-sidebar)', borderColor: 'var(--ag-border)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {fileData?.kind === 'directory' ? (
              <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
            ) : fileData?.kind === 'image' ? (
              <ImageIcon className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <FileText className="w-4 h-4 text-blue-500 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm truncate">
                  {fileData?.name || L('文件预览', 'File Viewer')}
                </span>
                {lineRange && (
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    {lineRange.end > lineRange.start
                      ? `L${lineRange.start}-L${lineRange.end}`
                      : `L${lineRange.start}`}
                  </span>
                )}
                {fileData?.size !== undefined && fileData.kind !== 'directory' && (
                  <span className="text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                    {formatBytes(fileData.size)}
                    {fileData.lineCount !== undefined
                      ? L(` · ${fileData.lineCount} 行`, ` · ${fileData.lineCount} lines`)
                      : ''}
                    {fileData.updatedAt ? ` · ${formatRelativeTimeLocalized(fileData.updatedAt, lang)}` : ''}
                  </span>
                )}
              </div>
              {fileData?.path && (
                <div
                  className="text-[11px] font-mono truncate mt-0.5"
                  style={{ color: 'var(--ag-text-muted)' }}
                  title={fileData.path}
                >
                  {fileData.path}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            {fileData && (fileData.kind === 'text' || fileData.kind === 'directory') && (
              <div
                className="inline-flex items-center rounded-lg border shrink-0 overflow-hidden"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
                title={L('调整文件内容字号（快捷键 ⌘+/⌘-/⌘0）', 'Adjust font size (⌘+/⌘-/⌘0)')}
              >
                <button
                  type="button"
                  disabled={viewerFontPx <= MIN_VIEWER_FONT_PX}
                  onClick={() => updateViewerFontPx(viewerFontPx - 1)}
                  className="px-2 py-1 text-[11px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                  title={L('缩小字体', 'Decrease font size')}
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={resetViewerFontPx}
                  className="px-2 py-1 text-[10.5px] font-mono border-x hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--ag-border)', color: 'var(--ag-text-secondary)' }}
                  title={L('点击重置默认字号', 'Click to reset default font size')}
                >
                  {viewerFontPx}px
                </button>
                <button
                  type="button"
                  disabled={viewerFontPx >= MAX_VIEWER_FONT_PX}
                  onClick={() => updateViewerFontPx(viewerFontPx + 1)}
                  className="px-2 py-1 text-[11px] font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                  title={L('放大字体', 'Increase font size')}
                >
                  A+
                </button>
              </div>
            )}

            {fileData?.kind === 'text' && fileData.isMarkdown && (
              <div
                className="inline-flex p-0.5 rounded-lg border text-[11px]"
                style={{ background: 'var(--ag-bg-canvas)', borderColor: 'var(--ag-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('rendered')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition ${
                    viewMode === 'rendered' ? 'bg-blue-600 text-white' : ''
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  {L('预览', 'Preview')}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('source')}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition ${
                    viewMode === 'source' ? 'bg-blue-600 text-white' : ''
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  {L('源码', 'Source')}
                </button>
              </div>
            )}

            {fileData?.path && (
              <>
                {fileData.parentPath && fileData.kind !== 'directory' && (
                  <button
                    type="button"
                    onClick={() => onNavigatePath(fileData.parentPath!)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={L('浏览所在目录', 'Browse parent folder')}
                  >
                    <Folder className="w-3.5 h-3.5" />
                    {L('目录', 'Folder')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyPath}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--ag-border)' }}
                  title={L('复制文件路径', 'Copy file path')}
                >
                  {copiedPath ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {L('路径', 'Path')}
                </button>
                {fileData.kind === 'text' && (
                  <button
                    type="button"
                    onClick={handleCopyContent}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ borderColor: 'var(--ag-border)' }}
                    title={L('复制文件全文', 'Copy file content')}
                  >
                    {copiedContent ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {L('复制全文', 'Copy')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenInSystem(fileData.path, false)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition"
                  title={L('使用系统默认应用打开', 'Open with default system app')}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {L('系统打开', 'Open')}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
              title={L('关闭 (Esc)', 'Close (Esc)')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-auto" style={{ background: 'var(--ag-bg-canvas)' }}>
          {loading ? (
            <div
              className="h-full flex items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--ag-text-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
              {L('正在读取文件内容…', 'Loading file content…')}
            </div>
          ) : error ? (
            <div className="p-8 max-w-lg mx-auto text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
              <div className="text-sm font-semibold">{L('无法预览该文件', 'Unable to preview file')}</div>
              <div className="text-xs break-all" style={{ color: 'var(--ag-text-muted)' }}>
                {error}
              </div>
            </div>
          ) : !fileData ? null : fileData.kind === 'directory' ? (
            <div className="p-4 space-y-3 max-w-4xl mx-auto">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {fileData.parentPath && fileData.parentPath !== fileData.path && (
                    <button
                      type="button"
                      onClick={() => onNavigatePath(fileData.parentPath!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ borderColor: 'var(--ag-border)' }}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                      {L('返回上级目录', 'Parent Folder')}
                    </button>
                  )}
                  <span className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                    {L(`共 ${fileData.entries?.length || 0} 项`, `${fileData.entries?.length || 0} items`)}
                    {fileData.entriesTruncated ? L('（已截断前 300 项）', ' (showing first 300)') : ''}
                  </span>
                </div>
                {(fileData.entries?.length || 0) > 8 && (
                  <input
                    type="text"
                    value={dirFilter}
                    onChange={(e) => setDirFilter(e.target.value)}
                    placeholder={L('过滤文件名…', 'Filter files…')}
                    className="px-2.5 py-1 text-xs rounded-lg border outline-none w-52"
                    style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
                  />
                )}
              </div>

              <div className="rounded-xl border divide-y overflow-hidden" style={{ borderColor: 'var(--ag-border)' }}>
                {filteredEntries.length === 0 ? (
                  <div className="py-10 text-center text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                    {L('目录下暂无匹配文件', 'No matching items in folder')}
                  </div>
                ) : (
                  filteredEntries.map((ent) => (
                    <button
                      key={ent.path}
                      type="button"
                      onClick={() => onNavigatePath(ent.path)}
                      className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-left hover:bg-black/5 dark:hover:bg-white/5 transition"
                      style={{ borderColor: 'var(--ag-border)', fontSize: `${viewerFontPx}px` }}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {ent.isDir ? (
                          <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                        ) : (
                          <FileText className="w-4 h-4 text-blue-500/80 shrink-0" />
                        )}
                        <span className={`truncate ${ent.isDir ? 'font-medium' : 'font-mono'}`}>
                          {ent.name}
                          {ent.isDir ? '/' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-[11px]" style={{ color: 'var(--ag-text-muted)' }}>
                        {!ent.isDir && <span>{formatBytes(ent.size)}</span>}
                        {ent.updatedAt && <span>{formatRelativeTimeLocalized(ent.updatedAt, lang)}</span>}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : fileData.kind === 'image' && fileData.dataUrl ? (
            <div className="p-6 flex items-center justify-center min-h-full">
              <img
                src={fileData.dataUrl}
                alt={fileData.name}
                className="max-w-full max-h-[72vh] rounded-xl border shadow-sm object-contain"
                style={{ borderColor: 'var(--ag-border)' }}
              />
            </div>
          ) : fileData.kind === 'binary' ? (
            <div className="p-10 max-w-md mx-auto text-center space-y-3">
              <File className="w-9 h-9 mx-auto opacity-40" />
              <div className="text-sm font-medium">{L('该文件为二进制或非文本格式', 'Binary or non-text file')}</div>
              <p className="text-xs" style={{ color: 'var(--ag-text-muted)' }}>
                {L(
                  '面板内暂不支持直接渲染二进制内容，可点击上方「系统打开」用本机默认程序查看。',
                  'In-panel text preview is not available for binary files. Use "Open" above to launch it in your default app.'
                )}
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenInSystem(fileData.path, false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {L('用系统默认应用打开', 'Open with Default App')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInSystem(fileData.path, true)}
                  className="px-3 py-1.5 rounded-xl text-xs border hover:bg-black/5 dark:hover:bg-white/10"
                  style={{ borderColor: 'var(--ag-border)' }}
                >
                  {L('在文件管理器中显示', 'Reveal in Folder')}
                </button>
              </div>
            </div>
          ) : viewMode === 'rendered' && fileData.isMarkdown ? (
            <div
              className="p-6 max-w-4xl mx-auto"
              style={{ ['--ag-font-prose' as any]: `${viewerFontPx}px` }}
            >
              {fileData.truncated && (
                <div className="mb-3 px-3 py-2 rounded-xl text-xs bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300">
                  {L('文件较大，当前仅预览前 250 KB 内容。', 'File is large; showing the first 250 KB.')}
                </div>
              )}
              <MarkdownWithCopy
                content={fileData.content || ''}
                onCopy={onCopy}
                onOpenLink={handleMarkdownLink}
                lang={lang}
              />
            </div>
          ) : (
            <div className="min-w-full">
              {fileData.truncated && (
                <div className="m-3 px-3 py-2 rounded-xl text-xs bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300">
                  {L(
                    '文件较大，当前仅加载前 250 KB 内容；可点击右上角「系统打开」查看完整文件。',
                    'Large file: showing first 250 KB. Click "Open" above to view the full file externally.'
                  )}
                </div>
              )}
              <table
                className="w-full border-collapse font-mono leading-[1.65]"
                style={{ fontSize: `${viewerFontPx}px` }}
              >
                <tbody>
                  {lines.map((line, idx) => {
                    const lineNo = idx + 1;
                    const isHighlighted =
                      lineRange !== null && lineNo >= lineRange.start && lineNo <= lineRange.end;
                    const isAnchor = lineRange !== null && lineNo === lineRange.start;
                    return (
                      <tr
                        key={lineNo}
                        ref={isAnchor ? targetLineRef : undefined}
                        style={{
                          background: isHighlighted ? 'rgba(59, 130, 246, 0.16)' : undefined,
                        }}
                      >
                        <td
                          className="select-none text-right align-top px-3 py-0 w-12 shrink-0 border-r"
                          style={{
                            color: isHighlighted ? 'var(--ag-accent)' : 'var(--ag-text-muted)',
                            borderColor: 'var(--ag-border)',
                            fontWeight: isHighlighted ? 600 : 400,
                            fontSize: `${Math.max(10, viewerFontPx - 2)}px`,
                          }}
                        >
                          {lineNo}
                        </td>
                        <td className="px-3.5 py-0 whitespace-pre align-top">
                          {line || ' '}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
