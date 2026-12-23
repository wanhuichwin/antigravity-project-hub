import React from 'react';
import { Search, Loader2, Clock, FileSearch, X } from 'lucide-react';
import type { Project } from '../../../src/types';
import { hexToRgba } from '../../../src/utils';
import { formatRelativeTimeLocalized, createTranslator, type Lang } from '../../../src/i18n';

export interface FulltextSnippet {
  role: 'title' | 'user' | 'assistant' | string;
  before: string;
  match: string;
  after: string;
  timestamp?: string;
}

export interface FulltextResultItem {
  conversationId: string;
  title: string;
  uiProjectId: string | null;
  updateTime?: string;
  matchCount: number;
  snippets: FulltextSnippet[];
}

interface FulltextSearchViewProps {
  query: string;
  loading: boolean;
  results: FulltextResultItem[];
  projects: Project[];
  scopeProjectId: string;
  onChangeScope: (projectId: string) => void;
  onSelectConversation: (conversationId: string) => void;
  onClose: () => void;
  lang: Lang;
}

export const FulltextSearchView: React.FC<FulltextSearchViewProps> = ({
  query,
  loading,
  results,
  projects,
  scopeProjectId,
  onChangeScope,
  onSelectConversation,
  onClose,
  lang,
}) => {
  const L = createTranslator(lang);
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b"
        style={{ borderColor: 'var(--ag-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileSearch className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
          <h1 className="text-base font-semibold truncate">
            {L(`全文检索：「${query}」`, `Full-Text Search: "${query}"`)}
          </h1>
          {!loading && (
            <span
              className="text-xs px-2 py-0.5 rounded-full"
              style={{ background: 'var(--ag-bg-subtle)', color: 'var(--ag-text-muted)' }}
            >
              {L(`命中 ${results.length} 个会话`, `${results.length} conversation(s)`)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={scopeProjectId}
            onChange={(e) => onChangeScope(e.target.value)}
            className="text-xs px-2.5 py-1 rounded-lg border outline-none cursor-pointer"
            style={{ background: 'var(--ag-bg-subtle)', borderColor: 'var(--ag-border)' }}
          >
            <option value="">{L('全部项目', 'All Projects')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {L(`仅限：${p.name}`, `Only: ${p.name}`)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border hover:bg-black/5 dark:hover:bg-white/5"
            style={{ borderColor: 'var(--ag-border)' }}
            title={L('退出全文检索', 'Close full-text search')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div
          className="py-16 flex items-center justify-center gap-2 ag-ui-text"
          style={{ color: 'var(--ag-text-muted)' }}
        >
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          {L('正在扫描历史对话全文…', 'Scanning conversation transcripts…')}
        </div>
      ) : results.length === 0 ? (
        <div
          className="py-14 rounded-2xl border border-dashed text-center space-y-2"
          style={{ borderColor: 'var(--ag-border-strong)', color: 'var(--ag-text-muted)' }}
        >
          <Search className="w-7 h-7 mx-auto opacity-30" />
          <div className="ag-ui-text font-medium">
            {L(`未在历史对话正文中找到「${query}」`, `No matches found for "${query}"`)}
          </div>
          <div className="ag-meta-text">
            {L('可以尝试更短的关键词、英文缩写或切换项目范围', 'Try a shorter keyword or broaden the project scope')}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {results.map((item) => {
            const proj = item.uiProjectId ? projectMap.get(item.uiProjectId) : null;
            return (
              <div
                key={item.conversationId}
                onClick={() => onSelectConversation(item.conversationId)}
                className="p-4 rounded-xl border cursor-pointer hover:border-blue-500/45 transition space-y-2"
                style={{ background: 'var(--ag-bg-surface)', borderColor: 'var(--ag-border)' }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                    <span className="font-semibold ag-ui-text truncate">{item.title}</span>
                    {proj && (
                      <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0"
                        style={{ background: hexToRgba(proj.color, 0.14), color: proj.color }}
                      >
                        📁 {proj.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ag-meta-text" style={{ color: 'var(--ag-text-muted)' }}>
                    <span className="px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-600 dark:text-blue-400 font-medium">
                      {L(`${item.matchCount} 处匹配`, `${item.matchCount} match${item.matchCount === 1 ? '' : 'es'}`)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatRelativeTimeLocalized(item.updateTime, lang)}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {item.snippets.map((sn, idx) => (
                    <div
                      key={idx}
                      className="px-3 py-1.5 rounded-lg ag-meta-text leading-relaxed"
                      style={{
                        background: 'var(--ag-bg-subtle)',
                        color: 'var(--ag-text-secondary)',
                      }}
                    >
                      <span className="font-semibold mr-1.5 opacity-75">
                        [{sn.role === 'id' ? L('会话ID', 'ID') : sn.role === 'title' ? L('标题', 'Title') : sn.role === 'user' ? L('你', 'You') : 'AI'}]
                      </span>
                      <span>{sn.before}</span>
                      <mark className="px-0.5 rounded bg-amber-300/60 dark:bg-amber-500/40 text-inherit font-semibold">
                        {sn.match}
                      </mark>
                      <span>{sn.after}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
