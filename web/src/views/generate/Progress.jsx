import React, { useEffect, useMemo, useState } from 'react';
import { ArrowCounterClockwise, CaretDown, Check, X, Warning } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { RuleLink, Skeleton, Spinner, contextHref, productHref } from '../../ui.jsx';
import { JobLogView, useJob } from './JobLog.jsx';
import { STAGES, failureHint, fixLines, stageFromLog } from './state.js';

export function Stepper({ stage, skipImage, done }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-2" aria-label="Progress">
      {STAGES.map((label, i) => {
        const skipped = skipImage && i === 1;
        const complete = done || i < stage;
        const active = !complete && i === stage;
        return (
          <li key={label} className="flex items-center gap-1" aria-current={active ? 'step' : undefined}>
            <span className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold', complete ? 'bg-primary text-on-accent' : active ? 'bg-warn/25 text-warn-ink' : 'bg-white/[.06] text-gray-500', skipped && 'line-through opacity-60')}>
              {complete ? <Check size={11} weight="bold" /> : active ? <Spinner size={11} /> : null}{label}
            </span>
            {i < STAGES.length - 1 && <span className="h-px w-3 bg-white/20" />}
          </li>
        );
      })}
    </ol>
  );
}

const since = (s) => { // SQLite stores UTC as "YYYY-MM-DD HH:MM:SS"
  const t = s ? Date.parse(s.replace(' ', 'T') + 'Z') : NaN;
  return Number.isNaN(t) ? null : Math.max(0, Math.round((Date.now() - t) / 1000));
};
const clock = (sec) => (sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`);

// The live status of the generation run behind a post, shown at the top of its detail view.
// `job` is undefined while loading, null when the post was not made by a run.
export default function JobProgress({ post, job, platforms, onChanged, navigate }) {
  const { notify } = useStudio();
  const { log, status } = useJob(job?.id);
  const [details, setDetails] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [, tick] = useState(0);
  const running = job && (status === 'running' || status === 'queued');
  useEffect(() => { if (!running) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [running]);
  useEffect(() => { if (job && !running) onChanged?.(); }, [running, job?.id]); // pull in the finished post as soon as the run ends
  const logStage = useMemo(() => stageFromLog(log), [log]);
  const fixes = useMemo(() => fixLines(log), [log]);

  if (job === undefined) return <div className="space-y-2" aria-busy="true" aria-label="Loading progress"><Skeleton className="h-4 w-40" /><Skeleton className="h-8 w-full" /></div>;
  if (!job) return null;

  const regen = job.kind === 'regenerate';
  const requiresImage = !/text only/.test(job.params?.what || '') && post.type === 'image';
  const finished = !['idea', 'drafting'].includes(post.status) && !!post.text?.trim() && (!requiresImage || !!post.has_image);
  const ok = !running && finished;
  const stage = finished ? 3 : Math.min(2, Math.max(post.has_image ? 2 : post.text?.trim() ? 1 : 0, logStage));
  const skipImage = regen ? !job.params?.scope?.includes('image') : /text only/.test(job.params?.what || '');
  const hint = !running && !ok ? failureHint(log, status) : null;
  const secs = running ? since(job.started_at || job.created_at) : null;
  const platform = platforms.find((p) => p.slug === post.platform);

  const retry = async () => {
    setRetrying(true);
    try { const r = regen ? await api.post(`/api/posts/${post.uuid || post.id}/regenerate`, { scope: job.params.scope, change: job.params.change }) : job.params?.from_idea ? await api.post(`/api/posts/${post.uuid || post.id}/generate`) : await api.post('/api/generate', job.params); navigate(r.posts?.[0]?.uuid || r.post_ids[0]); }
    catch (e) { notify(e.message); setRetrying(false); }
  };
  if (!running && ok && !fixes.length) return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-white/10 px-4 py-3 text-xs text-gray-500">
      <span className="inline-flex items-center gap-1.5 font-semibold text-gray-300"><Check size={13} weight="bold" className="text-primary" />{regen ? 'Regenerated' : 'Generated'} by job #{job.id}</span>
      <button type="button" className="font-semibold underline underline-offset-2 hover:text-primary" onClick={() => setDetails((d) => !d)}>{details ? 'Hide log' : 'Show log'}</button>
      <a className="font-semibold underline underline-offset-2 hover:text-primary" href={`#/generate?product=${post.product}`}>Make another</a>
      {details && <div className="basis-full"><JobLogView jobId={job.id} log={log} status={status} /></div>}
    </div>
  );

  return (
    <section aria-label="Generation progress" aria-live="polite" className={cn('space-y-3 rounded-xl border p-4', running ? 'border-warn/40 bg-warn/10' : ok ? 'border-primary/50 bg-primary/10' : 'border-danger/40 bg-danger/10')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] font-bold">{running ? (stage === 0 ? `Writing the ${platform?.label || ''} post…` : stage === 1 ? 'Designing the image…' : 'Final checks…') : ok ? 'Finished' : hint.title}</span>
        {secs != null && <span className="text-xs text-gray-500">{clock(secs)} so far · usually a few minutes</span>}
        <span className="flex-1" />
        {running && <button type="button" className="btn btn-sm" data-tip="Stop this generation run" onClick={() => api.post(`/api/jobs/${job.id}/cancel`)}><X size={14} aria-hidden />Cancel</button>}
      </div>
      {!ok && !running ? <p className="flex items-start gap-2 text-xs leading-relaxed text-gray-300"><Warning size={14} className="mt-0.5 shrink-0 text-danger" />{hint.body}</p> : <Stepper stage={stage} skipImage={skipImage} done={ok} />}
      {running && <p className="text-xs text-gray-500">You can close this and come back. The post updates on its own.</p>}

      {ok && fixes.length > 0 && (
        <div className="space-y-1.5 border-t border-white/10 pt-3">
          <div className="eyebrow !text-warn-ink">The agent says these need fixing at the source</div>
          {fixes.map((f) => <div key={f.href}><RuleLink href={f.href} tip="Open the file and section behind this note">{f.label}</RuleLink></div>)}
        </div>
      )}
      {!running && !ok && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm" disabled={retrying} onClick={retry} data-tip={regen ? 'Run it again with the same scope and instruction' : 'Start again with exactly the same choices'}>{retrying ? <Spinner size={12} /> : <ArrowCounterClockwise size={12} />}{regen ? 'Retry with the same instruction' : 'Retry with the same choices'}</button>
          <RuleLink href={contextHref('shared')} tip="Rules every agent follows">Shared rules</RuleLink>
          <a className="inline-flex items-center gap-1 text-xs font-semibold text-gray-300 underline underline-offset-2 hover:text-primary" href="#/context" data-tip="The command that launches Claude lives at the bottom of Context">Generation command</a>
        </div>
      )}
      {ok && <div className="flex flex-wrap gap-x-4 gap-y-1"><RuleLink href={contextHref('shared')} tip="Fonts, logos, honesty rules and the final checklist">Shared rules</RuleLink><RuleLink href={productHref(post.product)} tip="Product facts and voice">Product rules</RuleLink><a className="inline-flex items-center gap-1 text-xs font-semibold text-gray-300 underline underline-offset-2 hover:text-primary" href="#/jobs">All jobs</a></div>}
      <div>
        <button type="button" aria-expanded={details} onClick={() => setDetails((d) => !d)} className="flex items-center gap-1.5 text-xs font-semibold text-gray-300 hover:text-primary">{details ? 'Hide details' : 'Show details'}<CaretDown size={12} className={cn('transition-transform', details && 'rotate-180')} /></button>
        {details && <div className="mt-3"><JobLogView jobId={job.id} log={log} status={status} /></div>}
      </div>
    </section>
  );
}
