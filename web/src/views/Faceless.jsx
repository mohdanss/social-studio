// Faceless videos: narrated, animated shorts with no one on camera. The hub lists them and holds the library
// (themes with an editor, voices, formats); #/faceless?post=<id> opens one video's studio.
import React, { useCallback, useEffect, useState } from 'react';
import { FilmReel, PaintBrush, Plus, Warning } from '@phosphor-icons/react';
import { api, STATUS_LABEL } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { LoadError } from '../loading.jsx';
import { Empty, PageHeader, PlatformBadge, Skeleton, Spinner, StatusDot } from '../ui.jsx';
import NewFaceless from './faceless/NewFaceless.jsx';
import Studio from './faceless/Studio.jsx';
import ThemeEditor from './faceless/ThemeEditor.jsx';
import { SIZE_LABEL, ThemeCard, ThemeSwatch, VoiceCard, useFacelessOptions, useLibraryFonts, useVoiceSample } from './faceless/shared.jsx';

const TABS = [['videos', 'Videos'], ['new', 'New video'], ['themes', 'Themes'], ['voices', 'Voices'], ['formats', 'Formats']];

function Videos({ opts }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/api/faceless/videos').then((l) => { setList(l); setError(''); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 6000); return () => clearInterval(t); }, [load]);
  if (error) return <LoadError message={error} onRetry={load} />;
  if (!list) return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>;
  if (!list.length) return <Empty>No faceless videos yet. Start one in the New video tab.</Empty>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {list.map((p) => {
        const theme = opts.themes.find((t) => t.slug === p.theme) || opts.retired_themes?.find((t) => t.slug === p.theme);
        const busy = p.job && ['running', 'queued'].includes(p.job.status);
        return (
          <a key={p.uuid} href={`#/faceless?post=${p.uuid}`} className="pick block overflow-hidden">
            <div className="relative aspect-[4/5] bg-black">
              {p.has_poster ? <img alt="" src={`/api/posts/${p.uuid}/faceless/poster?v=${p.video_ver}`} className="h-full w-full object-cover" />
                : theme ? <ThemeSwatch theme={theme} fonts={opts.fonts} logos={opts.product_logos} className="h-full" /> : null}
              {busy && <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-black/70 px-2 py-1 text-[11px] text-white"><Spinner size={11} />{p.job.label}</span>}
              {p.video_ver > 0 && <span className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">post.mp4</span>}
            </div>
            <div className="space-y-1.5 p-3">
              <p className="line-clamp-2 text-[13px] font-bold leading-snug">{p.topic || 'Untitled'}</p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400">
                <PlatformBadge slug={p.platform} showLabel={false} /><span>{p.product}</span><span>·</span><span>{p.folder}</span>
                <span className="ml-auto flex items-center gap-1"><StatusDot status={p.status} />{STATUS_LABEL[p.status]}</span>
              </div>
              <p className="truncate text-[10px] text-gray-500">{opts.presets.find((x) => x.slug === p.preset)?.label} · {theme?.label} · {SIZE_LABEL[p.size] || ''}</p>
            </div>
          </a>
        );
      })}
    </div>
  );
}

function Themes({ opts, onOptions, editSlug }) {
  const [editing, setEditing] = useState(editSlug || null);
  useEffect(() => { if (editSlug) setEditing(editSlug); }, [editSlug]);
  if (editing) {
    return <ThemeEditor key={editing} opts={opts} startFrom={editing === '_new' ? opts.presets.find((p) => p.slug === 'explainer')?.theme : editing}
      onSaved={(o, slug) => { onOptions(o); if (slug) setEditing(slug); }} onClose={() => { setEditing(null); if (location.hash.includes('edit=')) location.hash = '/faceless?tab=themes'; }} />;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-gray-400">Choose a colour theme or start with your product’s palette and logo. Open any theme to preview and customise it.</p>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('_new')}><Plus size={14} />New theme</button>
      </div>
      {[['Product themes', opts.themes.filter((t) => t.product)], ['Colour themes', opts.themes.filter((t) => !t.product)]].map(([label, themes]) => (
        <section key={label} className="space-y-2">
          <h2 className="text-sm font-semibold">{label}</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
            {themes.map((t) => <ThemeCard key={t.slug} theme={t} fonts={opts.fonts} logos={opts.product_logos} onSelect={() => setEditing(t.slug)} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

function Voices({ opts }) {
  const sample = useVoiceSample();
  const e = opts.engines;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-xs">
        {[['kokoro', 'Neural voices (Kokoro)'], ['say', 'Mac system voices'], ['align', 'Word timing (Whisper)']].map(([k, l]) => (
          <span key={k} className={cn('chip', e[k]?.ok ? '' : '!bg-danger/15 !text-danger')} data-tip={e[k]?.why || 'Ready'}>{e[k]?.ok ? '●' : <Warning size={11} />}{l}{e[k]?.ok ? ': ready' : ': not available'}</span>
        ))}
      </div>
      {!e.kokoro?.ok && <p className="text-xs text-gray-400">{e.kokoro?.why}. Each voice falls back to a Mac system voice until it is set up; the one-time setup is at the top of tools/faceless_voice.py.</p>}
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {opts.voices.map((v) => <VoiceCard key={v.id} voice={v} engines={e} selected={false} onSelect={() => sample.toggle(v.id)} sample={sample} />)}
      </div>
      {sample.error && <p className="text-xs text-danger">{sample.error}</p>}
      <p className="text-[11px] text-gray-500">Voice presets live in faceless/voices.json: engine, voice, speed and a fallback. Kokoro has 54 voices (American, British and other languages); add a preset there to use another.</p>
    </div>
  );
}

function Formats({ opts }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {opts.presets.map((p) => (
        <article key={p.slug} className="panel space-y-2 p-4">
          <div className="flex items-baseline justify-between gap-2"><h3 className="text-lg">{p.label}</h3><span className="text-[11px] text-gray-500">{p.seconds?.join('–')}s</span></div>
          <p className="text-xs text-gray-400">{p.description}</p>
          <ol className="list-decimal space-y-0.5 pl-4 text-[11px] text-gray-400">{p.structure.map((x) => <li key={x}>{x}</li>)}</ol>
          <p className="text-[11px] text-gray-500">Default look: {opts.themes.find((t) => t.slug === p.theme)?.label} · voice: {opts.voices.find((v) => v.id === p.voice)?.label}</p>
          <p className="text-[11px] italic text-gray-500">e.g. {p.example_topic}</p>
        </article>
      ))}
      <p className="text-[11px] text-gray-500 md:col-span-2 xl:col-span-3">Formats are files in faceless/presets/. The writer follows their structure and context/faceless-style.md.</p>
    </div>
  );
}

export default function Faceless() {
  const { params, go } = useStudio();
  const { opts, error, reload } = useFacelessOptions();
  const [local, setLocal] = useState(null);
  const lib = local || opts;
  useLibraryFonts(lib?.fonts);
  if (params.post) return <Studio key={params.post} postKey={params.post} />;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab : 'videos';
  return (
    <div>
      <PageHeader title="Faceless videos" sub="Narrated, animated shorts with no one on camera. Choose a format, a theme and a voice; write from a topic or bring your own script; preview live and render.">
        <button type="button" className="btn btn-primary" onClick={() => go('faceless', { tab: 'new' })}><Plus size={14} />New video</button>
      </PageHeader>
      <div className="mb-5 flex flex-wrap gap-1 border-b border-white/10" role="tablist">
        {TABS.map(([k, l]) => <a key={k} href={`#/faceless?tab=${k}`} role="tab" aria-selected={tab === k} className={cn('tab', tab === k && 'tab-on')}>{k === 'themes' && <PaintBrush size={13} className="mr-1 inline" />}{k === 'videos' && <FilmReel size={13} className="mr-1 inline" />}{l}</a>)}
      </div>
      {error ? <LoadError message={error} onRetry={() => reload(true)} /> : !lib ? <Skeleton className="h-96" /> : (
        <>
          {tab === 'videos' && <Videos opts={lib} />}
          {tab === 'new' && <NewFaceless opts={lib} onCreated={(uuid) => go('faceless', { post: uuid })} onCancel={() => go('faceless')} />}
          {tab === 'themes' && <Themes opts={lib} editSlug={params.edit} onOptions={(o) => { if (o) setLocal(o); else reload(true).then(setLocal); }} />}
          {tab === 'voices' && <Voices opts={lib} />}
          {tab === 'formats' && <Formats opts={lib} />}
        </>
      )}
    </div>
  );
}
