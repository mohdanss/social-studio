// The video review screen's server side: the state of an edited-video post (footage, plan, renders, QA, notes, jobs),
// timestamped notes stored next to the plan, and the jobs that move an edit forward (transcribe, plan, render, revise from notes).
// Everything lives in the post folder: source/, edit/ (transcript, edit.json, notes.json, qa/, draft.mp4) and post.mp4.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { db } from './db.js';
import { CONTENT, CONTEXT, REPO_ROOT, assertSlug, httpError } from './paths.js';
import { getPost, videoFile, syncContent } from './posts.js';
import { enqueueJob, closeHooks } from './jobs.js';
import { buildEditPlanBrief, checkPlan } from './edit-brief.js';
import { probeMedia, drainRequest, streamToFile } from './media.js';

const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi']);
const NOTE_STATUSES = ['open', 'applied', 'done'];
const MAX_NOTE = 2000;

export const TYPE = 'edited-video';
const dirOf = (p) => path.join(CONTENT, p.platform, p.product, p.folder);
const relOf = (p) => path.relative(REPO_ROOT, dirOf(p));
const editDir = (p) => path.join(dirOf(p), 'edit');
const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function edited(id) {
  const post = getPost(id);
  if (post.type !== TYPE) throw httpError(400, `This is a ${post.type} post, not an edited video.`);
  return post;
}

// --- Python helpers (the plan maths lives in tools/edit_plan.py; the app never re-implements it) ---------------------

function py(args) {
  const r = spawnSync('python3', args, { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30000 });
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || '').trim() };
}

function planTimeline(post) {
  if (!stat(path.join(editDir(post), 'edit.json'))) return { plan: null };
  const r = py(['tools/edit_plan.py', 'timeline', relOf(post)]);
  if (!r.ok) return { plan: null, plan_error: r.err || 'The plan could not be read.' };
  try { return { plan: JSON.parse(r.out) }; } catch { return { plan: null, plan_error: 'The plan could not be read.' }; }
}

function locate(post, times) {
  if (!times.length) return [];
  const r = py(['tools/edit_plan.py', 'locate', relOf(post), ...times.map(String)]);
  try { return r.ok ? JSON.parse(r.out) : []; } catch { return []; }
}

// --- files -----------------------------------------------------------------------------------------------------------

function sourceInfo(post) {
  const dir = path.join(dirOf(post), 'source');
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => VIDEO_EXT.has(path.extname(n).toLowerCase())).sort(); } catch { /* none */ }
  if (!names.length) return null;
  const s = stat(path.join(dir, names[0]));
  return { name: names[0], count: names.length, size_mb: s ? Math.round(s.size / 1e5) / 10 : null };
}

function renderInfo(file) {
  const s = file && stat(file);
  return s ? { exists: true, version: Math.floor(s.mtimeMs), size_mb: Math.round(s.size / 1e5) / 10 } : { exists: false };
}

export function renderPath(post, which) {
  if (which === 'draft') { const f = path.join(editDir(post), 'draft.mp4'); return stat(f) ? f : null; }
  return videoFile(dirOf(post));
}

const QA_IMAGE = /^[A-Za-z0-9._-]+\.png$/;
export function qaImagePath(post, name) {
  if (!QA_IMAGE.test(name)) throw httpError(400, 'Bad file name');
  const f = path.join(editDir(post), 'qa', name);
  return stat(f) ? f : null;
}

function qaState(post, renders) {
  const dir = path.join(editDir(post), 'qa');
  const data = readJson(path.join(dir, 'qa.json'));
  if (!data) return null;
  const at = stat(path.join(dir, 'qa.json'))?.mtimeMs || 0;
  const newest = Math.max(renders.draft.version || 0, renders.final.version || 0);
  return { status: data.status, file: data.file, checks: data.checks, metrics: data.metrics, framing: data.framing || '',
    frames: (data.frames || []).map((f) => ({ t: f.t, label: f.label, name: path.basename(f.path) })),
    has_sheet: !!stat(path.join(dir, 'sheet.png')), has_framing: !!stat(path.join(dir, 'source-framing.png')),
    out_of_date: newest > at + 1500, version: Math.floor(at) };
}

