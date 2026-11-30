import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowsClockwise, FilmStrip, PaperPlaneTilt, PencilSimple, Sparkle, X } from '@phosphor-icons/react';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import PostDrawer from './PostDrawer.jsx';
import { JobLog } from './generate/JobLog.jsx';
import NeedsYou from './dashboard/NeedsYou.jsx';
import Funnel from './dashboard/Funnel.jsx';
import Upcoming from './dashboard/Upcoming.jsx';
import Coverage from './dashboard/Coverage.jsx';
import Backlog from './dashboard/Backlog.jsx';
import Activity from './dashboard/Activity.jsx';
import OutputMix from './dashboard/OutputMix.jsx';
import Sources from './dashboard/Sources.jsx';
import { Skel, pipelineHref, relTime, useNow } from './dashboard/shared.jsx';

const REFRESH_MS = 30000;
const RANGES = [7, 30, 90];
const KEY = 'ss-dash-filters';
const readFilters = () => { try { const f = JSON.parse(localStorage.getItem(KEY) || '{}'); return { product: f.product || '', days: RANGES.includes(f.days) ? f.days : 30 }; } catch { return { product: '', days: 30 }; } };

// Re-renders itself every second so the rest of the page does not.
function Updated({ at, busy, onRefresh }) {
  const now = useNow(1000);
  const s = at ? Math.max(0, Math.round((now - at) / 1000)) : null;
  return (
    <div className="flex items-center gap-2 text-xs text-gray-500">
      <span className="tabular-nums" aria-live="off">{s === null ? 'Loading' : s < 5 ? 'Updated just now' : `Updated ${s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`} ago`}</span>
      <button className="btn btn-sm" onClick={onRefresh} disabled={busy} aria-label="Refresh the dashboard" data-tip="Re-read the content folders, then reload"><ArrowsClockwise size={13} className={cn(busy && 'animate-spin')} aria-hidden="true" />Refresh</button>
    </div>
  );
}

function JobDialog({ id, onClose }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex animate-fadein items-center justify-center bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={`Job ${id} log`} className="w-full max-w-3xl space-y-3">
        <JobLog jobId={id} />
        <div className="flex justify-end gap-2"><a className="btn bg-surface-1" href="#/jobs">All jobs</a><button className="btn bg-surface-1" onClick={onClose}><X size={14} aria-hidden="true" />Close</button></div>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { meta, go, notify, newEditVideo } = useStudio();
  const [filters, setFilters] = useState(() => { const f = readFilters(); return { ...f, product: meta.products.some((p) => p.slug === f.product) ? f.product : '' }; });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(null);
  const [post, setPost] = useState(null);
  const [jobId, setJobId] = useState(null);
  const seq = useRef(0);
  const now = useNow(30000); // relative times inside cards: a coarse tick is enough

  const load = useCallback(async (f = filters) => {
    const mine = ++seq.current;
    try {
      const d = await api.get(`/api/dashboard?${new URLSearchParams({ days: f.days, ...(f.product ? { product: f.product } : {}) })}`);
      if (mine !== seq.current) return;
      setData(d); setErr(''); setAt(Date.now());
    } catch (e) { if (mine === seq.current) setErr(e.message); }
  }, [filters]);

  useEffect(() => { load(filters); }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // every 30s while visible, and when the window regains focus
    let last = Date.now();
    const tick = () => { if (document.visibilityState === 'visible' && Date.now() - last > 4000) { last = Date.now(); load(); } };
    const t = setInterval(tick, REFRESH_MS);
    window.addEventListener('focus', tick); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, [load]);

  const set = (patch) => setFilters((f) => { const n = { ...f, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* private mode */ } return n; });
  const refresh = async () => { setBusy(true); try { await api.post('/api/sync'); await load(); } catch (e) { notify(e.message); } finally { setBusy(false); } };
  const openPost = useCallback((id) => api.get(`/api/posts/${id}`).then(setPost).catch((e) => notify(e.message)), [notify]);
  const reloadPost = (id) => api.get(`/api/posts/${id}`).then(setPost).catch(() => setPost(null));

  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const n = data?.needs;
  const firstDue = n?.items.find((i) => i.kind === 'due');
  const action = !n ? null : firstDue ? { label: 'Publish due post', Icon: PaperPlaneTilt, run: () => openPost(firstDue.post_id) }
    : n.counts.draft > 0 ? { label: 'Review drafts', Icon: PencilSimple, run: () => go('pipeline', { status: 'draft' }) }
    : { label: 'Generate a post', Icon: Sparkle, run: () => go('generate') };
  const platforms = meta.platforms;

  return (
    <div className={cn('space-y-6', err && data && 'opacity-90')}>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="eyebrow">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1 className="mt-1 text-4xl leading-tight tracking-tight">{hello}</h1>
          <p className="mt-1.5 min-h-[1.5rem] text-base text-gray-300" aria-live="polite">
            {!n ? <Skel className="mt-1 h-5 w-56" /> : n.total === 0 ? 'Nothing needs you today.' : `${n.total} ${n.total === 1 ? 'thing needs' : 'things need'} you today.`}
          </p>
        </div>
        <div className="flex min-h-[40px] flex-wrap items-center gap-2">
          <button className="btn !h-10 !px-5" onClick={newEditVideo} data-tip="Upload raw footage and have it edited into a short vertical video"><FilmStrip size={15} aria-hidden="true" />New edited video</button>
          {action ? <button className="btn btn-primary !h-10 !px-5" onClick={action.run}><action.Icon size={15} aria-hidden="true" />{action.label}</button> : <Skel className="h-10 w-40" />}
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-y border-white/10 py-3" role="group" aria-label="Dashboard filters">
        <div className="flex flex-wrap items-center gap-3">
          <select className="input !h-9 !w-auto !py-0" value={filters.product} onChange={(e) => set({ product: e.target.value })} aria-label="Product" data-tip="Applies to pipeline health, coverage, activity and output mix">
            <option value="">All products</option>{meta.products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
          <div role="radiogroup" aria-label="Date range" className="flex rounded-lg border border-white/15 p-0.5">
            {RANGES.map((d) => (
              <button key={d} role="radio" aria-checked={filters.days === d} onClick={() => set({ days: d })} data-tip={`Last ${d} days`}
                className={cn('h-8 rounded-md px-3 text-xs font-semibold tabular-nums transition-colors', filters.days === d ? 'bg-chrome text-chrome-fg' : 'text-gray-400 hover:text-primary')}>{d} days</button>
            ))}
          </div>
        </div>
        <Updated at={at} busy={busy} onRefresh={refresh} />
      </div>

      {err && <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-[13px] text-danger">Could not load the dashboard: {err}. {data ? 'Showing the last data received.' : <button className="font-semibold underline" onClick={() => load()}>Try again</button>}</div>}

      <NeedsYou data={data?.needs} products={meta.products} platforms={platforms} now={now} openPost={openPost} openJob={setJobId} onGenerate={() => go('generate')} />
      <Funnel data={data?.funnel} product={filters.product} />
      <Upcoming data={data?.upcoming} products={meta.products} openPost={openPost} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Coverage data={data?.coverage} products={meta.products} platforms={platforms} />
        <Backlog data={data?.backlog} products={meta.products} lowAt={data?.thresholds.lowBacklog} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Activity data={data?.activity} days={filters.days} products={meta.products} platforms={platforms} now={now} openPost={openPost} openJob={setJobId} />
        <OutputMix data={data?.mix} product={filters.product} platforms={platforms} />
      </div>
      <Sources platforms={platforms} />

      {post && <PostDrawer post={post} onClose={() => setPost(null)} onChanged={() => { reloadPost(post.id); load(); }} />}
      {jobId && <JobDialog id={jobId} onClose={() => setJobId(null)} />}
    </div>
  );
}
