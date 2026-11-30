import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MusicNotes, MusicNote, Pause, PencilSimple, Play, Sparkle, Trash, UploadSimple, Waveform } from '@phosphor-icons/react';
import { LoadError } from '../loading.jsx';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { Empty, PageHeader, Skeleton, Spinner } from '../ui.jsx';
import { FileZone, ProgressBar } from './review/Uploader.jsx';
import { AUDIO_ACCEPT, checkAudioFile, fmtSize, parseTags, suggestTopic, uploadSound } from './review/upload.js';

const secs = (d) => (d >= 60 ? `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}` : `${d.toFixed(d < 10 ? 1 : 0)}s`);

// One preview at a time: starting another stops the first.
function usePreview() {
  const audio = useRef(null);
  const [playing, setPlaying] = useState('');
  useEffect(() => { const a = new Audio(); a.onended = () => setPlaying(''); a.onerror = () => setPlaying(''); audio.current = a; return () => { a.pause(); a.src = ''; }; }, []);
  const toggle = (item) => {
    const a = audio.current;
    if (playing === item.id) { a.pause(); setPlaying(''); return; }
    a.src = `/api/audio/${item.id}/file?v=${encodeURIComponent(item.added || '')}`; a.currentTime = 0;
    a.play().then(() => setPlaying(item.id)).catch(() => setPlaying(''));
  };
  return { playing, toggle, stop: () => { audio.current?.pause(); setPlaying(''); } };
}

