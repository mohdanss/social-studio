import express from 'express';
import { startRenderWorker } from './lib/render-worker.js';
import fs from 'node:fs';
import path from 'node:path';
import { WEB_DIST, httpError } from './lib/paths.js';
import { db, allSettings, setSetting } from './lib/db.js';
import * as ctx from './lib/context.js';
import * as posts from './lib/posts.js';
import * as jobs from './lib/jobs.js';
import { getDashboard } from './lib/dashboard.js';
import { getSetup } from './lib/setup.js';
import * as plans from './lib/plans.js';
import * as vedit from './lib/video-edit.js';
import * as sounds from './lib/audio.js';
import * as broll from './lib/broll.js';
import * as faceless from './lib/faceless.js';
import { ROOT } from './lib/paths.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const wrap = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res, next)).catch(next); } catch (e) { next(e); } };
const api = express.Router();

// --- meta -------------------------------------------------------------------
api.get('/meta', wrap((req, res) => {
  res.json({ platforms: ctx.listPlatforms().map(({ body, ...p }) => p), products: ctx.listProducts(),
    post_types: ctx.listPostTypes().map(({ body, ...t }) => t), statuses: posts.STATUSES, edit_upload_limit_mb: Math.round(vedit.LIMITS.maxBytes / 1024 ** 2) });
}));

api.post('/sync', wrap((req, res) => res.json(posts.syncContent())));

api.get('/dashboard', wrap((req, res) => res.json(getDashboard({ product: String(req.query.product || ''), days: Number(req.query.days) || 30 }))));

// --- posts ------------------------------------------------------------------
api.get('/posts', wrap((req, res) => res.json(posts.listPosts(req.query))));
api.post('/posts', wrap((req, res) => res.status(201).json(posts.createPost(req.body || {}))));
api.get('/posts/:id', wrap((req, res) => res.json(posts.getPost(req.params.id))));
api.patch('/posts/:id', wrap((req, res) => res.json(posts.updatePost(req.params.id, req.body || {}))));
api.delete('/posts/:id', wrap((req, res) => res.json(posts.archivePost(req.params.id))));
api.post('/posts/:id/generate', wrap((req, res) => res.status(201).json(jobs.startGenerateIdea(req.params.id))));
api.post('/posts/:id/regenerate', wrap((req, res) => res.status(201).json(jobs.startRegenerate(req.params.id, req.body || {}))));
api.get('/posts/:id/job', wrap((req, res) => res.json(jobs.jobForPost(posts.getPost(req.params.id)))));
api.get('/posts/:id/image', wrap((req, res) => {
  const p = posts.imagePath(req.params.id);
  if (!p) throw httpError(404, 'No image');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(p);
}));

api.get('/posts/:id/video', wrap((req, res) => {
  const p = posts.videoPath(req.params.id);
  if (!p) throw httpError(404, 'No video');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(p); // supports Range requests, so the player can seek
}));

// --- sound library: music and effects for edited videos ----------------------
api.get('/audio', wrap((req, res) => res.json(sounds.listSounds())));
api.post('/audio/starters', wrap((req, res) => res.status(201).json(sounds.createStarters())));
api.put('/audio/upload', wrap(async (req, res) => res.status(201).json(await sounds.addSound(req, { file: req.query.file, kind: req.query.kind, name: req.query.name, tags: req.query.tags, license: req.query.license, mood: req.query.mood }))));
api.patch('/audio/:id', wrap((req, res) => res.json(sounds.updateSound(req.params.id, req.body || {}))));
api.delete('/audio/:id', wrap((req, res) => res.json(sounds.deleteSound(req.params.id))));
api.get('/audio/:id/file', wrap((req, res) => {
  const f = sounds.soundFile(req.params.id);
  if (!f) throw httpError(404, 'No such sound');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(f); // Range requests, so the preview can seek
}));

