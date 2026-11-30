import React, { useEffect, useRef, useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { api } from '../api.js';
import { cn } from '../cn.js';
import { Spinner } from '../ui.jsx';

const MIN = 10;

// Regenerating always needs an explicit instruction: which parts to redo, and what exactly must change.
// Nothing is sent until both are filled in; everything not chosen stays untouched.
export default function RegenerateDialog({ post, hasImage, onClose, onStarted, notify }) {
  const [scope, setScope] = useState({ text: true, image: false });
  const [change, setChange] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose]);

  const picked = Object.keys(scope).filter((k) => scope[k]);
  const len = change.trim().length;
  const problem = !picked.length ? 'Choose at least one thing to regenerate.' : len < MIN ? 'Say what should change, in at least a sentence. "Make it better" is not enough.' : '';
  const toggle = (k) => setScope((s) => ({ ...s, [k]: !s[k] }));

  const submit = async (e) => {
    e.preventDefault(); setTouched(true);
    if (problem || busy) return;
    setBusy(true);
    try { const r = await api.post(`/api/posts/${post.uuid || post.id}/regenerate`, { scope: picked, change: change.trim() }); notify('Regenerating…'); onStarted(r); }
    catch (err) { notify(err.message); setBusy(false); }
  };

  const Opt = ({ k, title, hint, disabled }) => (
    <label className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors', scope[k] && !disabled ? 'border-primary bg-primary/10' : 'border-white/15 hover:border-white/30', disabled && 'cursor-not-allowed opacity-50')}>
      <input type="checkbox" className="mt-1 accent-[rgb(var(--primary,204_255_0))]" checked={scope[k] && !disabled} disabled={disabled} onChange={() => toggle(k)} />
      <span><span className="block font-semibold">{title}</span><span className="block text-xs text-gray-400">{hint}</span></span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form role="dialog" aria-modal="true" aria-labelledby="regen-title" onSubmit={submit} className="panel w-full max-w-lg animate-dialog space-y-5 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="regen-title" className="text-2xl">Regenerate this post</h2>
          <p className="mt-1.5 text-gray-400">Tell the agent exactly what to change. Anything you don't choose stays as it is, and the current version is kept so a failed run restores it.</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="label mb-2">What to regenerate</legend>
          <Opt k="text" title="Post text" hint="Rewrites post.md. The image is not touched." />
          <Opt k="image" title="Image" hint={hasImage === false ? 'This post type has no image.' : 'Renders a new post.png at the same format and size. It matches the text as saved now.'} disabled={hasImage === false} />
          {scope.text && !scope.image && hasImage !== false && post.has_image ? <p className="text-xs text-warn-ink">The current image stays. If its headline repeats the old hook, regenerate the image too.</p> : null}
        </fieldset>
        <label className="label">What should change?
          <textarea ref={ref} className={cn('input min-h-[130px] resize-y font-normal leading-relaxed', touched && problem && '!border-danger')} value={change} onChange={(e) => setChange(e.target.value)}
            placeholder={'Be specific, for example:\n• Lead with the hours saved, not the feature name\n• Drop the second paragraph and the hashtags\n• Use the dashboard screenshot instead of the diagram'} aria-invalid={touched && !!problem} aria-describedby="regen-help" />
          <span id="regen-help" className={cn('text-xs font-medium', touched && problem ? 'text-danger' : 'text-gray-500')}>{touched && problem ? problem : `${len} characters · required`}</span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || (touched && !!problem)}>{busy ? <Spinner /> : <ArrowsClockwise size={14} />}{busy ? 'Starting…' : 'Regenerate'}</button>
        </div>
      </form>
    </div>
  );
}
