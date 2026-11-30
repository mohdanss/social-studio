import React, { useState } from 'react';
import { CalendarBlank, Check, Plus, X } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { PlatformBadge, ProductDot, RuleLink, Skeleton, productHref } from '../../ui.jsx';
import { Tick, onArrowNav, optionClass } from '../generate/kit.jsx';
import { BACKLOGS, CADENCES, DURATIONS, MAX_DAYS, MIXES, SHAPES, WEEKDAYS, WEIGHTS, addDays, niceDate, niceRange, resolveDates, spanLabel, todayStr } from './state.js';

export { default as StepProduct } from '../generate/StepProduct.jsx';
export { default as StepPlatforms } from '../generate/StepPlatforms.jsx';

// A row of mutually exclusive choices, drawn as one joined control.
function Segmented({ label, value, onChange, options }) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onArrowNav} className="inline-flex flex-wrap gap-1 rounded-xl bg-white/[.06] p-1">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button key={o.key} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.key)} data-tip={o.hint}
            className={cn('h-9 rounded-lg px-3.5 text-[13px] font-semibold transition-colors', on ? 'bg-surface-1 shadow-card' : 'text-gray-400 hover:text-white')}>{o.label}</button>
        );
      })}
    </div>
  );
}

const Section = ({ title, hint, children }) => (
  <section className="space-y-3">
    <div><h2 className="font-sans text-[13px] font-bold">{title}</h2>{hint && <p className="mt-0.5 text-xs text-gray-500">{hint}</p>}</div>
    {children}
  </section>
);

