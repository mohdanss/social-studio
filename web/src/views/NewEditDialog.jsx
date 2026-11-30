import React, { useEffect, useRef, useState } from 'react';
import { FilmStrip } from '@phosphor-icons/react';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { Spinner } from '../ui.jsx';
import { FileZone, ProgressBar } from './review/Uploader.jsx';
import { checkFile, suggestTopic, today, uploadFootage } from './review/upload.js';

const PHASE_LABEL = { creating: 'Creating the post…', uploading: 'Uploading…', checking: 'Checking the video…', starting: 'Starting the transcript…' };

const Field = ({ label, children }) => <label className="label">{label}{children}</label>; // outside the component, or every keystroke would remount the inputs

// Make a new edited-video post and upload its footage in one go, then open the review screen, which carries on from there.
export default function NewEditDialog({ onClose }) {
  const { meta, notify, go } = useStudio();
  const limitMb = meta.edit_upload_limit_mb;
  const [file, setFile] = useState(null);
  const last = (() => { try { return JSON.parse(localStorage.getItem('ss-new-edit') || '{}'); } catch { return {}; } })(); // the last platform and product used
  const [platform, setPlatform] = useState(meta.platforms.some((p) => p.slug === last.platform) ? last.platform : meta.platforms[0]?.slug || '');
  const [product, setProduct] = useState(meta.products.some((p) => p.slug === last.product) ? last.product : meta.products[0]?.slug || '');
  const [topic, setTopic] = useState('');
  const [topicEdited, setTopicEdited] = useState(false);
  const [date, setDate] = useState(today());
  const [phase, setPhase] = useState('form'); // form | creating | uploading | checking | starting | failed
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState('');
  const [created, setCreated] = useState(''); // the post's id once it exists, so a retry does not make a second one
  const [touched, setTouched] = useState(false);
  const abort = useRef(null);
  const busy = ['creating', 'uploading', 'checking', 'starting'].includes(phase);

  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose, busy]);

  const choose = (f) => { setFile(f); setError(''); if (!topicEdited) setTopic(suggestTopic(f.name)); };
  const problem = checkFile(file, limitMb) || (topic.trim().length < 3 ? 'Give the post a short topic, at least 3 characters.' : !platform || !product ? 'Choose a platform and a product.' : '');

  const submit = async (e) => {
    e.preventDefault(); setTouched(true);
    if (problem || busy) return;
    setError('');
    let key = created;
    try {
      if (!key) {
        setPhase('creating');
        const post = await api.post('/api/posts', { platform, product, type: 'edited-video', topic: topic.trim(), date, status: 'draft' });
        key = post.uuid; setCreated(key);
        try { localStorage.setItem('ss-new-edit', JSON.stringify({ platform, product })); } catch { /* private mode */ }
      }
      setPhase('uploading'); setProgress({ loaded: 0, total: file.size });
      const up = uploadFootage(key, file, { onProgress: (loaded, total) => { setProgress({ loaded, total }); setPhase(loaded >= total ? 'checking' : 'uploading'); } });
      abort.current = up.abort;
      await up.promise;
      setPhase('starting');
      try { await api.post(`/api/posts/${key}/edit/transcribe`); notify('Footage uploaded. Transcribing…'); }
      catch (err) { notify(`Uploaded, but the transcript did not start: ${err.message}`); }
      onClose(); go('review', { post: key });
    } catch (err) {
      if (err.cancelled) { setPhase('form'); notify('Upload cancelled. The post was created without footage.'); return; }
      setError(err.message); setPhase('failed');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center overflow-y-auto bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form role="dialog" aria-modal="true" aria-labelledby="newedit-title" onSubmit={submit} className="panel w-full max-w-lg animate-dialog space-y-5 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="newedit-title" className="flex items-center gap-2.5 text-2xl"><FilmStrip size={22} />New edited video</h2>
          <p className="mt-1.5 text-gray-400">Upload raw footage of someone talking. Social Studio transcribes it, plans the cuts, and renders a short vertical video you can review and send notes on.</p>
        </div>

        <FileZone file={file} onFile={choose} disabled={busy} limitMb={limitMb} error={touched && !file ? 'x' : ''} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform"><select className="input" value={platform} onChange={(e) => setPlatform(e.target.value)} disabled={!!created || busy}>{meta.platforms.map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}</select></Field>
          <Field label="Product"><select className="input" value={product} onChange={(e) => setProduct(e.target.value)} disabled={!!created || busy}>{meta.products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select></Field>
        </div>
        <Field label="Topic">
          <input className={cn('input', touched && topic.trim().length < 3 && '!border-danger')} value={topic} onChange={(e) => { setTopic(e.target.value); setTopicEdited(true); }} disabled={!!created || busy} placeholder="What the video is about" maxLength={90} />
        </Field>
        <Field label="Date"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} disabled={!!created || busy} /></Field>

        {busy && <ProgressBar loaded={phase === 'creating' ? 0 : progress.loaded} total={progress.total || 1} label={PHASE_LABEL[phase]} />}
        {touched && problem && !busy && phase !== 'failed' && <p role="alert" className="text-xs text-danger">{problem}</p>}
        {phase === 'failed' && (
          <div role="alert" className="space-y-1.5 rounded-xl border border-danger/40 bg-danger/10 p-3.5 text-xs leading-relaxed">
            <p className="font-semibold text-danger">{error}</p>
            {created && <p className="text-gray-300">The post was created. You can try the upload again here, or add the footage later from its review screen.</p>}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          {busy && phase === 'uploading' ? <button type="button" className="btn" onClick={() => abort.current?.()}>Cancel upload</button>
            : <button type="button" className="btn" onClick={onClose} disabled={busy}>{created ? 'Close' : 'Cancel'}</button>}
          {phase === 'failed' && created && <button type="button" className="btn" onClick={() => { onClose(); go('review', { post: created }); }}>Open the post</button>}
          <button className="btn btn-primary" disabled={busy || (touched && !!problem)}>{busy ? <Spinner /> : null}{busy ? PHASE_LABEL[phase] : phase === 'failed' ? 'Try the upload again' : 'Create and upload'}</button>
        </div>
      </form>
    </div>
  );
}
