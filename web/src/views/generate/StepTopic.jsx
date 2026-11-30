import React, { useCallback, useMemo, useState } from 'react';
import { Lightbulb, MagnifyingGlass, PencilSimple, Shuffle, X } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { Empty, RuleLink, Skeleton, productHref } from '../../ui.jsx';
import { Kbd, Tick, onArrowNav, optionClass, useNumberKeys } from './kit.jsx';

const MODES = [
  ['backlog', 'Backlog', Lightbulb],
  ['own', 'My own', PencilSimple],
  ['surprise', 'Surprise me', Shuffle],
];

// An editable chip: shows the guidance, click to edit inline, empty removes it.
function GuidanceChip({ label, value, onChange }) {
  const [edit, setEdit] = useState(false);
  if (!value && !edit) return null;
  if (edit) return <input autoFocus aria-label={label} className="input !h-8 !text-xs" value={value} onChange={(e) => onChange(e.target.value)} onBlur={() => setEdit(false)} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); setEdit(false); } }} />;
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-white/[.07] py-1 pl-3 pr-1 text-xs text-gray-300">
      <button type="button" className="truncate text-left" data-tip={`${value} (click to edit)`} onClick={() => setEdit(true)}><b>{label}:</b> {value}</button>
      <button type="button" aria-label={`Remove ${label.toLowerCase()}`} className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-white/10" onClick={() => onChange('')}><X size={10} weight="bold" /></button>
    </span>
  );
}

export const GuidanceChips = ({ s, set }) => (s.writing || s.image) ? (
  <div className="flex flex-wrap gap-2" aria-label="Guidance from the backlog">
    <GuidanceChip label="Writing guidance" value={s.writing} onChange={(v) => set({ writing: v })} />
    <GuidanceChip label="Image guidance" value={s.image} onChange={(v) => set({ image: v })} />
  </div>
) : null;

export default function StepTopic({ s, set, ctx, next }) {
  const { backlog, usedOn } = ctx; // backlog: null while loading
  const [q, setQ] = useState('');
  const list = useMemo(() => (backlog || []).filter((t) => !q || `${t.title} ${t.text}`.toLowerCase().includes(q.toLowerCase())), [backlog, q]);
  const pickTopic = useCallback((t) => { set({ topic: t.title, writing: t.text || '', image: t.image || '' }); next(); }, [set, next]);
  useNumberKeys(list.length, (i) => pickTopic(list[i]), s.topicMode === 'backlog' && !!backlog);
  const mode = (m) => set({ topicMode: m, ...(m === 'surprise' ? { topic: '', writing: '', image: '' } : {}) });
  const hint = (t) => (t.text || t.image || '').split(/(?<=[.!?])\s/)[0];

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="How do you want to choose?" className="grid grid-cols-3 gap-1 rounded-xl bg-white/[.06] p-1">
        {MODES.map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={s.topicMode === k} onClick={() => mode(k)}
            className={cn('flex h-10 items-center justify-center gap-2 rounded-lg px-2 text-[13px] font-semibold transition-colors', s.topicMode === k ? 'bg-surface-1 shadow-card' : 'text-gray-400 hover:text-white')}>
            <Icon size={15} className="hidden shrink-0 sm:block" /><span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {s.topicMode === 'backlog' && (backlog === null ? <div className="grid gap-2 sm:grid-cols-2" aria-busy="true" aria-label="Loading the backlog">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[84px]" />)}</div> : backlog.length === 0 ? (
        <Empty>
          <p className="mb-2 text-sm font-semibold text-gray-300">Nothing planned for this product yet.</p>
          <p className="mb-3">Add a few ideas and they show up here, ready to pick.</p>
          <RuleLink href={productHref(s.product, 'topics.md')} tip="Add topics to this product's backlog">Add topics</RuleLink>
        </Empty>
      ) : (
        <div className="space-y-3">
          <label className="relative block"><span className="sr-only">Search the backlog</span>
            <MagnifyingGlass size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input className="input !pl-9" type="search" placeholder={`Search ${backlog.length} topics`} value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <div role="radiogroup" aria-label="Topic backlog" onKeyDown={onArrowNav} className="grid max-h-[440px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {list.length === 0 && <p className="col-span-full py-6 text-center text-gray-500">No topic matches "{q}". Try "My own idea".</p>}
            {list.map((t, i) => {
              const on = t.title === s.topic; const used = usedOn(t.title);
              return (
                <button key={t.title} type="button" role="radio" aria-checked={on} tabIndex={on || (!s.topic && i === 0) ? 0 : -1} onClick={() => pickTopic(t)} className={optionClass(on) + ' flex flex-col gap-1.5 p-3.5'}>
                  <span className="flex items-start gap-2"><span className="flex-1 text-[13.5px] font-bold leading-snug">{t.title}</span>{on ? <Tick /> : i < 9 && <Kbd>{i + 1}</Kbd>}</span>
                  {hint(t) && <span className="line-clamp-2 text-xs leading-snug text-gray-500">{hint(t)}</span>}
                  {used.length > 0 && <span className="chip self-start !bg-warn/20 !text-warn-ink">Used on {used.join(', ')}</span>}
                </button>
              );
            })}
          </div>
          <RuleLink href={productHref(s.product, 'topics.md')} tip="Add or edit this product's topic backlog">Edit the backlog</RuleLink>
        </div>
      ))}

      {s.topicMode === 'own' && (
        <label className="label text-sm">Your idea in a sentence
          <input autoFocus className="input !py-3 !text-base" value={s.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="e.g. Why we stopped sending weekly status reports" />
          <span className="text-xs font-normal text-gray-500">Short is fine. The agent works out the angle.</span></label>
      )}

      {s.topicMode === 'surprise' && (
        <div className="rounded-xl border border-dashed border-white/15 p-6 text-center">
          <Shuffle size={26} className="mx-auto mb-2 text-gray-500" />
          <p className="font-display text-xl">Leave it to the agent</p>
          <p className="mx-auto mt-1 max-w-sm text-gray-400">It checks what this product has already posted and picks an unused topic from the backlog. It tells you which one.</p>
          <button type="button" className="btn btn-primary mt-4" onClick={next}>Surprise me</button>
        </div>
      )}

      {s.topicMode !== 'surprise' && <GuidanceChips s={s} set={set} />}
    </div>
  );
}
