// The pure parts of the browser's footage upload: file checks, sizes, topic suggestion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, checkAudioFile, checkBrollFile, parseTags, fmtSize, suggestTopic, today, VIDEO_EXT } from '../web/src/views/review/upload.js';
import { sfxNear, fmtDb, bedLevel, brollAt, shotLength } from '../web/src/views/review/timeline.js';

const f = (name, size = 1e6) => ({ name, size });

test('fmtSize is short and honest', () => {
  assert.equal(fmtSize(0), '0 B');
  assert.equal(fmtSize(999), '999 B');
  assert.equal(fmtSize(1536), '1.5 KB');
  assert.equal(fmtSize(42_000_000), '42 MB');
  assert.equal(fmtSize(4_200_000), '4.2 MB');
  assert.equal(fmtSize(3.2e9), '3.2 GB');
  assert.equal(fmtSize(undefined), '0 B');
});

test('checkFile explains the problem, and passes a good file', () => {
  assert.equal(checkFile(f('take.MOV'), 4096), '');
  for (const ext of VIDEO_EXT) assert.equal(checkFile(f(`a${ext}`), 4096), '', ext);
  assert.match(checkFile(f('notes.txt'), 4096), /not a video file type/);
  assert.match(checkFile(f('noextension'), 4096), /not a video file type/);
  assert.match(checkFile(f('empty.mp4', 0), 4096), /empty/);
  assert.match(checkFile(f('huge.mp4', 5 * 1024 ** 3), 4096), /limit is/);
  assert.equal(checkFile(f('big-but-ok.mp4', 3 * 1024 ** 3), 4096), '');
  assert.equal(checkFile(f('any.mp4', 9e12), 0), '', 'no limit known: the server decides');
  assert.match(checkFile(null, 4096), /Choose a video/);
});

test('a topic is suggested from the file name', () => {
  assert.equal(suggestTopic('my_Take-1.MOV'), 'My Take 1');
  assert.equal(suggestTopic('IMG_4521.mov'), 'IMG 4521');
  assert.equal(suggestTopic('launch.day.recap.mp4'), 'Launch day recap');
  assert.equal(suggestTopic('.mp4'), '');
  assert.equal(suggestTopic(''), '');
});

test('today is the local date as YYYY-MM-DD', () => {
  assert.equal(today(new Date(2026, 11, 3, 23, 59)), '2026-12-03');
  assert.equal(today(new Date(2026, 0, 9, 0, 1)), '2026-01-09');
});

test('audio files are checked against their kind', () => {
  const lim = { music_mb: 100, sfx_mb: 20 };
  assert.equal(checkAudioFile(f('rain.MP3', 3e6), 'music', lim), '');
  assert.equal(checkAudioFile(f('pop.wav', 1e5), 'sfx', lim), '');
  assert.match(checkAudioFile(f('clip.mp4'), 'music', lim), /not an audio file type/);
  assert.match(checkAudioFile(f('a.wav', 0), 'music', lim), /empty/);
  assert.match(checkAudioFile(f('big.wav', 30 * 1024 * 1024), 'sfx', lim), /limit for an effect/);
  assert.equal(checkAudioFile(f('big.wav', 30 * 1024 * 1024), 'music', lim), '', 'the same size is fine for music');
  assert.match(checkAudioFile(null, 'music', lim), /Choose an audio file/);
});

test('tags are shown as the server will keep them', () => {
  assert.deepEqual(parseTags('Calm,  Upbeat_Pop , calm, !!, x'), ['calm', 'upbeat-pop']);
  assert.deepEqual(parseTags(''), []);
  assert.deepEqual(parseTags(undefined), []);
});

test('sound helpers for the timeline and the volume label', () => {
  const sfx = [{ at: 3.85, name: 'Whoosh' }, { at: 9.8, name: 'Ding' }];
  assert.equal(sfxNear(sfx, 3.7).name, 'Whoosh');
  assert.equal(sfxNear(sfx, 5), null);
  assert.equal(sfxNear(undefined, 1), null);
  assert.equal(fmtDb(-12), '−12 dB');
  assert.deepEqual([-22, -14, -10, -6].map(bedLevel), ['barely there', 'quiet bed', 'clear bed', 'loud: may fight the voice']);
});

test('B-roll files are checked against their kind', () => {
  const lim = { image_mb: 25, video_mb: 300 };
  assert.equal(checkBrollFile(f('shot.PNG', 2e6), lim), '');
  assert.equal(checkBrollFile(f('demo.mov', 90e6), lim), '');
  assert.match(checkBrollFile(f('notes.pdf'), lim), /not a picture or video type/);
  assert.match(checkBrollFile(f('song.mp3'), lim), /not a picture or video type/);
  assert.match(checkBrollFile(f('a.png', 0), lim), /empty/);
  assert.match(checkBrollFile(f('huge.png', 30 * 1024 * 1024), lim), /limit for a picture/);
  assert.equal(checkBrollFile(f('big.mp4', 30 * 1024 * 1024), lim), '', 'the same size is fine for a clip');
  assert.match(checkBrollFile(null, lim), /Choose a picture/);
});

test('the B-roll shot on screen, and how long it lasts', () => {
  const shots = [{ name: 'A', out_start: 2, out_end: 4.04 }, { name: 'B', out_start: 6, out_end: 6.8 }];
  assert.equal(brollAt(shots, 3).name, 'A');
  assert.equal(brollAt(shots, 2).name, 'A', 'the start belongs to the shot');
  assert.equal(brollAt(shots, 4.04), null, 'the end does not');
  assert.equal(brollAt(shots, 5), null);
  assert.equal(brollAt(undefined, 1), null);
  assert.deepEqual(shots.map(shotLength), ['2.0s', '0.8s']);
});
