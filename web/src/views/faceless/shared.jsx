// Pieces shared by the Faceless screens: the library (presets, themes, voices, fonts), font loading, theme and voice
// cards, and the live player (faceless/player/player.html in an iframe, driven over postMessage).
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Check, Pause, Play, SpeakerHigh, Warning } from '@phosphor-icons/react';
import { api } from '../../api.js';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';

// --- the library -------------------------------------------------------------------------------------------------------

let cache = null;
export function useFacelessOptions() {
  const [opts, setOpts] = useState(cache);
  const [error, setError] = useState('');
  const reload = useCallback((fresh) => api.get(`/api/faceless/options${fresh ? '?fresh=1' : ''}`).then((o) => { cache = o; setOpts(o); setError(''); return o; })
    .catch((e) => setError(e.message)), []);
  useEffect(() => { if (!cache) reload(); }, [reload]);
  return { opts, error, reload };
}

// The values are saved in themes and video overrides. Labels describe the current treatments.
export const LOOK_OPTIONS = {
  'captions.style': [
    ['pill', 'Pill'], ['box', 'Solid box'], ['plain', 'Plain'], ['underline', 'Underline'],
    ['subtitle', 'Subtitles'], ['spotlight', 'Spotlight'],
  ],
  'background.style': [
    ['grid', 'Blueprint grid'], ['contour', 'Map contours'], ['paper', 'Folded drafting paper'],
    ['telemetry', 'Timing trace'], ['prism', 'Crystal facets'], ['fold', 'Layered folds'],
    ['gradient', 'Glass waterlines'], ['orbs', 'Refracted light'], ['film', 'Cinema light leak'],
    ['shapes', 'Die-cut print'], ['chalk', 'Dry pigment'], ['solid', 'Solid'],
  ],
  'motion.enter': [['rise', 'Masked rise'], ['pop', 'Soft spring'], ['slide', 'Lateral glide'], ['fade', 'Opacity fade'], ['draw', 'Ink reveal']],
  'motion.transition': [['zoom', 'Push dissolve'], ['fade', 'Cross-dissolve'], ['slide', 'Lateral dissolve'], ['wipe', 'Diagonal wipe'], ['cut', 'Hard cut']],
};

export function CaptionPositionSlider({ captions, size, onChange, commitOnRelease = false }) {
  const [w, h] = size.split('x').map(Number);
  const fallback = captions?.position === 'center' ? (h > w ? 34 : 26) : (h > w ? 20 : 7);
  const [pending, setPending] = useState(null);
  const value = pending ?? captions?.bottom_pct ?? fallback;
  const commit = () => {
    if (pending === null) return;
    onChange(pending);
    setPending(null);
  };

  return (
    <span className="flex items-center gap-2">
      <input type="range" aria-label="Caption height from bottom" aria-valuetext={`${value}% from bottom`}
        className="min-w-0 flex-1 accent-[rgb(var(--c-accent))]" min={2} max={85} step={0.5} value={value}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (commitOnRelease) setPending(next);
          else onChange(next);
        }}
        onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span className="shrink-0 text-right font-mono text-[11px] text-gray-400">{value}% from bottom</span>
    </span>
  );
}

export const FONT_CATEGORIES = [['sans', 'Sans'], ['serif', 'Serif'], ['display', 'Display'], ['condensed', 'Condensed'], ['rounded', 'Rounded'], ['handwriting', 'Handwriting'], ['mono', 'Mono']];
const FALLBACK = { serif: 'Georgia, serif', handwriting: 'cursive', mono: 'monospace' };
export const fontCss = (family, fonts) => {
  const f = fonts?.find((x) => x.family === family);
  return `'${family}', ${FALLBACK[f?.category] || 'sans-serif'}`;
};

// Load every library font into this page once, so pickers and cards can show each font in itself.
let fontsInjected = false;
export function useLibraryFonts(fonts) {
  useEffect(() => {
    if (fontsInjected || !fonts?.length) return;
    fontsInjected = true;
    const css = fonts.flatMap((f) => {
      const byFile = {};
      f.weights.forEach((w) => { (byFile[w.file] ||= []).push(w.weight); });
      return Object.entries(byFile).map(([file, ws]) => `@font-face{font-family:'${f.family}';src:url(/faceless/fonts/${encodeURIComponent(file)}) format('woff2');font-weight:${ws.length > 1 ? `${Math.min(...ws)} ${Math.max(...ws)}` : ws[0]};font-display:swap}`);
    }).join('\n');
    const el = document.createElement('style');
    el.dataset.faceless = 'fonts';
    el.textContent = css;
    document.head.appendChild(el);
  }, [fonts]);
}

export const paletteOf = (theme, appearance) => {
  const pals = theme?.palettes || {};
  const want = appearance === 'light' || appearance === 'dark' ? appearance : theme?.appearance;
  return pals[want] || pals.dark || pals.light || {};
};

