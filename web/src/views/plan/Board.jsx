import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise, CalendarPlus, CaretDown, Check, Lightning, ListBullets, Plus, SquaresFour, X, Warning } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { PageHeader, ProductDot, Skeleton, Spinner } from '../../ui.jsx';
import { JobLogView, useJob } from '../generate/JobLog.jsx';
import { EmptySlot, EntryCard, EntryDrawer, RegenMenu } from './Entries.jsx';
import { MAX_DAYS, addDays, diffDays, mondayOf, niceDate, niceRange, spanLabel, todayStr } from './state.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// A button that opens a small panel under it. Closes on outside click or Escape.
function Pop({ label, icon: Icon, disabled, tip, children, align = 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className="btn" disabled={disabled} aria-expanded={open} data-tip={tip} onClick={() => setOpen((o) => !o)}><Icon size={14} />{label}<CaretDown size={11} /></button>
      {open && <div className={cn('absolute top-full z-30 mt-1.5 w-72 rounded-xl border border-white/15 bg-surface-1 p-3.5 shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

// --- progress and failure -------------------------------------------------------------------------------------
function Generating({ plan, onStop }) {
  const { log, status } = useJob(plan.fill?.job_id);
  const [details, setDetails] = useState(false);
  const f = plan.fill;
  const parts = f?.total || 1;
  const stage = f ? `Part ${f.index + 1} of ${parts}` : 'Finishing up';
  return (
    <section className="panel mx-auto max-w-2xl space-y-5 p-6 sm:p-8" aria-live="polite" aria-label="Planning progress">
      <div className="flex items-center gap-3"><Spinner size={18} /><h2 className="text-2xl">Planning {plural(plan.slots.length, 'topic')}…</h2></div>
      <div>
        <div className="mb-1.5 flex justify-between text-xs"><b>{stage}</b><span className="text-gray-500">{plan.entries.length} of {plan.slots.length} topics so far</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={plan.slots.length} aria-valuenow={plan.entries.length}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${Math.max(4, (plan.entries.length / Math.max(1, plan.slots.length)) * 100)}%` }} />
        </div>
      </div>
      <ol className="space-y-1.5 text-[13px] text-gray-400">
        <li className="flex items-center gap-2"><Check size={13} weight="bold" className="text-primary" />Reading the product, its rules and what has been posted</li>
        <li className="flex items-center gap-2"><Spinner size={13} />Choosing a topic for each posting day{parts > 1 && <span className="text-gray-500"> (in {parts} parts of up to 4 weeks)</span>}</li>
        <li className="flex items-center gap-2 text-gray-500"><span className="grid h-[13px] w-[13px] place-items-center"><span className="h-1.5 w-1.5 rounded-full bg-gray-500" /></span>Checking dates, platforms and repeats</li>
      </ol>
      <p className="text-xs text-gray-500">You can leave this page. The plan keeps going and will be here when you come back.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-sm" onClick={onStop}><X size={14} aria-hidden />Stop</button>
        <button type="button" aria-expanded={details} onClick={() => setDetails((d) => !d)} className="flex items-center gap-1.5 text-xs font-semibold text-gray-300 hover:text-primary">{details ? 'Hide details' : 'Show details'}<CaretDown size={12} className={cn('transition-transform', details && 'rotate-180')} /></button>
      </div>
      {details && f?.job_id && <JobLogView jobId={f.job_id} log={log} status={status} />}
    </section>
  );
}

function Failed({ plan, onRetry, onBack }) {
  const { go } = useStudio();
  return (
    <section className="panel mx-auto max-w-2xl space-y-4 border-danger/40 p-6 sm:p-8" role="alert">
      <div className="flex items-center gap-3"><Warning size={20} className="text-danger" /><h2 className="text-2xl">The plan didn't finish</h2></div>
      <p className="text-[13px] leading-relaxed text-gray-300">{plan.error || 'The planner stopped before it produced any topics.'}</p>
      <p className="text-xs text-gray-500">Nothing was created. The full log is under Jobs. A missing rule in the product file is the usual cause.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={onRetry}><ArrowsClockwise size={14} />Try again with the same answers</button>
        <button type="button" className="btn" onClick={() => go('plan', { new: 1, product: plan.product })}>Change my answers</button>
        <a className="btn" href="#/jobs">Open Jobs</a>
        <button type="button" className="btn border-transparent text-gray-400" onClick={onBack}>Discard</button>
      </div>
    </section>
  );
}

// --- the two views --------------------------------------------------------------------------------------------
function Calendar({ plan, readOnly, handlers, ui }) {
  const { start, end } = plan.params;
  const weeks = useMemo(() => { const out = []; for (let m = mondayOf(start); m <= end; m = addDays(m, 7)) out.push(Array.from({ length: 7 }, (_, i) => addDays(m, i))); return out; }, [start, end]);
  const slotSet = new Set(plan.slots.map((s) => s.date));
  const by = {}; plan.entries.forEach((e) => (by[e.date] ||= []).push(e));
  const [over, setOver] = useState('');
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <div className="space-y-3 overflow-x-auto" role="grid" aria-label="Plan calendar">
      <div className="grid min-w-[980px] grid-cols-7 gap-2 px-px text-[11px] font-bold uppercase tracking-wider text-gray-500" role="row">{DOW.map((d) => <div key={d} role="columnheader" className="px-1">{d}</div>)}</div>
      {weeks.map((week) => (
        <div key={week[0]} className="grid min-w-[980px] grid-cols-7 gap-2" role="row">
          {week.map((d) => {
            const inRange = d >= start && d <= end;
            const list = by[d] || [];
            const skipped = plan.params.skip.includes(d);
            return (
              <div key={d} role="gridcell" aria-label={niceDate(d, { weekday: true })} onDragOver={(e) => { if (inRange && !readOnly) { e.preventDefault(); setOver(d); } }} onDragLeave={() => setOver('')}
                onDrop={(e) => { e.preventDefault(); setOver(''); const id = e.dataTransfer.getData('text/plain'); if (id && inRange) handlers.move(id, d); }}
                className={cn('min-h-[104px] space-y-1.5 rounded-xl p-1.5 transition-colors', inRange ? 'bg-white/[.035]' : 'opacity-30', over === d && 'bg-primary/15 ring-1 ring-primary', skipped && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgb(var(--c-fg)/.04)_6px,rgb(var(--c-fg)/.04)_12px)]')}>
                <div className="flex items-center justify-between px-1 text-[11px] text-gray-500"><span className={cn('font-semibold', d === todayStr() && 'text-primary')}>{new Date(d + 'T00:00:00Z').getUTCDate() === 1 || d === start ? niceDate(d) : new Date(d + 'T00:00:00Z').getUTCDate()}</span>{skipped && <span>skipped</span>}</div>
                {list.map((e) => <EntryCard key={e.id} e={e} replacing={ui.replacing(e)} onOpen={() => ui.open(e.id)} onLock={() => handlers.lock(e)} onRemove={() => handlers.remove(e)} onRegen={(b) => handlers.regen(e, b)}
                  dragProps={readOnly ? undefined : { draggable: true, onDragStart: (ev) => { ev.dataTransfer.setData('text/plain', e.id); ev.dataTransfer.effectAllowed = 'move'; } }} />)}
                {inRange && !list.length && slotSet.has(d) && <EmptySlot date={d} time={plan.params.time} busy={ui.slotBusy(d)} readOnly={readOnly} onSuggest={() => handlers.suggest(d)} onAdd={() => ui.add(d)} />}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function List({ plan, readOnly, handlers, ui }) {
  const rows = [...plan.entries.map((e) => ({ date: e.date, e })), ...plan.empty.map((d) => ({ date: d, empty: true }))].sort((a, b) => a.date.localeCompare(b.date));
  const groups = []; rows.forEach((r) => { const w = mondayOf(r.date); const g = groups.at(-1); if (g && g.week === w) g.rows.push(r); else groups.push({ week: w, rows: [r] }); });
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <section key={g.week} aria-label={`Week of ${niceDate(g.week)}`}>
          <h3 className="eyebrow mb-2 px-1">Week of {niceDate(g.week)}</h3>
          <div className="grid gap-2 md:grid-cols-2">
            {g.rows.map((r) => r.empty
              ? <EmptySlot key={r.date} date={r.date} time={plan.params.time} busy={ui.slotBusy(r.date)} readOnly={readOnly} onSuggest={() => handlers.suggest(r.date)} onAdd={() => ui.add(r.date)} />
              : <EntryCard key={r.e.id} wide e={r.e} replacing={ui.replacing(r.e)} onOpen={() => ui.open(r.e.id)} onLock={() => handlers.lock(r.e)} onRemove={() => handlers.remove(r.e)} onRegen={(b) => handlers.regen(r.e, b)} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

// --- confirming -----------------------------------------------------------------------------------------------
function ConfirmDialog({ plan, onClose, onDone }) {
  const { notify, meta } = useStudio();
  const [backlog, setBacklog] = useState(false);
  const [busy, setBusy] = useState(false);
  const ideas = plan.entries.reduce((n, e) => n + e.platforms.length, 0);
  const label = (s) => meta.platforms.find((p) => p.slug === s)?.label || s;
  useEffect(() => { const h = (e) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h); }, [onClose]);
  const go = async () => {
    setBusy(true);
    try { onDone(await api.post(`/api/plans/${plan.id}/confirm`, { addToBacklog: backlog })); } catch (e) { notify(e.message); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/55 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="panel w-full max-w-md animate-rise space-y-4 p-6 shadow-pop">
        <h2 id="confirm-title" className="text-2xl">Create {plural(ideas, 'idea')}?</h2>
        <p className="text-[13px] leading-relaxed text-gray-300">{plural(plan.entries.length, 'topic')} across {[...new Set(plan.entries.flatMap((e) => e.platforms.map((p) => label(p.platform))))].join(', ')} become <b>Ideas</b> on the Pipeline, each with its planned date. Nothing is written or designed yet: you draft each one when you are ready.</p>
        {plan.empty.length > 0 && <p className="flex items-start gap-2 rounded-lg bg-warn/15 p-3 text-xs text-warn-ink"><Warning size={14} className="mt-px shrink-0" />{plural(plan.empty.length, 'slot')} still {plan.empty.length === 1 ? 'has' : 'have'} no topic and will stay empty.</p>}
        <label className="flex cursor-pointer items-start gap-2.5 text-[13px]"><input type="checkbox" className="mt-0.5 accent-[rgb(var(--c-accent))]" checked={backlog} onChange={(e) => setBacklog(e.target.checked)} /><span>Also add these topics to the product's backlog<span className="block text-xs text-gray-500">So they can be reused later from Generate.</span></span></label>
        <div className="flex justify-end gap-2 pt-1"><button type="button" className="btn" onClick={onClose}>Not yet</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={go}>{busy ? <Spinner size={13} /> : <Check size={14} weight="bold" />}Create {plural(ideas, 'idea')}</button></div>
      </div>
    </div>
  );
}

// --- the board ------------------------------------------------------------------------------------------------
export default function Board({ id }) {
  const { meta, notify, go, confirm } = useStudio();
  const [plan, setPlan] = useState(undefined); // undefined = loading, null = gone
  const [view, setView] = useState(() => { try { return localStorage.getItem('ss-plan-view') || 'calendar'; } catch { return 'calendar'; } });
  const [drawer, setDrawer] = useState(null); // { id } or { date } for a new topic
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(null);
  const [warnOpen, setWarnOpen] = useState(false);

  const load = useCallback(() => api.get(`/api/plans/${id}`).then(setPlan).catch(() => setPlan(null)), [id]);
  useEffect(() => { setPlan(undefined); setDone(null); load(); }, [id]);
  const active = !!plan && (!!plan.fill || plan.status === 'generating');
  useEffect(() => { if (!active) return undefined; const t = setInterval(load, 1500); return () => clearInterval(t); }, [active, load]);
  useEffect(() => { try { localStorage.setItem('ss-plan-view', view); } catch { /* private mode */ } }, [view]);

  const act = useCallback(async (fn, ok) => {
    try { const r = await fn(); if (r?.entries) setPlan(r); if (ok) notify(ok); return true; } catch (e) { notify(e.message); return false; }
  }, [notify]);

  if (plan === undefined) return <><PageHeader title="Plan" sub="Loading…" /><div className="space-y-3" aria-busy="true"><Skeleton className="h-12" /><Skeleton className="h-64" /></div></>;
  if (plan === null) return <><PageHeader title="Plan" /><div className="panel mx-auto max-w-lg space-y-3 p-8 text-center"><h2 className="text-2xl">That plan doesn't exist any more</h2><a className="btn btn-primary" href="#/plan">Back to plans</a></div></>;

  const product = meta.products.find((p) => p.slug === plan.product);
  const { start, end } = plan.params;
  const readOnly = plan.status === 'confirmed';
  const entryById = (eid) => plan.entries.find((e) => e.id === eid);
  const fill = plan.fill;
  const handlers = {
    lock: (e) => act(() => api.patch(`/api/plans/${id}/entries/${e.id}`, { locked: !e.locked })),
    remove: (e) => act(() => api.del(`/api/plans/${id}/entries/${e.id}`), 'Topic removed. Use Suggest or Fill empty slots to replace it.'),
    regen: (e, b) => act(() => api.post(`/api/plans/${id}/entries/${e.id}/regenerate`, b)),
    suggest: (d) => act(() => api.post(`/api/plans/${id}/fill`, { dates: [d] })),
    move: (eid, d) => { const e = entryById(eid); if (e && e.date !== d) act(() => api.patch(`/api/plans/${id}/entries/${eid}`, { date: d }), `Moved to ${niceDate(d, { weekday: true })}`); },
  };
  const ui = {
    open: (eid) => setDrawer({ id: eid }), add: (date) => setDrawer({ date }),
    replacing: (e) => !!fill && fill.replace.includes(e.id),
    slotBusy: (d) => !!fill && fill.dates.includes(d),
  };
  const stop = () => api.post(`/api/plans/${id}/stop`).then(load);
  const discard = async () => { if (await confirm({ title: 'Discard this plan?', body: 'The proposed topics are deleted. Posts already created from it stay.', confirmLabel: 'Discard plan', danger: true })) { await api.del(`/api/plans/${id}`); go('plan'); } };
  const retry = async () => {
    const p = plan.params; const span = diffDays(p.start, p.end); const s = p.start < todayStr() ? todayStr() : p.start;
    try { const n = await api.post('/api/plans', { ...p, start: s, end: addDays(s, span) }); await api.del(`/api/plans/${id}`); go('plan', { id: n.id }); } catch (e) { notify(e.message); }
  };

  const head = (
    <PageHeader title="Plan" sub={product ? `${product.name} · ${niceRange(start, end)} (${spanLabel(start, end)})` : ''}>
      <a className="btn" href="#/plan">All plans</a>
    </PageHeader>
  );
  if (plan.status === 'generating') return <>{head}<Generating plan={plan} onStop={stop} /></>;
  if (plan.status === 'failed') return <>{head}<Failed plan={plan} onRetry={retry} onBack={discard} /></>;

  const drawerEntry = drawer?.id ? entryById(drawer.id) : null;
  const pillarCounts = Object.entries(plan.entries.reduce((a, e) => ({ ...a, [e.pillar || 'No pillar']: (a[e.pillar || 'No pillar'] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  const images = plan.entries.filter((e) => e.type !== 'text').length;
  const unlocked = plan.entries.filter((e) => !e.locked).length;
  const canExtend = !readOnly && diffDays(start, end) + 1 < MAX_DAYS;
  const notes = [...(plan.error ? [plan.error] : []), ...plan.warnings];

  return (
    <>
      {head}
      <div className="space-y-5">
        {done && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/50 bg-primary/10 px-4 py-3 text-[13px]" role="status">
            <Check size={16} weight="bold" className="text-primary" /><b>Created {plural(done.created.length, 'idea')} on the Pipeline.</b>
            {done.skipped > 0 && <span className="text-gray-400">{done.skipped} already existed and were skipped.</span>}{done.backlog > 0 && <span className="text-gray-400">{plural(done.backlog, 'topic')} added to the backlog.</span>}
            <span className="flex-1" /><a className="btn btn-primary btn-sm" href={`#/pipeline?${new URLSearchParams({ product: plan.product, status: 'idea' })}`}>Open the Pipeline</a>
          </div>
        )}
        {readOnly && !done && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-4 py-3 text-[13px]"><Check size={15} weight="bold" className="text-primary" />This plan is confirmed. Its topics are Ideas on the Pipeline.<span className="flex-1" /><a className="btn btn-sm" href={`#/pipeline?${new URLSearchParams({ product: plan.product, status: 'idea' })}`}>Open the Pipeline</a></div>}

        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-2 flex items-center gap-2 text-[13px] font-semibold"><ProductDot color={product?.accent} />{plural(plan.entries.length, 'topic')} <span className="font-normal text-gray-500">· {images} image, {plan.entries.length - images} text</span></span>
          <div role="group" aria-label="View" className="hidden rounded-lg bg-white/[.06] p-0.5 lg:inline-flex">
            {[['calendar', 'Calendar', SquaresFour], ['list', 'List', ListBullets]].map(([k, label, Icon]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={cn('flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold', view === k ? 'bg-surface-1 shadow-card' : 'text-gray-400 hover:text-white')}><Icon size={13} />{label}</button>)}
          </div>
          <span className="flex-1" />
          {!readOnly && <>
            <button type="button" className="btn" onClick={() => setDrawer({ date: plan.empty[0] || start })}><Plus size={14} weight="bold" />Add topic</button>
            {plan.empty.length > 0 && <button type="button" className="btn" disabled={!!fill} onClick={() => act(() => api.post(`/api/plans/${id}/fill`, {}))}><Lightning size={14} />Fill {plural(plan.empty.length, 'empty slot')}</button>}
            {canExtend && <Pop label="Extend" icon={CalendarPlus} disabled={!!fill} tip="Add more weeks, up to 3 months in total">{(close) => <ExtendForm plan={plan} onRun={(d) => { close(); act(() => api.post(`/api/plans/${id}/extend`, { end: d })); }} />}</Pop>}
            <Pop label="Regenerate" icon={ArrowsClockwise} disabled={!!fill} tip="Replace several topics at once. Locked ones can be kept.">{(close) => <PlanRegen unlocked={unlocked} total={plan.entries.length} onRun={async (scope, b) => { close(); if (scope === 'all' && !(await confirm({ title: 'Replace every topic?', body: 'Locked topics are replaced too. The current ones are gone once the new ones arrive.', confirmLabel: 'Replace everything', danger: true }))) return; act(() => api.post(`/api/plans/${id}/regenerate`, { scope, ...b })); }} />}</Pop>
            <button type="button" className="btn btn-primary" disabled={!!fill || !plan.entries.length} onClick={() => setConfirming(true)}><Check size={14} weight="bold" />Confirm plan</button>
          </>}
        </div>

        {fill && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-2.5 text-[13px]" role="status" aria-live="polite">
            <Spinner size={14} /><b>Working on {plural(fill.dates.length, 'topic')}…</b>{fill.total > 1 && <span className="text-gray-400">part {fill.index + 1} of {fill.total}</span>}<span className="flex-1" />
            <button type="button" className="btn btn-sm" onClick={stop}><X size={14} aria-hidden />Stop</button>
          </div>
        )}

        {notes.length > 0 && (
          <div className="rounded-xl border border-white/10 px-4 py-2.5 text-xs">
            <button type="button" aria-expanded={warnOpen} onClick={() => setWarnOpen((o) => !o)} className="flex w-full items-center gap-2 font-semibold text-warn-ink"><Warning size={13} />{plural(notes.length, 'note')} from the planner<CaretDown size={11} className={cn('ml-auto transition-transform', warnOpen && 'rotate-180')} /></button>
            {warnOpen && <ul className="mt-2 list-disc space-y-1 pl-5 text-gray-400">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          </div>
        )}

        {pillarCounts.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Topics per pillar">{pillarCounts.map(([p, n]) => <span key={p} className="chip">{p} <b>{n}</b></span>)}</div>}

        {plan.entries.length === 0 && plan.empty.length === 0 ? <div className="panel p-10 text-center text-gray-500">Nothing in this plan yet.</div>
          : <div className={view === 'calendar' ? 'hidden lg:block' : 'hidden'}><Calendar plan={plan} readOnly={readOnly} handlers={handlers} ui={ui} /></div>}
        <div className={view === 'list' ? '' : 'lg:hidden'}><List plan={plan} readOnly={readOnly} handlers={handlers} ui={ui} /></div>

        {!readOnly && <div className="flex justify-end border-t border-white/10 pt-4"><button type="button" className="text-xs font-semibold text-gray-500 underline underline-offset-2 hover:text-danger" onClick={discard}>Discard this plan</button></div>}
      </div>

      {drawer && (drawer.date || drawerEntry) && (
        <EntryDrawer key={drawer.id || drawer.date} plan={plan} entry={drawerEntry} date={drawer.date} replacing={drawerEntry && ui.replacing(drawerEntry)} onClose={() => setDrawer(null)}
          onSave={(patch) => (drawerEntry ? act(() => api.patch(`/api/plans/${id}/entries/${drawerEntry.id}`, patch), 'Saved') : act(() => api.post(`/api/plans/${id}/entries`, patch), 'Topic added'))}
          onRemove={() => handlers.remove(drawerEntry)} onRegen={(b) => handlers.regen(drawerEntry, b)} onLock={() => handlers.lock(drawerEntry)} />
      )}
      {confirming && <ConfirmDialog plan={plan} onClose={() => setConfirming(false)} onDone={(r) => { setConfirming(false); setDone(r); load(); }} />}
    </>
  );
}

function ExtendForm({ plan, onRun }) {
  const { start, end } = plan.params;
  const max = addDays(start, MAX_DAYS - 1);
  const [d, setD] = useState(() => { const t = addDays(end, 28); return t > max ? max : t; });
  return (
    <div className="space-y-3">
      <div className="eyebrow">New end date</div>
      <input type="date" className="input" min={addDays(end, 1)} max={max} value={d} onChange={(e) => setD(e.target.value)} />
      <p className="text-xs text-gray-500">Currently ends {niceDate(end)}. A plan can run to {niceDate(max)} at most (3 months).</p>
      <button type="button" className="btn btn-primary btn-sm w-full" disabled={!d || d <= end || d > max} onClick={() => onRun(d)}><CalendarPlus size={12} />Extend and plan the new days</button>
    </div>
  );
}

function PlanRegen({ unlocked, total, onRun }) {
  const [scope, setScope] = useState('unlocked');
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Which topics" className="space-y-1.5">
        {[['unlocked', `Unlocked topics (${unlocked})`, unlocked === 0], ['all', `Everything (${total})`, false]].map(([k, label, off]) => (
          <button key={k} type="button" role="radio" aria-checked={scope === k} disabled={off} onClick={() => setScope(k)} className={cn('flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] font-semibold disabled:opacity-40', scope === k ? 'border-primary bg-primary/10' : 'border-white/10 hover:border-white/25')}>
            <span className={cn('h-3.5 w-3.5 rounded-full border', scope === k ? 'border-primary bg-primary' : 'border-white/30')} />{label}</button>
        ))}
      </div>
      <RegenMenu label="Regenerate" onRun={(b) => onRun(scope, b)} />
    </div>
  );
}
