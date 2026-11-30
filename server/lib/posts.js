// Posts: folders under content/<platform>/<product>/<date>/ are the truth; SQLite is an index of them.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { CONTENT, FOLDER_RE, SLUG_RE, assertSlug, httpError } from './paths.js';
import { listPlatforms, listProducts, listPostTypes, resolveFormat } from './context.js';

export const STATUSES = ['idea', 'drafting', 'draft', 'approved', 'scheduled', 'posted', 'archived'];
const META_FIELDS = ['uuid', 'type', 'format', 'topic', 'angle', 'status', 'scheduled_at', 'posted_at', 'post_url', 'notes', 'planned_at', 'plan'];

const dirOf = (r) => path.join(CONTENT, r.platform, r.product, r.folder);
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

function readMeta(dir) {
  const t = read(path.join(dir, 'meta.json'));
  if (!t) return null;
  try { return JSON.parse(t); } catch { return null; }
}

function writeMeta(dir, meta) {
  const clean = {};
  for (const k of META_FIELDS) if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') clean[k] = meta[k];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(clean, null, 2) + '\n');
}

function firstLine(text) {
  const l = (text || '').split(/\r?\n/).find((x) => x.trim());
  return l ? l.trim().slice(0, 90) : '';
}

const UPSERT = db.prepare(`
INSERT INTO posts (uuid, platform, product, folder, type, format, topic, angle, status, scheduled_at, posted_at, post_url, notes, text, has_image, image_ver, video_ver, planned_at, plan)
VALUES (@uuid, @platform, @product, @folder, @type, @format, @topic, @angle, @status, @scheduled_at, @posted_at, @post_url, @notes, @text, @has_image, @image_ver, @video_ver, @planned_at, @plan)
ON CONFLICT (platform, product, folder) DO UPDATE SET
  uuid=@uuid, type=@type, format=@format, topic=@topic, angle=@angle, status=@status, scheduled_at=@scheduled_at, posted_at=@posted_at,
  post_url=@post_url, notes=@notes, text=@text, has_image=@has_image, image_ver=@image_ver, video_ver=@video_ver, planned_at=@planned_at, plan=@plan,
  -- Only move updated_at when something changed, so a re-sync does not make every post look edited just now (the dashboard relies on it).
  updated_at=CASE WHEN posts.type IS @type AND posts.format IS @format AND posts.topic IS @topic AND posts.angle IS @angle AND posts.status IS @status
    AND posts.scheduled_at IS @scheduled_at AND posts.posted_at IS @posted_at AND posts.post_url IS @post_url AND posts.notes IS @notes
    AND posts.text IS @text AND posts.has_image IS @has_image AND posts.image_ver IS @image_ver AND posts.video_ver IS @video_ver AND posts.planned_at IS @planned_at AND posts.plan IS @plan THEN posts.updated_at ELSE datetime('now') END
`);

export const videoFile = (dir) => ['post.mp4', 'post.webm'].map((f) => path.join(dir, f)).find((p) => fs.existsSync(p)) || null;

function indexFolder(platform, product, folder) {
  const dir = path.join(CONTENT, platform, product, folder);
  const text = read(path.join(dir, 'post.md'));
  let meta = readMeta(dir);
  if (text === null && !meta) return null;
  if (!meta) {
    meta = { type: 'image', topic: firstLine(text), status: text ? 'draft' : 'idea' };
    writeMeta(dir, meta);
  }
  // Every post gets a UUID in meta.json. A copied folder (same uuid, different place) gets a fresh one.
  const clash = meta.uuid && db.prepare('SELECT 1 FROM posts WHERE uuid = ? AND NOT (platform = ? AND product = ? AND folder = ?)').get(meta.uuid, platform, product, folder);
  if (!meta.uuid || clash) { meta = { ...meta, uuid: randomUUID() }; writeMeta(dir, meta); }
  let image_ver = 0;
  try { image_ver = Math.floor(fs.statSync(path.join(dir, 'post.png')).mtimeMs); } catch { /* no image */ }
  let video_ver = 0;
  const vp = videoFile(dir);
  if (vp) try { video_ver = Math.floor(fs.statSync(vp).mtimeMs); } catch { /* gone */ }
  UPSERT.run({
    uuid: meta.uuid, platform, product, folder, type: meta.type || 'image', format: meta.format || '', topic: meta.topic || firstLine(text), angle: meta.angle || '',
    status: STATUSES.includes(meta.status) ? meta.status : 'draft', scheduled_at: meta.scheduled_at || null,
    posted_at: meta.posted_at || null, post_url: meta.post_url || '', notes: meta.notes || '',
    text: text || '', has_image: image_ver ? 1 : 0, image_ver, video_ver, planned_at: meta.planned_at || null, plan: meta.plan || null,
  });
  return db.prepare('SELECT * FROM posts WHERE platform=? AND product=? AND folder=?').get(platform, product, folder);
}

