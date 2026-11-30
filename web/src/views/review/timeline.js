// Pure helpers for the video review screen. No React, no DOM: tested in tests/review-helpers.test.js.

export const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

/** 83.46 -> "1:23.5". Whole-video notes (null) read "whole video". */
export function fmtTime(t) {
  if (t === null || t === undefined) return 'whole video';
  const x = Math.max(0, Number(t) || 0);
  const m = Math.floor(x / 60);
  const s = Math.floor((x % 60) * 10 + 1e-6) / 10;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Position on a track of the given duration, as a 0..100 percentage. */
export const pct = (t, duration) => (duration > 0 ? clamp((t / duration) * 100, 0, 100) : 0);

/** Pointer x inside a track -> time. */
export const timeAt = (x, left, width, duration) => (width > 0 ? clamp(((x - left) / width) * duration, 0, duration) : 0);

/** Notes in the order a person reads them: whole-video notes first, then by time. */
export const sortNotes = (notes) => [...notes].sort((a, b) => (b.t === null) - (a.t === null) || (a.t ?? 0) - (b.t ?? 0) || a.created_at.localeCompare(b.created_at));

export const openNotes = (notes) => notes.filter((n) => n.status === 'open');

/** Which render the player shows first: the newest. Returns 'draft', 'final' or null. */
export function newestRender(renders) {
  const d = renders?.draft, f = renders?.final;
  if (d?.exists && f?.exists) return d.version >= f.version ? 'draft' : 'final';
  return d?.exists ? 'draft' : f?.exists ? 'final' : null;
}

/** The cut (if any) within `window` seconds of time t, so the timeline can say what was removed there. */
export function cutNear(cuts, t, window = 0.4) {
  return (cuts || []).filter((c) => c.kind === 'join').find((c) => Math.abs(c.at - t) <= window) || null;
}

/** The zoom active at time t, if any. */
export const zoomAt = (zooms, t) => (zooms || []).find((z) => t >= z.start && t <= z.end) || null;

/** The run (kept stretch of footage) playing at time t. */
export const runAt = (runs, t) => (runs || []).find((r) => t >= r.out_start && t < r.out_end) || (runs || []).at(-1) || null;

/** Step a time by delta seconds, staying inside the video. */
export const step = (t, delta, duration) => clamp(t + delta, 0, Math.max(0, duration - 0.001));

/** "0:03.2 / 0:11.8" */
export const clock = (t, duration) => `${fmtTime(t)} / ${fmtTime(duration)}`;

/** How a plan's reframe reads in a sentence. */
export function describeReframe(r) {
  if (!r) return '';
  return r.mode === 'fit' ? 'Whole frame over a blurred copy' : `Cropped to fill, centred ${Math.round(r.focus_x * 100)}% across`;
}

/** The sound effect (if any) within `window` seconds of time t. */
export const sfxNear = (sfx, t, window = 0.25) => (sfx || []).find((e) => Math.abs(e.at - t) <= window) || null;

/** "-12" -> "−12 dB" with a real minus sign; how loud a bed sits under the voice, in words. */
export const fmtDb = (db) => `${String(db).replace('-', '−')} dB`;
export function bedLevel(db) {
  if (db <= -18) return 'barely there';
  if (db <= -13) return 'quiet bed';
  if (db <= -9) return 'clear bed';
  return 'loud: may fight the voice';
}

/** The B-roll shot on screen at time t, if any. */
export const brollAt = (broll, t) => (broll || []).find((b) => t >= b.out_start && t < b.out_end) || null;

/** "3.0s" / "0.8s": how long a shot lasts. */
export const shotLength = (b) => `${(Math.round((b.out_end - b.out_start) * 10) / 10).toFixed(1)}s`;