export function StepWhen({ s, set, ctx }) {
  const { preview } = ctx;
  const { start, end } = resolveDates(s);
  const [skipDraft, setSkipDraft] = useState('');
  const maxEnd = addDays(s.start, MAX_DAYS - 1);
  const toggleDay = (d) => set((o) => ({ days: o.days.includes(d) ? o.days.filter((x) => x !== d) : [...o.days, d].sort() }));
  const sameDays = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const addSkip = () => { if (skipDraft && !s.skip.includes(skipDraft)) set({ skip: [...s.skip, skipDraft].sort() }); setSkipDraft(''); };

  return (
    <div className="space-y-8">
      <Section title="How long" hint="Up to 3 months. Shorter is fine, even a single week.">
        <div role="radiogroup" aria-label="Duration" onKeyDown={onArrowNav} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {DURATIONS.map((d) => {
            const on = s.duration === d.key;
            return (
              <button key={d.key} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className={optionClass(on) + ' flex h-12 items-center justify-center gap-2 px-3 text-[13px] font-bold'}
                onClick={() => set({ duration: d.key, ...(d.key === 'custom' ? { end: end } : {}) })}>{d.key === 'custom' && <CalendarBlank size={14} />}{d.label}{on && <Tick />}</button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="label">Starts<input type="date" className="input !w-auto" min={todayStr()} value={s.start} onChange={(e) => set({ start: e.target.value })} /></label>
          {s.duration === 'custom' && <label className="label">Ends<input type="date" className="input !w-auto" min={s.start} max={maxEnd} value={s.end} onChange={(e) => set({ end: e.target.value })} /></label>}
          {/^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start && <p className="pb-2 text-[13px] text-gray-400"><b className="text-white">{niceRange(start, end)}</b> · {spanLabel(start, end)}</p>}
        </div>
      </Section>

      <Section title="How often" hint="Pick a rhythm or choose the exact days.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rhythm presets">
          {CADENCES.map((c) => <button key={c.label} type="button" aria-pressed={sameDays(c.days, s.days)} onClick={() => set({ days: c.days })}
            className={cn('btn', sameDays(c.days, s.days) && '!border-primary !bg-primary/15')}>{c.label}</button>)}
        </div>
        <div role="group" aria-label="Posting days" className="flex flex-wrap gap-2">
          {WEEKDAYS.map(([d, label]) => {
            const on = s.days.includes(d);
            return <button key={d} type="button" role="checkbox" aria-checked={on} aria-label={label} data-tip={label} onClick={() => toggleDay(d)} className={cn(optionClass(on), '!rounded-full grid h-11 w-11 place-items-center text-[13px] font-bold')}>{label[0]}</button>;
          })}
        </div>
        <label className="label w-32">Time<input type="time" className="input" value={s.time} onChange={(e) => set({ time: e.target.value || '09:00' })} /></label>
      </Section>

      <Section title="Skip these dates" hint="Holidays, launches, anything you want left empty. Optional.">
        <div className="flex flex-wrap items-center gap-2">
          {s.skip.map((d) => (
            <span key={d} className="chip !py-1 pr-1">{niceDate(d, { weekday: true })}
              <button type="button" aria-label={`Stop skipping ${d}`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/10" onClick={() => set({ skip: s.skip.filter((x) => x !== d) })}><X size={10} weight="bold" /></button></span>
          ))}
          <input type="date" aria-label="Date to skip" className="input !w-auto" min={start} max={end} value={skipDraft} onChange={(e) => setSkipDraft(e.target.value)} />
          <button type="button" className="btn btn-sm" disabled={!skipDraft} onClick={addSkip}><Plus size={12} weight="bold" />Skip</button>
        </div>
      </Section>

      <div className={cn('rounded-xl border px-4 py-3 text-[13px]', preview?.count ? 'border-primary/50 bg-primary/10' : 'border-white/10 text-gray-500')} role="status">
        {preview == null ? 'Counting…' : preview.count ? <><b>{preview.count} post{preview.count === 1 ? '' : 's'}</b> will be planned{preview.chunks > 1 && <span className="text-gray-400"> · generated in {preview.chunks} parts of up to 4 weeks</span>}</> : (preview.error || 'No posting days fall in that range yet.')}
      </div>
    </div>
  );
}

export function StepWhat({ s, set, ctx }) {
  const { options } = ctx;
  if (!options || !s.pillars) return <div className="space-y-3" aria-busy="true" aria-label="Loading"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>;
  const on = s.pillars;
  const toggle = (label) => set((o) => { const { [label]: gone, ...rest } = o.pillars; return { pillars: gone ? rest : { ...o.pillars, [label]: 2 } }; });
  const weigh = (label, w) => set((o) => ({ pillars: { ...o.pillars, [label]: w } }));
  return (
    <div className="space-y-8">
      <Section title="What is it for" hint="This steers the calls to action and how product-heavy the topics get.">
        <div role="radiogroup" aria-label="Goal" onKeyDown={onArrowNav} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {options.goals.map((g) => {
            const sel = s.goal === g.key;
            return (
              <button key={g.key} type="button" role="radio" aria-checked={sel} tabIndex={sel ? 0 : -1} onClick={() => set({ goal: g.key })} className={optionClass(sel) + ' flex flex-col gap-1 p-3'}>
                <span className="flex items-center gap-2 text-[13px] font-bold">{g.label}{sel && <Tick />}</span>
                <span className="text-xs leading-snug text-gray-500">{g.hint}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Focus" hint="Turn pillars on and set how much of the plan each one gets. Leave all off and the planner balances them.">
        <ul className="grid gap-2 lg:grid-cols-2">
          {options.pillars.map((label) => {
            const w = on[label];
            return (
              <li key={label} className={cn('flex items-center gap-3 rounded-xl border p-2.5 pl-3', w ? 'border-primary/60 bg-primary/10' : 'border-white/10')}>
                <button type="button" role="checkbox" aria-checked={!!w} onClick={() => toggle(label)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                  <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-md border', w ? 'border-transparent bg-primary text-on-accent' : 'border-white/25')}>{w && <Check size={12} weight="bold" />}</span>
                  <span className="truncate text-[13px] font-semibold">{label}</span>
                </button>
                {w && (
                  <span role="radiogroup" aria-label={`${label} share`} className="inline-flex rounded-lg bg-white/[.07] p-0.5">
                    {WEIGHTS.map(([v, name]) => <button key={v} type="button" role="radio" aria-checked={w === v} onClick={() => weigh(label, v)}
                      className={cn('h-7 rounded-md px-2.5 text-xs font-semibold', w === v ? 'bg-surface-1 shadow-card' : 'text-gray-400 hover:text-white')}>{name}</button>)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <RuleLink href={productHref(s.product, 'product.md')} tip="Add a pillars list to this product's front matter to change these">About these pillars</RuleLink>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Image or text"><Segmented label="Post mix" value={s.mix} onChange={(mix) => set({ mix })} options={MIXES} /></Section>
        <Section title="Ideas from the backlog" hint={`${options.backlog.unused} of ${options.backlog.total} backlog topics are unused.`}>
          <Segmented label="Backlog use" value={s.backlog} onChange={(backlog) => set({ backlog })} options={BACKLOGS} />
        </Section>
      </div>

      <Section title="Shape of the plan">
        <div role="radiogroup" aria-label="Shape" onKeyDown={onArrowNav} className="grid gap-2 sm:grid-cols-2">
          {SHAPES.map((x) => {
            const sel = s.shape === x.key;
            return (
              <button key={x.key} type="button" role="radio" aria-checked={sel} tabIndex={sel ? 0 : -1} onClick={() => set({ shape: x.key })} className={optionClass(sel) + ' flex flex-col gap-1 p-3.5'}>
                <span className="flex items-center gap-2 text-[13px] font-bold">{x.label}{sel && <Tick />}</span>
                <span className="text-xs leading-snug text-gray-500">{x.hint}</span>
              </button>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

const Row = ({ label, children, onEdit }) => (
  <div className="flex items-start gap-4 border-t border-white/10 px-4 py-3 first:border-t-0">
    <span className="w-24 shrink-0 pt-px text-[13px] font-bold">{label}</span>
    <span className="min-w-0 flex-1 text-[13px] text-gray-300">{children}</span>
    <button type="button" className="text-xs font-semibold text-gray-500 underline underline-offset-2 hover:text-primary" onClick={onEdit}>Edit</button>
  </div>
);

export function StepReview({ s, set, ctx, jump }) {
  const { meta, options, preview } = ctx;
  const { start, end } = resolveDates(s);
  const product = meta.products.find((p) => p.slug === s.product);
  const goal = options?.goals.find((g) => g.key === s.goal);
  const pillars = Object.entries(s.pillars || {});
  const days = WEEKDAYS.filter(([d]) => s.days.includes(d)).map(([, l]) => l).join(', ');
  const [note, setNote] = useState(!!s.note);
  return (
    <div className="space-y-5">
      <div className="panel overflow-hidden">
        <Row label="Product" onEdit={() => jump(0)}><span className="inline-flex items-center gap-2"><ProductDot color={product?.accent} />{product?.name}</span></Row>
        <Row label="When" onEdit={() => jump(1)}>{niceRange(start, end)} · {spanLabel(start, end)}<br /><span className="text-gray-500">{days} at {s.time}{s.skip.length ? ` · skipping ${s.skip.length} date${s.skip.length === 1 ? '' : 's'}` : ''}</span></Row>
        <Row label="Focus" onEdit={() => jump(2)}>{goal?.label}{pillars.length ? ` · ${pillars.map(([l, w]) => `${l} (${WEIGHTS.find((x) => x[0] === w)[1].toLowerCase()})`).join(', ')}` : ' · balanced across all pillars'}<br /><span className="text-gray-500">{MIXES.find((m) => m.key === s.mix).label} · {SHAPES.find((m) => m.key === s.shape).label.toLowerCase()} · {BACKLOGS.find((m) => m.key === s.backlog).label.toLowerCase()}</span></Row>
        <Row label="Platforms" onEdit={() => jump(3)}><span className="flex flex-wrap items-center gap-3">{Object.keys(s.picked).map((k) => <PlatformBadge key={k} slug={k} label={meta.platforms.find((p) => p.slug === k)?.label || k} />)}</span><span className="text-gray-500">One topic is adapted for each platform.</span></Row>
      </div>

      <div className="rounded-xl border border-primary/50 bg-primary/10 px-4 py-3 text-[13px]" role="status">
        <b>{preview?.count ?? '…'} topics</b> will be proposed{preview?.chunks > 1 ? `, in ${preview.chunks} parts` : ''}. You review everything before anything is created, and nothing is drafted until you ask.
      </div>

      {note ? (
        <label className="label">One extra thing to keep in mind (optional)<input autoFocus className="input" maxLength={200} value={s.note} onChange={(e) => set({ note: e.target.value })} placeholder="e.g. avoid anything about pricing" /></label>
      ) : <button type="button" className="text-xs font-semibold text-gray-400 underline underline-offset-2 hover:text-primary" onClick={() => setNote(true)}>Add a note for the planner</button>}
    </div>
  );
}