export function syncContent() {
  const seen = new Set();
  const sub = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name); } catch { return []; } };
  for (const platform of sub(CONTENT)) {
    if (!SLUG_RE.test(platform)) continue;
    for (const product of sub(path.join(CONTENT, platform))) {
      if (!SLUG_RE.test(product)) continue;
      for (const folder of sub(path.join(CONTENT, platform, product))) {
        if (!FOLDER_RE.test(folder)) continue;
        if (indexFolder(platform, product, folder)) seen.add(`${platform}/${product}/${folder}`);
      }
    }
  }
  let removed = 0;
  for (const r of db.prepare('SELECT id, platform, product, folder FROM posts').all()) {
    if (!seen.has(`${r.platform}/${r.product}/${r.folder}`)) { db.prepare('DELETE FROM posts WHERE id = ?').run(r.id); removed++; }
  }
  return { posts: seen.size, removed };
}

export function listPosts({ platform, product, status } = {}) {
  const w = []; const a = [];
  if (platform) { w.push('platform = ?'); a.push(platform); }
  if (product) { w.push('product = ?'); a.push(product); }
  if (status) { w.push('status = ?'); a.push(status); }
  const rows = db.prepare(`SELECT * FROM posts ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY folder DESC, platform, product`).all(...a);
  return rows;
}

// A post is found by UUID (what the app uses) or by its numeric row id (the CLI and older links).
export function getPost(id) {
  const r = /^\d+$/.test(String(id)) ? db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(id)) : db.prepare('SELECT * FROM posts WHERE uuid = ?').get(String(id));
  if (!r) throw httpError(404, 'No such post');
  return r;
}

export function videoPath(id) {
  return videoFile(dirOf(getPost(id)));
}

export function imagePath(id) {
  const r = getPost(id);
  const p = path.join(dirOf(r), 'post.png');
  return fs.existsSync(p) ? p : null;
}

function validate({ platform, product, type, format }) {
  assertSlug(platform, 'platform'); assertSlug(product, 'product');
  const plat = listPlatforms().find((p) => p.slug === platform);
  if (!plat) throw httpError(400, `Unknown platform: ${platform}`);
  if (format && !plat.formats.some((f) => f.slug === format)) throw httpError(400, `${plat.label} has no "${format}" format. Available: ${plat.formats.map((f) => f.slug).join(', ')}. Add one in context/platforms/${platform}.md`);
  if (!listProducts().some((p) => p.slug === product)) throw httpError(400, `Unknown product: ${product}`);
  if (type && !listPostTypes().some((t) => t.slug === type)) throw httpError(400, `Unknown post type: ${type}`);
}

const today = () => new Date().toLocaleDateString('en-CA');

export function pickFolder(platform, product, date) {
  const base = date || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(base)) throw httpError(400, 'Date must look like 2026-11-05');
  let name = base; let n = 0;
  while (fs.existsSync(path.join(CONTENT, platform, product, name))) {
    n++; name = `${base}-${String.fromCharCode(97 + n)}`; // -b, -c, ...
    if (n > 24) throw httpError(409, 'Too many posts on one day');
  }
  return name;
}

export function createPost({ platform, product, date, type = 'image', format = '', topic = '', angle = '', status = 'idea', notes = '', scheduled_at = null, planned_at = null, plan = null }) {
  validate({ platform, product, type, format });
  if (!STATUSES.includes(status)) throw httpError(400, `Unknown status: ${status}`);
  const folder = pickFolder(platform, product, date);
  writeMeta(path.join(CONTENT, platform, product, folder), { type, format, topic, angle, status, notes, scheduled_at, planned_at, plan });
  return indexFolder(platform, product, folder);
}