// --- notes -----------------------------------------------------------------------------------------------------------

const notesFile = (post) => path.join(editDir(post), 'notes.json');
export function listNotes(post) {
  const d = readJson(notesFile(post));
  return Array.isArray(d?.notes) ? d.notes : [];
}
function saveNotes(post, notes) {
  fs.mkdirSync(editDir(post), { recursive: true });
  const tmp = `${notesFile(post)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, notes }, null, 2) + '\n');
  fs.renameSync(tmp, notesFile(post));
}

function cleanText(text) {
  const t = String(text ?? '').trim();
  if (!t) throw httpError(400, 'Write the note first.');
  if (t.length > MAX_NOTE) throw httpError(400, `A note can be ${MAX_NOTE} characters at most.`);
  return t;
}
function cleanTime(t) {
  if (t === null || t === undefined || t === '') return null; // a note about the whole video
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 36000) throw httpError(400, 'The time must be a number of seconds from the start of the video.');
  return Math.round(n * 100) / 100;
}

export function addNote(id, { t, text, render } = {}) {
  const post = edited(id);
  const at = cleanTime(t);
  // Snapshot what was on screen at that moment now: the plan may change later, and the note only makes sense against this one.
  const w = at === null ? null : locate(post, [at])[0] || null;
  const note = { id: `n_${crypto.randomBytes(4).toString('hex')}`, t: at, text: cleanText(text), status: 'open',
    context: w ? { source_time: w.source_time, run_note: w.run_note, words_around: w.words_around, zoom: w.zoom } : null,
    render: render === 'draft' || render === 'final' ? render : null, created_at: new Date().toISOString() };
  saveNotes(post, [...listNotes(post), note]);
  return note;
}

export function updateNote(id, noteId, patch = {}) {
  const post = edited(id);
  const notes = listNotes(post);
  const n = notes.find((x) => x.id === noteId);
  if (!n) throw httpError(404, 'No such note');
  if (patch.text !== undefined) n.text = cleanText(patch.text);
  if (patch.t !== undefined) n.t = cleanTime(patch.t);
  if (patch.status !== undefined) {
    if (!NOTE_STATUSES.includes(patch.status)) throw httpError(400, `Status must be one of: ${NOTE_STATUSES.join(', ')}`);
    n.status = patch.status;
  }
  saveNotes(post, notes);
  return n;
}

export function deleteNote(id, noteId) {
  const post = edited(id);
  const notes = listNotes(post);
  if (!notes.some((x) => x.id === noteId)) throw httpError(404, 'No such note');
  saveNotes(post, notes.filter((x) => x.id !== noteId));
  return { ok: true };
}

// --- footage upload --------------------------------------------------------------------------------------------------

export const LIMITS = { maxBytes: 4 * 1024 ** 3 }; // 4 GiB: a few minutes of phone 4K. Exported so tests (and later settings) can change it.

// A file name that is safe to put in source/: no folders, no odd characters, a video extension.
export function safeFootageName(name) {
  const raw = path.basename(String(name || '').replace(/\\/g, '/')).normalize('NFC');
  const ext = path.extname(raw).toLowerCase();
  if (!VIDEO_EXT.has(ext)) throw httpError(400, `That is not a video file type. Use one of: ${[...VIDEO_EXT].join(', ')}.`);
  const stem = path.basename(raw, path.extname(raw)).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '').slice(0, 80);
  return `${stem || 'footage'}${ext}`;
}

// Receive raw video bytes (the request body) into <post>/source/. Nothing the post already has is touched until the new file
// is fully received and confirmed to be a video with sound; with `replace`, the old footage and its edit are then archived
// to .history/ and the post starts over.
export async function receiveFootage(id, req, { name, replace = false } = {}) {
  const post = edited(id);
  const length = Number(req.headers?.['content-length']);
  const part = path.join(dirOf(post), 'source', `.upload-${crypto.randomBytes(4).toString('hex')}.part`);
  try {
    assertIdle(post);
    const fileName = safeFootageName(name);
    if (length > LIMITS.maxBytes) throw httpError(413, `That file is ${(length / 1024 ** 3).toFixed(1)} GB. The limit is ${(LIMITS.maxBytes / 1024 ** 3).toFixed(0)} GB.`);
    const existing = sourceInfo(post);
    if (existing && !replace) throw httpError(409, `This post already has footage (${existing.name}). Replace it to start the edit over.`);
    fs.mkdirSync(path.dirname(part), { recursive: true });

    const received = await streamToFile(req, part, LIMITS.maxBytes);

    const probe = probeMedia(part);
    if (!probe.video) throw httpError(400, 'That file is not a video the editor can read.');
    if (!probe.audio) throw httpError(400, 'This video has no sound, so there is nothing to transcribe. Pick a clip with speech.');

    let archived = '';
    if (existing) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      archived = path.join('.history', `replaced-${stamp}`);
      const dest = path.join(dirOf(post), archived);
      fs.mkdirSync(path.join(dest, 'source'), { recursive: true });
      for (const f of fs.readdirSync(path.join(dirOf(post), 'source'))) if (VIDEO_EXT.has(path.extname(f).toLowerCase())) fs.renameSync(path.join(dirOf(post), 'source', f), path.join(dest, 'source', f));
      if (stat(editDir(post))) fs.renameSync(editDir(post), path.join(dest, 'edit'));
      const old = videoFile(dirOf(post));
      if (old) fs.renameSync(old, path.join(dest, path.basename(old)));
    }
    const final = path.join(dirOf(post), 'source', fileName);
    fs.renameSync(part, final);
    if (existing) syncContent(); // the finished video is gone, so the board and drawer must forget it
    return { name: fileName, size_mb: Math.round(received / 1e5) / 10, duration: Math.round(probe.duration * 10) / 10, width: probe.width, height: probe.height,
      replaced: !!existing, archived };
  } catch (e) {
    await drainRequest(req, length);
    throw e;
  } finally {
    fs.rmSync(part, { force: true });
  }
}

// --- sound: change a post's music and effects directly ---------------------------------------------------------------

const MUSIC_KEYS = ['track', 'volume_db', 'duck', 'fade_in', 'fade_out'];

// Edit the plan's audio section without involving the agent: pick or remove the music, change its settings, remove effects.
// The change is validated like any plan; if it does not pass, the plan is put back exactly as it was.
export function setSound(id, { music, remove_sfx: removeSfx } = {}) {
  const post = edited(id); assertIdle(post);
  needPlan(post);
  const file = path.join(editDir(post), 'edit.json');
  const before = fs.readFileSync(file, 'utf8');
  const plan = JSON.parse(before);
  plan.audio = { ...(plan.audio || {}) };
  if (music !== undefined) {
    if (music === null) delete plan.audio.music;
    else if (typeof music !== 'object' || Array.isArray(music)) throw httpError(400, 'music must be an object like {"track": "lofi-bounce"}, or null to remove it');
    else plan.audio.music = { ...(typeof plan.audio.music === 'object' ? plan.audio.music : {}), ...Object.fromEntries(Object.entries(music).filter(([k]) => MUSIC_KEYS.includes(k))) };
  }
  if (removeSfx !== undefined) {
    if (!Array.isArray(removeSfx) || !removeSfx.every((n) => Number.isInteger(n) && n >= 0)) throw httpError(400, 'remove_sfx must be a list of effect numbers');
    const drop = new Set(removeSfx);
    plan.audio.sfx = (plan.audio.sfx || []).filter((_, i) => !drop.has(i));
  }
  fs.writeFileSync(file, JSON.stringify(plan, null, 2) + '\n');
  const gate = checkPlan(relOf(post));
  if (!gate.ok) {
    fs.writeFileSync(file, before);
    throw httpError(400, (gate.out.split('\n').find((l) => l.startsWith('- ')) || 'That change is not valid.').replace(/^- /, ''));
  }
  return { ok: true };
}

// --- jobs ------------------------------------------------------------------------------------------------------------

const J = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

// The newest edit job for this post (running, queued or finished), so the screen can show progress and the last result.
function editJob(post) {
  const rows = db.prepare("SELECT id, kind, status, params, created_at, started_at, finished_at FROM jobs WHERE kind LIKE 'edit-%' ORDER BY id DESC LIMIT 100").all();
  for (const r of rows) {
    const params = J(r.params);
    if (!(params.post_ids || []).includes(post.id)) continue;
    return { id: r.id, kind: r.kind, label: params.label || r.kind, status: r.status, created_at: r.created_at, started_at: r.started_at,
      finished_at: r.finished_at, message: params.message || '', note_ids: params.note_ids || [] };
  }
  return null;
}

function assertIdle(post) {
  const j = editJob(post);
  if (j && ['running', 'queued'].includes(j.status)) throw httpError(409, `${j.label} is already running for this post. Wait for it to finish, or cancel it.`);
}

function exec(post, kind, label, command, extra = {}) {
  const id = enqueueJob(kind, '', { post_ids: [post.id], product: post.product, label, exec: command, ...extra });
  return { id, kind, label };
}

function needPlan(post) {
  const { plan, plan_error: err } = planTimeline(post);
  if (!plan) throw httpError(409, err ? `The edit plan is not valid yet: ${err}` : 'There is no edit plan yet. Plan the edit first.');
  return plan;
}

export function startTranscribe(id) {
  const post = edited(id); assertIdle(post);
  if (!sourceInfo(post)) throw httpError(409, `There is no footage yet. Put the raw video in ${relOf(post)}/source/, or run tools/ingest.py.`);
  const f = quote(relOf(post));
  return exec(post, 'edit-transcribe', 'Transcribe footage', `python3 tools/ingest.py ${f} && python3 tools/transcribe.py ${f}`);
}

export function startPlan(id, { notes } = {}) {
  const post = edited(id); assertIdle(post);
  if (!stat(path.join(editDir(post), 'transcript.json'))) throw httpError(409, 'Transcribe the footage first.');
  const text = String(notes || '').trim().slice(0, MAX_NOTE);
  const brief = buildEditPlanBrief({ folder: relOf(post), notes: text });
  const jid = enqueueJob('edit-plan', brief, { post_ids: [post.id], product: post.product, label: 'Plan the edit' });
  return { id: jid, kind: 'edit-plan', label: 'Plan the edit' };
}

export function startRender(id, mode) {
  const post = edited(id); assertIdle(post);
  if (!['draft', 'final'].includes(mode)) throw httpError(400, 'mode must be "draft" or "final"');
  needPlan(post);
  const f = quote(relOf(post));
  const cmd = mode === 'draft'
    ? `python3 tools/edit.py ${f} --draft && (python3 tools/qa.py ${f} --file edit/draft.mp4 || true)`
    : `python3 tools/edit.py ${f} && (python3 tools/qa.py ${f} || true)`;
  return exec(post, 'edit-render', mode === 'draft' ? 'Render draft' : 'Render final', cmd, { mode });
}

const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export function buildReviseBrief(post, notes, instruction, watched) {
  const folder = relOf(post);
  const where = locate(post, notes.filter((n) => n.t !== null).map((n) => n.t));
  let k = 0;
  const lines = notes.map((n, i) => {
    if (n.t === null) return `${i + 1}. [id ${n.id}] about the whole video: "${n.text}"`;
    const w = where[k++];
    const at = w ? ` Source ${w.source_time}s, run ${w.run}${w.run_note ? ` ("${w.run_note}")` : ''}, words: "${w.words_around}"${w.zoom ? `, a x${w.zoom} zoom is on screen` : ''}.` : '';
    return `${i + 1}. [id ${n.id}] at ${fmt(n.t)} in the output video.${at} Note: "${n.text}"`;
  });
  return `Use the social-editor agent in REVISE mode (see "REVISE mode" in .claude/agents/social-editor.md). Follow context/video-style.md.

Brief
- Post folder: ${folder}/  (plan: ${folder}/edit/edit.json, word times: ${folder}/edit/words.txt)
- The person watched the ${watched || 'latest'} render and left these notes. Times are positions in the OUTPUT video they watched; each line says what is on screen there.
${lines.join('\n')}
${instruction ? `- Overall direction: ${instruction}\n` : ''}
Change ${folder}/edit/edit.json to address the notes, validate it with \`python3 tools/edit_plan.py check ${folder}\`, and write ${folder}/edit/revise-reply.json with one entry for every note id above (applied, not_possible or needs_human, each with one plain sentence). Never render: the app renders a draft after you finish. Reply with how many notes you applied and what you could not do.`;
}

