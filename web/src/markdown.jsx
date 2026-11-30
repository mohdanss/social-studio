import React, { useEffect, useState } from 'react';
import { Eye, PencilSimple } from '@phosphor-icons/react';
import { cn } from './cn.js';

// Small, dependency-free markdown renderer. It builds React elements (never raw HTML),
// so file content cannot inject markup. Covers what the context files use: headings,
// paragraphs, bold/italic/code/links, nested lists, task lists, quotes, fenced code, tables, rules.

const INLINE_SRC = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/;

function inline(text, key = '') {
  const out = [];
  let last = 0, m, i = 0;
  const INLINE = new RegExp(INLINE_SRC.source, 'g'); // per-call: nested calls must not share lastIndex
  while ((m = INLINE.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0], k = `${key}-${i++}`;
    if (m[1]) out.push(<code key={k} className="md-code">{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k}>{inline(t.slice(2, -2), k)}</strong>);
    else if (m[3]) out.push(<em key={k}>{inline(t.slice(1, -1), k)}</em>);
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t);
      const safe = /^(https?:|mailto:|\/|#)/i.test(href);
      out.push(safe ? <a key={k} href={href} target="_blank" rel="noreferrer">{inline(label, k)}</a> : <span key={k}>{label}</span>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// "Text (`post.md`)" -> "text-post-md". Headings get id="md-<slug>" so other screens can deep-link to a section.
export const headingSlug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const splitRow = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l || '');

function parseList(lines, start) {
  const base = LIST.exec(lines[start])[1].length;
  const ordered = /\d/.test(LIST.exec(lines[start])[2]);
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST.exec(lines[i]);
    if (!m || m[1].length < base) break;
    if (m[1].length > base) {
      const [node, next] = parseList(lines, i);
      if (items.length) items[items.length - 1].children.push(node); else items.push({ text: '', children: [node] });
      i = next; continue;
    }
    items.push({ text: m[3], children: [] });
    i++;
  }
  const Tag = ordered ? 'ol' : 'ul';
  const node = (
    <Tag key={`l${start}`}>
      {items.map((it, n) => {
        const task = /^\[( |x|X)\]\s+(.*)$/.exec(it.text);
        return (
          <li key={n} className={task ? 'md-task' : undefined}>
            {task && <input type="checkbox" checked={task[1] !== ' '} readOnly tabIndex={-1} aria-hidden="true" />}
            {inline(task ? task[2] : it.text, `li${start}-${n}`)}{it.children}
          </li>
        );
      })}
    </Tag>
  );
  return [node, i];
}

export function renderMarkdown(src) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
      i++;
      out.push(<pre key={i} className="md-pre"><code>{buf.join('\n')}</code></pre>);
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { const Tag = `h${h[1].length}`; out.push(<Tag key={i} id={`md-${headingSlug(h[2])}`}>{inline(h[2], `h${i}`)}</Tag>); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(<hr key={i} />); i++; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(<blockquote key={i}>{renderMarkdown(buf.join('\n'))}</blockquote>);
      continue;
    }
    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitRow(lines[i++]));
      out.push(
        <div key={i} className="md-table"><table>
          <thead><tr>{head.map((c, n) => <th key={n}>{inline(c, `th${n}`)}</th>)}</tr></thead>
          <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, k) => <td key={k}>{inline(c, `td${n}-${k}`)}</td>)}</tr>)}</tbody>
        </table></div>
      );
      continue;
    }
    if (LIST.test(line)) { const [node, next] = parseList(lines, i); out.push(node); i = next; continue; }

    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(\s*(```|~~~)|#{1,6}\s|\s*>)/.test(lines[i]) && !LIST.test(lines[i]) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])) buf.push(lines[i++]);
    out.push(<p key={i}>{buf.map((l, n) => <React.Fragment key={n}>{n > 0 && <br />}{inline(l, `p${i}-${n}`)}</React.Fragment>)}</p>);
  }
  return out;
}

export const Markdown = ({ children, className }) => <div className={cn('md', className)}>{renderMarkdown(children)}</div>;

// Edit / Preview toggle around any markdown textarea. `children` is the editor element.
export function MarkdownField({ value, children, className, section }) {
  const [mode, setMode] = useState('preview');
  // A deep link (section="image-formats") scrolls the preview to that heading and flashes it.
  useEffect(() => {
    if (!section || mode !== 'preview' || !value) return;
    const t = setTimeout(() => {
      const el = document.getElementById(`md-${section}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('md-flash');
      setTimeout(() => el.classList.remove('md-flash'), 2200);
    }, 120);
    return () => clearTimeout(t);
  }, [section, mode, !!value]);
  const tab = (id, Icon, label) => (
    <button type="button" role="tab" aria-selected={mode === id} data-tip={id === 'edit' ? 'Edit the markdown source' : 'See the formatted result'} onClick={() => setMode(id)}
      className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition-colors', mode === id ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white')}>
      <Icon size={13} />{label}
    </button>
  );
  return (
    <div className={cn('space-y-3', className)}>
      <div role="tablist" aria-label="Markdown view" className="inline-flex gap-1 rounded-lg border border-white/10 p-1">
        {tab('edit', PencilSimple, 'Edit')}{tab('preview', Eye, 'Preview')}
      </div>
      {mode === 'edit' ? children : (
        <div className="min-h-[460px] rounded-lg border border-white/10 bg-dark p-6">
          {value.trim() ? <Markdown>{value}</Markdown> : <p className="text-gray-500">Nothing to preview.</p>}
        </div>
      )}
    </div>
  );
}