// --- edited-video review: footage, plan, renders, QA, timestamped notes -------
api.get('/posts/:id/edit', wrap((req, res) => res.json(vedit.getEditState(req.params.id))));
api.get('/posts/:id/edit/video', wrap((req, res) => {
  const p = vedit.renderPath(posts.getPost(req.params.id), req.query.which === 'draft' ? 'draft' : 'final');
  if (!p) throw httpError(404, 'No such render');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(p); // Range requests, so the review player can seek
}));
api.get('/posts/:id/edit/qa/:name', wrap((req, res) => {
  const p = vedit.qaImagePath(posts.getPost(req.params.id), req.params.name);
  if (!p) throw httpError(404, 'No such picture');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(p);
}));
api.post('/posts/:id/edit/notes', wrap((req, res) => res.status(201).json(vedit.addNote(req.params.id, req.body || {}))));
api.patch('/posts/:id/edit/notes/:nid', wrap((req, res) => res.json(vedit.updateNote(req.params.id, req.params.nid, req.body || {}))));
api.delete('/posts/:id/edit/notes/:nid', wrap((req, res) => res.json(vedit.deleteNote(req.params.id, req.params.nid))));
api.put('/posts/:id/edit/footage', wrap(async (req, res) => res.status(201).json(await vedit.receiveFootage(req.params.id, req, { name: req.query.name, replace: req.query.replace === '1' }))));
api.post('/posts/:id/edit/transcribe', wrap((req, res) => res.status(201).json(vedit.startTranscribe(req.params.id))));
api.post('/posts/:id/edit/plan', wrap((req, res) => res.status(201).json(vedit.startPlan(req.params.id, req.body || {}))));
api.post('/posts/:id/edit/render', wrap((req, res) => res.status(201).json(vedit.startRender(req.params.id, req.body?.mode))));
api.post('/posts/:id/edit/learn', wrap((req, res) => res.status(201).json(vedit.startLearn(req.params.id))));
api.post('/posts/:id/edit/learn/resolve', wrap((req, res) => res.json(vedit.resolveLearn(req.params.id, req.body || {}))));
api.get('/posts/:id/edit/broll', wrap((req, res) => res.json(broll.listBroll(req.params.id))));
api.put('/posts/:id/edit/broll/upload', wrap(async (req, res) => res.status(201).json(await broll.addBroll(req.params.id, req, { file: req.query.file, name: req.query.name, description: req.query.description }))));
api.post('/posts/:id/edit/broll/screenshot', wrap(async (req, res) => res.status(201).json(await broll.captureBroll(req.params.id, req.body || {}))));
api.patch('/posts/:id/edit/broll/:aid', wrap((req, res) => res.json(broll.updateBroll(req.params.id, req.params.aid, req.body || {}))));
api.delete('/posts/:id/edit/broll/:aid', wrap((req, res) => res.json(broll.deleteBroll(req.params.id, req.params.aid))));
api.get('/posts/:id/edit/broll/:aid/file', wrap((req, res) => {
  const f = broll.brollFile(req.params.id, req.params.aid);
  if (!f) throw httpError(404, 'No such B-roll');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(f);
}));
api.put('/posts/:id/edit/broll', wrap((req, res) => res.json(broll.setBroll(req.params.id, req.body || {}))));
api.put('/posts/:id/edit/sound', wrap((req, res) => res.json(vedit.setSound(req.params.id, req.body || {}))));
api.post('/posts/:id/edit/revise', wrap((req, res) => res.status(201).json(vedit.startRevise(req.params.id, req.body || {}))));