const planFingerprint = (file) => {
  const p = readJson(file);
  if (!p) return '';
  const canon = { keep: (p.keep || []).map((k) => [k.start, k.end]), zooms: (p.zooms || []).map((z) => [z.start, z.end, z.scale]),
    captions: p.captions || null, reframe: p.reframe || null, output: p.output || null, audio: p.audio || null };
  return crypto.createHash('sha1').update(JSON.stringify(canon)).digest('hex');
};

export function startRevise(id, { instruction, render } = {}) {
  const post = edited(id); assertIdle(post);
  needPlan(post);
  const open = listNotes(post).filter((n) => n.status === 'open');
  const direction = String(instruction || '').trim().slice(0, MAX_NOTE);
  if (!open.length && direction.length < 10) throw httpError(400, 'There are no open notes. Add a note first, or say what should change.');
  const dir = editDir(post);
  checkPlan(relOf(post)); // normalise first, so "did the plan change" compares like with like
  const planFile = path.join(dir, 'edit.json');
  const backup = path.join('edit', '.history', `revise-${Date.now()}.json`);
  fs.mkdirSync(path.join(dir, '.history'), { recursive: true });
  fs.copyFileSync(planFile, path.join(dirOf(post), backup));
  fs.rmSync(path.join(dir, 'revise-reply.json'), { force: true });
  const brief = buildReviseBrief(post, open, direction, render);
  const jid = enqueueJob('edit-revise', brief, { post_ids: [post.id], product: post.product, label: `Apply ${open.length || 'your'} note${open.length === 1 ? '' : 's'}`,
    note_ids: open.map((n) => n.id), backup, before: planFingerprint(planFile) });
  return { id: jid, kind: 'edit-revise', label: 'Apply notes' };
}