function Row({ item, playing, onPlay, onEdit, onDelete }) {
  return (
    <li className={cn('flex items-center gap-4 rounded-xl border p-3.5 transition-colors', playing ? 'border-primary bg-primary/10' : 'border-white/10', item.missing && 'opacity-60')}>
      <button type="button" onClick={onPlay} disabled={item.missing} aria-label={`${playing ? 'Stop' : 'Play'} ${item.name}`} aria-pressed={playing} data-tip={item.missing ? 'The file is missing from the audio folder' : playing ? 'Stop' : 'Preview'}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-on-accent transition-transform hover:scale-105 disabled:bg-white/10 disabled:text-gray-500">
        {playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
      </button>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-[14px] font-bold">{item.name}</span>
          <span className="text-xs text-gray-500">{secs(item.duration)}{item.bpm ? ` · ${item.bpm} bpm` : ''}{item.mood ? ` · ${item.mood}` : ''}</span>
          <span className={cn('chip !py-0 text-[10px] uppercase tracking-wide', item.source === 'uploaded' ? '!bg-primary/20' : '')}>{item.source === 'uploaded' ? 'Yours' : 'Starter'}</span>
          {item.missing && <span className="chip !bg-danger/20 !py-0 text-danger">file missing</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">{item.tags.map((t) => <span key={t} className="chip !py-0">{t}</span>)}</div>
        <p className="truncate text-[11px] text-gray-500" data-tip={item.license}>Licence: {item.license}</p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <button type="button" className="btn btn-sm btn-icon !w-8" onClick={onEdit} aria-label={`Edit ${item.name}`} data-tip="Edit name, tags, mood and licence"><PencilSimple size={13} /></button>
        <button type="button" className="btn btn-sm btn-icon btn-danger !w-8" onClick={onDelete} aria-label={`Delete ${item.name}`} data-tip="Delete this sound"><Trash size={13} /></button>
      </div>
    </li>
  );
}

const Field = ({ label, hint, children }) => <label className="label">{label}{children}{hint && <span className="text-[11px] font-normal text-gray-500">{hint}</span>}</label>;

// Add a sound (with a file) or edit one (without).
function SoundDialog({ item, limits, onClose, onSaved }) {
  const { notify } = useStudio();
  const editing = !!item;
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState(item?.kind || 'music');
  const [name, setName] = useState(item?.name || '');
  const [nameEdited, setNameEdited] = useState(false);
  const [tags, setTags] = useState(item?.tags.join(', ') || '');
  const [mood, setMood] = useState(item?.mood || '');
  const [license, setLicense] = useState(item?.license || '');
  const [phase, setPhase] = useState('form');
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const abort = useRef(null);
  const busy = phase === 'uploading' || phase === 'checking' || phase === 'saving';
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', k, true);
    return () => document.removeEventListener('keydown', k, true);
  }, [onClose, busy]);

  const shown = parseTags(tags);
  const problem = (!editing && checkAudioFile(file, kind, limits)) || (name.trim().length < 1 ? 'Give the sound a name.' : !shown.length ? 'Add at least one tag: the editor chooses sounds by their tags.' : license.trim().length < 3 ? 'Say where this sound is from and what its licence allows.' : '');
  const choose = (f) => { setFile(f); setError(''); if (!nameEdited) setName(suggestTopic(f.name)); }; // the name follows the file until the person types their own

  const submit = async (e) => {
    e.preventDefault(); setTouched(true);
    if (problem || busy) return;
    setError('');
    try {
      if (editing) {
        setPhase('saving');
        await api.patch(`/api/audio/${item.id}`, { name, tags, mood, license });
      } else {
        setPhase('uploading'); setProgress({ loaded: 0, total: file.size });
        const up = uploadSound(file, { kind, name, tags, mood, license }, { onProgress: (loaded, total) => { setProgress({ loaded, total }); setPhase(loaded >= total ? 'checking' : 'uploading'); } });
        abort.current = up.abort;
        await up.promise;
      }
      notify(editing ? 'Saved' : 'Sound added'); onSaved();
    } catch (err) { if (err.cancelled) { setPhase('form'); return; } setError(err.message); setPhase('form'); }
  };

  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center overflow-y-auto bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form role="dialog" aria-modal="true" aria-labelledby="sound-title" onSubmit={submit} className="panel my-6 w-full max-w-lg animate-dialog space-y-5 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="sound-title" className="flex items-center gap-2.5 text-2xl"><MusicNotes size={22} />{editing ? 'Edit sound' : 'Add a sound'}</h2>
          {!editing && <p className="mt-1.5 text-gray-400">Use music and effects you are allowed to publish. The licence note travels with the sound, so you can check it later.</p>}
        </div>
        {!editing && (
          <>
            <div className="flex rounded-lg border border-white/15 p-0.5" role="group" aria-label="What kind of sound">
              {[['music', 'Music'], ['sfx', 'Sound effect']].map(([k, label]) => (
                <button key={k} type="button" aria-pressed={kind === k} disabled={busy} onClick={() => setKind(k)} className={cn('h-8 flex-1 rounded-md text-[13px] font-semibold transition-colors', kind === k ? 'bg-primary text-on-accent' : 'text-gray-300 hover:text-contrast')}>{label}</button>
              ))}
            </div>
            <FileZone file={file} onFile={choose} disabled={busy} accept={AUDIO_ACCEPT} icon={Waveform} prompt="Drop an audio file here, or choose one"
              hint={`WAV, MP3, M4A, AAC, OGG, OPUS or FLAC · ${kind === 'sfx' ? `up to ${limits.sfx_max_seconds} seconds and ${limits.sfx_mb} MB` : `3 seconds to 20 minutes, up to ${limits.music_mb} MB`}`} error={touched && !file ? 'x' : ''} />
          </>
        )}
        <Field label="Name"><input className="input" value={name} onChange={(e) => { setName(e.target.value); setNameEdited(true); }} disabled={busy} maxLength={60} placeholder="Soft rain bed" /></Field>
        <Field label="Tags" hint={shown.length ? `Saved as: ${shown.join(', ')}` : 'Comma separated, for example: calm, rain, background. The editor chooses by these.'}>
          <input className={cn('input', touched && !shown.length && '!border-danger')} value={tags} onChange={(e) => setTags(e.target.value)} disabled={busy} placeholder="calm, ambient, background" />
        </Field>
        <Field label="Mood (optional)"><input className="input" value={mood} onChange={(e) => setMood(e.target.value)} disabled={busy} maxLength={24} placeholder="relaxed" /></Field>
        <Field label="Licence and source" hint="Required. Where it came from and what it allows, for example “Pixabay, free for commercial use”.">
          <input className={cn('input', touched && license.trim().length < 3 && '!border-danger')} value={license} onChange={(e) => setLicense(e.target.value)} disabled={busy} maxLength={300} />
        </Field>
        {busy && phase !== 'saving' && <ProgressBar loaded={progress.loaded} total={progress.total || 1} label={phase === 'checking' ? 'Checking the audio…' : 'Uploading…'} />}
        {touched && problem && !busy && <p role="alert" className="text-xs text-danger">{problem}</p>}
        {error && <p role="alert" className="text-xs font-semibold text-danger">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          {phase === 'uploading' ? <button type="button" className="btn" onClick={() => abort.current?.()}>Cancel upload</button> : <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>}
          <button className="btn btn-primary" disabled={busy || (touched && !!problem)}>{busy ? <Spinner /> : editing ? null : <UploadSimple size={14} />}{busy ? (phase === 'saving' ? 'Saving…' : 'Uploading…') : editing ? 'Save' : 'Add sound'}</button>
        </div>
      </form>
    </div>
  );
}

