// One faceless video: live preview and renders on the left; script, look, voice/sound and caption on the right.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, FilmStrip, FloppyDisk, MagicWand, Microphone, Moon, PaintBrush, Sun, Warning } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { LoadError } from '../../loading.jsx';
import { PlatformBadge, Skeleton, Spinner } from '../../ui.jsx';
import JobBanner from '../review/JobBanner.jsx';
import SceneEditor from './SceneEditor.jsx';
import Typography from './Typography.jsx';
import { CaptionPositionSlider, LivePlayer, LOOK_OPTIONS, SIZE_LABEL, ThemeCard, VoiceCard, paletteOf, themesForProduct, useFacelessOptions, useLibraryFonts, useVoiceSample } from './shared.jsx';

const ACTIVE = ['running', 'queued'];
const TABS = [['script', 'Script'], ['look', 'Look'], ['voice', 'Voice & sound'], ['caption', 'Caption']];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const LOOK_SECTIONS = [['theme', 'Theme'], ['type', 'Typography'], ['colours', 'Colours'], ['motion', 'Background & motion'], ['captions', 'Captions'], ['branding', 'Branding']];

export default function Studio({ postKey }) {
  const { notify, confirm, prompt } = useStudio();
  const { opts, reload: reloadOpts } = useFacelessOptions();
  useLibraryFonts(opts?.fonts);
  const [st, setSt] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('script');
  const [lookSection, setLookSection] = useState('theme');
  const [view, setView] = useState('live');
  const [draftScript, setDraftScript] = useState(null);
  const [saving, setSaving] = useState(false);
  const [selectedTheme, setSelectedTheme] = useState(null);
  const [savingTheme, setSavingTheme] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [caption, setCaption] = useState(null);
  const [version, setVersion] = useState(0);
  const [sounds, setSounds] = useState([]);
  const [dismissed, setDismissed] = useState(null);
  const [sceneAt, setSceneAt] = useState('');
  const spec = useRef(null);
  const player = useRef(null);
  const lastJob = useRef(null);
  const sample = useVoiceSample();

  const load = useCallback(async () => {
    try { const s = await api.get(`/api/posts/${postKey}/faceless`); setSt(s); setError(''); return s; } catch (e) { setError(e.message); return null; }
  }, [postKey]);
  useEffect(() => { load(); api.get('/api/audio').then((r) => setSounds((r.items || []).filter((i) => i.kind === 'music'))).catch(() => {}); }, [load]);
  const job = st?.job;
  const running = !!job && ACTIVE.includes(job.status);
  useEffect(() => { const t = setInterval(() => { if (running || document.visibilityState === 'visible') load(); }, running ? 2000 : 8000); return () => clearInterval(t); }, [running, load]);

  // Keep the editor's copy of the script until the person edits it; refresh it when the file changes and nothing is unsaved.
  const dirty = draftScript && st?.script && !same(draftScript, st.script);
  useEffect(() => { if (st?.script && (!draftScript || (!dirty && !same(draftScript, st.script)))) setDraftScript(st.script); }, [st?.script]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st && caption === null) setCaption(st.caption); }, [st, caption]);

  const refreshPreview = () => { setVersion((v) => v + 1); api.get(`/api/posts/${postKey}/faceless/spec`).then((s) => { spec.current = s; }).catch(() => { spec.current = null; }); };
  useEffect(() => { if (st?.script) refreshPreview(); }, [st?.script && JSON.stringify(st.script), st && JSON.stringify(st.settings)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { // a job just finished: say so, refresh, and show what it made
    if (!job) return;
    const prev = lastJob.current;
    lastJob.current = { id: job.id, status: job.status };
    if (prev && prev.id === job.id && ACTIVE.includes(prev.status) && !ACTIVE.includes(job.status)) {
      notify(job.status === 'done' ? `${job.label}: done` : `${job.label} ${job.status}. Open the log to see why.`);
      if (job.status === 'done') {
        if (job.kind === 'faceless-script') { setDraftScript(null); setCaption(null); }
        if (job.kind === 'faceless-render') setView(job.mode === 'final' ? 'final' : 'draft');
        refreshPreview();
      }
    }
  }, [job?.id, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!st || !opts) return <div className="grid gap-6 lg:grid-cols-[420px_1fr]"><Skeleton className="aspect-[9/16]" /><Skeleton className="h-96" /></div>;

  const s = st.settings;
  const theme = opts.themes.find((t) => t.slug === s.theme) || opts.retired_themes?.find((t) => t.slug === s.theme) || opts.themes[0];
  const availableThemes = themesForProduct(opts.themes, st.post.product);
  if (!availableThemes.some((t) => t.slug === theme.slug)) availableThemes.unshift(theme);
  const preset = opts.presets.find((p) => p.slug === s.preset);
  const over = s.theme_overrides || {};
  const appearanceUsed = theme.palettes?.[s.appearance] || over.palettes?.[s.appearance] ? s.appearance : theme.appearance;

  const setSettings = async (patch) => {
    const n = await api.put(`/api/posts/${postKey}/faceless/settings`, patch);
    setSt(n);
  };
  const updateSettings = (patch) => setSettings(patch).catch((e) => notify(e.message));
  const saveThemeSelection = async () => {
    setSavingTheme(true);
    try {
      await setSettings({ theme: selectedTheme });
      setSelectedTheme(null);
      setView('live');
      notify('Theme saved for this video.');
    } catch (e) { notify(e.message); } finally { setSavingTheme(false); }
  };
  const setOverride = (path, value) => {
    const next = structuredClone(over); const ks = path.split('.'); let x = next;
    ks.slice(0, -1).forEach((k) => { x[k] = x[k] || {}; x = x[k]; });
    if (value === undefined) delete x[ks.at(-1)]; else x[ks.at(-1)] = value;
    updateSettings({ theme_overrides: next });
  };
  const ov = (path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), over);

  const typeValue = {
    ...theme.fonts, ...over.fonts,
    display: s.font_display || theme.fonts.display,
    body: s.font_body || theme.fonts.body,
  };
  const updateType = (patch, resetRole) => {
    const { display, body, ...style } = patch;
    const next = { ...over, fonts: { ...over.fonts, ...style } };
    if (resetRole) delete next.fonts[`${resetRole}_weight`];
    if (!Object.keys(next.fonts).length) delete next.fonts;
    updateSettings({
      theme_overrides: next,
      ...(display !== undefined ? { font_display: display } : {}),
      ...(body !== undefined ? { font_body: body } : {}),
    });
  };

  const saveScript = async () => {
    setSaving(true);
    try { const n = await api.put(`/api/posts/${postKey}/faceless/script`, { script: draftScript }); setSt(n); setDraftScript(n.script); notify('Script saved.'); }
    catch (e) { notify(e.message); } finally { setSaving(false); }
  };
  const start = async (url, body, msg) => {
    try { await api.post(url, body); await load(); if (msg) notify(msg); } catch (e) { notify(e.message); }
  };
  const write = (mode) => start(`/api/posts/${postKey}/faceless/write`, { mode, instruction }, null).then(() => setInstruction(''));
  const render = async (mode) => {
    if (dirty) { notify('Save the script first.'); return; }
    start(`/api/posts/${postKey}/faceless/render`, { mode });
  };
  const saveLookAsTheme = async () => {
    const name = await prompt({ title: 'Save this look as a theme', body: 'Your font, colour and motion tweaks become a theme you can pick for any video.', label: 'Theme name', placeholder: `${theme.label} (mine)`, confirmLabel: 'Save theme', validate: (v) => (v.trim().length < 2 ? 'Give it a name' : '') });
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) o[k] = v && typeof v === 'object' && !Array.isArray(v) && typeof a?.[k] === 'object' ? merge(a[k], v) : v; return o; };
    const t = merge(theme, over);
    t.fonts = { ...t.fonts, ...(s.font_display ? { display: s.font_display } : {}), ...(s.font_body ? { body: s.font_body } : {}) };
    t.slug = slug; t.label = name.trim(); t.appearance = appearanceUsed; delete t.custom;
    try {
      const r = await api.post('/api/faceless/themes', { theme: t });
      await reloadOpts(true);
      await setSettings({ theme: slug, theme_overrides: {}, font_display: '', font_body: '' });
      setSelectedTheme(null);
      setView('live');
      notify(`Saved "${name}" and switched this video to it.${r.warnings?.length ? ` Note: ${r.warnings[0]}` : ''}`);
    } catch (e) { notify(e.message); }
  };
  const onTime = (t) => {
    const sc = spec.current?.scenes?.find((x) => t >= x.start && t < x.end);
    if (sc && sc.id !== sceneAt) setSceneAt(sc.id);
  };
  const jump = (id) => { const sc = spec.current?.scenes?.find((x) => x.id === id); if (sc) { setView('live'); player.current?.seek(sc.start + 0.05); } };

  const showJob = job && job.id !== dismissed ? { ...job, message: '' } : null;
  const r = st.renders;
  const p = st.post;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <a href="#/faceless" className="btn btn-sm"><ArrowLeft size={13} />All faceless videos</a>
        <h1 className="min-w-0 flex-1 truncate text-2xl">{st.script?.title || p.topic || 'Untitled video'}</h1>
        <PlatformBadge slug={p.platform} />
        <span className="chip">{p.product}</span>
        <span className="chip">{preset?.label}</span>
        <a href={`#/pipeline?post=${p.uuid}`} className="btn btn-sm" data-tip="Open the post on the Pipeline board to approve or schedule it">Post</a>
      </div>
      <JobBanner job={showJob} onDismiss={() => setDismissed(job?.id)} />

      <div className="grid gap-6 lg:grid-cols-[minmax(300px,420px)_minmax(0,1fr)]">
        <div className="space-y-3 lg:sticky lg:top-6 lg:self-start">
          <div className="flex gap-1" role="tablist" aria-label="What to watch">
            {[['live', 'Live preview'], ['draft', 'Draft'], ['final', 'Final']].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)} disabled={k !== 'live' && !r[k].exists}
                className={cn('tab !rounded-lg !border-white/10 disabled:opacity-30', view === k && 'tab-on')}>
                {l}{k !== 'live' && r[k].out_of_date && <Warning size={11} className="ml-1 inline text-warn" />}
              </button>
            ))}
          </div>
          {view === 'live' ? (
            st.script ? <LivePlayer ref={player} post={p.uuid} size={s.size} version={version} onTime={onTime} />
              : <div className="grid aspect-[9/16] max-h-[68vh] place-items-center rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-gray-400">{running ? <span className="flex items-center gap-2"><Spinner />The script is being written…</span> : 'No script yet.'}</div>
          ) : (
            <video key={`${view}-${r[view].version}`} controls playsInline className="mx-auto max-h-[68vh] w-full rounded-xl bg-black" src={`/api/posts/${p.uuid}/faceless/video?which=${view}&v=${r[view].version}`} />
          )}
          {view !== 'live' && r[view].out_of_date && <p className="flex items-center gap-1.5 text-[11px] text-warn"><Warning size={12} />The script or settings changed after this render.</p>}
          {view === 'live' && <p className="text-[11px] leading-relaxed text-gray-500">The live preview draws the real video in your browser. Before the voice is recorded its timing is estimated and it is silent; record the voice to hear it in sync. Music and effects are added in renders.</p>}
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className="btn" disabled={running || !st.check?.ok} onClick={() => start(`/api/posts/${postKey}/faceless/voice`)} data-tip="Speak every scene that changed (unchanged scenes are reused)"><Microphone size={14} />Voice</button>
            <button type="button" className="btn" disabled={running || !st.check?.ok} onClick={() => render('draft')} data-tip="Half size, quick: about a minute for a 30 second video"><FilmStrip size={14} />Draft</button>
            <button type="button" className="btn btn-primary" disabled={running || savingTheme || !st.check?.ok} onClick={() => render('final')} data-tip="Full size post.mp4, the file you post"><Check size={14} />{r.final.out_of_date ? 'Update final' : 'Final'}</button>
          </div>
          {r.final.exists && <p className="text-[11px] text-gray-500">post.mp4 · {r.final.size_mb} MB{r.final.out_of_date ? ' · out of date' : ''}</p>}
        </div>

        <div className="panel min-w-0 p-5">
          <div className="mb-4 flex flex-wrap gap-1 border-b border-white/10" role="tablist">
            {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('tab', tab === k && 'tab-on')}>{l}{k === 'script' && dirty ? ' •' : ''}</button>)}
          </div>

          {tab === 'script' && (
            <div className="space-y-4">
              {st.check && (
                <div className={cn('rounded-lg px-3 py-2 text-xs', st.check.ok ? 'bg-primary/10' : 'bg-danger/10 text-danger')}>
                  {st.check.ok ? st.check.summary.replace(/^OK /, '') : `${st.check.errors.length} problem${st.check.errors.length === 1 ? '' : 's'} to fix before it can render.`}
                  {st.check.warnings.map((w) => <p key={w} className="mt-1 flex gap-1.5 text-warn"><Warning size={12} className="mt-0.5 shrink-0" />{w}</p>)}
                </div>
              )}
              {draftScript ? (
                <>
                  <SceneEditor script={draftScript} onChange={setDraftScript} errors={st.check?.errors || []} playheadScene={sceneAt} onJump={jump} />
                  <div className="sticky bottom-3 z-10 flex items-center justify-end gap-2 rounded-xl border border-white/10 bg-surface-1/95 p-2.5 shadow-pop backdrop-blur">
                    {dirty && <span className="mr-auto text-xs text-warn">Unsaved changes</span>}
                    <button type="button" className="btn btn-sm" disabled={!dirty || saving} onClick={() => setDraftScript(st.script)}>Discard</button>
                    <button type="button" className="btn btn-sm btn-primary" disabled={!dirty || saving || running} onClick={saveScript}>{saving ? <Spinner /> : <FloppyDisk size={13} />}Save script</button>
                  </div>
                </>
              ) : !running && <p className="text-sm text-gray-400">There is no script yet.</p>}

              <section className="space-y-2 rounded-xl border border-white/10 p-4">
                <p className="eyebrow">Ask the writer</p>
                {st.script && <>
                  <textarea className="input min-h-[60px]" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={3000} placeholder='What should change? e.g. "Make the hook a question, and turn scene 3 into a number."' />
                  <button type="button" className="btn btn-sm" disabled={running || dirty || instruction.trim().length < 8} onClick={() => write('revise')}><MagicWand size={13} />Revise the script</button>
                </>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {s.mode !== 'script' && <button type="button" className="btn btn-sm" disabled={running} onClick={async () => { if (!st.script || await confirm({ title: 'Write a new script?', body: 'The writer starts over from the topic. The current script is kept in faceless/.history/.', confirmLabel: 'Rewrite' })) write('write'); }}>Rewrite from the topic</button>}
                  {st.given && <>
                    <button type="button" className="btn btn-sm" disabled={running} onClick={async () => { if (!st.script || await confirm({ title: 'Lay out your script again?', body: 'The writer splits your script into scenes again and picks new visuals. Your words stay the same.', confirmLabel: 'Lay it out again' })) write('adapt'); }}>Lay out my script again (AI)</button>
                    <button type="button" className="btn btn-sm" disabled={running} onClick={async () => { if (await confirm({ title: 'Split instantly?', body: 'Replaces the scenes with a simple split of your script (mostly moving words). No AI.', confirmLabel: 'Split' })) { try { await api.post(`/api/posts/${postKey}/faceless/split`, { force: true }); setDraftScript(null); load(); } catch (e) { notify(e.message); } } }}>Instant split</button>
                  </>}
                </div>
              </section>
              {st.given && (
                <details className="rounded-xl border border-white/10 p-4">
                  <summary className="cursor-pointer text-xs font-semibold text-gray-300">Your original script</summary>
                  <pre className="mt-2 whitespace-pre-wrap font-[inherit] text-xs leading-relaxed text-gray-400">{st.given}</pre>
                </details>
              )}
            </div>
          )}

          {tab === 'look' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Video appearance</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-sm" disabled={!Object.keys(over).length && !s.font_display && !s.font_body} onClick={() => updateSettings({ theme_overrides: {}, font_display: '', font_body: '' })}>Reset overrides</button>
                  <button type="button" className="btn btn-sm" onClick={saveLookAsTheme}><FloppyDisk size={13} />Save as a theme</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1 border-b border-white/10" role="group" aria-label="Appearance settings">
                {LOOK_SECTIONS.map(([key, label]) => <button key={key} type="button" aria-pressed={lookSection === key}
                  onClick={() => setLookSection(key)} className={cn('tab', lookSection === key && 'tab-on')}>{label}</button>)}
              </div>
              {r.final.out_of_date && <p className="text-xs text-warn">Use Update final to apply your saved look to the MP4.</p>}
              {lookSection === 'theme' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex rounded-lg border border-white/15 p-0.5" role="radiogroup" aria-label="Light or dark">
                      {[['theme', `Theme default (${theme.appearance})`], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => (
                        <button key={k} type="button" role="radio" aria-checked={(s.appearance || 'theme') === k} disabled={k !== 'theme' && !theme.palettes?.[k]} onClick={() => updateSettings({ appearance: k })}
                          className={cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold text-gray-400 disabled:opacity-30', (s.appearance || 'theme') === k && 'bg-white/10 text-white')}>
                          {k === 'light' && <Sun size={12} />}{k === 'dark' && <Moon size={12} />}{l}</button>
                      ))}
                    </div>
                    <select className="input !w-44 !py-1 !text-xs" value={s.size} onChange={(e) => updateSettings({ size: e.target.value })} aria-label="Video size">{Object.entries(SIZE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <a href={`#/faceless?tab=themes&edit=${theme.slug}`} className="btn btn-sm ml-auto"><PaintBrush size={13} />Open in theme editor</a>
                  </div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
                    {availableThemes.map((t) => <ThemeCard key={t.slug} theme={t} fonts={opts.fonts} logos={opts.product_logos} appearance={s.appearance} selected={t.slug === (selectedTheme || theme.slug)} onSelect={() => { if (!savingTheme) setSelectedTheme(t.slug === theme.slug ? null : t.slug); }} compact />)}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <button type="button" className="btn btn-sm btn-primary" disabled={!selectedTheme || savingTheme || running} onClick={saveThemeSelection}>
                      {savingTheme ? <Spinner /> : <FloppyDisk size={13} />}Save theme for this video
                    </button>
                  </div>
                </div>
              )}

              {lookSection === 'type' && (
                <div className="space-y-3">
                  <Typography fonts={opts.fonts} value={typeValue} onChange={updateType}
                    overrides={{ display: !!s.font_display || ov('fonts.display_weight') !== undefined, body: !!s.font_body || ov('fonts.body_weight') !== undefined }}
                    onReset={(role) => updateType({ [role]: '' }, role)} />
                  <div className="grid gap-4 rounded-xl border border-white/10 p-3 sm:grid-cols-2 sm:p-4">
                    <label className="label">Headline case
                      <select className="input" value={ov('fonts.case') || ''} onChange={(e) => setOverride('fonts.case', e.target.value || undefined)}>
                        <option value="">Use theme case</option><option value="none">As written</option><option value="upper">Uppercase</option>
                      </select>
                    </label>
                    <label className="label">Highlighted words
                      <select className="input" value={ov('emphasis') || ''} onChange={(e) => setOverride('emphasis', e.target.value || undefined)}>
                        <option value="">Use theme style</option><option value="color">Accent colour</option><option value="box">Accent box</option><option value="underline">Marker underline</option>
                      </select>
                    </label>
                  </div>
                </div>
              )}

              {lookSection === 'colours' && (
                <section className="grid gap-4 rounded-xl border border-white/10 p-3 sm:grid-cols-2 sm:p-4">
                  <label className="label sm:col-span-2">Palette
                    <select className="input max-w-56" value={s.appearance || 'theme'} onChange={(e) => updateSettings({ appearance: e.target.value })}>
                      <option value="theme">Theme default ({theme.appearance})</option>
                      {Object.keys(theme.palettes).map((key) => <option key={key} value={key}>{key === 'light' ? 'Light' : 'Dark'}</option>)}
                    </select>
                  </label>
                  {[['accent', 'Accent colour'], ['accent2', 'Second accent'], ['bg', 'Background'], ['text', 'Text']].map(([k, l]) => {
                    const cur = ov(`palettes.${appearanceUsed}.${k}`) || paletteOf(theme, appearanceUsed)[k];
                    return (
                      <label key={k} className="label">{l} ({appearanceUsed})
                        <span className="flex items-center gap-2">
                          <input type="color" className="input !h-8 !w-10" value={/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#000000'} onChange={(e) => setOverride(`palettes.${appearanceUsed}.${k}`, e.target.value)} />
                          <span className="font-mono text-[11px] text-gray-400">{cur}</span>
                          {ov(`palettes.${appearanceUsed}.${k}`) && <button type="button" className="text-[11px] text-gray-500 underline" onClick={() => setOverride(`palettes.${appearanceUsed}.${k}`, undefined)}>theme's</button>}
                        </span>
                      </label>
                    );
                  })}
                </section>
              )}

              {lookSection === 'motion' && (
                <section className="grid gap-4 rounded-xl border border-white/10 p-3 sm:grid-cols-2 sm:p-4">
                  {[['background.style', 'Background', LOOK_OPTIONS['background.style']],
                    ['motion.enter', 'Scene entrance', LOOK_OPTIONS['motion.enter']],
                    ['motion.transition', 'Scene transition', LOOK_OPTIONS['motion.transition']]].map(([path, l, choices]) => (
                    <label key={path} className="label">{l}
                      <select className="input" value={ov(path) || ''} onChange={(e) => setOverride(path, e.target.value || undefined)}>
                        <option value="">Theme's ({choices.find((c) => c[0] === path.split('.').reduce((x, k) => x?.[k], theme))?.[1]})</option>
                        {choices.map(([v, cl]) => <option key={v} value={v}>{cl}</option>)}
                      </select>
                    </label>
                  ))}
                </section>
              )}

              {lookSection === 'captions' && (
                <section className="grid gap-4 rounded-xl border border-white/10 p-3 sm:grid-cols-2 sm:p-4">
                  <label className="label">Captions
                    <select className="input" value={s.captions || 'auto'} onChange={(e) => updateSettings({ captions: e.target.value })}>
                      <option value="auto">Automatic: where the words are not already on screen</option><option value="on">On every scene</option><option value="off">Off</option>
                    </select>
                  </label>
                  <label className="label">Caption style
                    <select className="input" value={ov('captions.style') || ''} onChange={(e) => setOverride('captions.style', e.target.value || undefined)}>
                      <option value="">Use theme style</option>
                      {LOOK_OPTIONS['captions.style'].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <div className="sm:col-span-2">
                    <label className="label">Vertical position
                      <CaptionPositionSlider captions={{ ...theme.captions, ...over.captions }} size={s.size}
                        onChange={(value) => setOverride('captions.bottom_pct', value)} commitOnRelease />
                    </label>
                    {ov('captions.bottom_pct') != null && (
                      <button type="button" className="mt-1 text-[11px] text-gray-500 underline"
                        onClick={() => setOverride('captions.bottom_pct', undefined)}>Use theme position</button>
                    )}
                  </div>
                </section>
              )}

              {lookSection === 'branding' && (
                <section className="grid gap-4 rounded-xl border border-white/10 p-3 sm:grid-cols-2 sm:p-4">
                  <label className="label">Handle on screen<input className="input" defaultValue={s.watermark || ''} maxLength={40} placeholder="@yourbrand" onBlur={(e) => e.target.value !== (s.watermark || '') && updateSettings({ watermark: e.target.value })} /></label>
                  {theme.product && <label className="flex items-center gap-2 text-xs text-gray-300 sm:col-span-2">
                    <input type="checkbox" checked={ov('chrome.logo') ?? !!theme.chrome?.logo} onChange={(e) => setOverride('chrome.logo', e.target.checked === !!theme.chrome?.logo ? undefined : e.target.checked)} className="accent-[rgb(var(--c-accent))]" />
                    Show the product logo in this video
                  </label>}
                  <label className="flex items-center gap-2 text-xs text-gray-300 sm:col-span-2"><input type="checkbox" checked={!!s.brand_accent} onChange={(e) => updateSettings({ brand_accent: e.target.checked })} className="accent-[rgb(var(--c-accent))]" />
                    Use {p.product}'s brand colour as the accent (skipped when it would be hard to read on this background)</label>
                </section>
              )}
            </div>
          )}

          {tab === 'voice' && (
            <div className="space-y-5">
              <div className="grid gap-2 xl:grid-cols-2">
                {opts.voices.map((v) => <VoiceCard key={v.id} voice={v} engines={opts.engines} selected={v.id === s.voice} onSelect={() => updateSettings({ voice: v.id })} sample={sample} />)}
              </div>
              {sample.error && <p className="text-xs text-danger">{sample.error}</p>}
              <section className="grid gap-4 rounded-xl border border-white/10 p-4 sm:grid-cols-2">
                <label className="label">Speaking speed: {(s.speed || 1).toFixed(2)}×
                  <input type="range" min={0.8} max={1.25} step={0.01} defaultValue={s.speed || 1} onMouseUp={(e) => updateSettings({ speed: Number(e.target.value) })} onKeyUp={(e) => updateSettings({ speed: Number(e.target.value) })} className="accent-[rgb(var(--c-accent))]" />
                </label>
                <label className="label">Music
                  <select className="input" value={s.music || 'auto'} onChange={(e) => updateSettings({ music: e.target.value })}>
                    <option value="auto">Automatic (best match for the theme)</option><option value="none">No music</option>
                    {sounds.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.mood || m.tags?.slice(0, 2).join(', ')}</option>)}
                  </select>
                </label>
                <label className="label">Music volume: {s.music_db ?? theme.audio?.music_db ?? -20} dB
                  <input type="range" min={-34} max={-12} step={1} defaultValue={s.music_db ?? theme.audio?.music_db ?? -20} onMouseUp={(e) => updateSettings({ music_db: Number(e.target.value) })} onKeyUp={(e) => updateSettings({ music_db: Number(e.target.value) })} className="accent-[rgb(var(--c-accent))]" />
                </label>
                <label className="flex items-center gap-2 self-end text-xs text-gray-300"><input type="checkbox" checked={s.sfx !== false} onChange={(e) => updateSettings({ sfx: e.target.checked })} className="accent-[rgb(var(--c-accent))]" />Sound effects on scene changes and list items</label>
                {!sounds.length && <p className="text-[11px] text-gray-500 sm:col-span-2">The Sounds library is empty, so there is no music. Make the starter set on the <a className="underline" href="#/sounds">Sounds</a> screen.</p>}
              </section>
              <p className="text-[11px] text-gray-500">Changing the voice or speed re-records every scene on the next voice or render; unchanged scenes are reused otherwise.</p>
            </div>
          )}

          {tab === 'caption' && (
            <div className="space-y-3">
              <p className="text-xs text-gray-400">The text posted with the video (post.md). The writer drafts it with the script; edit it freely.</p>
              <textarea className="editor !min-h-[280px] !font-[inherit] !text-sm" value={caption ?? ''} onChange={(e) => setCaption(e.target.value)} />
              <div className="flex justify-end gap-2">
                <button type="button" className="btn btn-sm" disabled={caption === st.caption} onClick={() => setCaption(st.caption)}>Discard</button>
                <button type="button" className="btn btn-sm btn-primary" disabled={caption === st.caption} onClick={async () => { try { await api.patch(`/api/posts/${p.uuid}`, { text: caption }); notify('Caption saved.'); load().then((n) => n && setCaption(n.caption)); } catch (e) { notify(e.message); } }}><FloppyDisk size={13} />Save caption</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