// --- learning from notes ---------------------------------------------------------------------------------------------
// Notes a person has dealt with are turned, by the editor agent, into rules for future edits. The agent only PROPOSES them
// (edit/learn-proposal.json). Nothing reaches a style file until the person accepts it, because a rule changes every later edit.

const STYLE_HEADING = '## Learned from review notes';
const RULE_MIN = 12, RULE_MAX = 280, MAX_RULES = 6;
const globalStyle = () => path.join(CONTEXT, 'video-style.md');
const productStyle = (slug) => { assertSlug(slug, 'product'); return path.join(CONTEXT, 'products', slug, 'video-style.md'); };
const proposalFile = (post) => path.join(editDir(post), 'learn-proposal.json');

const eligibleNotes = (post) => listNotes(post).filter((n) => ['done', 'applied'].includes(n.status) && !n.learned);

// One rule, one line, plain text. Throws a 400 with the reason, so a person editing a suggestion sees what is wrong.
export function cleanRule(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length < RULE_MIN) throw httpError(400, `A rule needs at least ${RULE_MIN} characters, so it can be followed.`);
  if (t.length > RULE_MAX) throw httpError(400, `Keep a rule to ${RULE_MAX} characters or fewer: one clear instruction.`);
  if (/^[#>|`-]/.test(t) || t.includes('```')) throw httpError(400, 'A rule is a plain sentence: it cannot start with #, -, > or contain code fences.');
  return t;
}

function sanitizeProposal(raw, noteIds) {
  const valid = new Set(noteIds);
  const rules = [];
  for (const r of Array.isArray(raw?.rules) ? raw.rules : []) {
    let text; try { text = cleanRule(r?.text); } catch { continue; } // drop what cannot be followed rather than failing the whole proposal
    if (rules.some((x) => x.text.toLowerCase() === text.toLowerCase())) continue;
    rules.push({ id: `r${rules.length + 1}`, text, scope: r.scope === 'product' ? 'product' : 'global',
      from_notes: (Array.isArray(r.from_notes) ? r.from_notes : []).filter((id) => valid.has(id)), why: String(r.why || '').replace(/\s+/g, ' ').trim().slice(0, 300) });
    if (rules.length >= MAX_RULES) break;
  }
  return { summary: String(raw?.summary || '').replace(/\s+/g, ' ').trim().slice(0, 300), rules };
}

function readProposal(post) { return readJson(proposalFile(post)); }

export function buildLearnBrief(post, notes) {
  const folder = relOf(post);
  const lines = notes.map((n, i) => {
    const when = n.t === null ? 'about the whole video' : `at ${fmt(n.t)} in the video they watched`;
    const seen = n.context ? ` On screen then: words "${n.context.words_around}"${n.context.run_note ? `, in the part labelled "${n.context.run_note}"` : ''}${n.context.zoom ? `, a x${n.context.zoom} zoom` : ''}.` : '';
    const outcome = n.status === 'done' ? (n.reply?.outcome === 'applied' ? 'applied by the editor and CONFIRMED good by the person' : 'resolved by the person') : 'applied by the editor, not yet confirmed';
    const reply = n.reply?.text ? ` The editor replied: "${n.reply.text}"` : '';
    return `${i + 1}. [id ${n.id}] ${when}.${seen} The person wrote: "${n.text}". Outcome: ${outcome}.${reply}`;
  });
  return `Use the social-editor agent in LEARN mode (see "LEARN mode" in .claude/agents/social-editor.md). Follow context/video-style.md.

Brief
- Post folder: ${folder}/  (product: ${post.product})
- The person reviewed an edit and dealt with these notes. Work out what they reveal about this person's taste that should apply to FUTURE videos.
${lines.join('\n')}

Read context/video-style.md${stat(productStyle(post.product)) ? ` and context/products/${post.product}/video-style.md` : ''} first, so you do not repeat a rule that exists. Write ${folder}/edit/learn-proposal.json as the agent file describes, and change nothing else. Zero rules is a good answer when the notes were only about this clip. Reply with how many rules you propose, and why not if none.`;
}

export function startLearn(id) {
  const post = edited(id); assertIdle(post);
  if (readProposal(post)) throw httpError(409, 'There are suggested rules waiting for you. Add or dismiss them first.');
  const notes = eligibleNotes(post);
  if (!notes.length) throw httpError(400, 'There is nothing to learn from yet. Resolve a note, or apply notes and confirm the result, first.');
  fs.rmSync(proposalFile(post), { force: true });
  const jid = enqueueJob('edit-learn', buildLearnBrief(post, notes), { post_ids: [post.id], product: post.product, label: 'Learn from notes', note_ids: notes.map((n) => n.id) });
  return { id: jid, kind: 'edit-learn', label: 'Learn from notes' };
}

function markLearned(post, ids, jobId, rules) {
  const set = new Set(ids);
  saveNotes(post, listNotes(post).map((n) => (set.has(n.id) ? { ...n, learned: { job: jobId, rules, at: new Date().toISOString() } } : n)));
}

closeHooks['edit-learn'] = (job, params, status, code, log) => {
  const post = jobPost(params);
  if (!post || status !== 'done') return;
  const raw = readProposal(post);
  if (!raw || !Array.isArray(raw.rules)) { log('\nThe editor did not write a usable proposal, so nothing was suggested. The notes stay available to learn from.\n'); setMessage(job.id, params, 'The editor did not write any suggestions. Try again.'); fs.rmSync(proposalFile(post), { force: true }); return; }
  const clean = sanitizeProposal(raw, params.note_ids || []);
  if (!clean.rules.length) {
    fs.rmSync(proposalFile(post), { force: true });
    markLearned(post, params.note_ids || [], job.id, 0);
    setMessage(job.id, params, `Nothing general to learn: ${clean.summary || 'these notes were about this clip only.'}`);
    return;
  }
  fs.writeFileSync(proposalFile(post), JSON.stringify({ job: job.id, note_ids: params.note_ids || [], ...clean }, null, 2) + '\n');
  setMessage(job.id, params, `${clean.rules.length} rule${clean.rules.length === 1 ? '' : 's'} suggested. Review them before they are saved.`);
};

// Add one rule to the end of the "Learned from review notes" section of a style file (creating the file or section if needed).
// Returns false when the same rule is already there.
function appendRule(file, text, line, header) {
  let body; try { body = fs.readFileSync(file, 'utf8'); } catch { body = header; }
  if (!body.includes(STYLE_HEADING)) body = `${body.trimEnd()}\n\n${STYLE_HEADING}\n`;
  const norm = (x) => x.toLowerCase().replace(/\s+/g, ' ');
  if (body.split('\n').some((l) => l.startsWith('- ') && norm(l).includes(norm(text)))) return false;
  body = body.replace(/^\((?:No learned rules yet|Empty)\..*\)?\n?/m, ''); // the placeholder that says there are no learned rules yet
  const start = body.indexOf(STYLE_HEADING);
  const next = body.indexOf('\n## ', start + STYLE_HEADING.length);
  const end = next === -1 ? body.length : next;
  const section = body.slice(start, end).trimEnd();
  body = `${body.slice(0, start)}${section}\n${line}\n${next === -1 ? '' : `\n${body.slice(end + 1)}`}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return true;
}

// The person's decision on the suggestions. `rules` are the ones to keep, possibly reworded; an empty list dismisses them all.
export function resolveLearn(id, { rules = [] } = {}) {
  const post = edited(id);
  const prop = readProposal(post);
  if (!prop) throw httpError(404, 'There are no suggested rules to answer.');
  if (!Array.isArray(rules)) throw httpError(400, 'rules must be a list');
  const byId = new Map(prop.rules.map((r) => [r.id, r]));
  const chosen = rules.map((r) => {
    if (!byId.has(r?.id)) throw httpError(400, `Unknown suggestion ${r?.id}`);
    if (r.scope !== undefined && !['global', 'product'].includes(r.scope)) throw httpError(400, 'scope must be "global" or "product"');
    return { text: cleanRule(r.text ?? byId.get(r.id).text), scope: r.scope || byId.get(r.id).scope }; // validate everything before writing anything
  });
  const stamp = new Date().toLocaleDateString('en-CA');
  const added = []; let skipped = 0;
  for (const r of chosen) {
    const file = r.scope === 'product' ? productStyle(post.product) : globalStyle();
    const header = r.scope === 'product' ? `# Video editing style: ${post.product}\n\nRules for ${post.product} videos only. The editor reads them together with the general rules in context/video-style.md.\n` : '';
    if (appendRule(file, r.text, `- ${r.text} (${stamp}, ${post.product}/${post.folder})`, header)) added.push({ text: r.text, scope: r.scope, file: path.relative(REPO_ROOT, file) });
    else skipped++;
  }
  markLearned(post, prop.note_ids || [], prop.job, added.length);
  fs.rmSync(proposalFile(post), { force: true });
  return { added, skipped, dismissed: !chosen.length };
}