// --- faceless videos: presets, themes, voices, scripts, voice and render jobs -----------------------------------------
api.get('/faceless/options', wrap((req, res) => res.json(faceless.getOptions({ fresh: req.query.fresh === '1' }))));
api.get('/faceless/videos', wrap((req, res) => res.json(faceless.listFaceless())));
api.post('/faceless', wrap((req, res) => res.status(201).json(faceless.createFaceless(req.body || {}))));
api.get('/faceless/voices/:id/sample', wrap(async (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(await faceless.voiceSample(req.params.id)); }));
api.post('/faceless/themes/check', wrap((req, res) => res.json(faceless.checkTheme(req.body || {}))));
api.post('/faceless/themes', wrap((req, res) => res.status(201).json(faceless.saveTheme(req.body?.theme, { overwrite: !!req.body?.overwrite }))));
api.delete('/faceless/themes/:slug', wrap((req, res) => res.json(faceless.deleteTheme(req.params.slug))));
api.post('/faceless/preview', wrap((req, res) => res.json(faceless.previewSpec(req.body || {}))));
api.get('/posts/:id/faceless', wrap((req, res) => res.json(faceless.getState(req.params.id))));
api.put('/posts/:id/faceless/settings', wrap((req, res) => res.json(faceless.updateSettings(req.params.id, req.body || {}))));
api.put('/posts/:id/faceless/script', wrap((req, res) => res.json(faceless.saveScript(req.params.id, req.body || {}))));
api.post('/posts/:id/faceless/write', wrap((req, res) => res.status(201).json(faceless.startWrite(req.params.id, req.body || {}))));
api.post('/posts/:id/faceless/split', wrap((req, res) => res.json(faceless.splitScript(req.params.id, { force: !!req.body?.force }))));
api.post('/posts/:id/faceless/voice', wrap((req, res) => res.status(201).json(faceless.startVoice(req.params.id))));
api.post('/posts/:id/faceless/render', wrap((req, res) => res.status(201).json(faceless.startRender(req.params.id, req.body?.mode))));
api.get('/posts/:id/faceless/spec', wrap((req, res) => { res.set('Cache-Control', 'no-store'); res.json(faceless.getSpec(req.params.id)); }));
const sendOr404 = (res, f, what) => { if (!f) throw httpError(404, `No ${what} yet`); res.set('Cache-Control', 'no-cache'); res.sendFile(f); };
api.get('/posts/:id/faceless/narration', wrap((req, res) => sendOr404(res, faceless.narrationPath(req.params.id), 'narration')));
api.get('/posts/:id/faceless/poster', wrap((req, res) => sendOr404(res, faceless.posterPath(req.params.id), 'poster')));
api.get('/posts/:id/faceless/video', wrap((req, res) => sendOr404(res, faceless.renderPath(req.params.id, req.query.which === 'draft' ? 'draft' : 'final'), 'render')));

// --- products and context ---------------------------------------------------
api.get('/products', wrap((req, res) => res.json(ctx.listProducts())));
api.post('/products', wrap((req, res) => res.status(201).json(ctx.createProduct(req.body || {}))));
api.get('/products/:slug', wrap((req, res) => {
  const p = ctx.productSummary(req.params.slug);
  if (!p) throw httpError(404, 'No such product');
  const counts = db.prepare('SELECT platform, COUNT(*) n FROM posts WHERE product = ? AND status != ? GROUP BY platform').all(p.slug, 'archived');
  res.json({ ...p, topics: ctx.parseTopics(p.slug), counts });
}));
api.get('/products/:slug/logo', wrap((req, res) => {
  const p = ctx.productSummary(req.params.slug);
  if (!p?.logo) throw httpError(404, 'No logo');
  res.set('Cache-Control', 'no-cache');
  res.sendFile(path.join(ctx.productDir(p.slug), p.logo));
}));
api.get('/products/:slug/files/:file', wrap((req, res) => res.json({ content: ctx.readProductFile(req.params.slug, req.params.file) })));
api.put('/products/:slug/files/:file', wrap((req, res) => { ctx.writeProductFile(req.params.slug, req.params.file, req.body?.content ?? ''); res.json({ ok: true }); }));
api.delete('/products/:slug/files/:file', wrap((req, res) => { ctx.deleteProductFile(req.params.slug, req.params.file); res.json({ ok: true }); }));

api.get('/context/:kind/:slug?', wrap((req, res) => res.json({ content: ctx.readContextFile(req.params.kind, req.params.slug) })));
api.put('/context/:kind/:slug?', wrap((req, res) => { ctx.writeContextFile(req.params.kind, req.params.slug, req.body?.content ?? ''); res.json({ ok: true }); }));

// --- generation jobs --------------------------------------------------------
api.post('/generate', wrap((req, res) => res.status(201).json(jobs.startGenerate(req.body || {}))));
api.get('/jobs', wrap((req, res) => res.json(db.prepare('SELECT id, kind, status, params, created_at, started_at, finished_at, exit_code FROM jobs ORDER BY id DESC LIMIT 50').all())));
api.get('/jobs/:id', wrap((req, res) => {
  const j = db.prepare('SELECT * FROM jobs WHERE id = ?').get(Number(req.params.id));
  if (!j) throw httpError(404, 'No such job');
  res.json(j);
}));
api.post('/jobs/:id/cancel', wrap((req, res) => res.json({ cancelled: jobs.cancel(Number(req.params.id)) })));
api.get('/jobs/:id/stream', (req, res) => {
  const id = Number(req.params.id);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  const j = db.prepare('SELECT status, log FROM jobs WHERE id = ?').get(id);
  if (!j) { res.status(404).end(); return; }
  send({ log: j.log, status: j.status, reset: true });
  if (!['running', 'queued'].includes(j.status)) { send({ done: true, status: j.status }); res.end(); return; }
  const off = jobs.subscribe(id, (m) => { send(m); if (m.done) res.end(); });
  req.on('close', off);
});