// Used by the CLI: create or update the post folder for an exact date folder.
export function registerPost({ platform, product, date, type, format, topic, angle, status, notes, scheduled_at }) {
  validate({ platform, product, type, format });
  const folder = date;
  if (!FOLDER_RE.test(folder)) throw httpError(400, 'Folder must look like 2026-11-05 or 2026-11-05-b');
  const dir = path.join(CONTENT, platform, product, folder);
  const meta = { ...(readMeta(dir) || {}) };
  for (const [k, v] of Object.entries({ type, format, topic, angle, status, notes, scheduled_at })) if (v !== undefined && v !== null) meta[k] = v;
  if (!meta.type) meta.type = 'image';
  if (meta.status && !STATUSES.includes(meta.status)) throw httpError(400, `Unknown status: ${meta.status}`);
  if (!meta.status) meta.status = read(path.join(dir, 'post.md')) ? 'draft' : 'idea';
  writeMeta(dir, meta);
  return indexFolder(platform, product, folder);
}

export function updatePost(id, patch) {
  const r = getPost(id);
  const dir = dirOf(r);
  const meta = { ...(readMeta(dir) || {}) };
  for (const k of META_FIELDS) {
    if (k === 'uuid' || patch[k] === undefined) continue; // the uuid never changes
    meta[k] = patch[k] === '' ? null : patch[k];
  }
  if (patch.format !== undefined && patch.format) validate({ platform: r.platform, product: r.product, format: patch.format });
  if (patch.type && !listPostTypes().some((t) => t.slug === patch.type)) throw httpError(400, `Unknown post type: ${patch.type}`);
  if (meta.status && !STATUSES.includes(meta.status)) throw httpError(400, `Unknown status: ${meta.status}`);
  if (meta.status === 'scheduled' && !meta.scheduled_at) throw httpError(400, 'Pick a date and time to schedule');
  if (meta.status === 'posted' && !meta.posted_at) meta.posted_at = new Date().toISOString().slice(0, 16);
  if (meta.status && meta.status !== 'scheduled' && meta.status !== 'posted' && patch.status !== undefined && patch.scheduled_at === undefined) meta.scheduled_at = null;
  if (patch.text !== undefined) fs.writeFileSync(path.join(dir, 'post.md'), String(patch.text).replace(/\s+$/, '') + '\n');
  writeMeta(dir, meta);
  return indexFolder(r.platform, r.product, r.folder);
}

// Regenerate keeps the files it is about to replace in <post folder>/.history/<label>/, so a failed or cancelled run can put them back.
export function backupPost(id, label) {
  const r = getPost(id);
  const dir = dirOf(r); const to = path.join(dir, '.history', String(label));
  fs.mkdirSync(to, { recursive: true });
  for (const f of ['post.md', 'post.png', 'post.mp4', 'post.webm', 'meta.json']) if (fs.existsSync(path.join(dir, f))) fs.copyFileSync(path.join(dir, f), path.join(to, f));
  return to;
}

export function restorePost(id, label) {
  const r = getPost(id);
  const dir = dirOf(r); const from = path.join(dir, '.history', String(label));
  for (const f of ['post.md', 'post.png', 'post.mp4', 'post.webm', 'meta.json']) if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(dir, f));
  return indexFolder(r.platform, r.product, r.folder);
}

// "Delete" archives: the folder stays on disk and the post leaves the board.
export function archivePost(id) {
  return updatePost(id, { status: 'archived' });
}

export function tracker({ product, platform } = {}) {
  syncContent();
  const plats = listPlatforms();
  return listPosts({ product, platform }).map((r) => ({ id: r.id, uuid: r.uuid, platform: r.platform, product: r.product, date: r.folder, type: r.type,
    format: r.format || plats.find((p) => p.slug === r.platform)?.default_format || '',
    status: r.status, topic: r.topic, angle: r.angle, scheduled_at: r.scheduled_at, has_image: !!r.has_image, has_video: !!r.video_ver }));
}
