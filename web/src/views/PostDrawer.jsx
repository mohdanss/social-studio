import React, { useEffect, useState } from 'react';
import { Archive, ArrowsClockwise, CalendarPlus, Check, Copy, DownloadSimple, FilmStrip, PaperPlaneTilt, Sparkle, X } from '@phosphor-icons/react';
import { api, imageUrl, videoUrl, localInputNow } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { FormatShape, PlatformBadge, ProductDot, RuleLink, STATUS, Skeleton, Spinner, StatusDot, contextHref, formatOf, productHref } from '../ui.jsx';
import JobProgress from './generate/Progress.jsx';
import RegenerateDialog from './RegenerateDialog.jsx';

const counts = (type, text) => (type === 'thread' ? text.split(/\n---\n/) : [text]).map((p) => [...p.trim()].length);

// Shown while a post is still being fetched (for example straight after Generate), so the drawer never pops in blank.
export function DrawerSkeleton({ onClose }) {
  return (
    <div className="fixed inset-0 z-40 flex animate-fadein justify-end bg-chrome/60 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-busy="true" aria-label="Loading post" className="flex h-full w-full max-w-[1100px] animate-slidein flex-col gap-6 border-l border-white/10 bg-dark p-7 shadow-pop">
        <div className="flex items-start justify-between"><div className="space-y-3"><Skeleton className="h-6 w-72" /><Skeleton className="h-8 w-96" /></div><button className="btn btn-icon" onClick={onClose} aria-label="Close"><X size={16} /></button></div>
        <div className="grid flex-1 gap-8 lg:grid-cols-2"><Skeleton className="h-72" /><div className="space-y-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-56" /></div></div>
      </aside>
    </div>
  );
}