export const themesForProduct = (themes, product) => [
  ...themes.filter((theme) => theme.product === product && !!product),
  ...themes.filter((theme) => !theme.product),
];

// --- theme card: the theme drawn in its own colours and fonts (no video needed) ----------------------------------------

export function ThemeSwatch({ theme, fonts, appearance, logos, className, children }) {
  const c = paletteOf(theme, appearance);
  const f = theme.fonts || {};
  const variant = theme.palettes?.[appearance] ? appearance : theme.appearance;
  const logo = theme.chrome?.logo && logos?.[theme.product]?.[variant];
  return (
    <div className={cn('relative overflow-hidden', className)} style={{ background: `linear-gradient(160deg, ${c.bg}, ${c.bg2})`, color: c.text }}>
      {logo && <span className="absolute left-3 top-2 rounded-sm p-0.5" style={{ background: logo.tile }}>
        <img alt="" src={`/faceless/logos/${encodeURIComponent(logo.file)}`} className="h-3.5 w-auto max-w-20 object-contain" />
      </span>}
      <div className="flex h-full flex-col items-start justify-end gap-1.5 p-3">
        <span className="rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-widest" style={{ background: c.accent, color: c.on_accent }}>Kicker</span>
        <span className="max-w-full truncate text-[18px] leading-[1.15]" style={{ fontFamily: fontCss(f.display, fonts), fontWeight: f.display_weight, textTransform: f.case === 'upper' ? 'uppercase' : 'none', letterSpacing: f.tracking }}>
          Big <span style={{ color: c.accent }}>idea</span> here
        </span>
        <span className="text-[10px] opacity-80" style={{ fontFamily: fontCss(f.body, fonts), fontWeight: f.body_weight, color: c.muted }}>Captions and body text</span>
      </div>
      {children}
    </div>
  );
}

