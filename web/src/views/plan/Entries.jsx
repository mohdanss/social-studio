import React, { useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, Check, ImageSquare, LockSimple, LockSimpleOpen, TextT, Trash, X } from '@phosphor-icons/react';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { PlatformBadge, Spinner } from '../../ui.jsx';
import { Tick, optionClass } from '../generate/kit.jsx';
import { REASONS, niceDate } from './state.js';

export const TypeIcon = ({ type, size = 12 }) => (type === 'text' ? <TextT size={size} data-tip="Text post" /> : <ImageSquare size={size} data-tip="Image post" />);

// Reason chips plus an optional one-line note. Used from a card and from the drawer.
export function RegenMenu({ onRun, onClose, label = 'Regenerate', className }) {
  const [reasons, setReasons] = useState([]);
  const [note, setNote] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    if (!onClose) return undefined;
    const h = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener('keydown', h); document.addEventListener('mousedown', away);
    return () => { document.removeEventListener('keydown', h); document.removeEventListener('mousedown', away); };
  }, [onClose]);
  const toggle = (k) => setReasons((r) => (r.includes(k) ? r.filter((x) => x !== k) : [...r, k]));
  return (
    <div ref={ref} className={cn('space-y-3', className)}>
      <div className="eyebrow">What should change? (optional)</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Reasons">
        {REASONS.map(([k, name]) => <button key={k} type="button" aria-pressed={reasons.includes(k)} onClick={() => toggle(k)}
          className={cn('chip !py-1 !text-xs hover:bg-white/15', reasons.includes(k) && '!bg-primary !text-on-accent')}>{name}</button>)}
      </div>
      <input className="input !text-xs" maxLength={200} placeholder="Or say it in a few words" value={note} onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onRun({ reasons, note }); } }} />
      <button type="button" className="btn btn-primary btn-sm w-full" onClick={() => onRun({ reasons, note })}><ArrowsClockwise size={12} weight="bold" />{label}</button>
    </div>
  );
}

export function EntryCard({ e, wide, replacing, onOpen, onLock, onRemove, onRegen, dragProps }) {
  const { meta } = useStudio();
  const [menu, setMenu] = useState(false);
  const plat = (slug) => meta.platforms.find((p) => p.slug === slug)?.label || slug;
  return (
    <div {...dragProps} className={cn('group relative rounded-xl border bg-surface-1 p-2.5 text-left shadow-card transition', e.locked ? 'border-primary/60' : 'border-white/10 hover:border-white/30', replacing && 'pointer-events-none opacity-60', dragProps && !replacing && 'cursor-grab active:cursor-grabbing')}>
      <button type="button" onClick={onOpen} className="block w-full text-left" data-tip="Open to edit">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500">
          <TypeIcon type={e.type} />{wide && <span>{niceDate(e.date, { weekday: true })} · {e.time}</span>}
          {e.locked && <LockSimple size={11} weight="fill" className="text-primary" data-tip="Locked: kept when you regenerate" />}
        </span>
        <span className={cn('mt-1 block text-[13px] font-semibold leading-snug', !wide && 'line-clamp-3')}>{e.title}</span>
        {wide && e.angle && <span className="mt-0.5 block text-xs leading-snug text-gray-400">{e.angle}</span>}
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {e.pillar && <span className="chip block max-w-full truncate !px-2 !py-px !text-[10px]" data-tip={e.pillar}>{e.pillar}</span>}
          {e.platforms.map((p) => <PlatformBadge key={p.platform} slug={p.platform} label={plat(p.platform)} showLabel={false} />)}
        </span>
      </button>
      <div className={cn('absolute right-1.5 top-1.5 flex gap-0.5 rounded-lg bg-surface-1/95 p-0.5 opacity-0 shadow-card transition-opacity focus-within:opacity-100 group-hover:opacity-100', menu && '!opacity-100')}>
        <button type="button" aria-label={e.locked ? 'Unlock' : 'Lock this topic'} aria-pressed={e.locked} onClick={onLock} className="grid h-6 w-6 place-items-center rounded-md text-gray-400 hover:bg-white/10 hover:text-white">{e.locked ? <LockSimple size={13} weight="fill" /> : <LockSimpleOpen size={13} />}</button>
        <button type="button" aria-label="Regenerate this topic" aria-expanded={menu} disabled={e.locked} onClick={() => setMenu((m) => !m)} className="grid h-6 w-6 place-items-center rounded-md text-gray-400 hover:bg-white/10 hover:text-white disabled:opacity-30"><ArrowsClockwise size={13} /></button>
        <button type="button" aria-label="Remove this topic" onClick={onRemove} className="grid h-6 w-6 place-items-center rounded-md text-gray-400 hover:bg-danger/15 hover:text-danger"><Trash size={13} /></button>
      </div>
      {menu && <div className="absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-white/15 bg-surface-1 p-3 shadow-pop"><RegenMenu onClose={() => setMenu(false)} onRun={(b) => { setMenu(false); onRegen(b); }} /></div>}
      {replacing && <span className="absolute inset-0 grid place-items-center rounded-xl bg-surface-1/60"><span className="flex items-center gap-2 text-xs font-semibold"><Spinner size={13} />Regenerating…</span></span>}
    </div>
  );
}

