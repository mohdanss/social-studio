import React, { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, Copy, PaperPlaneTilt, Warning } from '@phosphor-icons/react';
import { LoadingPage, LoadError } from '../loading.jsx';
import { api, fmtWhen, localInputNow } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { PageHeader, PlatformBadge, ProductDot, Empty } from '../ui.jsx';
import PostDrawer from './PostDrawer.jsx';

const dayKey = (d) => d.toLocaleDateString('en-CA');

export default function Schedule() {
  const { meta, notify } = useStudio();
  const [loadError, setLoadError] = useState('');
  const [posts, setPosts] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [when, setWhen] = useState({});
  const load = useCallback(() => api.get('/api/posts').then((data) => { setPosts(data); setLoadError(''); }).catch((e) => setLoadError(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  if (!posts) return loadError ? <><PageHeader title="Schedule" /><LoadError message={loadError} onRetry={load} /></> : <LoadingPage title="Schedule" layout="calendar" />;

  const plat = (s) => meta.platforms.find((p) => p.slug === s)?.label || s;
  const prod = (s) => meta.products.find((p) => p.slug === s);
  const now = new Date();
  const scheduled = posts.filter((p) => p.status === 'scheduled' && p.scheduled_at);
  const due = scheduled.filter((p) => new Date(p.scheduled_at) <= now).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const approved = posts.filter((p) => p.status === 'approved');
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
  const open = posts.find((p) => p.id === openId);

  const schedule = async (p) => { try { await api.patch(`/api/posts/${p.id}`, { status: 'scheduled', scheduled_at: when[p.id] || localInputNow() }); notify('Scheduled'); load(); } catch (e) { notify(e.message); } };
  const markPosted = async (p) => { await api.patch(`/api/posts/${p.id}`, { status: 'posted' }); load(); };

  const Row = ({ p, children }) => (
    <div className="flex flex-wrap items-center gap-3 border-t border-white/10 px-5 py-3.5 first:border-t-0">
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" data-tip="Open this post" onClick={() => setOpenId(p.id)}>
        <PlatformBadge slug={p.platform} label={plat(p.platform)} />
        <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-300"><ProductDot color={prod(p.product)?.accent} />{prod(p.product)?.name}</span>
        <span className="truncate text-[13.5px] font-semibold hover:underline">{p.topic}</span>
      </button>
      {children}
    </div>
  );

  return (
    <>
      <PageHeader title="Schedule" sub="Nothing is posted automatically. Posts come due here, you publish them yourself, then mark them posted." />

      {due.length > 0 && (
        <section className="panel mb-6 overflow-hidden !border-warn/60">
          <header className="flex items-center gap-2.5 border-b border-white/10 bg-warn/10 px-5 py-3 text-warn-ink"><Warning size={16} data-tip="These posts are past their scheduled time" /><h2 className="font-sans text-[13px] font-bold">Due now ({due.length})</h2></header>
          {due.map((p) => (
            <Row key={p.id} p={p}>
              <span className="text-xs text-gray-500">was {fmtWhen(p.scheduled_at)}</span>
              <button className="btn btn-sm" data-tip="Copy the post text to publish it yourself" onClick={() => navigator.clipboard.writeText(p.text).then(() => notify('Text copied'))}><Copy size={12} />Copy text</button>
              <button className="btn btn-sm btn-primary" data-tip="Mark as published" onClick={() => markPosted(p)}><PaperPlaneTilt size={12} />Mark posted</button>
            </Row>
          ))}
        </section>
      )}

      <section className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7" aria-label="Next 14 days">
        {days.map((d) => {
          const today = dayKey(d) === dayKey(now);
          const items = scheduled.filter((p) => dayKey(new Date(p.scheduled_at)) === dayKey(d) && new Date(p.scheduled_at) > now).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
          return (
            <div key={dayKey(d)} className={cn('flex min-h-[116px] flex-col gap-1.5 rounded-xl border p-2.5', today ? 'border-primary bg-primary/[.07]' : 'border-white/10 bg-surface-1')}>
              <div className="flex items-baseline justify-between"><span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                <span className={cn('font-display text-lg leading-none', today && 'text-primary')}>{d.getDate()}</span></div>
              {items.map((p) => (
                <button key={p.id} data-tip="Open this post" onClick={() => setOpenId(p.id)} style={{ borderLeftColor: prod(p.product)?.accent }}
                  className="rounded-md border-l-[3px] bg-white/[.06] px-2 py-1.5 text-left text-xs transition-colors hover:bg-white/10">
                  <div className="font-bold">{new Date(p.scheduled_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-gray-400"><PlatformBadge slug={p.platform} label={plat(p.platform)} showLabel={false} className="scale-[.8]" /><span className="truncate">{prod(p.product)?.name}</span></div>
                </button>
              ))}
            </div>
          );
        })}
      </section>

      <section className="panel overflow-hidden">
        <header className="flex items-center gap-2.5 border-b border-white/10 px-5 py-3.5"><CalendarPlus size={16} className="text-gray-500" /><h2 className="font-sans text-[13px] font-bold">Approved, waiting for a time ({approved.length})</h2></header>
        {approved.length === 0 && <div className="p-5"><Empty>Approve a draft in the pipeline and it appears here.</Empty></div>}
        {approved.map((p) => (
          <Row key={p.id} p={p}>
            <input type="datetime-local" data-tip="When this post should go out" className="input !h-8 !w-auto !py-0 text-xs" value={when[p.id] || localInputNow()} onChange={(e) => setWhen({ ...when, [p.id]: e.target.value })} />
            <button className="btn btn-sm btn-primary" data-tip="Schedule at the chosen time" onClick={() => schedule(p)}>Schedule</button>
          </Row>
        ))}
      </section>
      {open && <PostDrawer post={open} onClose={() => setOpenId(null)} onChanged={load} />}
    </>
  );
}