export function ThemeCard({ theme, fonts, logos, selected, onSelect, appearance, compact }) {
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={cn('pick group overflow-hidden text-left', selected && 'pick-on')}>
      <ThemeSwatch theme={theme} fonts={fonts} logos={logos} appearance={appearance} className={compact ? 'h-24' : 'h-32'}>
        {selected && <span className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-primary text-on-accent"><Check size={11} weight="bold" /></span>}
        <span className="absolute right-2 bottom-2 flex gap-1">{['light', 'dark'].filter((k) => theme.palettes?.[k]).map((k) => (
          <i key={k} title={k} className="h-3 w-3 rounded-full border border-black/20" style={{ background: theme.palettes[k].bg }} />))}</span>
      </ThemeSwatch>
      <div className="px-3 py-2">
        <div className="flex items-center gap-1.5 text-[13px] font-bold">{theme.label}{theme.custom && <span className="chip !py-0 text-[9px] uppercase">Yours</span>}</div>
        {!compact && <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-gray-400">{theme.description}</p>}
        <p className="mt-1 truncate text-[10px] text-gray-500">{theme.fonts?.display} · {theme.fonts?.body}</p>
      </div>
    </button>
  );
}

// --- voices ------------------------------------------------------------------------------------------------------------

// One sample at a time; the first play of a voice makes its sample (a few seconds).
export function useVoiceSample() {
  const audio = useRef(null);
  const [state, setState] = useState({ id: '', loading: false, error: '' });
  useEffect(() => { const a = new Audio(); a.onended = () => setState((s) => ({ ...s, id: '' })); audio.current = a; return () => { a.pause(); a.src = ''; }; }, []);
  const toggle = async (id) => {
    const a = audio.current;
    if (state.id === id) { a.pause(); setState({ id: '', loading: false, error: '' }); return; }
    a.pause();
    setState({ id, loading: true, error: '' });
    try {
      const r = await fetch(`/api/faceless/voices/${id}/sample`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The sample failed');
      a.src = URL.createObjectURL(await r.blob());
      await a.play();
      setState({ id, loading: false, error: '' });
    } catch (e) { setState({ id: '', loading: false, error: `${id}: ${e.message}` }); }
  };
  return { ...state, toggle };
}

export function VoiceCard({ voice, engines, selected, onSelect, sample }) {
  const installed = engines?.say?.voices;
  const needsDownload = voice.engine === 'say' && installed && !installed.includes(voice.voice);
  const ok = engines?.[voice.engine]?.ok && !needsDownload;
  const fallback = !ok && voice.fallback && engines?.[voice.fallback.engine]?.ok;
  const playing = sample.id === voice.id && !sample.loading;
  return (
    <div className={cn('pick flex items-start gap-3 p-3', selected && 'pick-on')}>
      <button type="button" disabled={needsDownload} onClick={() => sample.toggle(voice.id)} aria-label={`${playing ? 'Stop' : 'Hear'} ${voice.label}`} data-tip={playing ? 'Stop' : 'Hear this voice'}
        className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-on-accent transition-transform hover:scale-105">
        {sample.id === voice.id && sample.loading ? <Spinner size={14} /> : playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
      </button>
      <button type="button" disabled={needsDownload} onClick={onSelect} aria-pressed={selected} className="min-w-0 flex-1 text-left">
        <div className="flex flex-wrap items-center gap-x-2 text-[13px] font-bold">{voice.label}
          <span className="text-[11px] font-normal text-gray-500">{voice.accent} · {voice.gender}</span></div>
        <p className="mt-0.5 text-[11px] leading-snug text-gray-400">{voice.description}</p>
        {!ok && <p className={cn('mt-1 flex items-center gap-1 text-[10px]', fallback ? 'text-warn' : 'text-danger')}><Warning size={10} />
          {needsDownload ? `Download ${voice.voice} in macOS Accessibility → Spoken Content (Read & Speak on newer macOS)`
            : fallback ? `Neural voice not installed: uses Mac voice "${voice.fallback.voice}"` : 'No engine available on this computer'}</p>}
      </button>
      {selected && <Check size={14} weight="bold" className="mt-1 text-primary" />}
    </div>
  );
}

// --- the live player ---------------------------------------------------------------------------------------------------

const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** The faceless player in an iframe. Give it `post` (it loads that video's spec and narration) or `spec` (sent directly). */
export const LivePlayer = forwardRef(function LivePlayer({ post, spec, size, className, version, onTime }, ref) {
  const timeCb = useRef(onTime); timeCb.current = onTime;
  const frame = useRef(null);
  const [st, setSt] = useState({ t: 0, duration: 0, playing: false, ready: false, audio: false });
  const send = (m) => frame.current?.contentWindow?.postMessage({ type: 'faceless', ...m }, '*');
  useImperativeHandle(ref, () => ({ play: () => send({ cmd: 'play' }), pause: () => send({ cmd: 'pause' }), seek: (t) => send({ cmd: 'seek', t }), reload: () => send({ cmd: 'reload' }) }));
  useEffect(() => {
    const on = (e) => {
      if (e.source !== frame.current?.contentWindow || e.data?.type !== 'faceless-time') return;
      if (e.data.want === 'spec') { if (spec) send({ cmd: 'load', spec }); return; }
      setSt((s) => ({ ...s, ...e.data, ready: s.ready || !!e.data.ready }));
      timeCb.current?.(e.data.t);
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (spec) send({ cmd: 'load', spec }); }, [spec]);
  useEffect(() => { if (post && version) send({ cmd: 'reload' }); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [w, h] = (size || '1080x1920').split('x').map(Number);
  const src = post ? `/faceless/player/player.html?post=${encodeURIComponent(post)}` : '/faceless/player/player.html?embed=1';
  const track = useRef(null);
  const seekAt = (e) => { const r = track.current.getBoundingClientRect(); send({ cmd: 'seek', t: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * st.duration }); };
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="relative mx-auto w-full overflow-hidden rounded-xl bg-black shadow-card" style={{ aspectRatio: `${w} / ${h}`, maxHeight: '68vh' }}>
        <iframe ref={frame} title="Live preview" src={src} className="absolute inset-0 h-full w-full border-0" />
      </div>
      <div className="flex items-center gap-2.5">
        <button type="button" className="btn btn-sm btn-icon !w-8" onClick={() => send({ cmd: st.playing ? 'pause' : 'play' })} aria-label={st.playing ? 'Pause' : 'Play'} disabled={!st.ready}>
          {st.playing ? <Pause size={13} weight="fill" /> : <Play size={13} weight="fill" />}
        </button>
        <div ref={track} role="slider" tabIndex={0} aria-label="Preview position" aria-valuemin={0} aria-valuemax={st.duration} aria-valuenow={st.t}
          className="relative h-2 flex-1 cursor-pointer rounded-full bg-white/10" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seekAt(e); }}
          onPointerMove={(e) => { if (e.buttons & 1) seekAt(e); }}
          onKeyDown={(e) => { if (e.key === 'ArrowRight') send({ cmd: 'seek', t: st.t + 1 }); if (e.key === 'ArrowLeft') send({ cmd: 'seek', t: st.t - 1 }); }}>
          <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${st.duration ? (100 * st.t) / st.duration : 0}%` }} />
        </div>
        <span className="w-[74px] text-right font-mono text-[11px] text-gray-400">{fmtT(st.t)} / {fmtT(st.duration)}</span>
        <span data-tip={st.audio ? 'Playing the recorded narration' : 'No narration yet: timing is estimated. Record the voice to hear it.'}
          className={cn('grid h-6 w-6 place-items-center rounded-full', st.audio ? 'text-primary' : 'text-gray-500')}><SpeakerHigh size={13} /></span>
      </div>
    </div>
  );
});

export const SIZE_LABEL = { '1080x1920': '9:16 vertical', '1080x1350': '4:5 portrait', '1080x1080': '1:1 square', '1920x1080': '16:9 landscape' };