// --- content plans ----------------------------------------------------------
api.get('/plans/options', wrap((req, res) => res.json(plans.planOptions(String(req.query.product || '')))));
api.post('/plans/preview', wrap((req, res) => res.json(plans.previewSlots(req.body || {}))));
api.get('/plans', wrap((req, res) => res.json(plans.listPlans({ product: String(req.query.product || '') }))));
api.post('/plans', wrap((req, res) => res.status(201).json(plans.createPlan(req.body || {}))));
api.get('/plans/:id', wrap((req, res) => res.json(plans.getPlan(req.params.id))));
api.delete('/plans/:id', wrap((req, res) => res.json(plans.discardPlan(req.params.id))));
api.post('/plans/:id/stop', wrap((req, res) => res.json(plans.stopPlan(req.params.id))));
api.post('/plans/:id/regenerate', wrap((req, res) => res.status(202).json(plans.regeneratePlan(req.params.id, req.body || {}))));
api.post('/plans/:id/fill', wrap((req, res) => res.status(202).json(plans.fillSlots(req.params.id, req.body || {}))));
api.post('/plans/:id/extend', wrap((req, res) => res.status(202).json(plans.extendPlan(req.params.id, req.body || {}))));
api.post('/plans/:id/confirm', wrap((req, res) => res.json(plans.confirmPlan(req.params.id, req.body || {}))));
api.post('/plans/:id/entries', wrap((req, res) => res.status(201).json(plans.addEntry(req.params.id, req.body || {}))));
api.patch('/plans/:id/entries/:eid', wrap((req, res) => res.json(plans.updateEntry(req.params.id, req.params.eid, req.body || {}))));
api.delete('/plans/:id/entries/:eid', wrap((req, res) => res.json(plans.removeEntry(req.params.id, req.params.eid))));
api.post('/plans/:id/entries/:eid/regenerate', wrap((req, res) => res.status(202).json(plans.regenerateEntry(req.params.id, req.params.eid, req.body || {}))));

api.get('/setup', wrap(async (req, res) => res.json(await getSetup())));

// --- settings ---------------------------------------------------------------
api.get('/settings', wrap((req, res) => res.json(allSettings())));
api.put('/settings', wrap((req, res) => { for (const [k, v] of Object.entries(req.body || {})) setSetting(k, v); res.json(allSettings()); }));

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// --- built web app ----------------------------------------------------------
// The faceless player and its fonts, for the live preview (an iframe). Only these two folders, nothing else under faceless/.
app.use('/faceless/player', express.static(path.join(ROOT, 'faceless', 'player'), { maxAge: 0 }));
app.use('/faceless/fonts', express.static(path.join(ROOT, 'faceless', 'fonts'), { maxAge: '7d' }));
app.use('/faceless/logos', express.static(path.join(ROOT, 'faceless', 'logos'), { maxAge: '1h' }));
if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  app.use(express.static(WEB_DIST));
  app.get('*', (req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
} else {
  app.get('/', (req, res) => res.type('text').send('API is running. Build the web app with "npm run build" in the repo root, or use "npm run dev".'));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.message || 'Server error' });
});

startRenderWorker();
jobs.recoverJobs();
plans.recoverPlans();
const sync = posts.syncContent();
const PORT = Number(process.env.PORT || 4400);
const HOST = process.env.HOST || '127.0.0.1'; // local only: this server can launch Claude with file and shell access
const server = app.listen(PORT, HOST, () => console.log(`Social Studio on http://${HOST}:${PORT} (${sync.posts} posts indexed)`));
server.requestTimeout = 0; // a large video upload can take longer than Node's 5 minute default; this server only listens on this machine