// --- what happens when a job ends ------------------------------------------------------------------------------------

function jobPost(params) {
  try { return getPost(params.post_ids?.[0]); } catch { return null; }
}

function restore(post, params, log) {
  try { fs.copyFileSync(path.join(dirOf(post), params.backup), path.join(editDir(post), 'edit.json')); log('\nThe previous plan was put back.\n'); }
  catch (e) { log(`\nCould not restore the previous plan: ${e.message}\n`); }
}

function setMessage(jobId, params, message) {
  db.prepare('UPDATE jobs SET params = ? WHERE id = ?').run(JSON.stringify({ ...params, message }), jobId);
}

// Start a draft render after an AI step. The render is now the newest job, so it carries the message the person should read.
function chainDraft(post, log, message = '') {
  const f = quote(relOf(post));
  const id = enqueueJob('edit-render', '', { post_ids: [post.id], product: post.product, label: 'Render draft', mode: 'draft', message,
    exec: `python3 tools/edit.py ${f} --draft && (python3 tools/qa.py ${f} --file edit/draft.mp4 || true)` });
  log(`\nRendering a draft to check it: job #${id}.\n`);
}

closeHooks['edit-plan'] = (job, params, status, code, log) => {
  const post = jobPost(params);
  if (!post || status !== 'done') return;
  const gate = checkPlan(relOf(post));
  if (!gate.ok) { log(`\nThe plan the editor wrote is not valid:\n${gate.out}\n`); setMessage(job.id, params, 'The editor wrote a plan that did not pass the check. See the log.'); return; }
  chainDraft(post, log, 'The editor planned the edit. Watch the draft and leave notes.');
};