export default function PostDrawer({ post, onClose, onChanged, onSwitch }) {
  const { meta, notify, confirm } = useStudio();
  const key = post.uuid || post.id; // posts are addressed by UUID
  const platform = meta.platforms.find((p) => p.slug === post.platform);
  const product = meta.products.find((p) => p.slug === post.product);
  const type = meta.post_types.find((t) => t.slug === post.type);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(undefined); // the generation run behind this post: undefined loading, null none
  const [regen, setRegen] = useState(false);
  const [natural, setNatural] = useState(null); // real pixel size of post.png, to compare with the chosen format

  useEffect(() => {
    setF({ topic: post.topic, angle: post.angle, text: post.text, format: post.format || '', status: post.status, scheduled_at: post.scheduled_at || '', post_url: post.post_url, notes: post.notes });
  }, [post.id, post.updated_at, post.status]);
  useEffect(() => { let live = true; api.get(`/api/posts/${key}/job`).then((j) => live && setJob(j)).catch(() => live && setJob(null)); return () => { live = false; }; }, [key, post.status]);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && !regen && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, regen]);
  if (!f) return <DrawerSkeleton onClose={onClose} />;

  const working = post.status === 'drafting' && (job === undefined || !job || job.status === 'running' || job.status === 'queued'); // an agent owns the files right now
  const fmt = formatOf(platform, f.format);
  const fmtSlug = f.format || platform?.default_format || '';
  const mismatch = post.has_image && natural && fmt && (natural.w !== fmt.width || natural.h !== fmt.height);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const c = counts(post.type, f.text);
  const over = platform && c.some((n) => n > platform.text_limit);
  const dirty = ['topic', 'angle', 'text', 'format', 'status', 'scheduled_at', 'post_url', 'notes'].some((k) => (f[k] || '') !== (post[k] || ''));

  const save = async (patch = {}) => {
    setBusy(true);
    try { await api.patch(`/api/posts/${key}`, { ...f, ...patch }); notify('Saved'); onChanged(); } catch (e) { notify(e.message); } finally { setBusy(false); }
  };
  const generateIdea = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (dirty) await api.patch(`/api/posts/${key}`, { ...f, status: 'idea' });
      const result = await api.post(`/api/posts/${key}/generate`);
      setJob({ id: result.id, status: 'running' });
      notify('Generation started');
      await onChanged();
    } catch (e) { notify(e.message); }
    finally { setBusy(false); }
  };
  const copy = async () => { await navigator.clipboard.writeText(f.text); notify('Text copied'); };
  const archive = async () => { if (await confirm({ title: 'Archive this post?', body: 'It is hidden from the board. The files stay on disk.', confirmLabel: 'Archive' })) { await api.del(`/api/posts/${key}`); onChanged(); onClose(); } };

  return (
    <div className="fixed inset-0 z-40 flex animate-fadein justify-end bg-chrome/60 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-label="Post details" className="flex h-full w-full max-w-[1100px] animate-slidein flex-col border-l border-white/10 bg-dark shadow-pop">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-7 py-5">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <PlatformBadge slug={post.platform} label={platform?.label || post.platform} size="lg" className="mr-1" />
              <span className="chip"><ProductDot color={product?.accent} />{product?.name || post.product}</span>
              <span className="chip">{type?.label || post.type}</span>
              {!!post.has_image && fmt && <span className="chip"><FormatShape width={fmt.width} height={fmt.height} />{fmt.label} · {fmt.width} × {fmt.height}</span>}
              <span className="chip"><StatusDot status={f.status} />{STATUS[f.status]?.label}</span>
            </div>
            <h2 className="truncate text-2xl">{f.topic || (working ? 'Writing your post…' : 'Untitled post')}</h2>
            <div className="mt-1 font-mono text-xs text-gray-500">content/{post.platform}/{post.product}/{post.folder}</div>
            {job?.siblings?.length > 1 && onSwitch && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Posts from the same run"><span className="mr-1 text-xs text-gray-500">Same run</span>
                {job.siblings.map((s) => (
                  <button key={s.uuid} type="button" aria-pressed={s.uuid === post.uuid} onClick={() => onSwitch(s.uuid)} className={cn('flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs font-semibold transition-colors', s.uuid === post.uuid ? 'border-primary bg-primary/10' : 'border-white/15 hover:border-white/30')}>
                    <PlatformBadge slug={s.platform} label={meta.platforms.find((x) => x.slug === s.platform)?.label} showLabel={false} /><StatusDot status={s.status} />{STATUS[s.status]?.label}
                  </button>))}
              </div>)}
          </div>
          <button className="btn btn-icon shrink-0" onClick={onClose} aria-label="Close" data-tip="Close without saving"><X size={16} /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-7">
        {job !== null && <JobProgress post={post} job={job} platforms={meta.platforms} onChanged={onChanged} navigate={(id) => { location.hash = `/pipeline?open=${id}`; }} />}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="space-y-3 self-start">
            {post.video_ver ? (
              <>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-black shadow-card"><video key={post.video_ver} src={videoUrl(post)} controls loop muted playsInline className="block w-full" style={{ aspectRatio: fmt ? fmt.width / fmt.height : undefined }} /></div>
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{post.type === 'edited-video' ? 'Final render. Its size is set in the edit plan.' : post.type === 'faceless-video' ? 'Final render. Its size is set in the Faceless studio.' : fmt ? `${fmt.label} · ${fmt.width} × ${fmt.height} px` : 'Video'}</span>
                  <a className="flex items-center gap-1.5 font-semibold text-gray-300 hover:text-white" data-tip="Download the post video" href={videoUrl(post)} download={`${post.platform}-${post.product}-${post.folder}`}><DownloadSimple size={13} />Download video</a>
                </div>
              </>
            ) : post.has_image ? (
              <>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-surface-2 shadow-card"><img src={imageUrl(post)} alt="Post preview" className="block w-full" onLoad={(e) => setNatural({ w: e.target.naturalWidth, h: e.target.naturalHeight })} /></div>
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span className="flex flex-wrap items-center gap-x-3">{natural ? `${natural.w} × ${natural.h} px` : ''}
                    {platform && <RuleLink href={contextHref(`platform/${post.platform}`, 'image-formats')} tip={`Sizes, safe margins and layout rules for ${platform.label}`}>{platform.label} size rules</RuleLink>}</span>
                  <a className="flex items-center gap-1.5 font-semibold text-gray-300 hover:text-white" data-tip="Download the post image as a PNG" href={imageUrl(post)} download={`${post.platform}-${post.product}-${post.folder}.png`}><DownloadSimple size={13} />Download PNG</a>
                </div>
                {mismatch && (
                  <div role="alert" className="space-y-2 rounded-xl border border-warn/40 bg-warn/10 p-3.5 text-xs leading-relaxed text-warn-ink">
                    The image is {natural.w} × {natural.h}, but the format says {fmt.label} ({fmt.width} × {fmt.height}). Either set the format to match the image, or make a new image at the right size.
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <RuleLink href={`#/generate?${new URLSearchParams({ product: post.product, platform: post.platform, format: fmtSlug, topic: post.topic })}`} tip="Start a new generation with this platform, format and topic filled in">Generate again at {fmt.width} × {fmt.height}</RuleLink>
                      <RuleLink href={contextHref(`platform/${post.platform}`, 'image-formats')} tip="Check the sizes this platform expects">Check the size rules</RuleLink>
                    </div>
                  </div>
                )}
              </>
            ) : working && type?.has_image !== false ? (
              <div className="relative grid min-h-[240px] place-items-center overflow-hidden rounded-xl border border-white/10 bg-surface-2" style={{ aspectRatio: fmt ? fmt.width / fmt.height : 1.91 }} aria-busy="true">
                <Skeleton className="absolute inset-0 rounded-none" />
                <span className="relative flex items-center gap-2 text-[13px] font-semibold text-gray-300"><Spinner size={16} />{post.type === 'video' ? (post.text ? 'Recording the video…' : 'The video comes after the text') : post.text ? 'Designing the image…' : 'The image comes after the text'}</span>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-dashed border-white/15 px-4 py-14 text-center text-gray-500">
                <p>{type?.has_image === false ? 'This post type has no image.' : 'No image yet.'}</p>
                {type?.has_image !== false && <RuleLink href={`#/generate?${new URLSearchParams({ product: post.product, platform: post.platform, format: fmtSlug, topic: post.topic })}`} tip="Open Generate with this platform, format and topic filled in">Generate an image at {fmt ? `${fmt.width} × ${fmt.height}` : 'the right size'}</RuleLink>}
              </div>
            )}
          </section>

          <fieldset disabled={working} className="flex min-w-0 flex-col gap-5 border-0 p-0 disabled:opacity-70" aria-busy={working}>
            {working && <p className="flex items-center gap-2 rounded-lg bg-white/[.06] px-3 py-2 text-xs text-gray-300"><Spinner size={13} />An agent is working on this post. Editing unlocks when it finishes.</p>}
            <label className="label">Topic<input className="input" value={f.topic} onChange={set('topic')} /></label>
            <label className="label">Angle<input className="input" value={f.angle} onChange={set('angle')} /></label>
            <label className="label">
              <span className="flex items-center justify-between">Post text
                <span className={cn('font-medium', over ? 'text-danger' : 'text-gray-500')}>{c.map((n, i) => `${c.length > 1 ? `Part ${i + 1}: ` : ''}${n}`).join(' · ')} / {platform?.text_limit}</span></span>
              <textarea className="input min-h-[260px] resize-y font-normal leading-relaxed" value={f.text} onChange={set('text')} placeholder={working ? 'The agent is writing this…' : ''} />
            </label>
            {platform && platform.formats.length > 1 && (
              <label className="label">Image format
                <select className="input" value={f.format || platform.default_format} onChange={set('format')}>{platform.formats.map((x) => <option key={x.slug} value={x.slug}>{x.label} · {x.width} × {x.height}</option>)}</select>
              </label>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="label">Status<select className="input" value={f.status} onChange={set('status')}>{meta.statuses.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select></label>
              <label className="label">Scheduled for<input type="datetime-local" className="input" value={f.scheduled_at} onChange={set('scheduled_at')} /></label>
            </div>
            {f.status === 'posted' && <label className="label">Link to the live post<input className="input" value={f.post_url} onChange={set('post_url')} placeholder="https://…" /></label>}
            <label className="label">Notes<textarea className="input min-h-[84px] resize-y font-normal" value={f.notes} onChange={set('notes')} /></label>
            <div className="space-y-1.5 rounded-xl border border-white/10 p-3.5">
              <div className="eyebrow">Something wrong or out of date? Fix it at the source</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                <RuleLink href={contextHref(`platform/${post.platform}`, 'text-post-md')} tip={`Length, structure and hashtag rules for ${platform?.label || post.platform}`}>{platform?.label || post.platform} text rules</RuleLink>
                <RuleLink href={productHref(post.product, 'product.md', 'voice-and-rules')} tip="What this product may and may not claim">{product?.name || post.product} voice and rules</RuleLink>
                <RuleLink href={productHref(post.product, 'product.md', 'fonts')} tip="Fonts, logo and colours the image must use">Fonts and logo</RuleLink>
                <RuleLink href={contextHref('shared', '8-final-checklist')} tip="The review checklist the manager agent ran">Review checklist</RuleLink>
              </div>
            </div>
          </fieldset>
        </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 bg-surface-1 px-7 py-4">
          <button className="btn btn-danger" data-tip="Hide this post from the board" disabled={busy} onClick={archive}><Archive size={14} />Archive</button>
          <span className="flex-1" />
          {post.type === 'faceless-video' && <a className="btn btn-primary" href={`#/faceless?post=${key}`} data-tip="Edit the script, look and voice, preview it live and render"><FilmStrip size={14} />Open in Faceless studio</a>}
          {post.type === 'edited-video' && <a className="btn btn-primary" href={`#/review?post=${key}`} data-tip="Watch the edit, leave notes at exact moments, and have the editor apply them"><FilmStrip size={14} />Review edit</a>}
          {post.status === 'idea' && <button className="btn" disabled={busy} data-tip="Generate this idea using its topic and angle, and move it to Drafting" onClick={generateIdea}>{busy ? <Spinner /> : <Sparkle size={14} />}Generate from this</button>}
          {!['idea', 'posted', 'archived'].includes(post.status) && <button className="btn" data-tip={dirty ? 'Save or discard your edits first: regenerate works from the saved post' : 'Redo the text, the image or both, with an instruction you write'} disabled={busy || working || dirty} onClick={() => setRegen(true)}><ArrowsClockwise size={14} />Regenerate</button>}
          <button className="btn" data-tip="Copy the post text to the clipboard" onClick={copy} disabled={!f.text}><Copy size={14} />Copy text</button>
          {f.status === 'draft' && <button className="btn" data-tip="Mark as approved, ready to schedule" disabled={busy || working} onClick={() => save({ status: 'approved' })}><Check size={14} />Approve</button>}
          {f.status === 'approved' && <button className="btn" data-tip="Set a date and time to publish" disabled={busy || working} onClick={() => save({ status: 'scheduled', scheduled_at: f.scheduled_at || localInputNow() })}><CalendarPlus size={14} />Schedule</button>}
          {f.status === 'scheduled' && <button className="btn" data-tip="Mark as published once you have posted it" disabled={busy || working} onClick={() => save({ status: 'posted' })}><PaperPlaneTilt size={14} />Mark posted</button>}
          <button className="btn btn-primary" data-tip="Save your edits to this post" disabled={busy || working || !dirty} onClick={() => save()}>{busy && <Spinner />}{busy ? 'Saving…' : 'Save changes'}</button>
        </div>
      </aside>
      {regen && <RegenerateDialog post={post} hasImage={type?.has_image} notify={notify} onClose={() => setRegen(false)} onStarted={() => { setRegen(false); setJob(undefined); onChanged(); }} />}
    </div>
  );
}
