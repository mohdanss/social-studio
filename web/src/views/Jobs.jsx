import React, { useEffect, useState } from 'react';
import { LoadingPage, LoadError } from '../loading.jsx';
import { api } from '../api.js';
import { cn } from '../cn.js';
import { PageHeader, Empty } from '../ui.jsx';
import { JobLog } from './Generate.jsx';

const PILL = { running: 'bg-warn text-ink', done: 'bg-primary text-on-accent', failed: 'bg-danger text-ink', cancelled: 'bg-gray-500 text-ink', queued: 'bg-white/15 text-white' };

export default function Jobs() {
  const [loadError, setLoadError] = useState('');
  const [jobs, setJobs] = useState(null);
  const [sel, setSel] = useState(null);
  useEffect(() => { const load = () => api.get('/api/jobs').then((data) => { setJobs(data); setLoadError(''); }).catch((e) => setLoadError(e.message)); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  if (!jobs) return loadError ? <><PageHeader title="Jobs" /><LoadError message={loadError} onRetry={() => { setLoadError(''); api.get('/api/jobs').then(setJobs).catch((e) => setLoadError(e.message)); }} /></> : <LoadingPage title="Jobs" />;
  return (
    <>
      <PageHeader title="Jobs" sub="Every generation run, with its full log." />
      <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="panel sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto lg:top-10 lg:max-h-[calc(100vh-5rem)] flex flex-col gap-1 p-2" aria-label="Jobs">
          {jobs.length === 0 && <div className="p-3"><Empty>No jobs yet. Start one from Generate.</Empty></div>}
          {jobs.map((j) => {
            const p = JSON.parse(j.params || '{}');
            return (
              <button key={j.id} data-tip="Show this run's log" onClick={() => setSel(j.id)} className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', sel === j.id ? 'bg-white/10' : 'hover:bg-white/5')}>
                <span className="min-w-0 flex-1"><span className="block text-[13.5px] font-bold">#{j.id} · {p.label || p.product}</span>
                  <span className="block truncate text-xs text-gray-500">{p.label ? `${p.product || ''} · ` : ''}{(p.platforms || []).map((x) => (x.platform ? `${x.platform}${x.format ? ' ' + x.format : ''}` : x)).join(', ')} · {j.created_at}</span></span>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold capitalize', PILL[j.status] || PILL.queued)}>{j.status}</span>
              </button>
            );
          })}
        </aside>
        <section>{sel ? <JobLog jobId={sel} /> : <div className="panel px-8 py-16 text-center text-gray-500">Select a job to see its log.</div>}</section>
      </div>
    </>
  );
}
