import { memo, useMemo } from 'react';
import { marked } from 'marked';
import katex from 'katex';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: true });

/** Markdown with $inline$ and $$display$$ KaTeX maths, sanitised. */
export function renderMarkdown(src: string, inline = false): string {
  const math: string[] = [];
  const stash = (tex: string, display: boolean) => {
    let html: string;
    try { html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore' }); }
    catch { html = tex; }
    math.push(html);
    return `@@M${math.length - 1}@@`;
  };
  let s = (src ?? '').replace(/�/g, '');
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => stash(t, true));
  s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => stash(t, true));
  s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => stash(t, false));
  s = s.replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_, pre, t) => pre + stash(t, false));
  let html = inline ? (marked.parseInline(s) as string) : (marked.parse(s) as string);
  html = html.replace(/@@M(\d+)@@/g, (_, i) => math[Number(i)]);
  return DOMPurify.sanitize(html, { ADD_ATTR: ['aria-hidden'] });
}

export const Markdown = memo(function Markdown({ text, inline, className }: { text: string; inline?: boolean; className?: string }) {
  const html = useMemo(() => renderMarkdown(text, inline), [text, inline]);
  return inline
    ? <span className={`md ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
    : <div className={`md ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
});
