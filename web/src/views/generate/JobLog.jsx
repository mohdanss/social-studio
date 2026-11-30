import React, { useEffect, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { cn } from '../../cn.js';
import { RuleLink, contextHref } from '../../ui.jsx';

const PILL = { running: 'bg-warn text-ink', done: 'bg-primary text-on-accent', failed: 'bg-danger text-ink', cancelled: 'bg-gray-500 text-ink', queued: 'bg-white/15 text-white' };

// Streams a job's log over SSE. Shared by JobLog (Jobs screen) and the wizard's RunningPanel.
export function useJob(jobId) {
  const [log, setLog] = useState('');
  const [status, setStatus] = useState('running');
  useEffect(() => {
    setLog(''); setStatus('running');
    if (!jobId) return undefined;
    const es = new EventSource(`/api/jobs/${jobId}/stream`);
    es.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.reset) setLog(m.log || ''); else if (m.log) setLog((l) => l + m.log);
      if (m.status) setStatus(m.status);
      if (m.done) es.close();
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, [jobId]);
  return { log, status };
}

export function JobLogView({ jobId, log, status }) {
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [log]);
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-chrome shadow-card">
      <div className="flex items-center gap-3 border-b border-chrome-fg/10 px-4 py-3 text-chrome-fg">
        <span className="text-[13px] font-bold">Job #{jobId}</span>
        <span className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize', PILL[status] || PILL.queued)}>{status}</span>
        <span className="flex-1" />
        {status === 'running' && <button className="btn btn-sm border-chrome-fg/20 text-chrome-fg" data-tip="Stop this generation run" onClick={() => api.post(`/api/jobs/${jobId}/cancel`)}><X size={14} aria-hidden />Cancel</button>}
      </div>
      {status === 'failed' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-chrome-fg/10 bg-danger/15 px-4 py-2.5 text-xs text-chrome-fg/80">
          The run failed. Check the log, then:
          <RuleLink href={contextHref('shared')} className="!text-chrome-fg" tip="Rules every agent follows">Review the shared rules</RuleLink>
          <a className="inline-flex items-center gap-1 font-semibold underline underline-offset-2" href="#/context" data-tip="The command that launches Claude lives at the bottom of Context">Check the generation command</a>
        </div>
      )}
      <pre ref={box} className="max-h-[600px] min-h-[200px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-chrome-fg/85">{log || 'Waiting for output…'}</pre>
    </div>
  );
}

export const JobLog = ({ jobId }) => { const j = useJob(jobId); return <JobLogView jobId={jobId} {...j} />; };