export default function Sounds() {
  const { notify, confirm } = useStudio();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // 'add' | an item being edited
  const [making, setMaking] = useState(false);
  const preview = usePreview();
  const load = useCallback(() => api.get('/api/audio').then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => preview.stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const starters = async () => { setMaking(true); try { const r = await api.post('/api/audio/starters'); notify(`Added ${r.made.length} starter sound${r.made.length === 1 ? '' : 's'}`); await load(); } catch (e) { notify(e.message); } finally { setMaking(false); } };
  const remove = async (item) => {
    if (!(await confirm({ title: `Delete “${item.name}”?`, body: item.source === 'generated' ? 'It is a starter sound: you can make it again with “Add starter sounds”.' : 'The file is deleted from the audio folder. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    try { if (preview.playing === item.id) preview.stop(); await api.del(`/api/audio/${item.id}`); notify('Deleted'); await load(); } catch (e) { notify(e.message); }
  };

  if (!data && error) return <><PageHeader title="Sounds" /><LoadError message={error} onRetry={() => { setError(''); load(); }} /></>;
  if (!data) return <><PageHeader title="Sounds" sub="Loading the sound library…" /><div className="space-y-3" aria-busy="true"><Skeleton className="h-24" /><Skeleton className="h-24" /></div></>;

  const music = data.items.filter((i) => i.kind === 'music');
  const sfx = data.items.filter((i) => i.kind === 'sfx');
  const missing = data.starters_missing.length;
  const list = (items) => <ul className="space-y-2.5">{items.map((i) => <Row key={i.id} item={i} playing={preview.playing === i.id} onPlay={() => preview.toggle(i)} onEdit={() => setDialog(i)} onDelete={() => remove(i)} />)}</ul>;

  return (
    <>
      <PageHeader title="Sounds" sub="Music beds and sound effects the editor can add to edited videos. It chooses by tag and mood, so tag things well. You are responsible for the licence of anything you add.">
        {missing > 0 && <button type="button" className="btn" disabled={making} onClick={starters} data-tip="Synthesised here, royalty-free: 4 music beds and 9 effects. Simple and clean, not studio recordings.">{making ? <Spinner /> : <Sparkle size={14} />}{making ? 'Making them…' : data.items.length ? `Add ${missing} missing starter sound${missing === 1 ? '' : 's'}` : 'Add starter sounds'}</button>}
        <button type="button" className="btn btn-primary" onClick={() => setDialog('add')}><UploadSimple size={14} />Add a sound</button>
      </PageHeader>

      {!data.items.length && (
        <div className="panel mx-auto max-w-2xl space-y-3 p-8 text-center">
          <MusicNotes size={30} className="mx-auto text-gray-400" />
          <h2 className="text-2xl">The library is empty</h2>
          <p className="text-gray-400">Until there are sounds here, edited videos have no music or effects. The quickest start is the built-in set: four music beds and nine effects, made on this machine, free to use. Or add your own tracks.</p>
          <div className="flex justify-center gap-2 pt-2"><button type="button" className="btn btn-primary" disabled={making} onClick={starters}>{making ? <Spinner /> : <Sparkle size={14} />}Add starter sounds</button><button type="button" className="btn" onClick={() => setDialog('add')}>Add my own</button></div>
        </div>
      )}
      {music.length > 0 && <section className="mb-8 space-y-3" aria-label="Music"><h2 className="eyebrow flex items-center gap-2"><MusicNote size={13} />Music · {music.length}</h2>{list(music)}</section>}
      {sfx.length > 0 && <section className="mb-8 space-y-3" aria-label="Sound effects"><h2 className="eyebrow flex items-center gap-2"><Waveform size={13} />Effects · {sfx.length}</h2>{list(sfx)}</section>}
      {data.items.length > 0 && !music.length && <Empty>No music yet. Add a track, or the starter beds.</Empty>}
      {dialog && <SoundDialog item={dialog === 'add' ? null : dialog} limits={data.limits} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); load(); }} />}
    </>
  );
}