export function EmptySlot({ date, time, busy, onSuggest, onAdd, readOnly }) {
  if (busy) return <div className="grid min-h-[72px] place-items-center rounded-xl border border-dashed border-warn/50 bg-warn/10 text-xs font-semibold text-warn-ink"><span className="flex items-center gap-2"><Spinner size={12} />Suggesting…</span></div>;
  return (
    <div className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-white/20 p-2 text-center" data-date={date}>
      <span className="text-[11px] text-gray-500">Empty slot · {time}</span>
      {!readOnly && <span className="flex gap-1"><button type="button" className="btn btn-sm !h-6 !px-2 !text-[11px]" onClick={onSuggest}>Suggest</button><button type="button" className="btn btn-sm !h-6 !px-2 !text-[11px]" onClick={onAdd}>Write</button></span>}
    </div>
  );
}

// Edit one topic, or add a new one (entry === null, with `date` preset).
export function EntryDrawer({ plan, entry, date, replacing, onClose, onSave, onRemove, onRegen, onLock }) {
  const { meta } = useStudio();
  const isNew = !entry;
  const base = entry || { date, time: plan.params.time, title: '', angle: '', pillar: '', type: 'image', platforms: plan.params.platforms, writing: '', image: '' };
  const [f, setF] = useState(base);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  const pillars = [...new Set([...(plan.params.pillars.length ? plan.params.pillars.map((p) => p.label) : []), f.pillar].filter(Boolean))];
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  const togglePlat = (slug) => setF((o) => {
    const has = o.platforms.some((p) => p.platform === slug);
    if (has) return o.platforms.length > 1 ? { ...o, platforms: o.platforms.filter((p) => p.platform !== slug) } : o;
    const pl = meta.platforms.find((p) => p.slug === slug);
    return { ...o, platforms: [...o.platforms, { platform: slug, format: pl.default_format }] };
  });
  const save = async () => {
    setSaving(true);
    const patch = Object.fromEntries(['title', 'angle', 'pillar', 'type', 'date', 'time', 'writing', 'image'].filter((k) => f[k] !== base[k]).map((k) => [k, f[k]]));
    if (JSON.stringify(f.platforms) !== JSON.stringify(base.platforms)) patch.platforms = f.platforms;
    const ok = await onSave(isNew ? { ...f } : patch);
    setSaving(false);
    if (ok) onClose();
  };
  const textOnly = f.type === 'text';
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label={isNew ? 'Add a topic' : 'Edit topic'} className="flex h-full w-full max-w-md animate-rise flex-col border-l border-white/10 bg-surface-1 shadow-pop">
        <header className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <h2 className="flex-1 text-xl">{isNew ? 'Add a topic' : 'Edit topic'}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10"><X size={16} /></button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          <label className="label">Topic<input autoFocus className="input !text-base" maxLength={90} value={f.title} onChange={set('title')} /></label>
          <label className="label">Angle (one line)<input className="input" maxLength={160} value={f.angle} onChange={set('angle')} /></label>
          <div className="grid grid-cols-2 gap-4">
            <label className="label">Date<input type="date" className="input" min={plan.params.start} max={plan.params.end} value={f.date} onChange={set('date')} /></label>
            <label className="label">Time<input type="time" className="input" value={f.time} onChange={set('time')} /></label>
          </div>
          <div className="space-y-2"><div className="label">Type</div>
            <div role="radiogroup" aria-label="Post type" className="grid grid-cols-2 gap-2">
              {[['image', 'Image post', ImageSquare], ['text', 'Text post', TextT]].map(([k, name, Icon]) => <button key={k} type="button" role="radio" aria-checked={f.type === k} onClick={() => setF((o) => ({ ...o, type: k }))} className={optionClass(f.type === k) + ' flex h-10 items-center justify-center gap-2 text-[13px] font-bold'}><Icon size={15} />{name}{f.type === k && <Tick />}</button>)}
            </div></div>
          <label className="label">Pillar
            <select className="input" value={f.pillar} onChange={set('pillar')}><option value="">None</option>{pillars.map((p) => <option key={p}>{p}</option>)}</select></label>
          <div className="space-y-2"><div className="label">Platforms</div>
            <div role="group" aria-label="Platforms" className="flex flex-wrap gap-2">
              {meta.platforms.map((p) => { const on = f.platforms.some((x) => x.platform === p.slug); return <button key={p.slug} type="button" role="checkbox" aria-checked={on} onClick={() => togglePlat(p.slug)} className={optionClass(on) + ' flex h-10 items-center gap-2 px-3 text-[13px] font-bold'}><PlatformBadge slug={p.slug} label={p.label} showLabel={false} />{p.label}{on && <Check size={12} weight="bold" className="text-primary" />}</button>; })}
            </div></div>
          <label className="label">What to cover<textarea className="input min-h-[72px] resize-y font-normal" maxLength={400} value={f.writing} onChange={set('writing')} /></label>
          {!textOnly && <label className="label">What the image shows<textarea className="input min-h-[72px] resize-y font-normal" maxLength={400} value={f.image} onChange={set('image')} /></label>}
          {!isNew && (entry.why || entry.basis) && (
            <div className="space-y-1 rounded-xl bg-white/[.05] p-3 text-xs leading-relaxed text-gray-400">
              {entry.why && <p><b className="text-gray-300">Why this slot:</b> {entry.why}</p>}
              {entry.basis && <p><b className="text-gray-300">Based on:</b> {entry.basis}</p>}
            </div>
          )}
          {!isNew && !entry.locked && (
            <div className="space-y-3 rounded-xl border border-white/10 p-3.5">
              {replacing ? <p className="flex items-center gap-2 text-xs font-semibold"><Spinner size={13} />Regenerating this topic…</p> : <RegenMenu label="Regenerate this topic" onRun={(b) => { onRegen(b); onClose(); }} />}
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t border-white/10 px-5 py-3.5">
          {!isNew && <button type="button" className="btn btn-sm" onClick={onLock}>{entry.locked ? <><LockSimpleOpen size={13} />Unlock</> : <><LockSimple size={13} />Lock</>}</button>}
          {!isNew && <button type="button" className="btn btn-sm btn-danger" onClick={() => { onRemove(); onClose(); }}><Trash size={13} />Remove</button>}
          <span className="flex-1" />
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={saving || (!isNew && !dirty) || f.title.trim().length < 3} onClick={save}>{saving ? <Spinner size={13} /> : null}{isNew ? 'Add topic' : 'Save'}</button>
        </footer>
      </aside>
    </div>
  );
}
