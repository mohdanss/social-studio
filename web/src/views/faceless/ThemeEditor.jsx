// Build or change a theme: palettes (light and dark), fonts from the library, background, motion, captions and sound,
// with a live preview of a sample video. Curated themes are read-only bases: changes are saved as your own theme.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowCounterClockwise, Copy, FloppyDisk, Moon, Sun, Trash, Warning } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { useStudio } from '../../App.jsx';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { CaptionPositionSlider, LivePlayer, LOOK_OPTIONS, SIZE_LABEL } from './shared.jsx';
import Typography from './Typography.jsx';

const COLOR_FIELDS = [['bg', 'Background'], ['bg2', 'Background 2', 'The second tone of gradients and glows'], ['text', 'Text'], ['muted', 'Muted text'],
  ['accent', 'Accent', 'Kickers, numbers, highlights, progress bar'], ['accent2', 'Accent 2', 'Second highlight: strike-throughs, the top bar of a chart'],
  ['surface', 'Cards', 'Behind list rows and cards; usually a see-through tint'], ['on_accent', 'Text on accent']];
const OPTIONS = {
  ...LOOK_OPTIONS,
  emphasis: [['color', 'Accent colour'], ['box', 'Accent box'], ['underline', 'Marker underline']],
  'fonts.case': [['none', 'As written'], ['upper', 'UPPERCASE']],
};
const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const set = (o, p, v) => { const c = structuredClone(o); const ks = p.split('.'); let x = c; ks.slice(0, -1).forEach((k) => { x[k] = x[k] || {}; x = x[k]; }); x[ks.at(-1)] = v; return c; };
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const toHex = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? `#${c.slice(1).split('').map((x) => x + x).join('')}` : '#000000');

