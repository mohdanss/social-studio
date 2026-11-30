// Start a faceless video: a topic for the writer, or your own script; a format preset, a theme and a voice.
// Creating it makes the post and starts the script, then opens the studio.
import React, { useMemo, useState } from 'react';
import { Lightning, MagicWand, Moon, Notebook, Sun } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { SIZE_LABEL, ThemeCard, VoiceCard, themesForProduct, useVoiceSample } from './shared.jsx';

const today = () => new Date().toLocaleDateString('en-CA');
const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);

// Outside the component: defined inside, every keystroke would remount the inputs and lose focus.
const Step = ({ n, title, children, aside }) => (
  <section className="panel p-5">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl"><span className="mr-2 text-gray-500">{n}</span>{title}</h2>{aside}</div>
    {children}
  </section>
);

export default function NewFaceless({ opts, onCreated, onCancel }) {
  const { meta, notify } = useStudio();
  const last = (() => { try { return JSON.parse(localStorage.getItem('ss-new-faceless') || '{}'); } catch { return {}; } })();
  const [mode, setMode] = useState('generate');
  const [topic, setTopic] = useState('');
  const [script, setScript] = useState('');
  const [split, setSplit] = useState('agent');
  const [preset, setPreset] = useState(last.preset && opts.presets.some((p) => p.slug === last.preset) ? last.preset : 'explainer');
  const presetObj = opts.presets.find((p) => p.slug === preset) || opts.presets[0];
  const [theme, setTheme] = useState('');
  const [appearance, setAppearance] = useState('theme');
  const [voice, setVoice] = useState('');
  const [size, setSize] = useState(last.size || '1080x1920');
  const [platform, setPlatform] = useState(meta.platforms.some((p) => p.slug === last.platform) ? last.platform : meta.platforms.find((p) => p.slug === 'instagram')?.slug || meta.platforms[0]?.slug);
  const [product, setProduct] = useState(meta.products.some((p) => p.slug === last.product) ? last.product : meta.products[0]?.slug);
  const [date, setDate] = useState(today());
  const [watermark, setWatermark] = useState(last.watermark || '');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sample = useVoiceSample();
  const availableThemes = themesForProduct(opts.themes, product);
  const brandTheme = availableThemes.find((t) => t.product && !t.custom);
  const themeSlug = theme || brandTheme?.slug || presetObj.theme;
  const voiceId = voice || presetObj.voice;
  const themeObj = opts.themes.find((t) => t.slug === themeSlug);
  const estimate = useMemo(() => Math.round(words(script) / 2.6), [script]);

  const problem = mode === 'generate' ? (topic.trim().length < 4 ? 'Give the writer a topic.' : '') : (words(script) < 6 ? 'Paste your script first.' : '');
  const submit = async (e) => {
    e.preventDefault();
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try {
      const r = await api.post('/api/faceless', { mode, topic: topic.trim(), script, start: mode === 'script' && split === 'split' ? 'split' : 'agent',
        preset, theme: themeSlug, voice: voiceId, appearance, size, platform, product, date, watermark, notes });
      try { localStorage.setItem('ss-new-faceless', JSON.stringify({ preset, size, platform, product, watermark })); } catch { /* private mode */ }
      notify(r.job ? `${r.job.label}…` : r.split?.message || 'Created.');
      onCreated(r.post.uuid);
    } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <Step n="1" title="What is it about?">
        <div className="mb-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Where the script comes from">
          {[['generate', MagicWand, 'Write it for me', 'Give a topic. The writer drafts the script and picks what goes on screen.'],
            ['script', Notebook, 'I have a script', 'Paste your words. They are kept exactly; only split into scenes.']].map(([k, Icon, l, d]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={cn('pick flex gap-3 p-4 text-left', mode === k && 'pick-on')}>
              <Icon size={22} className="mt-0.5 shrink-0 text-primary" /><span><span className="block text-sm font-bold">{l}</span><span className="text-xs text-gray-400">{d}</span></span>
            </button>
          ))}
        </div>
        {mode === 'generate' ? (
          <label className="label">Topic<input className="input !text-base" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={presetObj.example_topic} maxLength={300} autoFocus /></label>
        ) : (
          <div className="space-y-3">
            <label className="label">Your script
              <textarea className="input min-h-[180px] font-[inherit] !text-sm leading-relaxed" value={script} onChange={(e) => setScript(e.target.value)} maxLength={12000}
                placeholder={'Paste the narration. Blank lines separate paragraphs; lines starting with "-" or "1." become a list on screen.'} />
            </label>
            <p className="text-[11px] text-gray-500">{words(script)} words · about {estimate}s spoken · the {presetObj.label} format aims for {presetObj.seconds?.join('–')}s</p>
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2"><input type="radio" checked={split === 'agent'} onChange={() => setSplit('agent')} className="accent-[rgb(var(--c-accent))]" />The writer picks visuals (titles, lists, numbers) for each scene</label>
              <label className="flex items-center gap-2"><input type="radio" checked={split === 'split'} onChange={() => setSplit('split')} className="accent-[rgb(var(--c-accent))]" /><Lightning size={12} />Instant split, no AI (mostly big moving words)</label>
            </div>
          </div>
        )}
        <label className="label mt-4">Notes for the writer (optional)<input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Audience, tone, a fact to include, what to avoid" maxLength={2000} /></label>
      </Step>

      <Step n="2" title="Format">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {opts.presets.map((p) => (
            <button key={p.slug} type="button" onClick={() => { setPreset(p.slug); setTheme(''); setVoice(''); }} aria-pressed={preset === p.slug} className={cn('pick p-3.5 text-left', preset === p.slug && 'pick-on')}>
              <span className="flex items-baseline justify-between gap-2"><span className="text-sm font-bold">{p.label}</span><span className="text-[10px] text-gray-500">{p.seconds?.join('–')}s</span></span>
              <span className="mt-1 block text-[11px] leading-snug text-gray-400">{p.description}</span>
            </button>
          ))}
        </div>
      </Step>

      <Step n="3" title="Look" aside={
        <div className="flex flex-wrap items-center gap-2">
          <select className="input !w-auto !py-1 !text-xs" value={product} aria-label="Product" onChange={(e) => { setProduct(e.target.value); setTheme(''); setAppearance('theme'); }}>
            {meta.products.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
          </select>
          <div className="flex rounded-lg border border-white/15 p-0.5" role="radiogroup" aria-label="Light or dark">
            {[['theme', 'Theme default'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={appearance === k} onClick={() => setAppearance(k)} disabled={k !== 'theme' && !themeObj?.palettes?.[k]}
                className={cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-gray-400 disabled:opacity-30', appearance === k && 'bg-white/10 text-white')}>
                {k === 'light' && <Sun size={12} />}{k === 'dark' && <Moon size={12} />}{l}</button>
            ))}
          </div>
          <select className="input !w-40 !py-1 !text-xs" value={size} onChange={(e) => setSize(e.target.value)} aria-label="Video size">{Object.entries(SIZE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {availableThemes.map((t) => <ThemeCard key={t.slug} theme={t} fonts={opts.fonts} logos={opts.product_logos} appearance={appearance} selected={themeSlug === t.slug} onSelect={() => setTheme(t.slug)} compact />)}
        </div>
      </Step>

      <Step n="4" title="Voice">
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {opts.voices.map((v) => <VoiceCard key={v.id} voice={v} engines={opts.engines} selected={voiceId === v.id} onSelect={() => setVoice(v.id)} sample={sample} />)}
        </div>
        {sample.error && <p className="mt-2 text-xs text-danger">{sample.error}</p>}
      </Step>

      <Step n="5" title="Where it goes">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="label">Platform<select className="input" value={platform} onChange={(e) => setPlatform(e.target.value)}>{meta.platforms.map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}</select></label>
          <label className="label">Date<input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="label">Handle on screen (optional)<input className="input" value={watermark} onChange={(e) => setWatermark(e.target.value)} placeholder="@yourbrand" maxLength={40} /></label>
        </div>
      </Step>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-white/10 bg-surface-1/95 p-3 shadow-pop backdrop-blur">
        {error && <p role="alert" className="mr-auto text-sm text-danger">{error}</p>}
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <MagicWand size={14} />}{mode === 'generate' ? 'Create and write the script' : split === 'split' ? 'Create and split my script' : 'Create and lay out my script'}</button>
      </div>
    </form>
  );
}
