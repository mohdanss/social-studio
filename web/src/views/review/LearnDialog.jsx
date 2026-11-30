import React, { useEffect, useState } from 'react';
import { GraduationCap } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { fmtTime } from './timeline.js';

const MIN = 12, MAX = 280;
const problemWith = (t) => { const x = t.replace(/\s+/g, ' ').trim(); return x.length < MIN ? `At least ${MIN} characters, so it can be followed.` : x.length > MAX ? `${MAX} characters at most: one clear instruction.` : /^[#>|`-]/.test(x) || x.includes('```') ? 'A plain sentence: it cannot start with #, -, > or contain code.' : ''; };

// The editor's suggested rules, for the person to keep, reword, scope to one product, or throw away.
export default function LearnDialog({ proposal, notes, productName, productFile, onSave, onDismiss, onClose }) {
  const [rows, setRows] = useState(() => proposal.rules.map((r) => ({ ...r, keep: true })));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose, busy]);

  const set = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const kept = rows.filter((r) => r.keep);
  const bad = kept.some((r) => problemWith(r.text));
  const noteOf = (id) => notes.find((n) => n.id === id);

  const save = async () => {
    setBusy('save'); setError('');
    try { await onSave(kept.map((r) => ({ id: r.id, text: r.text, scope: r.scope }))); } catch (e) { setError(e.message); setBusy(''); }
  };
  const dismiss = async () => { setBusy('dismiss'); setError(''); try { await onDismiss(); } catch (e) { setError(e.message); setBusy(''); } };

  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center overflow-y-auto bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="learn-title" className="panel my-6 w-full max-w-2xl animate-dialog space-y-5 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="learn-title" className="flex items-center gap-2.5 text-2xl"><GraduationCap size={22} />Teach the editor</h2>
          <p className="mt-1.5 text-gray-400">{proposal.summary || 'From the notes you handled.'} Rules you keep are used on every future video, and override a general rule they disagree with. Nothing is saved until you press the button.</p>
        </div>
        <ul className="space-y-3">
          {rows.map((r) => {
            const p = r.keep ? problemWith(r.text) : '';
            return (
              <li key={r.id} className={cn('space-y-2.5 rounded-xl border p-3.5 transition-opacity', r.keep ? 'border-white/15' : 'border-white/10 opacity-50')}>
                <div className="flex items-start gap-3">
                  <input type="checkbox" className="mt-2 accent-[rgb(var(--c-accent))]" checked={r.keep} onChange={(e) => set(r.id, { keep: e.target.checked })} aria-label={`Keep rule: ${r.text}`} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <textarea value={r.text} onChange={(e) => set(r.id, { text: e.target.value })} disabled={!r.keep || !!busy} rows={2} aria-label="Rule wording" aria-invalid={!!p}
                      className={cn('input resize-none font-normal leading-relaxed', p && '!border-danger')} />
                    <div className={cn('text-[11px]', p ? 'text-danger' : 'text-gray-500')}>{p || `${r.text.replace(/\s+/g, ' ').trim().length} / ${MAX}`}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-7">
                  <div className="flex rounded-lg border border-white/15 p-0.5" role="group" aria-label="Where this rule applies">
                    {[['global', 'All videos'], ['product', `${productName} only`]].map(([k, label]) => (
                      <button key={k} type="button" disabled={!r.keep || !!busy} aria-pressed={r.scope === k} onClick={() => set(r.id, { scope: k })}
                        className={cn('h-7 rounded-md px-2.5 text-xs font-semibold transition-colors', r.scope === k ? 'bg-primary text-on-accent' : 'text-gray-300 hover:text-contrast')}>{label}</button>
                    ))}
                  </div>
                </div>
                {(r.why || r.from_notes.length > 0) && (
                  <div className="space-y-1.5 pl-7 text-xs leading-relaxed text-gray-400">
                    {r.why && <p>{r.why}</p>}
                    {r.from_notes.map((id) => { const n = noteOf(id); return n && <p key={id} className="flex items-baseline gap-2"><span className="chip shrink-0">{fmtTime(n.t)}</span><span className="min-w-0 italic">“{n.text}”</span></p>; })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] leading-relaxed text-gray-500">Saved to <code className="rounded bg-white/10 px-1">context/video-style.md</code> for all videos, or <code className="rounded bg-white/10 px-1">{productFile || `context/products/…/video-style.md`}</code> for one product. Edit or delete them any time under <a className="underline" href="#/context?file=video-style">Context</a>.</p>
        {error && <p role="alert" className="text-xs font-semibold text-danger">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className="btn btn-danger mr-auto" disabled={!!busy} onClick={dismiss} data-tip="Throw these suggestions away. The notes will not be offered for learning again.">{busy === 'dismiss' && <Spinner />}Dismiss all</button>
          <button type="button" className="btn" disabled={!!busy} onClick={onClose} data-tip="Decide later: the suggestions are kept">Not now</button>
          <button type="button" className="btn btn-primary" disabled={!!busy || !kept.length || bad} onClick={save}>{busy === 'save' && <Spinner />}{kept.length ? `Add ${kept.length} rule${kept.length === 1 ? '' : 's'}` : 'Choose a rule to add'}</button>
        </div>
      </div>
    </div>
  );
}
