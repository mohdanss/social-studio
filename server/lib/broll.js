// B-roll: pictures and clips shown over the speaker. Each post has its own small library in <post folder>/broll/ (images and clips
// you upload, and screenshots of web pages you give a URL for), plus the placements in the edit plan. The editor only ever uses
// what is in the library: it never fetches anything itself.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { REPO_ROOT, httpError } from './paths.js';
import { checkPlan } from './edit-brief.js';
import { probeMedia, drainRequest, streamToFile } from './media.js';
import { edited, dirOf, relOf, editDir, assertIdle, needPlan, locate, readJson } from './video-edit.js';

export const BROLL_LIMITS = { image: 25 * 1024 ** 2, video: 300 * 1024 ** 2, video_seconds: 120 };
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SHOT_TIMEOUT_MS = 90000;

const brollDir = (post) => path.join(dirOf(post), 'broll');
const catalogFile = (post) => path.join(brollDir(post), 'assets.json');
function readCatalog(post) {
  const d = readJson(catalogFile(post));
  return { version: 1, assets: (Array.isArray(d?.assets) ? d.assets : []).filter((a) => a && ID_RE.test(String(a.id)) && ['image', 'video'].includes(a.kind)) };
}
function writeCatalog(post, cat) {
  fs.mkdirSync(brollDir(post), { recursive: true });
  const tmp = `${catalogFile(post)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cat, null, 2) + '\n');
  fs.renameSync(tmp, catalogFile(post));
}

function cleanName(n) {
  const t = String(n ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw httpError(400, 'Give it a short name.');
  if (t.length > 60) throw httpError(400, 'Keep the name to 60 characters or fewer.');
  return t;
}
function cleanDescription(d) {
  const t = String(d ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < 3) throw httpError(400, 'Say what it shows (for example "the pricing page"). The editor decides where to use it from this.');
  if (t.length > 200) throw httpError(400, 'Keep the description to 200 characters or fewer.');
  return t;
}
function slug(name, taken) {
  const base = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'asset').padEnd(2, 'x');
  let id = base, n = 1;
  while (taken.has(id)) id = `${base}-${++n}`;
  return id;
}

// The plan's placements that use an asset, so deleting it cannot silently break a plan.
function usedBy(post, assetId) {
  const plan = readJson(path.join(editDir(post), 'edit.json'));
  return (plan?.broll || []).filter((b) => b.asset === assetId).length;
}

export function listBroll(id) {
  const post = edited(id);
  const cat = readCatalog(post);
  const plan = readJson(path.join(editDir(post), 'edit.json'));
  return { assets: cat.assets.map((a) => ({ ...a, missing: !fs.existsSync(path.join(dirOf(post), a.file)), used: usedBy(post, a.id) })), wanted: plan?.broll_wanted || [],
    limits: { image_mb: BROLL_LIMITS.image / 1024 ** 2, video_mb: BROLL_LIMITS.video / 1024 ** 2, video_seconds: BROLL_LIMITS.video_seconds } };
}

// --- adding ----------------------------------------------------------------------------------------------------------

export async function addBroll(id, req, { file, name, description } = {}) {
  const post = edited(id);
  const length = Number(req.headers?.['content-length']);
  let part = '';
  try {
    const ext = path.extname(String(file || '')).toLowerCase();
    const kind = IMAGE_EXT.has(ext) ? 'image' : VIDEO_EXT.has(ext) ? 'video' : null;
    if (!kind) throw httpError(400, `That is not a picture or video type. Use ${[...IMAGE_EXT, ...VIDEO_EXT].join(', ')}.`);
    const meta = { name: cleanName(name), description: cleanDescription(description) };
    part = path.join(brollDir(post), `.upload-${crypto.randomBytes(4).toString('hex')}.part`);
    fs.mkdirSync(brollDir(post), { recursive: true });
    const bytes = await streamToFile(req, part, BROLL_LIMITS[kind]);
    const probe = probeMedia(part);
    if (!probe.video) throw httpError(400, `That file is not a ${kind} the editor can read.`);
    if (kind === 'video' && probe.duration > BROLL_LIMITS.video_seconds) throw httpError(400, `A B-roll clip is ${BROLL_LIMITS.video_seconds} seconds at most; this is ${Math.round(probe.duration)}. Trim it first.`);
    if (kind === 'video' && probe.duration < 0.8) throw httpError(400, 'That clip is shorter than a second: too short to show.');
    const cat = readCatalog(post);
    const aid = slug(meta.name, new Set(cat.assets.map((a) => a.id)));
    const rel = `broll/${aid}${ext}`;
    fs.renameSync(part, path.join(dirOf(post), rel));
    part = '';
    const asset = { id: aid, kind, file: rel, name: meta.name, description: meta.description, source: 'upload', url: '', width: probe.width, height: probe.height,
      duration: kind === 'video' ? Math.round(probe.duration * 10) / 10 : null, size_mb: Math.round(bytes / 1e5) / 10, added: new Date().toLocaleDateString('en-CA') };
    writeCatalog(post, { ...cat, assets: [...cat.assets, asset] });
    return asset;
  } catch (e) {
    await drainRequest(req, length);
    throw e;
  } finally {
    if (part) fs.rmSync(part, { force: true });
  }
}

export function cleanUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text.length > 2000) throw httpError(400, 'Paste the address of the page to capture.');
  let u;
  try { u = new URL(text); } catch { throw httpError(400, 'That does not look like a web address. Start it with https://'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw httpError(400, 'Only http and https addresses can be captured.');
  if (u.username || u.password) throw httpError(400, 'Leave the username and password out of the address.');
  return u.href;
}

// Capture a web page the person pointed at. The address is passed as an argument (never through a shell) and only http(s) is allowed.
export async function captureBroll(id, { url, name, description, selector, full_page: fullPage } = {}) {
  const post = edited(id);
  const href = cleanUrl(url);
  const sel = String(selector || '').trim();
  if (sel.length > 200 || /[\n\r]/.test(sel)) throw httpError(400, 'That element selector is not valid.');
  fs.mkdirSync(brollDir(post), { recursive: true });
  const part = path.join(brollDir(post), `.capture-${crypto.randomBytes(4).toString('hex')}.png`);
  try {
    const args = ['tools/capture.py', href, '--out', part, ...(sel ? ['--selector', sel] : []), ...(fullPage ? ['--full-page'] : [])];
    const result = await new Promise((resolve) => {
      const child = spawn('python3', args, { cwd: REPO_ROOT, env: process.env });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ code: -1, out, err: 'The page took too long to capture.' }); }, SHOT_TIMEOUT_MS);
      child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    });
    if (result.code !== 0) throw httpError(400, (result.err.trim().split('\n').pop() || 'The page could not be captured.').slice(0, 300));
    let info; try { info = JSON.parse(result.out.trim().split('\n').pop()); } catch { throw httpError(500, 'The capture finished but its result could not be read.'); }
    const title = String(info.title || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const aName = cleanName(name || title || new URL(href).hostname);
    const desc = cleanDescription(description || `Screenshot of ${title || new URL(href).hostname}`);
    const cat = readCatalog(post);
    const aid = slug(aName, new Set(cat.assets.map((a) => a.id)));
    const rel = `broll/${aid}.png`;
    fs.renameSync(part, path.join(dirOf(post), rel));
    const asset = { id: aid, kind: 'image', file: rel, name: aName, description: desc, source: 'screenshot', url: info.url || href, width: info.width, height: info.height, duration: null,
      added: new Date().toLocaleDateString('en-CA') };
    writeCatalog(post, { ...cat, assets: [...cat.assets, asset] });
    return asset;
  } finally {
    fs.rmSync(part, { force: true });
  }
}

// --- change, remove, serve -------------------------------------------------------------------------------------------

export function updateBroll(id, assetId, patch = {}) {
  const post = edited(id);
  const cat = readCatalog(post);
  const a = cat.assets.find((x) => x.id === assetId);
  if (!a) throw httpError(404, 'No such B-roll');
  if (patch.name !== undefined) a.name = cleanName(patch.name);
  if (patch.description !== undefined) a.description = cleanDescription(patch.description);
  writeCatalog(post, cat);
  return a;
}

export function deleteBroll(id, assetId) {
  const post = edited(id);
  const cat = readCatalog(post);
  const a = cat.assets.find((x) => x.id === assetId);
  if (!a) throw httpError(404, 'No such B-roll');
  const n = usedBy(post, assetId);
  if (n) throw httpError(409, `“${a.name}” is used ${n === 1 ? 'once' : `${n} times`} in the edit. Remove ${n === 1 ? 'that shot' : 'those shots'} from the plan first.`);
  assertIdle(post);
  fs.rmSync(path.join(dirOf(post), a.file), { force: true });
  writeCatalog(post, { ...cat, assets: cat.assets.filter((x) => x.id !== assetId) });
  return { ok: true };
}

export function brollFile(id, assetId) {
  const post = edited(id);
  const a = readCatalog(post).assets.find((x) => x.id === assetId);
  if (!a) return null;
  const abs = path.resolve(dirOf(post), a.file);
  return abs.startsWith(path.resolve(brollDir(post)) + path.sep) && fs.existsSync(abs) ? abs : null;
}

// --- the plan's placements -------------------------------------------------------------------------------------------

const SHOT_KEYS = ['duration', 'mode', 'position', 'fit', 'motion', 'note'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Add, change or remove B-roll shots in the plan without the editor agent. `add.at_output` is a moment in the video the person is
// watching (seconds); it is converted to the footage's own time. A change that does not pass the plan check puts the plan back.
export function setBroll(id, { add, remove, update, dismiss_wanted: dismiss } = {}) {
  const post = edited(id); assertIdle(post);
  needPlan(post);
  const file = path.join(editDir(post), 'edit.json');
  const before = fs.readFileSync(file, 'utf8');
  const plan = JSON.parse(before);
  plan.broll = [...(plan.broll || [])];
  if (remove !== undefined) {
    if (!Array.isArray(remove) || !remove.every((n) => Number.isInteger(n) && n >= 0)) throw httpError(400, 'remove must be a list of shot numbers');
    const drop = new Set(remove);
    plan.broll = plan.broll.filter((_, i) => !drop.has(i));
  }
  if (update !== undefined) {
    if (!update || !Number.isInteger(update.index) || !plan.broll[update.index]) throw httpError(400, 'update.index must be the number of a shot in the plan');
    plan.broll[update.index] = { ...plan.broll[update.index], ...Object.fromEntries(Object.entries(update).filter(([k]) => SHOT_KEYS.includes(k))) };
  }
  if (add !== undefined) {
    if (!add || typeof add.asset !== 'string' || !num(add.at_output) || add.at_output < 0) throw httpError(400, 'add needs an asset and at_output: the moment (in seconds) to show it');
    const w = locate(post, [add.at_output])[0];
    if (!w) throw httpError(409, 'The edit plan could not be read to find that moment.');
    plan.broll.push({ asset: add.asset, start: w.source_time, duration: num(add.duration) ? add.duration : 3, ...Object.fromEntries(Object.entries(add).filter(([k]) => SHOT_KEYS.includes(k) && k !== 'duration')) });
  }
  if (dismiss !== undefined) {
    if (!Array.isArray(dismiss) || !dismiss.every((n) => Number.isInteger(n) && n >= 0)) throw httpError(400, 'dismiss_wanted must be a list of numbers');
    const drop = new Set(dismiss);
    plan.broll_wanted = (plan.broll_wanted || []).filter((_, i) => !drop.has(i));
  }
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + '\n');
  const gate = checkPlan(relOf(post));
  const after = gate.ok ? readJson(file) : null;
  if (!gate.ok || (add !== undefined && (after?.broll || []).length < plan.broll.length)) { // a shot the check had to drop is a shot that was not added
    fs.writeFileSync(file, before);
    const why = gate.ok ? 'it does not fit there: it must be inside footage that is kept, at least 1 second in, not overlap another shot, and be 0.8 seconds or longer' : (gate.out.split('\n').find((l) => l.startsWith('- ')) || '').replace(/^- /, '');
    throw httpError(400, `That shot could not be placed${why ? `: ${why}` : '.'}`);
  }
  return { ok: true };
}
