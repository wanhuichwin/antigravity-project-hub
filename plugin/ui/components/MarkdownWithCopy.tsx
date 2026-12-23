import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy, Check } from 'lucide-react';
import type { Lang } from '../../../src/i18n';

interface MarkdownWithCopyProps {
  content: string;
  onCopy: (text: string) => Promise<boolean>;
  lang?: Lang;
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement(node)) {
    return extractText((node.props as { children?: React.ReactNode })?.children);
  }
  return '';
}

const CodePre: React.FC<{
  children?: React.ReactNode;
  onCopy: (text: string) => Promise<boolean>;
  lang: Lang;
}> = ({ children, onCopy, lang: uiLang }) => {
  const [copied, setCopied] = useState(false);

  let lang = '';
  if (React.isValidElement(children)) {
    const cls = String((children.props as { className?: string })?.className || '');
    const m = cls.match(/language-([a-zA-Z0-9_+-]+)/);
    if (m) lang = m[1];
  }
  const rawCode = extractText(children).replace(/\n$/, '');

  async function handleCopy() {
    const ok = await onCopy(rawCode);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <div className="my-2.5 rounded-xl overflow-hidden border" style={{ borderColor: 'var(--ag-border)' }}>
      <div
        className="px-3 py-1.5 flex items-center justify-between text-[11px]"
        style={{ background: '#1c202c', color: '#9ca3af' }}
      >
        <span className="font-mono uppercase tracking-wide">{lang || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/10 text-slate-200 transition"
          title={uiLang === 'en' ? 'Copy code to clipboard' : '复制代码到系统剪贴板'}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">{uiLang === 'en' ? 'Copied' : '已复制'}</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>{uiLang === 'en' ? 'Copy' : '复制代码'}</span>
            </>
          )}
        </button>
      </div>
      <pre className="!m-0 !rounded-none !border-0">{children}</pre>
    </div>
  );
};

export const MarkdownWithCopy: React.FC<MarkdownWithCopyProps> = ({ content, onCopy, lang = 'zh' }) => {
  return (
    <div className="ag-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <CodePre onCopy={onCopy} lang={lang}>{children}</CodePre>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
