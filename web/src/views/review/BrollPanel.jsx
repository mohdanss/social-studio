import React, { useEffect, useRef, useState } from 'react';
import { Camera, FilmStrip, Image as ImageIcon, PencilSimple, Plus, Trash, UploadSimple, X } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { FileZone, ProgressBar } from './Uploader.jsx';
import { BROLL_ACCEPT, checkBrollFile, suggestTopic, uploadBroll } from './upload.js';
import { fmtTime, shotLength } from './timeline.js';

const fileUrl = (postKey, a) => `/api/posts/${postKey}/edit/broll/${a.id}/file?v=${encodeURIComponent(a.added || '')}`;

function Thumb({ postKey, asset, className }) {
  return asset.kind === 'video'
    ? <video src={fileUrl(postKey, asset)} muted preload="metadata" className={cn('rounded-md bg-black object-cover', className)} />
    : <img src={fileUrl(postKey, asset)} alt="" loading="lazy" className={cn('rounded-md bg-surface-2 object-cover', className)} />;
}

const Field = ({ label, hint, children }) => <label className="label">{label}{children}{hint && <span className="text-[11px] font-normal text-gray-500">{hint}</span>}</label>;

// Add B-roll: upload a picture or clip, capture a web page, or edit what an asset is called and shows.
export function BrollDialog({ mode, postKey, asset, limits, prefill, onClose, onSaved }) {
  const { notify } = useStudio();
  const editing = mode === 'edit';
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [selector, setSelector] = useState('');
  const [fullPage, setFullPage] = useState(false);
  const [name, setName] = useState(asset?.name || '');
  const [nameEdited, setNameEdited] = useState(false);
  const [description, setDescription] = useState(asset?.description || prefill || '');
  const [phase, setPhase] = useState('form');
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const abort = useRef(null);
  const busy = ['uploading', 'checking', 'saving', 'capturing'].includes(phase);
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose, busy]);

  const urlProblem = mode === 'capture' && !/^https?:\/\/[^\s/]+/i.test(url.trim()) ? 'Paste the address of the page, starting with https://' : '';
  const problem = (mode === 'upload' && checkBrollFile(file, limits)) || urlProblem || (!editing && mode === 'upload' && !name.trim() ? 'Give it a short name.' : '')
    || (editing && !name.trim() ? 'Give it a short name.' : '') || (mode !== 'capture' && description.trim().length < 3 ? 'Say what it shows: the editor decides where to use it from this.' : '');
  const choose = (f) => { setFile(f); setError(''); if (!nameEdited) setName(suggestTopic(f.name)); };

  const submit = async (e) => {
    e.preventDefault(); setTouched(true);
    if (problem || busy) return;
    setError('');
    try {
      if (editing) { setPhase('saving'); await api.patch(`/api/posts/${postKey}/edit/broll/${asset.id}`, { name, description }); }
      else if (mode === 'capture') { setPhase('capturing'); await api.post(`/api/posts/${postKey}/edit/broll/screenshot`, { url: url.trim(), name: name.trim() || undefined, description: description.trim() || undefined, selector: selector.trim() || undefined, full_page: fullPage }); }
      else {
        setPhase('uploading'); setProgress({ loaded: 0, total: file.size });
        const up = uploadBroll(postKey, file, { name, description }, { onProgress: (loaded, total) => { setProgress({ loaded, total }); setPhase(loaded >= total ? 'checking' : 'uploading'); } });
        abort.current = up.abort;
        await up.promise;
      }
      notify(editing ? 'Saved' : mode === 'capture' ? 'Page captured' : 'Added to the B-roll'); onSaved();
    } catch (err) { if (err.cancelled) { setPhase('form'); return; } setError(err.message); setPhase('form'); }
  };

  const title = editing ? 'Edit B-roll' : mode === 'capture' ? 'Capture a web page' : 'Add a picture or clip';
  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center overflow-y-auto bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form role="dialog" aria-modal="true" aria-labelledby="broll-title" onSubmit={submit} className="panel my-6 w-full max-w-lg animate-dialog space-y-5 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="broll-title" className="flex items-center gap-2.5 text-2xl">{mode === 'capture' ? <Camera size={22} /> : <FilmStrip size={22} />}{title}</h2>
          {mode === 'capture' && <p className="mt-1.5 text-gray-400">Paste an address you want to show, such as an announcement, a post or your own product page. It is captured here as a picture. Check it afterwards: cookie banners and login walls end up in the shot.</p>}
          {mode === 'upload' && <p className="mt-1.5 text-gray-400">Pictures and clips shown over the speaker while they talk. Use material you are allowed to publish.</p>}
        </div>
        {mode === 'upload' && <FileZone file={file} onFile={choose} disabled={busy} accept={BROLL_ACCEPT} icon={ImageIcon} prompt="Drop a picture or clip here, or choose one" hint={`PNG, JPG, WEBP or GIF up to ${limits.image_mb} MB · MP4, MOV, M4V or WEBM up to ${limits.video_mb} MB and ${limits.video_seconds} s`} error={touched && !file ? 'x' : ''} />}
        {mode === 'capture' && (
          <>
            <Field label="Page address"><input className={cn('input', touched && urlProblem && '!border-danger')} value={url} onChange={(e) => setUrl(e.target.value)} disabled={busy} placeholder="https://example.com/announcement" inputMode="url" autoFocus /></Field>
            <Field label="Just one part of the page (optional)" hint="A CSS selector such as article or #pricing. Leave empty for the first screen.">
              <input className="input" value={selector} onChange={(e) => setSelector(e.target.value)} disabled={busy} placeholder="article" />
            </Field>
            <label className="flex cursor-pointer items-center gap-2 text-[13px]"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={fullPage} onChange={(e) => setFullPage(e.target.checked)} disabled={busy || !!selector.trim()} />Capture the whole scrolling page</label>
          </>
        )}
        <Field label={mode === 'capture' ? 'Name (optional)' : 'Name'}><input className="input" value={name} onChange={(e) => { setName(e.target.value); setNameEdited(true); }} disabled={busy} maxLength={60} placeholder={mode === 'capture' ? 'Uses the page title' : 'Launch page'} /></Field>
        <Field label={mode === 'capture' ? 'What it shows (optional)' : 'What it shows'} hint="Plain words, for example “the pricing page” or “a tweet from the CEO”. The editor decides where to use it from this.">
          <input className={cn('input', touched && mode !== 'capture' && description.trim().length < 3 && '!border-danger')} value={description} onChange={(e) => setDescription(e.target.value)} disabled={busy} maxLength={200} />
        </Field>
        {phase === 'capturing' && <p className="flex items-center gap-2 text-xs text-gray-300"><Spinner size={13} />Opening the page and taking the picture. This can take up to a minute.</p>}
        {busy && (phase === 'uploading' || phase === 'checking') && <ProgressBar loaded={progress.loaded} total={progress.total || 1} label={phase === 'checking' ? 'Checking the file…' : 'Uploading…'} />}
        {touched && problem && !busy && <p role="alert" className="text-xs text-danger">{problem}</p>}
        {error && <p role="alert" className="text-xs font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          {phase === 'uploading' ? <button type="button" className="btn" onClick={() => abort.current?.()}>Cancel upload</button> : <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>}
          <button className="btn btn-primary" disabled={busy || (touched && !!problem)}>{busy ? <Spinner /> : mode === 'capture' ? <Camera size={14} /> : editing ? null : <UploadSimple size={14} />}{busy ? 'Working…' : editing ? 'Save' : mode === 'capture' ? 'Capture' : 'Add'}</button>
        </div>
      </form>
    </div>
  );
}

