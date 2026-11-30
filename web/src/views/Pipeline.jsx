import React, { useCallback, useEffect, useState } from 'react';
import { ArrowsClockwise, Clock, FilmStrip, ImageBroken, Plus, SpinnerGap } from '@phosphor-icons/react';
import { LoadError } from '../loading.jsx';
import { api, imageUrl, videoUrl, fmtWhen } from '../api.js';
import { useStudio } from '../App.jsx';
import { PageHeader, PlatformBadge, ProductDot, Skeleton, StatusDot, STATUS, Empty, formatOf } from '../ui.jsx';
import PostDrawer, { DrawerSkeleton } from './PostDrawer.jsx';

const COLUMNS = ['idea', 'drafting', 'draft', 'approved', 'scheduled', 'posted'];

export default function Pipeline() {
  const { meta, go, params, notify, newEditVideo } = useStudio();
  const [loadError, setLoadError] = useState('');
  const [posts, setPosts] = useState(null);
  const [platform, setPlatform] = useState(params.platform || '');
  const [product, setProduct] = useState(params.product || '');
  const [status, setStatus] = useState(COLUMNS.includes(params.status) ? params.status : ''); // ?status= from the dashboard
  const [dragged, setDragged] = useState(null);
  const [overDrafting, setOverDrafting] = useState(false);
  const [starting, setStarting] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(() => api.get('/api/posts').then((data) => { setPosts(data); setLoadError(''); }).catch((e) => setLoadError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { // posts being generated change on their own
    if (!posts?.some((p) => p.status === 'drafting')) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [posts, load]);

  const generateIdea = async (post) => {
    if (starting) return;
    setStarting(post.id);
    try {
      await api.post(`/api/posts/${post.uuid || post.id}/generate`);
      setPosts((list) => list.map((p) => p.id === post.id ? { ...p, status: 'drafting' } : p));
      notify('Generation started');
      await load();
    } catch (e) { notify(e.message); }
    finally { setStarting(null); }
  };

  // The open post lives in the URL (#/pipeline?open=<uuid>): shareable, and Back closes it.
  const openKey = params.open || '';
  const openIn = (list) => list?.find((p) => p.uuid === openKey || String(p.id) === openKey);
  const close = () => { location.hash = '/pipeline'; };
  const missing = posts && openKey && !openIn(posts);
  useEffect(() => { if (missing) { notify("That post doesn't exist any more"); close(); } }, [missing]);
  if (!posts && loadError) return <><PageHeader title="Pipeline" /><LoadError message={loadError} onRetry={() => { setLoadError(''); load(); }} /></>;
  if (!posts) return (
    <>
      <PageHeader title="Pipeline" sub="Loading your posts…" />
      <div className="grid auto-cols-[minmax(264px,1fr)] grid-flow-col gap-4 overflow-hidden pb-4" aria-busy="true" aria-label="Loading the board">
        {COLUMNS.map((c) => <div key={c} className="space-y-3 rounded-2xl bg-white/[.035] p-3"><Skeleton className="h-5 w-24" /><Skeleton className="h-44" /><Skeleton className="h-28" /></div>)}
      </div>
      {openKey && <DrawerSkeleton onClose={close} />}
    </>
  );
  const shown = posts.filter((p) => (!platform || p.platform === platform) && (!product || p.product === product) && (showArchived || p.status !== 'archived'));
  const cols = status ? [status] : showArchived ? [...COLUMNS, 'archived'] : COLUMNS;
  const open = openIn(posts);
  const prod = (s) => meta.products.find((p) => p.slug === s);
  const fmtOf = (p) => formatOf(meta.platforms.find((x) => x.slug === p.platform), p.format);
  const plat = (s) => meta.platforms.find((p) => p.slug === s)?.label || s;

  return (
    <>
      <PageHeader title="Pipeline" sub={`${shown.filter((p) => p.status !== 'archived').length} posts across ${meta.platforms.length} platforms and ${meta.products.length} products.`}>
        <select className="input !h-9 !w-auto !py-0" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform" data-tip="Filter the board by platform">
          <option value="">All platforms</option>{meta.platforms.map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}
        </select>
        <select className="input !h-9 !w-auto !py-0" value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Product" data-tip="Filter the board by product">
          <option value="">All products</option>{meta.products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
        </select>
        <label className="flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-white/15 px-3 text-[13px] font-semibold text-gray-300">
          <input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Archived
        </label>
        <button className="btn" onClick={() => api.post('/api/sync').then(load)} data-tip="Re-read the content folders from disk"><ArrowsClockwise size={14} />Sync</button>
        <button className="btn" data-tip="Upload raw footage and have it edited into a short video" onClick={newEditVideo}><FilmStrip size={15} />New edited video</button>
        <button className="btn btn-primary" data-tip="Generate a new post with the agents" onClick={() => go('generate')}><Plus size={15} weight="bold" />New post</button>
      </PageHeader>

      <nav className="mb-4 flex flex-wrap gap-1.5" aria-label="Filter by status">
        {[['', 'All'], ...COLUMNS.map((c) => [c, STATUS[c].label])].map(([k, label]) => {
          const n = shown.filter((p) => (k ? p.status === k : p.status !== 'archived')).length;
          const on = status === k;
          return (
            <button key={k || 'all'} onClick={() => setStatus(k)} aria-pressed={on} data-tip={k ? STATUS[k].hint : 'Every status, as a board'}
              className={`flex h-9 items-center gap-2 rounded-sm border px-3 text-[13px] font-semibold transition ${on ? 'border-primary/70 bg-primary/15 text-white' : 'border-white/10 text-gray-300 hover:border-white/25'}`}>
              {k && <StatusDot status={k} />}{label}
              <span className="rounded-full bg-white/10 px-1.5 text-[11px] font-bold">{n}</span>
            </button>
          );
        })}
      </nav>

      <div className={status
        ? '-mx-1 grid grid-cols-1 gap-4 px-1 pb-4'
        : '-mx-1 grid auto-cols-[300px] grid-flow-col gap-4 overflow-x-auto px-1 pb-4'}>
        {cols.map((s) => {
          const items = shown.filter((p) => p.status === s).sort((x, y) => x.folder.localeCompare(y.folder) || x.id - y.id); // oldest date first
          return (
            <section key={s} aria-label={`${STATUS[s].label} column`}
              onDragOver={(e) => { if (s === 'drafting' && dragged) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOverDrafting(true); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOverDrafting(false); }}
              onDrop={(e) => { if (s !== 'drafting' || !dragged) return; e.preventDefault(); const idea = dragged; setDragged(null); setOverDrafting(false); generateIdea(idea); }}
              className={`flex min-h-[200px] min-w-0 flex-col gap-3 rounded-2xl p-3 ${s === 'drafting' && overDrafting ? 'bg-primary/10 ring-2 ring-primary' : 'bg-white/[.035]'}`}>
              <header className="flex items-center gap-2 px-1.5 pb-1 pt-1" data-tip={STATUS[s].hint}>
                <StatusDot status={s} />
                <h2 className="font-sans text-[13px] font-bold tracking-wide">{STATUS[s].label}</h2>
                <span className="ml-auto rounded-full bg-white/10 px-2 py-px text-[11px] font-bold text-gray-300">{items.length}</span>
              </header>
              {s === 'drafting' && <p className="px-1.5 text-xs text-gray-400">Drop an idea here to start generating.</p>}
              {items.length === 0 && <Empty>{s === 'drafting' && dragged ? 'Drop to generate' : 'Nothing here'}</Empty>}
              <div className={status ? 'grid grid-cols-[repeat(auto-fill,minmax(260px,320px))] items-start gap-4' : 'flex flex-col gap-3'}>
              {items.map((p) => (
                <button key={p.id} draggable={p.status === 'idea' && !starting}
                  onDragStart={(e) => { if (p.status !== 'idea' || starting) { e.preventDefault(); return; } setDragged(p); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.uuid || String(p.id)); }}
                  onDragEnd={() => { setDragged(null); setOverDrafting(false); }}
                  aria-busy={starting === p.id} data-tip={p.status === 'idea' ? 'Open this idea, or drag it to Drafting to generate' : 'Open this post'} onClick={() => { location.hash = `/pipeline?open=${p.uuid}`; }}
                  className="group overflow-hidden rounded-xl border border-white/10 bg-surface-1 text-left shadow-card transition hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-pop">
                  <div style={{ aspectRatio: fmtOf(p) ? Math.max(fmtOf(p).width / fmtOf(p).height, 0.8) : 1.91 }} className="relative w-full overflow-hidden border-b border-white/10 bg-surface-2">
                    {p.video_ver ? <video draggable={false} src={videoUrl(p)} muted preload="metadata" className="h-full w-full object-contain" /> : p.has_image ? <img draggable={false} src={imageUrl(p)} alt="" loading="lazy" className="h-full w-full object-contain" />
                      : <div className="grid h-full place-items-center text-gray-500">{p.status === 'drafting' ? <SpinnerGap className="animate-spin" size={20} data-tip="An agent is writing this post" /> : <ImageBroken size={18} data-tip="No image yet" />}</div>}
                  </div>
                  <div className="space-y-2 p-3.5">
                    <div className="flex items-center justify-between gap-2"><PlatformBadge slug={p.platform} label={plat(p.platform)} />
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-gray-300"><ProductDot color={prod(p.product)?.accent} /><span className="truncate">{prod(p.product)?.name || p.product}</span></span></div>
                    <div className="text-[13.5px] font-semibold leading-snug">{p.topic || 'Untitled'}</div>
                    <div className="flex items-center gap-1.5 text-xs text-gray-500">
                      {p.status === 'scheduled' ? <><Clock size={12} data-tip="Scheduled time" />{fmtWhen(p.scheduled_at)}</> : p.status === 'posted' && p.posted_at ? `Posted ${p.posted_at.slice(0, 10)}` : `${p.has_image && fmtOf(p) && meta.platforms.find((x) => x.slug === p.platform)?.formats.length > 1 ? fmtOf(p).label + ' · ' : ''}${p.folder}`}
                    </div>
                  </div>
                </button>
              ))}
              </div>
            </section>
          );
        })}
      </div>
      {open && <PostDrawer post={open} onClose={close} onChanged={load} onSwitch={(uuid) => { location.hash = `/pipeline?open=${uuid}`; }} />}
    </>
  );
}
