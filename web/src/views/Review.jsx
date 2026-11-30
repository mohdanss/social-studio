import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, FilmSlate } from '@phosphor-icons/react';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { LoadError } from '../loading.jsx';
import { PageHeader, PlatformBadge, ProductDot, Skeleton, Spinner, StatusDot, STATUS } from '../ui.jsx';
import Player from './review/Player.jsx';
import Notes from './review/Notes.jsx';
import PlanPanel from './review/PlanPanel.jsx';
import QaPanel from './review/QaPanel.jsx';
import JobBanner from './review/JobBanner.jsx';
import SetupSteps from './review/SetupSteps.jsx';
import Uploader from './review/Uploader.jsx';
import LearnDialog from './review/LearnDialog.jsx';
import { newestRender, openNotes } from './review/timeline.js';

const TABS = [['notes', 'Notes'], ['plan', 'Plan'], ['qa', 'Checks']];
const ACTIVE = ['running', 'queued'];

// Review an edited video: watch it, leave notes at exact moments, have the editor apply them, render, approve.
export default function Review() {
  const { params, meta, notify, confirm } = useStudio();
  const key = params.post || '';
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const [which, setWhich] = useState(null); // 'draft' | 'final'
  const [tab, setTab] = useState('notes');
  const [time, setTime] = useState(0);
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState(null);
  const [dismissed, setDismissed] = useState(null); // id of a finished job the person closed
  const [replacing, setReplacing] = useState(false);
  const [learnOpen, setLearnOpen] = useState(false);
  const [library, setLibrary] = useState(null); // the sound library, for the Plan tab's music picker
  const [brollLib, setBrollLib] = useState(null); // this post's B-roll pictures and clips
  const videoRef = useRef(null);
  const composer = useRef(null);
  const lastJob = useRef(null);

  const load = useCallback(async () => {
    try { const s = await api.get(`/api/posts/${key}/edit`); setEdit(s); setError(''); return s; } catch (e) { setError(e.message); return null; }
  }, [key]);
  useEffect(() => { if (key) { setEdit(null); setWhich(null); load(); } }, [key, load]);

  const job = edit?.job;
  const running = !!job && ACTIVE.includes(job.status);
  // Fast while a job runs; slowly otherwise, so a job started from the CLI or another tab shows up here too.
  useEffect(() => {
    const t = setInterval(() => { if (running || document.visibilityState === 'visible') load(); }, running ? 2000 : 8000);
    return () => clearInterval(t);
  }, [running, load]);
  useEffect(() => { if (edit && which === null) setWhich(newestRender(edit.renders)); }, [edit, which]);

  // When a job ends: say what happened, and show the newest render.
  useEffect(() => {
    if (!job) return;
    const prev = lastJob.current;
    lastJob.current = { id: job.id, status: job.status };
    if (prev && prev.id === job.id && ACTIVE.includes(prev.status) && !ACTIVE.includes(job.status)) {
      notify(job.status === 'done' ? job.message || `${job.label} finished` : `${job.label} ${job.status === 'cancelled' ? 'was cancelled' : 'failed'}`);
      setWhich(newestRender(edit.renders));
      if (job.kind === 'edit-learn' && job.status === 'done' && edit.learn?.proposal) setLearnOpen(true);
    }
  }, [job?.id, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadBroll = useCallback(() => api.get(`/api/posts/${key}/edit/broll`).then(setBrollLib).catch(() => setBrollLib({ assets: [], wanted: [], limits: {} })), [key]);
  useEffect(() => { if (tab === 'plan' && edit?.plan && !brollLib) loadBroll(); }, [tab, edit?.plan, brollLib, loadBroll]);
  useEffect(() => { if (tab === 'plan' && edit?.plan && !library) api.get('/api/audio').then(setLibrary).catch(() => setLibrary({ items: [] })); }, [tab, edit?.plan, library]); // eslint-disable-line react-hooks/exhaustive-deps
  const seek = useCallback((t) => { const v = videoRef.current; if (!v) return; v.pause(); v.currentTime = t; setTime(t); }, []);
  const focusComposer = useCallback(() => { videoRef.current?.pause(); setTab('notes'); setTimeout(() => composer.current?.focus(), 0); }, []);
  const call = async (name, fn) => { setBusy(name); try { await fn(); await load(); } catch (e) { notify(e.message); } finally { setBusy(''); } };

  if (!key) return <><PageHeader title="Review" /><div className="panel px-8 py-16 text-center text-gray-400">Pick an edited video from the <a className="font-semibold underline" href="#/pipeline">Pipeline</a> to review it.</div></>;
  if (error && !edit) return <><PageHeader title="Review" /><LoadError message={error} onRetry={() => { setError(''); load(); }} /><p className="mt-4"><a className="text-sm font-semibold underline" href="#/pipeline">Back to the Pipeline</a></p></>;
  if (!edit) return (
    <><PageHeader title="Review" sub="Loading the edit…" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]" aria-busy="true"><Skeleton className="h-[560px]" /><Skeleton className="h-[560px]" /></div></>
  );

  const { post, plan, renders, qa, notes } = edit;
  const platform = meta.platforms.find((p) => p.slug === post.platform);
  const product = meta.products.find((p) => p.slug === post.product);
  const aspect = plan ? plan.output.width / plan.output.height : 9 / 16;
  const shown = which && renders[which]?.exists ? which : newestRender(renders);
  const src = shown ? `/api/posts/${key}/edit/video?which=${shown}&v=${renders[shown].version}` : null;
  const openCount = openNotes(notes).length;
  const lockReason = running ? `${job.label} is running. Notes unlock when it finishes.` : '';

  const addNote = async (t, text) => {
    try { const n = await api.post(`/api/posts/${key}/edit/notes`, { t, text, render: shown }); setEdit((e) => ({ ...e, notes: [...e.notes, n] })); setSelected(n.id); }
    catch (e) { notify(e.message); throw e; }
  };
  const updateNote = async (n, patch) => {
    try { const u = await api.patch(`/api/posts/${key}/edit/notes/${n.id}`, patch); setEdit((e) => ({ ...e, notes: e.notes.map((x) => (x.id === n.id ? u : x)) })); } catch (e) { notify(e.message); }
  };
  const deleteNote = async (n) => {
    if (n.status === 'open' && n.text.length > 60 && !(await confirm({ title: 'Delete this note?', body: n.text.slice(0, 160), confirmLabel: 'Delete' }))) return;
    try { await api.del(`/api/posts/${key}/edit/notes/${n.id}`); setEdit((e) => ({ ...e, notes: e.notes.filter((x) => x.id !== n.id) })); } catch (e) { notify(e.message); }
  };
  const selectNote = (n) => { setSelected(n.id); setTab('notes'); if (n.t !== null) seek(n.t); setTimeout(() => document.getElementById(`note-${n.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50); };

  const act = {
    transcribe: () => call('transcribe', () => api.post(`/api/posts/${key}/edit/transcribe`)),
    plan: () => call('plan', () => api.post(`/api/posts/${key}/edit/plan`, {})),
    'render-draft': () => call('draft', () => api.post(`/api/posts/${key}/edit/render`, { mode: 'draft' })),
    draft: () => call('draft', () => api.post(`/api/posts/${key}/edit/render`, { mode: 'draft' })),
    final: () => call('final', () => api.post(`/api/posts/${key}/edit/render`, { mode: 'final' })),
    learn: () => call('learn', () => api.post(`/api/posts/${key}/edit/learn`)),
    apply: () => call('apply', () => api.post(`/api/posts/${key}/edit/revise`, { render: shown })),
  };
  // Footage has just been accepted: carry straight on to the transcript.
  const onUploaded = async () => {
    setReplacing(false); setTab('notes'); setWhich(null);
    await load();
    try { await api.post(`/api/posts/${key}/edit/transcribe`); } catch (e) { notify(`Footage saved, but the transcript did not start: ${e.message}`); }
    await load();
  };
  const setSound = async (patch) => {
    try { await api.put(`/api/posts/${key}/edit/sound`, patch); } catch (e) { notify(e.message); }
    await load();
  };
  const placeBroll = async (patch) => {
    try { await api.put(`/api/posts/${key}/edit/broll`, patch); } catch (e) { notify(e.message); }
    await Promise.all([load(), loadBroll()]);
  };
  const resolveLearn = async (rules) => {
    const r = await api.post(`/api/posts/${key}/edit/learn/resolve`, { rules });
    setLearnOpen(false);
    notify(r.dismissed ? 'Suggestions dismissed' : `Added ${r.added.length} rule${r.added.length === 1 ? '' : 's'} to the editor's style${r.skipped ? ` (${r.skipped} already there)` : ''}`);
    await load();
  };
  const approve = async () => {
    if (openCount && !(await confirm({ title: `Approve with ${openCount} open note${openCount === 1 ? '' : 's'}?`, body: 'They stay on the post, but nothing will be applied.', confirmLabel: 'Approve anyway' }))) return;
    await call('approve', async () => { await api.patch(`/api/posts/${key}`, { status: 'approved' }); notify('Approved'); });
  };

  const ready = edit.stage === 'ready';
  const finalExists = renders.final.exists;
  const finalStale = finalExists && renders.draft.exists && renders.draft.version > renders.final.version;
  const canApprove = ready && finalExists && post.status === 'draft' && !finalStale;
  const lockMsg = running ? `${job.label} is running` : '';

  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <a href={`#/pipeline?open=${post.uuid}`} className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-gray-300 hover:text-primary"><ArrowLeft size={13} />Back to the post</a>
          <h1 className="truncate text-3xl leading-tight tracking-tight">{post.topic || 'Edited video'}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <PlatformBadge slug={post.platform} label={platform?.label || post.platform} />
            <span className="chip"><ProductDot color={product?.accent} />{product?.name || post.product}</span>
            <span className="chip"><StatusDot status={post.status} />{STATUS[post.status]?.label}</span>
            {edit.plan_newer_than_render && ready && <span className="chip !bg-warn/20 text-warn-ink">The plan changed after the last render</span>}
            <span className="font-mono text-xs text-gray-500">{edit.path}</span>
            {ready && edit.source && <button type="button" className="text-xs font-semibold text-gray-300 underline decoration-white/25 underline-offset-2 hover:text-primary disabled:opacity-40" disabled={running} onClick={() => setReplacing(true)} data-tip={running ? lockMsg : `${edit.source.name}: upload different footage and start this edit over`}>Replace footage…</button>}
          </div>
        </div>
        {ready && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" disabled={!!busy || running} onClick={act.draft} data-tip={lockMsg || 'Render a quick half-size video from the current plan'}>{busy === 'draft' && <Spinner />}Render draft</button>
            <button type="button" className={cn('btn', !finalExists || finalStale ? 'btn-primary' : '')} disabled={!!busy || running} onClick={act.final} data-tip={lockMsg || 'Render the finished full-size post.mp4 (the old one is kept in .history)'}>{busy === 'final' && <Spinner />}Render final</button>
            {post.status === 'draft' && <button type="button" className="btn btn-primary" disabled={!canApprove || !!busy} onClick={approve} data-tip={!finalExists ? 'Render the final video first' : finalStale ? 'The draft is newer than the final: render the final again' : 'Mark this post as approved'}><Check size={14} />Approve</button>}
          </div>
        )}
      </header>

      {job && dismissed !== job.id && <JobBanner job={job} onDismiss={() => setDismissed(job.id)} />}

      {!ready ? <SetupSteps edit={edit} onAction={(a) => act[a]()} busy={busy} running={running} postKey={key} limitMb={meta.edit_upload_limit_mb} onUploaded={onUploaded} /> : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
          <section aria-label="Video" className="space-y-3 lg:sticky lg:top-4">
            {renders.draft.exists && renders.final.exists && (
              <div className="flex rounded-lg border border-white/15 p-0.5" role="group" aria-label="Which render to watch">
                {[['draft', 'Draft'], ['final', 'Final']].map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={shown === k} onClick={() => setWhich(k)} className={cn('h-7 flex-1 rounded-md text-xs font-semibold transition-colors', shown === k ? 'bg-primary text-on-accent' : 'text-gray-300 hover:text-contrast')}>{label}{k === newestRender(renders) ? ' · newest' : ''}</button>
                ))}
              </div>
            )}
            {src ? <Player videoRef={videoRef} src={src} aspect={aspect} plan={plan} notes={notes} selectedId={selected} onSelectNote={selectNote} onTime={setTime} onAddNote={focusComposer} noteDisabled={false} />
              : <div className="panel grid place-items-center gap-3 px-6 py-20 text-center text-gray-400"><FilmSlate size={28} /><p>No render yet.</p></div>}
          </section>

          <section aria-label="Notes, plan and checks" className="panel space-y-5 p-5">
            <div className="flex items-center gap-2 border-b border-white/10 pb-4" role="tablist" aria-label="Review panels">
              {TABS.map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('flex h-8 items-center gap-2 rounded-md px-3 text-[13px] font-semibold transition-colors', tab === k ? 'bg-primary text-on-accent' : 'text-gray-300 hover:bg-white/[.07]')}>
                  {label}
                  {k === 'notes' && openCount > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-bold', tab === k ? 'bg-on-accent/20' : 'bg-warn text-ink')}>{openCount}</span>}
                  {k === 'qa' && qa && qa.status !== 'PASS' && <span className={cn('h-1.5 w-1.5 rounded-full', qa.status === 'FAIL' ? 'bg-danger' : 'bg-warn')} />}
                </button>
              ))}
            </div>
            {tab === 'notes' && <Notes ref={composer} notes={notes} time={time} selectedId={selected} onAdd={addNote} onUpdate={updateNote} onDelete={deleteNote} onSeek={selectNote}
              onComposerFocus={() => videoRef.current?.pause()} onApply={act.apply} applying={busy === 'apply'} locked={running} lockReason={lockReason}
              learn={edit.learn} onLearn={act.learn} learning={busy === 'learn'} onReviewLearn={() => setLearnOpen(true)} />}
            {tab === 'plan' && <PlanPanel plan={plan} onSeek={(t) => { seek(t); }} library={library} onSound={setSound} onRenderDraft={act.draft} locked={running} stale={edit.plan_newer_than_render}
              postKey={key} broll={brollLib} time={time} onPlace={placeBroll} onBrollChanged={() => { loadBroll(); load(); }} />}
            {tab === 'qa' && <QaPanel qa={qa} postKey={key} />}
          </section>
        </div>
      )}
      {replacing && (
        <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && setReplacing(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="replace-title" className="panel w-full max-w-lg animate-dialog space-y-4 !bg-dark p-6 shadow-pop">
            <h2 id="replace-title" className="text-2xl">Replace the footage</h2>
            <p className="text-gray-400">The new video starts this edit over. The current footage, plan, notes and renders are not deleted: they are moved into the post folder’s <code className="rounded bg-white/10 px-1">.history</code> folder, and only once the new upload has been checked.</p>
            <Uploader postKey={key} replace limitMb={meta.edit_upload_limit_mb} onDone={onUploaded} />
            <div className="flex justify-end"><button type="button" className="btn" onClick={() => setReplacing(false)}>Cancel</button></div>
          </div>
        </div>
      )}
      {learnOpen && edit.learn?.proposal && (
        <LearnDialog proposal={edit.learn.proposal} notes={notes} productName={product?.name || post.product} productFile={`context/products/${post.product}/video-style.md`}
          onSave={(rules) => resolveLearn(rules)} onDismiss={() => resolveLearn([])} onClose={() => setLearnOpen(false)} />
      )}
    </>
  );
}