closeHooks['edit-revise'] = (job, params, status, code, log) => {
  const post = jobPost(params);
  if (!post) return;
  const ids = new Set(params.note_ids || []);
  if (status !== 'done') { restore(post, params, log); setMessage(job.id, params, 'The run did not finish, so nothing was changed.'); return; }
  const gate = checkPlan(relOf(post));
  if (!gate.ok) { log(`\nThe revised plan is not valid:\n${gate.out}\n`); restore(post, params, log); setMessage(job.id, params, 'The editor produced a plan that did not pass the check, so nothing was changed.'); return; }
  const changed = planFingerprint(path.join(editDir(post), 'edit.json')) !== params.before;
  const reply = readJson(path.join(editDir(post), 'revise-reply.json'));
  const byId = new Map((reply?.notes || []).map((r) => [r.id, r]));
  let applied = 0;
  const notes = listNotes(post).map((n) => {
    if (!ids.has(n.id)) return n;
    const r = byId.get(n.id);
    if (r && ['applied', 'not_possible', 'needs_human'].includes(r.outcome)) {
      const ok = r.outcome === 'applied' && changed;
      if (ok) applied++;
      return { ...n, status: ok ? 'applied' : 'open', reply: { outcome: ok ? 'applied' : r.outcome === 'applied' ? 'no_change' : r.outcome, text: String(r.text || '').slice(0, 600), job: job.id } };
    }
    if (changed) { applied++; return { ...n, status: 'applied', reply: { outcome: 'applied', text: '', job: job.id } }; }
    return { ...n, reply: { outcome: 'no_change', text: 'The editor made no change for this note.', job: job.id } };
  });
  saveNotes(post, notes);
  const message = changed ? `${applied} of ${ids.size} note${ids.size === 1 ? '' : 's'} applied. Check the new draft.` : 'The editor did not change the plan.';
  setMessage(job.id, params, message);
  if (changed) chainDraft(post, log, message); else log('\nThe plan did not change, so there is nothing new to render.\n');
};