const SELECT = 'h-7 rounded-sm border border-white/15 bg-transparent px-1.5 text-xs font-semibold text-contrast';

// B-roll in the Plan tab: what is in the post's library, where it is used, and what the editor would like to have.
export default function BrollSection({ postKey, plan, library, time, locked, onSeek, onPlace, onLibraryChanged }) {
  const { notify, confirm } = useStudio();
  const [dialog, setDialog] = useState(null); // { mode, asset?, prefill? }
  const [choose, setChoose] = useState('');
  const [mode, setMode] = useState('cutaway');
  const shots = plan.broll || [];
  const assets = library?.assets || [];
  const limits = library?.limits || { image_mb: 25, video_mb: 300, video_seconds: 120 };
  const wanted = plan.broll_wanted || [];
  const remove = async (a) => {
    if (!(await confirm({ title: `Delete “${a.name}”?`, body: 'The file is deleted from this post. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    try { await api.del(`/api/posts/${postKey}/edit/broll/${a.id}`); notify('Deleted'); onLibraryChanged(); } catch (e) { notify(e.message); }
  };
  const nameOf = (id) => assets.find((a) => a.id === id)?.name || id;
  const placeable = assets.filter((a) => !a.missing);

  return (
    <section className="space-y-3" aria-label="B-roll">
      <h3 className="eyebrow px-2.5">B-roll · {shots.length} in the video</h3>
      <div className="space-y-4 px-2.5">
        {shots.length > 0 && (
          <ul>
            {shots.map((b) => (
              <li key={`${b.index}-${b.out_start}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1">
                <button type="button" onClick={() => onSeek(b.out_start)} data-tip="Jump to this shot" className="chip shrink-0 font-mono transition-colors hover:bg-white/[.12]">{fmtTime(b.out_start)}</button>
                <span className="min-w-[80px] flex-1 truncate text-[13px] font-bold">{b.name}</span>
                <select className={SELECT} value={b.mode} disabled={locked} aria-label={`How ${b.name} is shown`} onChange={(e) => onPlace({ update: { index: b.index, mode: e.target.value } })}><option value="cutaway">Full frame</option><option value="card">Card</option></select>
                {b.mode === 'card' && <select className={SELECT} value={b.position} disabled={locked} aria-label="Where the card sits" onChange={(e) => onPlace({ update: { index: b.index, position: e.target.value } })}><option value="top">Top</option><option value="bottom">Bottom</option></select>}
                <select className={SELECT} value={String(Math.round((b.out_end - b.out_start) * 2) / 2)} disabled={locked} aria-label={`How long ${b.name} stays`} onChange={(e) => onPlace({ update: { index: b.index, duration: Number(e.target.value) } })}>
                  {[...new Set([1, 1.5, 2, 2.5, 3, 4, 5, 6, Math.round((b.out_end - b.out_start) * 2) / 2])].sort((x, y) => x - y).map((d) => <option key={d} value={String(d)}>{d}s</option>)}
                </select>
                <button type="button" className="btn btn-sm btn-icon !w-7" disabled={locked} onClick={() => onPlace({ remove: [b.index] })} aria-label={`Remove ${b.name} at ${fmtTime(b.out_start)}`} data-tip="Take this shot out of the video"><X size={12} /></button>
              </li>
            ))}
          </ul>
        )}
        {shots.length === 0 && <p className="text-xs leading-relaxed text-gray-500">No B-roll in this video: the speaker is on screen throughout.</p>}
        {placeable.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 p-2.5">
            <span className="text-xs font-semibold text-gray-300">Show at {fmtTime(time)}</span>
            <select className={cn(SELECT, 'min-w-[110px] flex-1')} value={choose} onChange={(e) => setChoose(e.target.value)} aria-label="Which B-roll to show" disabled={locked}><option value="">Choose…</option>{placeable.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <select className={SELECT} value={mode} onChange={(e) => setMode(e.target.value)} aria-label="How to show it" disabled={locked}><option value="cutaway">Full frame</option><option value="card">Card</option></select>
            <button type="button" className="btn btn-sm" disabled={!choose || locked} onClick={async () => { await onPlace({ add: { asset: choose, at_output: time, mode, duration: 3 } }); }} data-tip="Put it over the video from the moment the playhead is at"><Plus size={12} />Add</button>
          </div>
        )}
        {wanted.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-warn/40 bg-warn/10 p-3">
            <div className="eyebrow !text-warn-ink">The editor would like</div>
            <ul className="space-y-1.5">
              {wanted.map((w, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 text-[13px]">
                  {w.at !== null && <span className="chip font-mono">{fmtTime(w.at)}</span>}<span className="min-w-[100px] flex-1">{w.what}</span>
                  <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'upload', prefill: w.what })}><UploadSimple size={12} />Upload</button>
                  <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'capture', prefill: w.what })}><Camera size={12} />Capture</button>
                  <button type="button" className="btn btn-sm btn-icon !w-7" disabled={locked} onClick={() => onPlace({ dismiss_wanted: [i] })} aria-label="Dismiss this request" data-tip="Not needed"><X size={12} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-2">
          <div className="flex items-center gap-2"><span className="eyebrow">Library · {assets.length}</span><span className="flex-1" />
            <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'upload' })}><UploadSimple size={12} />Add file</button>
            <button type="button" className="btn btn-sm" onClick={() => setDialog({ mode: 'capture' })}><Camera size={12} />Capture page</button></div>
          {assets.length === 0 && <p className="text-xs leading-relaxed text-gray-500">Nothing here yet. Add screenshots, pictures or clips of the things the speaker talks about, then plan the edit again or ask for them in a note.</p>}
          <ul className="space-y-2">
            {assets.map((a) => (
              <li key={a.id} className={cn('flex items-center gap-3 rounded-xl border border-white/10 p-2', a.missing && 'opacity-60')}>
                <Thumb postKey={postKey} asset={a} className="h-12 w-16 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2"><span className="truncate text-[13px] font-bold">{a.name}</span>{a.used > 0 && <span className="chip !py-0 text-[10px]">used {a.used}×</span>}{a.missing && <span className="chip !bg-danger/20 !py-0 text-danger">file missing</span>}</div>
                  <p className="truncate text-[11px] text-gray-500" data-tip={a.description}>{a.description} · {a.kind === 'video' ? `clip ${a.duration}s` : a.source === 'screenshot' ? 'screenshot' : 'picture'}</p>
                </div>
                <button type="button" className="btn btn-sm btn-icon !w-7" onClick={() => setDialog({ mode: 'edit', asset: a })} aria-label={`Edit ${a.name}`} data-tip="Edit the name and description"><PencilSimple size={12} /></button>
                <button type="button" className="btn btn-sm btn-icon btn-danger !w-7" disabled={locked} onClick={() => remove(a)} aria-label={`Delete ${a.name}`} data-tip="Delete from this post"><Trash size={12} /></button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {dialog && <BrollDialog mode={dialog.mode} asset={dialog.asset} prefill={dialog.prefill} postKey={postKey} limits={limits} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); onLibraryChanged(); }} />}
    </section>
  );
}
