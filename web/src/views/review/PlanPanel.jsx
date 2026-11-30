import React, { useEffect, useRef, useState } from 'react';
import { MusicNote, Scissors, Waveform, X } from '@phosphor-icons/react';
import { Spinner } from '../../ui.jsx';
import { fmtTime, fmtDb, bedLevel, describeReframe } from './timeline.js';
import BrollSection from './BrollPanel.jsx';

const Row = ({ onClick, tip, children }) => (
  <li><button type="button" onClick={onClick} data-tip={tip} className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[.06]">{children}</button></li>
);
const Time = ({ t }) => <span className="chip shrink-0 font-mono">{fmtTime(t)}</span>;
const Section = ({ title, children }) => <section className="space-y-1.5"><h3 className="eyebrow px-2.5">{title}</h3>{children}</section>;

// Music and effects: what the edit has, and quick changes without the editor agent. Changes go into the plan; a draft render lets you hear them.
function SoundSection({ sound, library, onSound, onSeek, onRenderDraft, locked, stale }) {
  const music = sound?.music;
  const tracks = (library?.items || []).filter((i) => i.kind === 'music' && !i.missing);
  const [vol, setVol] = useState(music?.volume_db ?? -12);
  const [track, setTrack] = useState(music?.track || '');
  const [duck, setDuck] = useState(music?.duck ?? true);
  const [saving, setSaving] = useState(false);
  const timer = useRef(0);
  useEffect(() => { setTrack(music?.track || ''); if (music) { setVol(music.volume_db); setDuck(music.duck); } }, [music?.volume_db, music?.track, music?.duck]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = async (patch) => { setSaving(true); try { await onSound(patch); } finally { setSaving(false); } };
  const slide = (v) => { setVol(v); clearTimeout(timer.current); timer.current = setTimeout(() => save({ music: { volume_db: v } }), 450); }; // wait for the slider to settle
  const empty = !tracks.length && !(library?.items || []).some((i) => i.kind === 'sfx');
  return (
    <Section title="Sound">
      {empty && !music && !sound?.sfx.length ? (
        <p className="px-2.5 text-xs leading-relaxed text-gray-500">The sound library is empty, so this edit has no music or effects. <a className="font-semibold underline" href="#/sounds">Add starter sounds</a> and plan the edit again, or add notes asking for music.</p>
      ) : (
        <div className="space-y-4 px-2.5">
          <div className="space-y-2.5">
            <label className="label">Music
              <select className="input" value={track} disabled={locked || saving} onChange={(e) => { setTrack(e.target.value); save({ music: e.target.value ? { track: e.target.value } : null }); }}>
                <option value="">No music</option>
                {tracks.map((t) => <option key={t.id} value={t.id}>{t.name}{t.mood ? ` · ${t.mood}` : ''}</option>)}
                {music && !tracks.some((t) => t.id === music.track) && <option value={music.track}>{music.name}</option>}
              </select>
            </label>
            {music && (
              <>
                <label className="label">
                  <span className="flex items-baseline justify-between">Level under the voice<span className="font-normal text-gray-400">{fmtDb(vol)} · {bedLevel(vol)}</span></span>
                  <input type="range" min={-24} max={-6} step={1} value={vol} disabled={locked} onChange={(e) => slide(Number(e.target.value))} aria-label="Music level in decibels" className="accent-[rgb(var(--c-accent))]" />
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[13px]"><input type="checkbox" className="accent-[rgb(var(--c-accent))]" checked={duck} disabled={locked} onChange={(e) => { setDuck(e.target.checked); save({ music: { duck: e.target.checked } }); }} />Dip under speech <span className="text-xs text-gray-500">(about 9 dB while someone talks)</span></label>
              </>
            )}
          </div>
          {sound?.sfx.length > 0 && (
            <div className="space-y-1">
              <div className="eyebrow">Effects · {sound.sfx.length}</div>
              <ul>
                {sound.sfx.map((e) => (
                  <li key={`${e.index}-${e.at}`} className="flex items-center gap-1">
                    <button type="button" onClick={() => onSeek(e.at)} data-tip="Jump to this effect" className="flex min-w-0 flex-1 items-start gap-3 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-white/[.06]">
                      <Time t={e.at} /><span className="min-w-0 text-[13px] leading-relaxed"><Waveform size={12} className="mr-1 inline" /><b>{e.name}</b>{e.note ? <span className="text-gray-300"> · {e.note}</span> : null}</span>
                    </button>
                    <button type="button" className="btn btn-sm btn-icon !w-7" disabled={locked || saving} onClick={() => save({ remove_sfx: [e.index] })} aria-label={`Remove ${e.name} at ${fmtTime(e.at)}`} data-tip="Remove this effect"><X size={12} /></button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 border-t border-white/10 pt-3">
            <button type="button" className={stale ? 'btn btn-primary btn-sm' : 'btn btn-sm'} disabled={locked || saving} onClick={onRenderDraft} data-tip="Render a draft so you can hear the change">{saving ? <Spinner size={12} /> : <MusicNote size={13} />}Render draft to hear it</button>
            <span className="text-[11px] text-gray-500">{saving ? 'Saving…' : stale ? 'Changed since the last render.' : 'Saved to the plan.'}</span>
          </div>
        </div>
      )}
    </Section>
  );
}

// What the edit is, in words: what stays, what was cut (quoted), the zooms, and the settings in effect.
export default function PlanPanel({ plan, onSeek, library, onSound, onRenderDraft, locked, stale, postKey, broll, time, onPlace, onBrollChanged }) {
  if (!plan) return null;
  const cuts = plan.cuts.filter((c) => c.text);
  return (
    <div className="space-y-5">
      {plan.summary && <p className="rounded-xl bg-white/[.05] px-3.5 py-3 text-[13px] leading-relaxed text-gray-300"><span className="mr-1.5 font-bold text-contrast">The editor’s plan</span>{plan.summary}</p>}
      <Section title={`Kept · ${plan.runs.length} ${plan.runs.length === 1 ? 'run' : 'runs'}`}>
        <ul>
          {plan.runs.map((r) => (
            <Row key={r.n} onClick={() => onSeek(r.out_start)} tip="Jump to the start of this run">
              <Time t={r.out_start} />
              <span className="min-w-0 text-[13px] leading-relaxed">{r.note && <b className="mr-1.5">{r.note}</b>}<span className="text-gray-300">{r.text}</span></span>
            </Row>
          ))}
        </ul>
      </Section>
      <Section title={`Cut · ${cuts.length}`}>
        {cuts.length ? (
          <ul>
            {cuts.map((c, i) => (
              <Row key={i} onClick={() => onSeek(c.at)} tip={c.kind === 'join' ? 'Jump to where this was cut out' : `Cut from the ${c.kind} of the clip`}>
                <span className="chip shrink-0"><Scissors size={10} />{c.kind === 'join' ? fmtTime(c.at) : c.kind}</span>
                <span className="min-w-0 text-[13px] italic leading-relaxed text-gray-300">“{c.text}”</span>
              </Row>
            ))}
          </ul>
        ) : <p className="px-2.5 text-xs text-gray-500">No spoken words were cut.</p>}
      </Section>
      {plan.zooms.length > 0 && (
        <Section title={`Zooms · ${plan.zooms.length}`}>
          <ul>
            {plan.zooms.map((z, i) => (
              <Row key={i} onClick={() => onSeek(z.start)} tip="Jump to this zoom">
                <Time t={z.start} /><span className="min-w-0 text-[13px] leading-relaxed"><b>×{z.scale}</b>{z.note ? <span className="text-gray-300"> · {z.note}</span> : null}</span>
              </Row>
            ))}
          </ul>
        </Section>
      )}
      <BrollSection postKey={postKey} plan={plan} library={broll} time={time} locked={locked} onSeek={onSeek} onPlace={onPlace} onLibraryChanged={onBrollChanged} />
      {plan.sound && <SoundSection sound={plan.sound} library={library} onSound={onSound} onSeek={onSeek} onRenderDraft={onRenderDraft} locked={locked} stale={stale} />}
      <Section title="Settings">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-2.5 text-[13px]">
          <dt className="text-gray-500">Output</dt><dd>{plan.output.width} × {plan.output.height} · {plan.output.fps} fps</dd>
          <dt className="text-gray-500">Framing</dt><dd>{describeReframe(plan.reframe)}</dd>
          <dt className="text-gray-500">Captions</dt><dd>{plan.captions.enabled ? `${plan.captions.words_per_chunk} words at a time${plan.captions.uppercase ? ', uppercase' : ''}, ${plan.captions.y_pct}% down` : 'Off'}</dd>
          <dt className="text-gray-500">Loudness</dt><dd>{plan.audio.loudnorm ? `Normalised to ${plan.audio.lufs} LUFS` : 'Left as recorded'}</dd>
        </dl>
      </Section>
      {plan.warnings?.length > 0 && <ul className="space-y-1 rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-3 text-xs leading-relaxed text-warn-ink">{plan.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
      <p className="px-2.5 text-[11px] leading-relaxed text-gray-500">To change the plan, add notes and apply them, or edit <code className="rounded bg-white/10 px-1">edit/edit.json</code> in the post folder.</p>
    </div>
  );
}
