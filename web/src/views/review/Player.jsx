import React, { useCallback, useEffect, useRef, useState } from 'react';
import { NotePencil, Pause, Play, SpeakerHigh, SpeakerSlash, Warning } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { brollAt, clock, cutNear, fmtTime, pct, runAt, sfxNear, step, timeAt, zoomAt } from './timeline.js';

const isTyping = (el) => !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
const RATES = [1, 0.5, 1.5];

// The strip under the video: kept runs, the cuts between them (with what was removed), zooms, note pins and the playhead.
function Timeline({ duration, plan, notes, time, selectedId, onSeek, onSelectNote }) {
  const track = useRef(null);
  const [hover, setHover] = useState(null); // { t, x }
  const at = (e) => { const r = track.current.getBoundingClientRect(); return { t: timeAt(e.clientX, r.left, r.width, duration), x: e.clientX - r.left }; };
  const joins = (plan?.cuts || []).filter((c) => c.kind === 'join');
  const cut = hover ? cutNear(plan?.cuts, hover.t, Math.max(0.25, duration * 0.02)) : null;
  const zoom = hover ? zoomAt(plan?.zooms, hover.t) : null;
  const shot = hover ? brollAt(plan?.broll, hover.t) : null;
  const fx = hover ? sfxNear(plan?.sound?.sfx, hover.t, Math.max(0.2, duration * 0.015)) : null;
  const pins = (notes || []).filter((n) => n.t !== null && n.status !== 'done');

  return (
    <div className="select-none">
      <div className="relative pt-5">
        {/* note pins sit above the track and can be clicked */}
        <div className="absolute inset-x-0 top-0 h-5">
          {pins.map((n) => (
            <button key={n.id} type="button" onClick={() => onSelectNote(n)} data-tip={`${fmtTime(n.t)}  ${n.text}`} aria-label={`Note at ${fmtTime(n.t)}`}
              style={{ left: `${pct(n.t, duration)}%` }}
              className={cn('absolute top-0.5 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-dark transition-transform hover:scale-125', n.status === 'applied' ? 'bg-primary' : 'bg-warn', selectedId === n.id && 'ring-2 ring-contrast')} />
          ))}
        </div>
        <div ref={track} role="slider" tabIndex={0} aria-label="Video position" aria-valuemin={0} aria-valuemax={Math.round(duration * 10) / 10} aria-valuenow={Math.round(time * 10) / 10} aria-valuetext={clock(time, duration)}
          className="relative h-10 cursor-pointer touch-none overflow-hidden rounded-md bg-white/[.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onSeek(at(e).t); }}
          onPointerMove={(e) => { const p = at(e); setHover(p); if (e.buttons & 1) onSeek(p.t); }}
          onPointerLeave={() => setHover(null)}>
          {(plan?.runs || []).map((r, i) => (
            <div key={r.n} className={cn('absolute inset-y-0', i % 2 ? 'bg-white/[.13]' : 'bg-white/[.2]')} style={{ left: `${pct(r.out_start, duration)}%`, width: `${pct(r.out_end - r.out_start, duration)}%` }} />
          ))}
          {(plan?.zooms || []).map((z, i) => (
            <div key={i} className="absolute bottom-0 h-2 rounded-sm bg-primary/70" style={{ left: `${pct(z.start, duration)}%`, width: `${pct(z.end - z.start, duration)}%` }} />
          ))}
          {(plan?.broll || []).map((b) => <div key={`${b.index}-${b.out_start}`} className="absolute top-0 h-1.5 rounded-b-sm bg-primary/60" style={{ left: `${pct(b.out_start, duration)}%`, width: `${pct(b.out_end - b.out_start, duration)}%` }} />)}
          {(plan?.sound?.sfx || []).map((e) => <div key={`${e.index}-${e.at}`} className="absolute top-2.5 h-2 w-2 -translate-x-1/2 rotate-45 bg-contrast/80" style={{ left: `${pct(e.at, duration)}%` }} />)}
          {joins.map((c, i) => <div key={i} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-warn" style={{ left: `${pct(c.at, duration)}%` }} />)}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-contrast" style={{ left: `${pct(time, duration)}%` }}>
            <span className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-contrast" />
          </div>
        </div>
        {hover && (
          <div className="pointer-events-none absolute top-[58px] z-10 max-w-[260px] -translate-x-1/2 rounded-md bg-chrome px-2.5 py-1.5 text-xs font-semibold leading-snug text-chrome-fg shadow-card ring-1 ring-chrome-fg/15"
            style={{ left: Math.min(Math.max(hover.x, 70), (track.current?.clientWidth || 300) - 70) }}>
            {fmtTime(hover.t)}
            {zoom && <span className="block font-normal text-chrome-fg/70">Zoom ×{zoom.scale}{zoom.note ? `: ${zoom.note}` : ''}</span>}
            {shot && <span className="block font-normal text-chrome-fg/70">B-roll: {shot.name} ({shot.mode === 'card' ? 'card' : 'full frame'})</span>}
            {fx && <span className="block font-normal text-chrome-fg/70">Sound effect: {fx.name}{fx.note ? ` (${fx.note})` : ''}</span>}
            {cut && <span className="block font-normal text-chrome-fg/70">Cut here{cut.text ? `: “${cut.text}”` : ''}</span>}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500" aria-hidden>
        <span className="flex items-center gap-1.5"><i className="h-3 w-0.5 bg-warn" />Cut</span>
        <span className="flex items-center gap-1.5"><i className="h-1.5 w-4 rounded-sm bg-primary/70" />Zoom</span>
        {(plan?.broll || []).length > 0 && <span className="flex items-center gap-1.5"><i className="h-1.5 w-4 rounded-sm bg-primary/60" />B-roll</span>}
        {(plan?.sound?.sfx || []).length > 0 && <span className="flex items-center gap-1.5"><i className="h-2 w-2 rotate-45 bg-contrast/80" />Effect</span>}
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-warn" />Note</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-primary" />Applied</span>
        {plan?.sound?.music && <span className="flex items-center gap-1.5" data-tip={`Music under the whole video: ${plan.sound.music.name}`}>♪ {plan.sound.music.name}</span>}
      </div>
    </div>
  );
}

export default function Player({ videoRef, src, aspect, plan, notes, selectedId, onSelectNote, onTime, onAddNote, noteDisabled }) {
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(plan?.duration || 0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [failed, setFailed] = useState(false);
  const resume = useRef(0); // where we were, so switching between draft and final keeps the place

  // A smooth playhead: the video only reports its time a few times a second, so follow it every frame while it plays.
  useEffect(() => {
    if (!playing) return undefined;
    let id;
    const tick = () => { if (videoRef.current) setTime(videoRef.current.currentTime); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, videoRef]);

  const seek = useCallback((t) => {
    const v = videoRef.current; if (!v) return;
    v.currentTime = Math.min(Math.max(0, t), Math.max(0, (v.duration || duration) - 0.001));
    setTime(v.currentTime); onTime(v.currentTime);
  }, [videoRef, duration, onTime]);
  const toggle = useCallback(() => { const v = videoRef.current; if (!v) return; if (v.paused) v.play().catch(() => {}); else v.pause(); }, [videoRef]);

  useEffect(() => {
    const k = (e) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const v = videoRef.current; if (!v) return;
      const d = v.duration || duration;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(step(v.currentTime, e.shiftKey ? -0.1 : -1, d)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); seek(step(v.currentTime, e.shiftKey ? 0.1 : 1, d)); }
      else if (e.key === ',') { v.pause(); seek(step(v.currentTime, -1 / 30, d)); }
      else if (e.key === '.') { v.pause(); seek(step(v.currentTime, 1 / 30, d)); }
      else if ((e.key === 'n' || e.key === 'N') && !noteDisabled) { e.preventDefault(); onAddNote(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [videoRef, duration, toggle, seek, onAddNote, noteDisabled]);

  // Notes and the plan panel ask the video to move by setting currentTime; 'seeked' keeps our readout in step with it.
  const run = runAt(plan?.runs, time);
  const zoom = zoomAt(plan?.zooms, time);
  const onShot = brollAt(plan?.broll, time);

  return (
    <div className="space-y-3">
      <div className="flex justify-center rounded-xl border border-white/10 bg-black shadow-card">
        <div className="relative w-full" style={{ height: 'clamp(300px, calc(100vh - 430px), 720px)', maxWidth: '100%' }}>
          {failed ? (
            <div role="alert" className="grid h-full place-items-center p-6 text-center text-sm text-gray-300"><span className="flex items-center gap-2"><Warning size={16} className="text-warn" />This render could not be played. Render it again.</span></div>
          ) : (
            <video key={src} ref={videoRef} src={src} playsInline preload="auto" muted={muted} className="h-full w-full cursor-pointer object-contain" onClick={toggle}
              onLoadedMetadata={(e) => { setDuration(e.currentTarget.duration || plan?.duration || 0); e.currentTarget.playbackRate = rate; if (resume.current > 0) e.currentTarget.currentTime = Math.min(resume.current, e.currentTarget.duration - 0.05); setFailed(false); }}
              onTimeUpdate={(e) => { resume.current = e.currentTarget.currentTime; onTime(e.currentTarget.currentTime); }}
              onSeeked={(e) => { setTime(e.currentTarget.currentTime); onTime(e.currentTarget.currentTime); }}
              onPlay={() => setPlaying(true)} onPause={(e) => { setPlaying(false); setTime(e.currentTarget.currentTime); onTime(e.currentTarget.currentTime); }}
              onEnded={() => setPlaying(false)} onError={() => setFailed(true)} />
          )}
          {!failed && !playing && (
            <button type="button" onClick={toggle} aria-label="Play" className="absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-chrome-fg backdrop-blur-sm transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><Play size={24} weight="fill" /></button>
          )}
          {!failed && (run?.note || zoom || onShot) && (
            <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
              {run?.note && <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-chrome-fg backdrop-blur-sm">{run.note}</span>}
              {zoom && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-on-accent">Zoom ×{zoom.scale}</span>}
              {onShot && <span className="rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-chrome-fg backdrop-blur-sm">B-roll: {onShot.name}</span>}
            </div>
          )}
        </div>
      </div>

      <Timeline duration={duration || plan?.duration || 0} plan={plan} notes={notes} time={time} selectedId={selectedId} onSeek={(t) => { videoRef.current?.pause(); seek(t); }} onSelectNote={onSelectNote} />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-icon" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} data-tip={playing ? 'Pause (Space)' : 'Play (Space)'}>{playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}</button>
        <span className="min-w-[110px] font-mono text-xs tabular-nums text-gray-300" aria-live="off">{clock(time, duration || plan?.duration || 0)}</span>
        <span className="flex-1" />
        <button type="button" className="btn btn-sm" onClick={() => { const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; setRate(next); if (videoRef.current) videoRef.current.playbackRate = next; }} data-tip="Playback speed">{rate}×</button>
        <button type="button" className="btn btn-sm btn-icon !w-7" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} data-tip={muted ? 'Unmute' : 'Mute'}>{muted ? <SpeakerSlash size={14} /> : <SpeakerHigh size={14} />}</button>
        <button type="button" className="btn btn-sm" onClick={onAddNote} disabled={noteDisabled} data-tip="Pause and write a note at this moment (N)"><NotePencil size={14} />Note here</button>
      </div>
      <p className="text-[11px] leading-relaxed text-gray-500">Space plays and pauses · ← → jump 1s (Shift: 0.1s) · , . step a frame · N adds a note at this moment</p>
    </div>
  );
}
