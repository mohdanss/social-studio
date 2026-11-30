import React, { useEffect, useState } from 'react';
import { CaretDown, Check, Warning, X } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { JobLogView, useJob } from '../generate/JobLog.jsx';

const since = (s) => { const t = s ? Date.parse(s.replace(' ', 'T') + 'Z') : NaN; return Number.isNaN(t) ? 0 : Math.max(0, Math.round((Date.now() - t) / 1000)); };
const clock = (n) => (n < 60 ? `${n}s` : `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, '0')}s`);
const HINT = { 'edit-render': 'Usually under a minute for a short clip.', 'edit-transcribe': 'A minute or two the first time (it downloads the speech model once).',
  'edit-plan': 'The editor is reading the transcript. Usually under a minute.', 'edit-revise': 'The editor is changing the plan, then a new draft renders. A minute or two.',
  'edit-learn': 'The editor is reading your notes. Under a minute.',
  'faceless-script': 'The writer is working on the script. Usually a minute or two.', 'faceless-voice': 'Recording each scene that changed. About a second per second of speech.',
  'faceless-render': 'Recording any changed scenes, drawing every frame, then mixing the sound. A draft of a 30 second video takes about a minute.' };

// Progress and result of the latest edit job on this post.
export default function JobBanner({ job, onDismiss }) {
  const { log, status } = useJob(job?.id);
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const running = ['running', 'queued'].includes(job?.status);
  useEffect(() => { if (!running) return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [running]);
  if (!job) return null;
  const ok = job.status === 'done';
  const failed = job.status === 'failed' || job.status === 'cancelled';
  return (
    <section aria-live="polite" className={cn('mb-5 rounded-xl border px-4 py-2.5', running ? 'border-warn/40 bg-warn/10' : ok ? 'border-primary/50 bg-primary/10' : 'border-danger/40 bg-danger/10')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {running ? <Spinner size={15} /> : ok ? <Check size={15} weight="bold" className="text-primary" /> : <Warning size={15} className="text-danger" />}
        <span className="text-[13px] font-bold">{job.label}{running ? '…' : ok ? ' finished' : job.status === 'cancelled' ? ' was cancelled' : ' failed'}</span>
        <span className="min-w-0 flex-1 text-xs leading-relaxed text-gray-300">
          {running ? `${clock(since(job.started_at || job.created_at))} so far · ${HINT[job.kind] || ''}` : job.message || (failed ? 'Nothing about the edit was changed. Open the log to see why.' : '')}
        </span>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 text-xs font-semibold text-gray-300 hover:text-primary">{open ? 'Hide log' : 'Show log'}<CaretDown size={11} className={cn('transition-transform', open && 'rotate-180')} /></button>
        {running && <button type="button" className="btn btn-sm" onClick={() => api.post(`/api/jobs/${job.id}/cancel`)} data-tip="Stop this job"><X size={13} />Cancel</button>}
        {!running && <button type="button" className="btn btn-sm btn-icon !w-7" onClick={onDismiss} aria-label="Dismiss" data-tip="Dismiss"><X size={13} /></button>}
      </div>
      {open && <div className="mt-3"><JobLogView jobId={job.id} log={log} status={status} /></div>}
    </section>
  );
}
