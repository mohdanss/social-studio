import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Sparkle } from '@phosphor-icons/react';
import { Spinner } from '../../ui.jsx';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { Rail, Recap } from './Rail.jsx';
import StepDetails from './StepDetails.jsx';
import StepPlatforms from './StepPlatforms.jsx';
import StepProduct from './StepProduct.jsx';
import StepReview from './StepReview.jsx';
import StepTopic from './StepTopic.jsx';
import { PRODUCE, REVIEW, STEPS, blocker, buildPayload, initialState, startStep } from './state.js';

const BODIES = [StepProduct, StepTopic, StepPlatforms, StepDetails, StepReview];

export default function Wizard() {
  const { meta, params, notify, go: navigate } = useStudio();
  const [s, setS] = useState(() => initialState(params, meta)); // in memory only, kept while moving between steps
  const [step, setStep] = useState(() => startStep(params, meta));
  const [maxStep, setMaxStep] = useState(step);
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  const [posts, setPosts] = useState([]);
  const [backlog, setBacklog] = useState(null);
  const returnTo = useRef(null); // set when an Edit link is used from Review, so Continue goes straight back
  const sawDetails = useRef(false);
  const heading = useRef(null);

  const set = useCallback((p) => setS((o) => ({ ...o, ...(typeof p === 'function' ? p(o) : p) })), []);

  useEffect(() => { api.get('/api/posts').then(setPosts).catch(() => setPosts([])); }, []);
  useEffect(() => {
    if (!s.product) return;
    setBacklog(null);
    api.get(`/api/products/${s.product}`).then((p) => {
      setBacklog(p.topics);
      setS((o) => {
        if (o.topic && !p.topics.some((t) => t.title === o.topic)) return { ...o, topicMode: 'own' };
        if (!o.topic && o.topicMode === 'backlog' && !p.topics.length) return { ...o, topicMode: 'own' };
        return o;
      });
    }).catch(() => setBacklog([]));
  }, [s.product]);

  const counts = useMemo(() => posts.reduce((a, p) => (p.status === 'archived' ? a : { ...a, [p.product]: (a[p.product] || 0) + 1 }), {}), [posts]);
  const usedOn = useCallback((title) => {
    const want = Object.keys(s.picked);
    const labels = posts.filter((p) => p.status !== 'archived' && p.product === s.product && p.topic === title && (!want.length || want.includes(p.platform))).map((p) => meta.platforms.find((x) => x.slug === p.platform)?.label || p.platform);
    return [...new Set(labels)];
  }, [posts, s.product, s.picked, meta]);
  const ctx = { meta, backlog, usedOn, counts };

  const go = useCallback((to) => { setDir(to >= step ? 1 : -1); setStep(to); setMaxStep((m) => Math.max(m, to)); }, [step]);
  const jump = useCallback((to) => { returnTo.current = step === REVIEW && to < REVIEW ? REVIEW : null; go(to); }, [step, go]);
  const reason = blocker(step, s);
  // advance() is for choices that are valid by construction (a product card, a backlog topic), so it skips the blocker check.
  const advance = useCallback(() => {
    if (step === 2 && !returnTo.current) { go(REVIEW); return; } // details are optional, defaults already apply
    const to = returnTo.current ?? step + 1;
    returnTo.current = null; go(Math.min(to, REVIEW));
  }, [step, go]);
  const next = useCallback(() => { if (!blocker(step, s)) advance(); }, [step, s, advance]);
  const back = useCallback(() => {
    if (step === 0) return;
    returnTo.current = null; setDir(-1);
    setStep(step === REVIEW && !sawDetails.current ? 2 : step - 1);
  }, [step]);
  if (step === 3) sawDetails.current = true;

  // After starting, land on the new post's detail view: it shows live progress and unlocks for editing when the agents finish.
  const start = async (payload) => {
    setBusy(true);
    try {
      const r = await api.post('/api/generate', payload);
      notify(r.posts.length > 1 ? `Started ${r.posts.length} drafts` : 'Draft started');
      navigate('pipeline', { open: r.posts[0].uuid });
    } catch (err) { notify(err.message); setBusy(false); }
  };

  useEffect(() => { heading.current?.focus({ preventScroll: true }); window.scrollTo?.({ top: 0 }); }, [step]);
  useEffect(() => {
    if (busy) return;
    const h = (e) => {
      if (e.defaultPrevented) return;
      const tag = e.target.tagName; const typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && e.target.type !== 'text' && e.target.type !== 'search' && e.target.type !== 'date');
      if (e.key === 'Enter' && !e.shiftKey && !typing && tag !== 'BUTTON' && tag !== 'A' && !e.target.closest('[role=tablist]')) { e.preventDefault(); step === REVIEW ? start(buildPayload(s)) : next(); }
      else if ((e.key === 'Escape' && !e.target.closest('[role=dialog]')) || (e.key === 'ArrowLeft' && e.altKey)) { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const Body = BODIES[step];
  const n = Object.keys(s.picked).length;
  const product = meta.products.find((p) => p.slug === s.product);
  const isDefault = s.what === PRODUCE[0].value && s.type === 'image' && !s.shot && !s.notes && s.date === new Date().toLocaleDateString('en-CA');
  const sub = [
    'Pick one. Your choice moves you straight on.',
    product ? `Nice, ${product.name} it is.` : '',
    'Pick one or more. Each gets its own draft.',
    'All optional. Most posts need none of it.',
    'One last look before the agents start.',
  ][step];
  const primary = step === REVIEW ? `Generate ${n} post${n === 1 ? '' : 's'}` : step === 3 && isDefault ? 'Looks good, skip' : 'Continue';

  return (
    <div className="wizard mx-auto max-w-4xl space-y-6">
      <Rail step={step} maxStep={maxStep} jump={jump} />
      {step > 0 && <Recap s={s} meta={meta} step={step} jump={jump} />}

      <section key={step} className={cn('panel space-y-6 p-5 sm:p-8', dir > 0 ? 'animate-stepin' : 'animate-stepback')} aria-labelledby="step-title">
        <header>
          <h1 id="step-title" ref={heading} tabIndex={-1} className="text-3xl leading-tight outline-none sm:text-4xl">{STEPS[step].title}</h1>
          <p className="mt-1.5 text-gray-400">{sub}</p>
        </header>
        <Body s={s} set={set} ctx={ctx} next={advance} jump={jump} />
      </section>

      <div className="sticky bottom-0 z-10 -mx-5 flex flex-wrap items-center gap-3 border-t border-white/10 bg-dark/95 px-5 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
        {step > 0 ? <button type="button" className="btn border-transparent text-gray-400" onClick={back} data-tip="Back (Esc)"><ArrowLeft size={14} />Back</button> : <span />}
        <span className="flex-1" />
        {reason && <span id="why" role="status" className="text-xs text-gray-500">{reason}</span>}
        <button type="button" className="btn btn-primary !h-11 !px-6 !text-sm" disabled={!!reason || busy} aria-describedby={reason ? 'why' : undefined}
          data-tip={step === REVIEW ? 'Start the agents. A draft lands on the board for each platform (Enter)' : 'Enter'}
          onClick={() => (step === REVIEW ? start(buildPayload(s)) : next())}>
          {busy ? <Spinner size={15} /> : step === REVIEW && <Sparkle size={15} />}{busy ? 'Starting the agents…' : primary}{!busy && step !== REVIEW && <ArrowRight size={15} />}
        </button>
      </div>
    </div>
  );
}
