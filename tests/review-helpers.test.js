// Pure helpers behind the video review screen: time formatting, note order, timeline lookups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtTime, pct, timeAt, sortNotes, openNotes, newestRender, cutNear, zoomAt, runAt, step, clock, describeReframe, clamp } from '../web/src/views/review/timeline.js';

test('fmtTime reads minutes, seconds and tenths without rounding up into the next second', () => {
  assert.equal(fmtTime(0), '0:00.0');
  assert.equal(fmtTime(7.24), '0:07.2');
  assert.equal(fmtTime(7.96), '0:07.9');
  assert.equal(fmtTime(59.99), '0:59.9');
  assert.equal(fmtTime(83.46), '1:23.4');
  assert.equal(fmtTime(-3), '0:00.0');
  assert.equal(fmtTime(null), 'whole video');
  assert.equal(fmtTime(undefined), 'whole video');
  assert.equal(clock(3.2, 11.8), '0:03.2 / 0:11.8');
});

test('pct and timeAt convert between pixels and time and stay inside the track', () => {
  assert.equal(pct(5, 10), 50);
  assert.equal(pct(20, 10), 100);
  assert.equal(pct(-1, 10), 0);
  assert.equal(pct(5, 0), 0);
  assert.equal(timeAt(150, 100, 200, 10), 2.5);
  assert.equal(timeAt(50, 100, 200, 10), 0);
  assert.equal(timeAt(900, 100, 200, 10), 10);
  assert.equal(timeAt(150, 100, 0, 10), 0);
});

test('notes read in order: whole-video first, then by time, then by when they were written', () => {
  const n = (id, t, at = '2026-01-01T00:00:00Z') => ({ id, t, created_at: at });
  const sorted = sortNotes([n('c', 9), n('g2', null, '2026-01-01T00:00:02Z'), n('a', 2), n('g1', null, '2026-01-01T00:00:01Z'), n('b', 2, '2026-01-01T00:00:05Z')]);
  assert.deepEqual(sorted.map((x) => x.id), ['g1', 'g2', 'a', 'b', 'c']);
  assert.deepEqual(openNotes([{ status: 'open' }, { status: 'done' }, { status: 'applied' }, { status: 'open' }]).length, 2);
});

test('the newest render is shown first', () => {
  assert.equal(newestRender({ draft: { exists: true, version: 5 }, final: { exists: true, version: 9 } }), 'final');
  assert.equal(newestRender({ draft: { exists: true, version: 9 }, final: { exists: true, version: 5 } }), 'draft');
  assert.equal(newestRender({ draft: { exists: true, version: 1 }, final: { exists: false } }), 'draft');
  assert.equal(newestRender({ draft: { exists: false }, final: { exists: true, version: 1 } }), 'final');
  assert.equal(newestRender({ draft: { exists: false }, final: { exists: false } }), null);
  assert.equal(newestRender(undefined), null);
});

test('timeline lookups find the cut, zoom and run at a time', () => {
  const runs = [{ n: 1, out_start: 0, out_end: 3.85 }, { n: 2, out_start: 3.85, out_end: 11.78 }];
  const cuts = [{ kind: 'start', at: 0, text: 'Hey' }, { kind: 'join', at: 3.85, text: 'Umm, wait' }, { kind: 'end', at: 11.78, text: '' }];
  const zooms = [{ start: 5, end: 7, scale: 1.2 }];
  assert.equal(cutNear(cuts, 3.7).text, 'Umm, wait');
  assert.equal(cutNear(cuts, 4.4), null, 'outside the window');
  assert.equal(cutNear(cuts, 4.2).kind, 'join', 'inside the window');
  assert.equal(cutNear(cuts, 0.1), null, 'start and end cuts are not joins');
  assert.equal(zoomAt(zooms, 6).scale, 1.2);
  assert.equal(zoomAt(zooms, 8), null);
  assert.equal(runAt(runs, 1).n, 1);
  assert.equal(runAt(runs, 3.85).n, 2, 'a boundary belongs to the run that starts there');
  assert.equal(runAt(runs, 99).n, 2, 'past the end is the last run');
  assert.equal(runAt([], 1), null);
  assert.equal(cutNear(undefined, 1), null);
});

test('step stays inside the video and clamp clamps', () => {
  assert.equal(step(5, 1, 10), 6);
  assert.equal(step(9.5, 2, 10), 9.999);
  assert.equal(step(0.5, -2, 10), 0);
  assert.equal(clamp(5, 0, 3), 3);
});

test('reframe is described in plain words', () => {
  assert.match(describeReframe({ mode: 'fit' }), /blurred/);
  assert.match(describeReframe({ mode: 'crop', focus_x: 0.02 }), /2% across/);
  assert.equal(describeReframe(null), '');
});
