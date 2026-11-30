import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Sparkle } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { Rail } from '../generate/Rail.jsx';
import { StepPlatforms, StepProduct, StepReview, StepWhat, StepWhen } from './PlanSteps.jsx';
import { REVIEW, STEPS, blocker, buildPayload, initialState, loadRemembered, remember, resolveDates } from './state.js';

const BODIES = [StepProduct, StepWhen, StepWhat, StepPlatforms, StepReview];
const SUBS = [
  'Pick one. Your choice moves you straight on.',
  'Up to 3 months. The planner fills one topic per posting day.',
  'A few taps. Nothing here needs a paragraph.',
  'Each topic is adapted for every platform you pick.',
  'One last look. You review every topic before anything is created.',
];

export default function Wizard() {
  const { meta, params, notify, go: navigate } = useStudio();
  const [s, setS] = useState(() => initialState(params, meta));
  const [step, setStep] = useState(() => (initialState(params, meta).product ? 1 : 0));
  const [maxStep, setMaxStep] = useState(step);
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(null);
  const [preview, setPreview] = useState(null);
  const [counts, setCounts] = useState({});
  const returnTo = useRef(null);
  const heading = useRef(null);
  const set = useCallback((p) => setS((o) => ({ ...o, ...(typeof p === 'function' ? p(o) : p) })), []);

  useEffect(() => {
    api.get('/api/posts').then((ps) => setCounts(ps.reduce((a, p) => (p.status === 'archived' ? a : { ...a, [p.product]: (a[p.product] || 0) + 1 }), {}))).catch(() => {});
  }, []);

  // Load what we know about the product, then apply the last settings used for it (or sensible defaults).
  useEffect(() => {
    if (!s.product) { setOptions(null); return undefined; }
    let live = true;
    setOptions(null);
    api.get(`/api/plans/options?product=${s.product}`).then((o) => {
      if (!live) return;
      setOptions(o);
      const mem = loadRemembered(s.product) || {};
      const pillars = mem.pillars ? Object.fromEntries(Object.entries(mem.pillars).filter(([l]) => o.pillars.includes(l))) : Object.fromEntries(o.pillars.map((l) => [l, 2]));
      const firstPlat = meta.platforms.find((p) => p.slug === 'linkedin') || meta.platforms[0];
      const picked = mem.picked && Object.keys(mem.picked).length ? Object.fromEntries(Object.entries(mem.picked).filter(([k]) => meta.platforms.some((p) => p.slug === k))) : firstPlat ? { [firstPlat.slug]: firstPlat.default_format } : {};
      setS((x) => ({ ...x, time: mem.time || o.post_time, pillars, picked,
        ...Object.fromEntries(['duration', 'days', 'goal', 'mix', 'shape', 'backlog'].filter((k) => mem[k] != null && !(k === 'duration' && mem[k] === 'custom')).map((k) => [k, mem[k]])) }));
    }).catch((e) => { if (live) notify(e.message); });
    return () => { live = false; };
  }, [s.product]);

  // The server is the authority on how many posts a rhythm produces.
  const { start, end } = resolveDates(s);
  useEffect(() => {
    if (step < 1) return undefined;
    setPreview(null);
    let live = true;
    const t = setTimeout(() => api.post('/api/plans/preview', { start, end, days: s.days, skip: s.skip }).then((r) => live && setPreview(r)).catch(() => live && setPreview({ count: 0, error: 'Could not count the posts.' })), 200);
    return () => { live = false; clearTimeout(t); };
  }, [step, start, end, s.days, s.skip]);

  const ctx = { meta, options, preview, counts };
  const go = useCallback((to) => { setDir(to >= step ? 1 : -1); setStep(to); setMaxStep((m) => Math.max(m, to)); }, [step]);
  const jump = useCallback((to) => { returnTo.current = step === REVIEW && to < REVIEW ? REVIEW : null; go(to); }, [step, go]);
  const reason = blocker(step, s, step >= 1 ? preview : null);
  const advance = useCallback(() => { const to = returnTo.current ?? step + 1; returnTo.current = null; go(Math.min(to, REVIEW)); }, [step, go]);
  const next = useCallback(() => { if (!blocker(step, s, preview)) advance(); }, [step, s, preview, advance]);
  const back = useCallback(() => { if (step === 0) return; returnTo.current = null; setDir(-1); setStep(step - 1); }, [step]);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo?.({ top: 0 }); }, [step]);

  const start_ = async () => {
    setBusy(true);
    try {
      const plan = await api.post('/api/plans', buildPayload(s));
      remember(s);
      navigate('plan', { id: plan.id });
    } catch (e) { notify(e.message); setBusy(false); }
  };

  const Body = BODIES[step];
  const product = meta.products.find((p) => p.slug === s.product);
  const sub = step === 1 && product ? `Planning for ${product.name}. ${SUBS[1]}` : SUBS[step];
  const n = preview?.count;
  const primary = step === REVIEW ? `Plan ${n ?? ''} topics`.replace('  ', ' ') : 'Continue';
  const waiting = step === REVIEW && !preview;

  return (
    <div className="wizard mx-auto max-w-4xl space-y-6">
      <Rail step={step} maxStep={maxStep} jump={jump} steps={STEPS} />
      <section key={step} className={cn('panel space-y-6 p-5 sm:p-8', dir > 0 ? 'animate-stepin' : 'animate-stepback')} aria-labelledby="plan-step-title">
        <header>
          <h1 id="plan-step-title" ref={heading} tabIndex={-1} className="text-3xl leading-tight outline-none sm:text-4xl">{STEPS[step].title}</h1>
          <p className="mt-1.5 text-gray-400">{sub}</p>
        </header>
        <Body s={s} set={set} ctx={ctx} next={advance} jump={jump} />
      </section>
      <div className="sticky bottom-0 z-10 -mx-5 flex flex-wrap items-center gap-3 border-t border-white/10 bg-dark/95 px-5 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
        {step > 0 ? <button type="button" className="btn border-transparent text-gray-400" onClick={back} data-tip="Back"><ArrowLeft size={14} />Back</button> : <span />}
        <span className="flex-1" />
        {reason && <span id="plan-why" role="status" className="text-xs text-gray-500">{reason}</span>}
        <button type="button" className="btn btn-primary !h-11 !px-6 !text-sm" disabled={!!reason || busy || waiting} aria-describedby={reason ? 'plan-why' : undefined}
          data-tip={step === REVIEW ? 'Ask the planner for a topic per posting day' : undefined} onClick={() => (step === REVIEW ? start_() : next())}>
          {busy ? <Spinner size={15} /> : step === REVIEW && <Sparkle size={15} />}{busy ? 'Starting the planner…' : primary}{!busy && step !== REVIEW && <ArrowRight size={15} />}
        </button>
      </div>
    </div>
  );
}
