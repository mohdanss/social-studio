import React, { useRef, useState } from 'react';
import { FilmStrip, UploadSimple, X } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { ACCEPT, checkFile, fmtSize, uploadFootage } from './upload.js';

const HINT = (limitMb) => `MP4, MOV, M4V, MKV, WEBM or AVI · up to ${fmtSize((limitMb || 4096) * 1024 * 1024)} · it needs speech to transcribe`;

// Choose or drop one video file. It only picks; the caller decides what happens next.
export function FileZone({ file, onFile, disabled, limitMb, error, accept = ACCEPT, hint, prompt = 'Drop a video here, or choose a file', icon: Icon = FilmStrip }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const take = (f) => { if (f && !disabled) onFile(f); };
  return (
    <div onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
      className={cn('rounded-xl border-2 border-dashed transition-colors', over ? 'border-primary bg-primary/10' : error ? 'border-danger/60' : 'border-white/20', disabled && 'opacity-60')}>
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} aria-label="Video file" />
      {file ? (
        <div className="flex items-center gap-3 px-4 py-3.5">
          <Icon size={22} className="shrink-0 text-gray-400" />
          <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-bold">{file.name}</div><div className="text-xs text-gray-500">{fmtSize(file.size)}</div></div>
          {!disabled && <button type="button" className="btn btn-sm" onClick={() => input.current?.click()}>Change</button>}
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-2 px-4 py-8 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
          <UploadSimple size={26} className="text-gray-400" />
          <span className="text-[13.5px] font-bold">{prompt}</span>
          <span className="text-xs text-gray-500">{hint || HINT(limitMb)}</span>
        </button>
      )}
    </div>
  );
}

export function ProgressBar({ loaded, total, label }) {
  const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  return (
    <div className="space-y-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <div className="h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-primary transition-[width] duration-150" style={{ width: `${pct}%` }} /></div>
      <div className="flex justify-between text-xs text-gray-400"><span>{label}</span><span className="tabular-nums">{fmtSize(loaded)} of {fmtSize(total)} · {pct}%</span></div>
    </div>
  );
}

// Pick a file and upload it to a post straight away, with progress and cancel. Calls onDone(info) when the server has accepted it.
export default function Uploader({ postKey, replace = false, limitMb, onDone }) {
  const [file, setFile] = useState(null);
  const [state, setState] = useState({ phase: 'idle', loaded: 0, total: 0, error: '' });
  const abort = useRef(null);
  const busy = state.phase === 'uploading' || state.phase === 'checking';

  const start = async (f) => {
    const problem = checkFile(f, limitMb);
    setFile(f);
    if (problem) { setState({ phase: 'error', loaded: 0, total: 0, error: problem }); return; }
    setState({ phase: 'uploading', loaded: 0, total: f.size, error: '' });
    const up = uploadFootage(postKey, f, { replace, onProgress: (loaded, total) => setState((s) => ({ ...s, loaded, total, phase: loaded >= total ? 'checking' : 'uploading' })) });
    abort.current = up.abort;
    try { const info = await up.promise; setState({ phase: 'done', loaded: f.size, total: f.size, error: '' }); onDone?.(info); }
    catch (e) { setState({ phase: e.cancelled ? 'idle' : 'error', loaded: 0, total: 0, error: e.cancelled ? '' : e.message }); if (e.cancelled) setFile(null); }
  };

  return (
    <div className="space-y-3">
      <FileZone file={file} onFile={start} disabled={busy || state.phase === 'done'} limitMb={limitMb} error={state.error} />
      {busy && (
        <div className="space-y-2">
          <ProgressBar loaded={state.loaded} total={state.total} label={state.phase === 'checking' ? 'Checking the video…' : 'Uploading…'} />
          <button type="button" className="btn btn-sm" onClick={() => abort.current?.()}><X size={13} />Cancel upload</button>
        </div>
      )}
      {state.phase === 'done' && <p className="flex items-center gap-2 text-xs text-gray-300"><Spinner size={13} />Footage saved. Starting the transcript…</p>}
      {state.phase === 'error' && <p role="alert" className="text-xs leading-relaxed text-danger">{state.error}</p>}
    </div>
  );
}