// --- the whole picture for one post ----------------------------------------------------------------------------------

export function getEditState(id) {
  const post = edited(id);
  const dir = dirOf(post);
  const source = sourceInfo(post);
  const transcript = readJson(path.join(editDir(post), 'transcript.json'));
  const { plan, plan_error } = planTimeline(post);
  const renders = { draft: renderInfo(renderPath(post, 'draft')), final: renderInfo(renderPath(post, 'final')) };
  const planAt = stat(path.join(editDir(post), 'edit.json'))?.mtimeMs || 0;
  const stage = !source ? 'no-footage' : !transcript ? 'no-transcript' : !plan ? 'no-plan' : !renders.draft.exists && !renders.final.exists ? 'no-render' : 'ready';
  const newest = Math.max(renders.draft.version || 0, renders.final.version || 0);
  return {
    post: { id: post.id, uuid: post.uuid, platform: post.platform, product: post.product, folder: post.folder, topic: post.topic, status: post.status },
    path: path.relative(REPO_ROOT, dir),
    stage, source, transcript: transcript ? { duration: transcript.duration, words: (transcript.segments || []).reduce((n, s) => n + (s.words || []).length, 0), model: transcript.model } : null,
    plan, plan_error: plan_error || '', plan_newer_than_render: !!newest && planAt > newest + 1500,
    renders, qa: qaState(post, renders), notes: listNotes(post), job: editJob(post),
    learn: { eligible: eligibleNotes(post).length, proposal: readProposal(post), style_file: 'context/video-style.md', product_file: stat(productStyle(post.product)) ? `context/products/${post.product}/video-style.md` : '' },
  };
}

// Used by broll.js, which edits the same post folders.
export { edited, dirOf, relOf, editDir, assertIdle, needPlan, locate, readJson };
