// The sound library: music beds and effects the video editor can use. Files live in audio/music/ and audio/sfx/ with a catalog,
// audio/library.json, which tools/audio_lib.py reads too (the editor agent chooses from it by tags and mood).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { db } from './db.js';
import { CONTENT, REPO_ROOT, httpError } from './paths.js';
import { probeMedia, drainRequest, streamToFile } from './media.js';

export const AUDIO_LIMITS = { music: 100 * 1024 ** 2, sfx: 20 * 1024 ** 2 };
const SFX_MAX_SECONDS = 15, MUSIC_MIN_SECONDS = 3, MUSIC_MAX_SECONDS = 20 * 60;
const AUDIO_EXT = new Set(['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.flac']);
const KINDS = ['music', 'sfx'];
const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const audioDir = () => process.env.SOCIAL_AUDIO_DIR || path.join(REPO_ROOT, 'audio'); // read on every call: the tests point it elsewhere

function readLibrary() {
  let lib = {};
  try { lib = JSON.parse(fs.readFileSync(path.join(audioDir(), 'library.json'), 'utf8')); } catch { /* none yet */ }
  return { version: 1, items: (Array.isArray(lib.items) ? lib.items : []).filter((i) => i && ID_RE.test(String(i.id)) && KINDS.includes(i.kind)) };
}
function writeLibrary(lib) {
  fs.mkdirSync(audioDir(), { recursive: true });
  const tmp = path.join(audioDir(), 'library.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(lib, null, 2) + '\n');
  fs.renameSync(tmp, path.join(audioDir(), 'library.json'));
}

const exists = (i) => fs.existsSync(path.join(audioDir(), i.file));

function starterStatus() {
  const r = spawnSync('python3', ['tools/make_sounds.py', '--status'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30000, env: process.env });
  try { return JSON.parse(r.stdout); } catch { return { starters: [], missing: [] }; }
}

export function listSounds() {
  const lib = readLibrary();
  const st = starterStatus();
  return { items: lib.items.map((i) => ({ ...i, missing: !exists(i) })), starters_missing: st.missing, starters_total: st.starters.length,
    limits: { music_mb: AUDIO_LIMITS.music / 1024 ** 2, sfx_mb: AUDIO_LIMITS.sfx / 1024 ** 2, sfx_max_seconds: SFX_MAX_SECONDS } };
}

export function createStarters() {
  const r = spawnSync('python3', ['tools/make_sounds.py'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 120000, env: process.env });
  if (r.status !== 0) throw httpError(500, `The starter sounds could not be made: ${(r.stderr || r.stdout || 'unknown error').trim().split('\n').pop()}`);
  try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch { return { made: [] }; }
}

// --- validation ------------------------------------------------------------------------------------------------------

export function cleanTags(raw) {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(',');
  const tags = [...new Set(list.map((t) => String(t).trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')).filter((t) => t.length >= 2 && t.length <= 24))];
  if (!tags.length) throw httpError(400, 'Add at least one tag (for example: calm, upbeat, whoosh). The editor chooses sounds by their tags.');
  if (tags.length > 10) throw httpError(400, 'Use 10 tags at most.');
  return tags;
}
function cleanName(name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) throw httpError(400, 'Give the sound a name.');
  if (n.length > 60) throw httpError(400, 'Keep the name to 60 characters or fewer.');
  return n;
}
function cleanLicense(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < 3) throw httpError(400, 'Say where this sound is from and what its licence allows (for example "Pixabay, free for commercial use"). Anything you publish carries it.');
  if (t.length > 300) throw httpError(400, 'Keep the licence note to 300 characters or fewer.');
  return t;
}
const cleanMood = (m) => String(m ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);

function slug(name, taken) {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'sound').padEnd(2, 'x');
  let id = base, n = 1;
  while (taken.has(id)) id = `${base}-${++n}`;
  return id;
}

// --- add, change, remove ---------------------------------------------------------------------------------------------

// Receive raw audio bytes (the request body). Nothing is kept unless the file turns out to be sound of a sensible length.
export async function addSound(req, { file, kind, name, tags, license, mood } = {}) {
  const length = Number(req.headers?.['content-length']);
  let part = '';
  try {
    if (!KINDS.includes(kind)) throw httpError(400, 'Choose whether this is music or a sound effect.');
    const ext = path.extname(String(file || '')).toLowerCase();
    if (!AUDIO_EXT.has(ext)) throw httpError(400, `That is not an audio file type. Use one of: ${[...AUDIO_EXT].join(', ')}.`);
    const meta = { name: cleanName(name), tags: cleanTags(tags), license: cleanLicense(license), mood: cleanMood(mood) };
    part = path.join(audioDir(), kind, `.upload-${crypto.randomBytes(4).toString('hex')}.part`);
    fs.mkdirSync(path.dirname(part), { recursive: true });
    const bytes = await streamToFile(req, part, AUDIO_LIMITS[kind]);
    const probe = probeMedia(part);
    if (probe.video) throw httpError(400, 'That is a video file. Upload audio only.');
    if (!probe.audio) throw httpError(400, 'That file has no audio the editor can read.');
    if (kind === 'sfx' && probe.duration > SFX_MAX_SECONDS) throw httpError(400, `A sound effect is ${SFX_MAX_SECONDS} seconds at most; this is ${probe.duration.toFixed(0)}. Upload it as music if it is a track.`);
    if (kind === 'music' && (probe.duration < MUSIC_MIN_SECONDS || probe.duration > MUSIC_MAX_SECONDS)) throw httpError(400, `Music should be ${MUSIC_MIN_SECONDS} seconds to ${MUSIC_MAX_SECONDS / 60} minutes long; this is ${probe.duration.toFixed(0)} seconds.`);
    const lib = readLibrary();
    const id = slug(meta.name, new Set(lib.items.map((i) => i.id)));
    const rel = `${kind}/${id}${ext}`;
    fs.renameSync(part, path.join(audioDir(), rel));
    part = '';
    const item = { id, kind, file: rel, name: meta.name, tags: meta.tags, mood: meta.mood, duration: Math.round(probe.duration * 10) / 10, bpm: null, loop: kind === 'music',
      license: meta.license, source: 'uploaded', added: new Date().toLocaleDateString('en-CA'), size_mb: Math.round(bytes / 1e5) / 10 };
    writeLibrary({ ...lib, items: [...lib.items, item] });
    return item;
  } catch (e) {
    await drainRequest(req, length);
    throw e;
  } finally {
    if (part) fs.rmSync(part, { force: true });
  }
}

export function updateSound(id, patch = {}) {
  const lib = readLibrary();
  const item = lib.items.find((i) => i.id === id);
  if (!item) throw httpError(404, 'No such sound');
  if (patch.name !== undefined) item.name = cleanName(patch.name);
  if (patch.tags !== undefined) item.tags = cleanTags(patch.tags);
  if (patch.mood !== undefined) item.mood = cleanMood(patch.mood);
  if (patch.license !== undefined) item.license = cleanLicense(patch.license);
  writeLibrary(lib);
  return item;
}

// The posts whose edit plan uses a sound, so deleting it cannot silently break a plan.
export function soundUsage(id) {
  const used = [];
  for (const r of db.prepare("SELECT platform, product, folder, topic FROM posts WHERE type = 'edited-video' AND status != 'archived'").all()) {
    try {
      const plan = JSON.parse(fs.readFileSync(path.join(CONTENT, r.platform, r.product, r.folder, 'edit', 'edit.json'), 'utf8'));
      if (plan.audio?.music === id || plan.audio?.music?.track === id || (plan.audio?.sfx || []).some((e) => e.sound === id)) used.push(r.topic || `${r.platform}/${r.product}/${r.folder}`);
    } catch { /* no plan */ }
  }
  return used;
}

export function deleteSound(id) {
  const lib = readLibrary();
  const item = lib.items.find((i) => i.id === id);
  if (!item) throw httpError(404, 'No such sound');
  const used = soundUsage(id);
  if (used.length) throw httpError(409, `“${item.name}” is used by ${used.length === 1 ? 'the edit' : `${used.length} edits`}: ${used.slice(0, 3).join(', ')}${used.length > 3 ? '…' : ''}. Take it out of ${used.length === 1 ? 'that plan' : 'those plans'} first.`);
  fs.rmSync(path.join(audioDir(), item.file), { force: true });
  writeLibrary({ ...lib, items: lib.items.filter((i) => i.id !== id) });
  return { ok: true };
}

export function soundFile(id) {
  const item = readLibrary().items.find((i) => i.id === id);
  if (!item) return null;
  const abs = path.resolve(audioDir(), item.file);
  return abs.startsWith(path.resolve(audioDir()) + path.sep) && fs.existsSync(abs) ? abs : null;
}