const Row = ({ label, hint, children }) => (
  <label className="grid gap-1.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center sm:gap-3 py-1.5 text-xs">
    <span className="font-semibold text-gray-300" data-tip={hint}>{label}</span>
    <span className="min-w-0">{children}</span>
  </label>
);
const Select = ({ path, theme, onChange }) => (
  <select className="input !py-1.5" value={get(theme, path) ?? ''} onChange={(e) => onChange(path, e.target.value)}>
    {OPTIONS[path].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </select>
);
const Slider = ({ path, theme, onChange, min, max, step, fmt = (v) => v }) => (
  <span className="flex items-center gap-2">
    <input type="range" className="flex-1 accent-[rgb(var(--c-accent))]" min={min} max={max} step={step} value={get(theme, path) ?? min} onChange={(e) => onChange(path, Number(e.target.value))} />
    <span className="w-10 text-right font-mono text-[11px] text-gray-400">{fmt(get(theme, path) ?? min)}</span>
  </span>
);
const Toggle = ({ path, theme, onChange, label }) => (
  <span className="flex items-center gap-2"><input type="checkbox" checked={!!get(theme, path)} onChange={(e) => onChange(path, e.target.checked)} className="accent-[rgb(var(--c-accent))]" /><span className="text-gray-400">{label}</span></span>
);

const SECTIONS = [['type', 'Typography'], ['colours', 'Colours'], ['look', 'Background & motion'], ['captions', 'Captions'], ['branding', 'Branding'], ['sound', 'Sound']];

export default function ThemeEditor({ opts, startFrom, onSaved, onClose }) {
  const { notify, confirm } = useStudio();
  const base = opts.themes.find((t) => t.slug === startFrom) || opts.retired_themes?.find((t) => t.slug === startFrom) || opts.themes[0];
  const [theme, setTheme] = useState(() => structuredClone(base));
  const [original, setOriginal] = useState(base.slug);
  const [pal, setPal] = useState(base.appearance || 'dark');
  const [section, setSection] = useState('type');
  const [size, setSize] = useState('1080x1920');
  const [spec, setSpec] = useState(null);
  const [check, setCheck] = useState({ errors: [], warnings: [] });
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(base.custom && !base.retired ? base.label : `${base.label} (mine)`);
  const editingCustom = !!opts.themes.find((t) => t.slug === original)?.custom;
  const [sounds, setSounds] = useState({ music: [], sfx: [] });
  useEffect(() => { api.get('/api/audio').then((r) => { const items = r.items || r; setSounds({ music: items.filter((i) => i.kind === 'music'), sfx: items.filter((i) => i.kind === 'sfx') }); }).catch(() => {}); }, []);

  const change = (p, v) => setTheme((t) => set(t, p, v));
  const effectPreview = useRef(null);
  useEffect(() => {
    if (section !== 'sound') return;
    const audio = new Audio();
    effectPreview.current = audio;
    return () => {
      effectPreview.current = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
  }, [section]);

  const changeEffect = (path, id, gainOffset = 0) => {
    change(path, id || null);
    const audio = effectPreview.current;
    if (!audio) return;
    audio.pause();
    if (!id) return;
    const item = sounds.sfx.find((sound) => sound.id === id);
    if (!item || item.missing) {
      notify('This sound file is unavailable.');
      return;
    }
    const url = `/api/audio/${encodeURIComponent(id)}/file?v=${encodeURIComponent(item.added || '')}`;
    audio.src = url;
    audio.volume = 10 ** (((theme.audio?.sfx_db ?? -16) + gainOffset) / 20);
    audio.play().catch((error) => {
      if (error.name !== 'AbortError' && effectPreview.current === audio) notify(`Couldn’t preview ${item.name}.`);
    });
  };

  const load = (slug) => {
    const t = opts.themes.find((x) => x.slug === slug) || opts.retired_themes?.find((x) => x.slug === slug); if (!t) return;
    setTheme(structuredClone(t)); setOriginal(slug); setPal(t.appearance || 'dark'); setName(t.custom && !t.retired ? t.label : `${t.label} (mine)`);
  };

  // Preview: rebuild the sample video's spec shortly after each change.
  const draft = useMemo(() => ({ ...theme, label: name || theme.label, slug: editingCustom ? theme.slug : slugify(name) || 'preview', appearance: theme.palettes[pal] ? pal : theme.appearance }), [theme, name, pal, editingCustom]);
  useEffect(() => {
    let current = true;
    const t = setTimeout(() => {
      api.post('/api/faceless/preview', { theme: draft, settings: { appearance: pal }, size }).then((result) => { if (current) setSpec(result); }).catch(() => {});
      api.post('/api/faceless/themes/check', draft).then((result) => { if (current) setCheck(result); }).catch(() => {});
    }, 350);
    return () => { current = false; clearTimeout(t); };
  }, [draft, pal, size]);

  const addPalette = (k) => {
    const other = theme.palettes[k === 'light' ? 'dark' : 'light'];
    const flip = k === 'light' ? { bg: '#ffffff', bg2: '#eef0f4', text: '#111318', muted: '#6b7280', surface: 'rgba(17,19,24,0.06)' } : { bg: '#0d0f14', bg2: '#181b24', text: '#f3f4f6', muted: '#9aa1ad', surface: 'rgba(255,255,255,0.07)' };
    change(`palettes.${k}`, { ...other, ...flip });
    setPal(k);
  };

  const save = async (asNew) => {
    const slug = asNew ? slugify(name) : theme.slug;
    if (!slug) { notify('Give the theme a name first.'); return; }
    if (asNew && opts.themes.some((t) => t.slug === slug)) { notify(`There is already a theme called "${slug}". Pick another name.`); return; }
    setSaving(true);
    try {
      const body = { ...theme, slug, label: name.trim() || theme.label, appearance: theme.palettes[theme.appearance] ? theme.appearance : pal };
      delete body.custom;
      delete body.retired;
      const r = await api.post('/api/faceless/themes', { theme: body, overwrite: !asNew });
      notify(asNew ? `Saved "${body.label}" as a new theme.` : 'Theme saved.');
      onSaved?.(r.options, slug);
      setTheme({ ...body, custom: true }); setOriginal(slug);
    } catch (e) { notify(e.message); } finally { setSaving(false); }
  };
  const remove = async () => {
    if (!(await confirm({ title: `Delete "${theme.label}"?`, body: 'Videos that use it fall back to their preset\'s theme the next time they render.', confirmLabel: 'Delete theme', danger: true }))) return;
    try { const r = await api.del(`/api/faceless/themes/${theme.slug}`); notify(`Deleted.${r.videos_using_it ? ` ${r.videos_using_it} video(s) used it.` : ''}`); onSaved?.(null, null); onClose?.(); }
    catch (e) { notify(e.message); }
  };

  const colors = theme.palettes[pal];
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="panel min-w-0 p-5">
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-white/10 pb-3">
          {editingCustom && <button type="button" className="btn btn-primary" disabled={saving || check.errors.length > 0} onClick={() => save(false)}><FloppyDisk size={14} />Save changes</button>}
          <button type="button" className={cn('btn', !editingCustom && 'btn-primary')} disabled={saving || check.errors.length > 0} onClick={() => save(true)}><Copy size={14} />Save as new theme</button>
          {editingCustom && <button type="button" className="btn btn-danger" onClick={remove}><Trash size={14} />Delete</button>}
          {onClose && <button type="button" className="btn" onClick={onClose}>Close</button>}
        </div>
        {(check.errors.length > 0 || check.warnings.length > 0) && (
          <ul className="space-y-1 text-[11px]">
            {check.errors.map((e) => <li key={e} className="flex gap-1.5 text-danger"><Warning size={12} className="mt-0.5 shrink-0" />{e}</li>)}
            {check.warnings.map((e) => <li key={e} className="flex gap-1.5 text-warn"><Warning size={12} className="mt-0.5 shrink-0" />{e}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-3 border-b border-white/10 py-4">
          <label className="label min-w-[200px] flex-1">Theme name<input className="input !text-lg !font-bold" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>
          <label className="label w-56">Start from
            <select className="input" value={original} onChange={(e) => load(e.target.value)}>
              {theme.retired && <option value={original}>{theme.label} (retired)</option>}
              <optgroup label="Product themes">{opts.themes.filter((t) => !t.custom && t.product).map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}</optgroup>
              <optgroup label="Colour themes">{opts.themes.filter((t) => !t.custom && !t.product).map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}</optgroup>
              {opts.themes.some((t) => t.custom) && <optgroup label="Yours">{opts.themes.filter((t) => t.custom).map((t) => <option key={t.slug} value={t.slug}>{t.label}</option>)}</optgroup>}
            </select>
          </label>
          <button type="button" className="btn btn-sm" onClick={() => load(original)} data-tip="Undo every change since you opened this theme"><ArrowCounterClockwise size={13} />Reset</button>
        </div>
        <label className="label mt-3">Description<input className="input" value={theme.description || ''} onChange={(e) => change('description', e.target.value)} placeholder="What kind of video this suits" maxLength={200} /></label>

        <div className="mt-4 flex flex-wrap gap-1 border-b border-white/10" role="group" aria-label="Theme settings">
          {SECTIONS.map(([k, l]) => <button key={k} type="button" aria-pressed={section === k} onClick={() => setSection(k)} className={cn('tab', section === k && 'tab-on')}>{l}</button>)}
        </div>

        <div className="pt-4">
          {section === 'colours' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {['light', 'dark'].map((k) => theme.palettes[k] ? (
                  <button key={k} type="button" onClick={() => setPal(k)} aria-pressed={pal === k} className={cn('btn btn-sm', pal === k && 'btn-primary')}>{k === 'light' ? <Sun size={13} /> : <Moon size={13} />}{k === 'light' ? 'Light' : 'Dark'} palette</button>
                ) : <button key={k} type="button" className="btn btn-sm" onClick={() => addPalette(k)}>+ Add a {k} palette</button>)}
                <label className="ml-auto flex items-center gap-2 text-xs text-gray-400">Default
                  <select className="input !w-28 !py-1" value={theme.appearance} onChange={(e) => change('appearance', e.target.value)}>{Object.keys(theme.palettes).map((k) => <option key={k} value={k}>{k}</option>)}</select>
                </label>
                {Object.keys(theme.palettes).length > 1 && <button type="button" className="btn btn-sm btn-danger" onClick={() => { const p = { ...theme.palettes }; delete p[pal]; setTheme((t) => ({ ...t, palettes: p, appearance: Object.keys(p)[0] })); setPal(Object.keys(p)[0]); }}>Remove {pal}</button>}
              </div>
              <div className="grid gap-x-6 sm:grid-cols-2">
                {COLOR_FIELDS.map(([k, l, hint]) => (
                  <Row key={k} label={l} hint={hint}>
                    <span className="flex items-center gap-2">
                      <input type="color" className="input !h-8 !w-10" value={toHex(colors[k])} onChange={(e) => change(`palettes.${pal}.${k}`, e.target.value)} aria-label={`${l} colour`} />
                      <input className="input !py-1 font-mono !text-xs" value={colors[k] || ''} onChange={(e) => change(`palettes.${pal}.${k}`, e.target.value.trim())} aria-label={`${l} value`} />
                    </span>
                  </Row>
                ))}
              </div>
            </div>
          )}

          {section === 'branding' && (
            <div className="max-w-lg space-y-2">
              <Row label="Product">
                <select className="input" value={theme.product || ''} onChange={(e) => {
                  const product = e.target.value;
                  setTheme((current) => {
                    const next = { ...current, chrome: { ...current.chrome, logo: !!product } };
                    if (product) next.product = product;
                    else delete next.product;
                    return next;
                  });
                }}>
                  <option value="">Any product</option>
                  {opts.themes.filter((t) => t.product && !t.custom).map((t) => <option key={t.product} value={t.product}>{t.label}</option>)}
                </select>
              </Row>
              {theme.product && (
                <Row label="Product logo"><Toggle path="chrome.logo" theme={theme} onChange={change} label="Show the logo in every scene" /></Row>
              )}
            </div>
          )}

          {section === 'type' && (
            <div className="space-y-4">
              <Typography fonts={opts.fonts} value={theme.fonts}
                onChange={(patch) => setTheme((current) => ({ ...current, fonts: { ...current.fonts, ...patch } }))} />
              <div className="rounded-xl border border-white/10 p-3 sm:p-4">
                <Row label="Headline case"><Select path="fonts.case" theme={theme} onChange={change} /></Row>
                <Row label="Letter spacing"><Slider path="fonts.tracking" theme={{ fonts: { tracking: parseFloat(theme.fonts.tracking) || 0 } }} onChange={(p, v) => change('fonts.tracking', `${v}em`)} min={-0.05} max={0.1} step={0.005} fmt={(v) => Number(v).toFixed(3)} /></Row>
                <Row label="Highlighted words"><Select path="emphasis" theme={theme} onChange={change} /></Row>
              </div>
            </div>
          )}

          {section === 'look' && (
            <div className="grid gap-x-8 lg:grid-cols-2">
              <div>
                <p className="eyebrow mb-1">Background</p>
                <Row label="Style"><Select path="background.style" theme={theme} onChange={change} /></Row>
                {theme.background.style === 'orbs' && <Row label="Dot texture"><Toggle path="background.grid" theme={theme} onChange={change} label="Dots in the opposite corner" /></Row>}
                <Row label="Film grain"><Slider path="background.grain" theme={theme} onChange={change} min={0} max={0.3} step={0.01} /></Row>
                <Row label="Vignette"><Slider path="background.vignette" theme={theme} onChange={change} min={0} max={0.9} step={0.05} /></Row>
                <p className="eyebrow mb-1 mt-4">Frame</p>
                <Row label="Progress bar"><Toggle path="chrome.progress" theme={theme} onChange={change} label="Thin bar across the top" /></Row>
                <Row label="Letterbox"><Toggle path="chrome.letterbox" theme={theme} onChange={change} label="Cinema bars top and bottom" /></Row>
              </div>
              <div>
                <p className="eyebrow mb-1">Motion</p>
                <Row label="Things arrive"><Select path="motion.enter" theme={theme} onChange={change} /></Row>
                <Row label="Between scenes"><Select path="motion.transition" theme={theme} onChange={change} /></Row>
                <Row label="Speed" hint="Above 1 moves faster"><Slider path="motion.speed" theme={theme} onChange={change} min={0.5} max={1.6} step={0.05} fmt={(v) => `${Number(v).toFixed(2)}×`} /></Row>
                <Row label="Glow"><Toggle path="motion.glow" theme={theme} onChange={change} label="Neon glow on headlines and numbers" /></Row>
              </div>
            </div>
          )}

          {section === 'captions' && (
            <div className="max-w-lg">
              <Row label="Style"><Select path="captions.style" theme={theme} onChange={change} /></Row>
              <Row label="Vertical position">
                <CaptionPositionSlider captions={theme.captions} size={size} onChange={(value) => change('captions.bottom_pct', value)} />
              </Row>
              <Row label="Words at once" hint="How many words a caption shows before it moves on"><Slider path="captions.max_words" theme={theme} onChange={change} min={1} max={6} step={1} /></Row>
              <p className="mt-3 text-[11px] leading-relaxed text-gray-500">Captions show on scenes that do not already put the narration on screen (lists, numbers, comparisons, icons). Each video can turn them on for every scene, or off, in its Look settings.</p>
            </div>
          )}

          {section === 'sound' && (
            <div className="max-w-xl">
              <Row label="Music mood" hint="Words matched against the tags of music in the Sounds library when a video's music is Automatic">
                <input className="input" value={(theme.audio?.music_tags || []).join(', ')} onChange={(e) => change('audio.music_tags', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} placeholder="calm, ambient, lofi" />
              </Row>
              <Row label="Music volume"><Slider path="audio.music_db" theme={theme} onChange={change} min={-34} max={-12} step={1} fmt={(v) => `${v} dB`} /></Row>
              <Row label="Scene change sound">
                <select className="input" value={theme.audio?.transition_sfx || ''} onChange={(e) => changeEffect('audio.transition_sfx', e.target.value)}>
                  <option value="">None</option>{sounds.sfx.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Row>
              <Row label="List item sound">
                <select className="input" value={theme.audio?.item_sfx || ''} onChange={(e) => changeEffect('audio.item_sfx', e.target.value, -4)}>
                  <option value="">None</option>{sounds.sfx.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Row>
              <Row label="Effects volume"><Slider path="audio.sfx_db" theme={theme} onChange={change} min={-30} max={-6} step={1} fmt={(v) => `${v} dB`} /></Row>
              {!sounds.sfx.length && <p className="mt-2 text-[11px] text-gray-500">The Sounds library is empty. Make the starter set on the Sounds screen to choose effects here.</p>}
            </div>
          )}
        </div>
      </div>

      <aside className="space-y-3 xl:sticky xl:top-6 xl:self-start">
        <div className="flex items-center justify-between gap-2">
          <p className="eyebrow">Live preview</p>
          <select className="input !w-40 !py-1 !text-xs" value={size} onChange={(e) => setSize(e.target.value)} aria-label="Preview size">{Object.entries(SIZE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        {spec ? <LivePlayer spec={spec} size={size} /> : <div className="grid aspect-[9/16] max-h-[68vh] place-items-center rounded-xl bg-white/5"><Spinner /></div>}
      </aside>
    </div>
  );
}
