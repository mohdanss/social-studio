// Faceless videos, server side: create the post, keep its settings and script, run the script writer (an agent job) and the
// voice/render jobs (tools/faceless.py), and serve the spec, narration and renders to the app's live preview and player.
// Files live in the post folder under faceless/ (see the top of tools/faceless_lib.py); the maths is all in Python.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { db } from './db.js';
import { CONTENT, REPO_ROOT, httpError } from './paths.js';
import { createPost, getPost, videoFile, syncContent } from './posts.js';
import { enqueueJob, closeHooks } from './jobs.js';

export const TYPE = 'faceless-video';
const MODES = ['write', 'adapt', 'revise'];
const MAX_SCRIPT = 12000;
const dirOf = (p) => path.join(CONTENT, p.platform, p.product, p.folder);
const relOf = (p) => path.relative(REPO_ROOT, dirOf(p));
const fdir = (p) => path.join(dirOf(p), 'faceless');
const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const J = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

function writeJson(f, data) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(`${f}.tmp`, f);
}

function faceless(id) {
  const post = getPost(id);
  if (post.type !== TYPE) throw httpError(400, `This is a ${post.type} post, not a faceless video.`);
  return post;
}

// The line worth showing from a Python failure: the traceback's last line, or the whole "package is not installed" help from
// tools/_venv.py (its last line alone reads as nonsense).
const errLine = (err) => {
  const e = String(err || '').trim();
  return /is not installed\. One-time setup:/.test(e) ? e.replace(/\s*\n\s*/g, ' ') : e.split('\n').pop();
};

function py(args, timeout = 60000, input = undefined) {
  const r = spawnSync('python3', ['tools/faceless.py', ...args], { cwd: REPO_ROOT, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 ** 2, input });
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || '').trim() || (r.error ? r.error.message : '') };
}

// --- the library: presets, themes, voices (cached: asking Python which voice engines work takes a second) ----------------

let optionsCache = null;
export function getOptions({ fresh = false } = {}) {
  if (!fresh && optionsCache && Date.now() - optionsCache.at < 60000) return optionsCache.data;
  const r = py(['options']);
  if (!r.ok) throw httpError(500, `Could not read the faceless library: ${errLine(r.err)}`);
  const data = JSON.parse(r.out);
  optionsCache = { at: Date.now(), data };
  return data;
}

const pending = new Map(); // voice id -> promise, so two clicks make one sample
export function voiceSample(voiceId) {
  const opts = getOptions();
  if (!opts.voices.some((v) => v.id === voiceId)) throw httpError(404, 'No such voice');
  if (!pending.has(voiceId)) {
    pending.set(voiceId, new Promise((resolve, reject) => {
      const child = spawn('python3', ['tools/faceless.py', 'sample', voiceId], { cwd: REPO_ROOT });
      let out = ''; let err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (code) => {
        pending.delete(voiceId);
        const file = out.trim().split('\n').pop();
        if (code === 0 && file && stat(file)) resolve(file);
        else reject(httpError(500, `The voice sample failed: ${(errLine(err) || 'unknown error')}`));
      });
    }));
  }
  return pending.get(voiceId);
}

// --- settings --------------------------------------------------------------------------------------------------------

const SETTING_KEYS = ['preset', 'theme', 'voice', 'size', 'captions', 'music', 'music_db', 'sfx', 'speed', 'brand_accent', 'watermark', 'topic', 'notes', 'mode',
  'appearance', 'font_display', 'font_body', 'theme_overrides'];

function cleanSettings(input, opts) {
  const s = {};
  for (const k of SETTING_KEYS) if (input[k] !== undefined) s[k] = input[k];
  const has = (list, v) => list.some((x) => (x.slug || x.id) === v);
  if (s.preset !== undefined && !has(opts.presets, s.preset)) throw httpError(400, `Unknown preset: ${s.preset}`);
  if (s.theme !== undefined && !has(opts.themes, s.theme)) throw httpError(400, `Unknown theme: ${s.theme}`);
  if (s.voice !== undefined && !has(opts.voices, s.voice)) throw httpError(400, `Unknown voice: ${s.voice}`);
  if (s.size !== undefined && !opts.sizes[s.size]) throw httpError(400, `Size must be one of ${Object.keys(opts.sizes).join(', ')}`);
  if (s.captions !== undefined && !['auto', 'on', 'off'].includes(s.captions)) throw httpError(400, 'Captions must be auto, on or off');
  if (s.music !== undefined && (typeof s.music !== 'string' || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(s.music))) throw httpError(400, 'Music must be "auto", "none" or a sound id');
  if (s.music_db !== undefined && s.music_db !== null && !(Number(s.music_db) >= -40 && Number(s.music_db) <= -6)) throw httpError(400, 'Music volume must be between -40 and -6 dB');
  if (s.speed !== undefined && !(Number(s.speed) >= 0.7 && Number(s.speed) <= 1.4)) throw httpError(400, 'Voice speed must be between 0.7 and 1.4');
  if (s.mode !== undefined && !['generate', 'script'].includes(s.mode)) throw httpError(400, 'Mode must be generate or script');
  if (s.appearance !== undefined && !['theme', 'light', 'dark'].includes(s.appearance)) throw httpError(400, 'Appearance must be theme, light or dark');
  for (const k of ['font_display', 'font_body']) {
    if (s[k] !== undefined && s[k] !== '' && !opts.fonts.some((f) => f.family === s[k])) throw httpError(400, `${s[k]} is not in the font library`);
  }
  if (s.theme_overrides !== undefined) {
    if (s.theme_overrides === null) s.theme_overrides = {};
    if (typeof s.theme_overrides !== 'object' || Array.isArray(s.theme_overrides)) throw httpError(400, 'Theme overrides must be an object');
    const r = py(['theme-check', '--partial'], 30000, JSON.stringify(s.theme_overrides));
    let res = {}; try { res = JSON.parse(r.out); } catch { /* below */ }
    if (!r.ok) throw httpError(400, (res.errors || [r.err || 'The theme changes are not valid'])[0]);
  }
  if (s.speed !== undefined) s.speed = Number(s.speed);
  if (s.music_db !== undefined && s.music_db !== null) s.music_db = Number(s.music_db);
  for (const k of ['watermark', 'topic', 'notes']) if (s[k] !== undefined) s[k] = String(s[k] ?? '').trim().slice(0, k === 'notes' ? 2000 : k === 'topic' ? 300 : 40);
  for (const k of ['sfx', 'brand_accent']) if (s[k] !== undefined) s[k] = !!s[k];
  return s;
}

export function updateSettings(id, input = {}) {
  const post = faceless(id);
  assertIdle(post);
  const cur = readJson(path.join(fdir(post), 'settings.json')) || {};
  const next = { ...cur, ...cleanSettings(input, getOptions()), product: post.product };
  if (JSON.stringify(next) !== JSON.stringify(cur)) writeJson(path.join(fdir(post), 'settings.json'), next);
  return getState(id);
}

// --- create ----------------------------------------------------------------------------------------------------------

export function createFaceless(body = {}) {
  const opts = getOptions();
  const mode = body.mode === 'script' ? 'script' : 'generate';
  const script = String(body.script || '').trim();
  const topic = String(body.topic || '').trim();
  if (mode === 'script' && script.length < 20) throw httpError(400, 'Paste your script (at least a sentence or two).');
  if (script.length > MAX_SCRIPT) throw httpError(400, `The script is too long (${MAX_SCRIPT} characters at most; about four minutes of speech).`);
  if (mode === 'generate' && topic.length < 4) throw httpError(400, 'Give a topic for the script.');
  const settings = cleanSettings({ ...body, mode }, opts);
  const preset = opts.presets.find((p) => p.slug === (settings.preset || 'explainer')) || opts.presets[0];
  const post = createPost({ platform: body.platform, product: body.product, date: body.date, type: TYPE,
    topic: topic || script.split(/[.!?\n]/)[0].slice(0, 90), status: 'draft', notes: body.notes ? `Brief: ${String(body.notes).slice(0, 500)}` : '' });
  const brandTheme = opts.themes.find((t) => t.product === post.product && !t.custom);
  const s = { preset: preset.slug, theme: brandTheme?.slug || preset.theme, voice: preset.voice, size: '1080x1920', captions: preset.captions || 'auto', music: 'auto', ...settings, product: post.product };
  writeJson(path.join(fdir(post), 'settings.json'), s);
  if (mode === 'script') fs.writeFileSync(path.join(fdir(post), 'given-script.txt'), script + '\n');
  let job = null; let split = null;
  if (mode === 'script' && body.start === 'split') split = splitScript(post.id);
  else if (body.start !== 'none') job = startWrite(post.id, { mode: mode === 'script' ? 'adapt' : 'write' });
  return { post: getPost(post.id), job, split };
}

// --- script ----------------------------------------------------------------------------------------------------------

export function buildWriteBrief(post, mode, instruction) {
  const s = readJson(path.join(fdir(post), 'settings.json')) || {};
  const f = relOf(post);
  const what = {
    write: `WRITE mode: write a new script about the topic below.\n- Topic: ${s.topic || post.topic || '<none: pick one that fits the preset and the product>'}`,
    adapt: `ADAPT mode: turn the person's own script in ${f}/faceless/given-script.txt into scenes. Keep their words exactly as written.`,
    revise: `REVISE mode: change ${f}/faceless/script.json as follows, and nothing else:\n"""\n${instruction}\n"""`,
  }[mode];
  return `Use the faceless-writer agent for this job. Follow context/faceless-style.md, faceless/presets/${s.preset || 'explainer'}.json and the script format at the top of tools/faceless_lib.py.

Brief
- Post folder: ${f}/  (settings in ${f}/faceless/settings.json)
- Platform: ${post.platform} (caption rules in context/platforms/${post.platform}.md); product: ${post.product} (context/products/${post.product}/)
- Format preset: ${s.preset || 'explainer'}; theme: ${s.theme}; voice: ${s.voice}
- ${what}
- Notes from the person: ${s.notes || '<none>'}

Write ${f}/faceless/script.json${mode === 'revise' ? '' : ` and ${f}/post.md (the caption)`}, then run \`python3 tools/faceless.py check ${f}\` until it prints OK. Do not render, voice, register or publish. Reply with the scene count, the estimated length, the hook, and anything I should check.`;
}

function scriptFile(post) { return path.join(fdir(post), 'script.json'); }

export function startWrite(id, { mode = 'write', instruction } = {}) {
  const post = faceless(id);
  assertIdle(post);
  if (!MODES.includes(mode)) throw httpError(400, `mode must be one of ${MODES.join(', ')}`);
  const text = String(instruction || '').trim();
  if (mode === 'revise') {
    if (!stat(scriptFile(post))) throw httpError(409, 'There is no script to revise yet. Write one first.');
    if (text.length < 8) throw httpError(400, 'Say what should change in the script, for example "make the hook a question and cut scene 4".');
    if (text.length > 3000) throw httpError(400, 'The instruction is too long (3000 characters at most).');
  }
  if (mode === 'adapt' && !stat(path.join(fdir(post), 'given-script.txt'))) throw httpError(409, 'There is no script of yours to adapt. Paste it first.');
  const label = { write: 'Write the script', adapt: 'Turn your script into scenes', revise: 'Revise the script' }[mode];
  const backup = backupScript(post);
  const jid = enqueueJob('faceless-script', buildWriteBrief(post, mode, text), { post_ids: [post.id], product: post.product, label, mode, backup });
  return { id: jid, kind: 'faceless-script', label };
}

function backupScript(post) {
  const f = scriptFile(post);
  if (!stat(f)) return '';
  const dir = path.join(fdir(post), '.history');
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, `script-${Date.now()}.json`);
  fs.copyFileSync(f, to);
  return path.relative(REPO_ROOT, to);
}

// When the writer finishes, the check is the gate: a script that fails it is put back to the version before the job.
closeHooks['faceless-script'] = (job, params, status, code, log) => {
  const post = getPost(params.post_ids[0]);
  const f = relOf(post);
  const r = py(['check', f]);
  if (status === 'done' && r.ok) { log(`\n--- script check ---\n${r.out}`); return; }
  const why = status !== 'done' ? `The job ${status}.` : `The script does not pass the check:\n${r.out}${r.err}`;
  if (params.backup && stat(path.join(REPO_ROOT, params.backup))) {
    fs.copyFileSync(path.join(REPO_ROOT, params.backup), scriptFile(post));
    log(`\n${why}\nThe previous script was put back.\n`);
  } else log(`\n${why}\n`);
};

export function splitScript(id, { force = false } = {}) {
  const post = faceless(id);
  assertIdle(post);
  if (stat(scriptFile(post)) && !force) throw httpError(409, 'There is already a script. Splitting again replaces it.');
  if (stat(scriptFile(post))) backupScript(post);
  const r = py(['split', relOf(post), '--force']);
  if (!r.ok) throw httpError(400, errLine(r.err) || 'The script could not be split.');
  return { message: r.out.trim() };
}

export function saveScript(id, { script, given } = {}) {
  const post = faceless(id);
  assertIdle(post);
  if (given !== undefined) {
    const text = String(given).trim();
    if (text.length > MAX_SCRIPT) throw httpError(400, `The script is too long (${MAX_SCRIPT} characters at most).`);
    fs.mkdirSync(fdir(post), { recursive: true });
    fs.writeFileSync(path.join(fdir(post), 'given-script.txt'), text + '\n');
  }
  if (script !== undefined) {
    if (!script || typeof script !== 'object' || !Array.isArray(script.scenes)) throw httpError(400, 'The script must have a list of scenes.');
    const f = scriptFile(post);
    const prev = stat(f) ? fs.readFileSync(f) : null;
    writeJson(f, script);
    const r = py(['check', relOf(post)]);
    if (!r.ok) {
      if (prev) fs.writeFileSync(f, prev); else fs.unlinkSync(f);
      const first = r.out.split('\n').find((l) => l.startsWith('ERROR ')) || errLine(r.err) || 'The script is not valid.';
      throw httpError(400, first.replace(/^ERROR /, ''));
    }
  }
  return getState(id);
}

// --- voice and render jobs ---------------------------------------------------------------------------------------------

function fJob(post) {
  const rows = db.prepare("SELECT id, kind, status, params, created_at, started_at, finished_at FROM jobs WHERE kind LIKE 'faceless-%' ORDER BY id DESC LIMIT 100").all();
  for (const r of rows) {
    const params = J(r.params);
    if (!(params.post_ids || []).includes(post.id)) continue;
    return { id: r.id, kind: r.kind, label: params.label || r.kind, status: r.status, created_at: r.created_at, started_at: r.started_at, finished_at: r.finished_at, mode: params.mode || '' };
  }
  return null;
}

function assertIdle(post, kinds) {
  const j = fJob(post);
  if (j && ['running', 'queued'].includes(j.status) && (!kinds || kinds.includes(j.kind))) throw httpError(409, `${j.label} is already running for this video. Wait for it to finish, or cancel it.`);
}

function needScript(post) {
  if (!stat(scriptFile(post))) throw httpError(409, 'There is no script yet. Write one or bring your own first.');
  const r = py(['check', relOf(post)]);
  if (!r.ok) throw httpError(409, `The script is not valid yet: ${(r.out.split('\n').find((l) => l.startsWith('ERROR ')) || r.err).replace(/^ERROR /, '')}`);
}

export function startVoice(id) {
  const post = faceless(id); assertIdle(post); needScript(post);
  const jid = enqueueJob('faceless-voice', '', { post_ids: [post.id], product: post.product, label: 'Record the voice', exec: `python3 tools/faceless.py voice ${quote(relOf(post))}` });
  return { id: jid, kind: 'faceless-voice', label: 'Record the voice' };
}

export function startRender(id, mode) {
  const post = faceless(id); assertIdle(post); needScript(post);
  if (!['draft', 'final'].includes(mode)) throw httpError(400, 'mode must be "draft" or "final"');
  const label = mode === 'draft' ? 'Render a draft' : 'Render the final video';
  const jid = enqueueJob('faceless-render', '', { post_ids: [post.id], product: post.product, label, mode,
    exec: `python3 tools/faceless.py render ${quote(relOf(post))}${mode === 'draft' ? ' --draft' : ''}` });
  return { id: jid, kind: 'faceless-render', label };
}
closeHooks['faceless-render'] = () => syncContent();

// --- what the screen shows ---------------------------------------------------------------------------------------------

export function getSpec(id) {
  const post = faceless(id);
  const r = py(['spec', relOf(post)]);
  if (!r.ok) throw httpError(409, r.err.split('\n').filter(Boolean).slice(-3).join(' ') || 'The script is not valid yet.');
  const spec = JSON.parse(r.out);
  const narr = path.join(fdir(post), 'voice', 'narration.wav');
  spec.narration_url = spec.narration_fresh ? `/api/posts/${post.uuid}/faceless/narration?v=${Math.floor(stat(narr)?.mtimeMs || 0)}` : null;
  return spec;
}

export function narrationPath(id) { const f = path.join(fdir(faceless(id)), 'voice', 'narration.wav'); return stat(f) ? f : null; }
export function posterPath(id) { const f = path.join(fdir(faceless(id)), 'poster.png'); return stat(f) ? f : null; }
export function renderPath(id, which) {
  const post = faceless(id);
  if (which === 'draft') { const f = path.join(fdir(post), 'draft.mp4'); return stat(f) ? f : null; }
  return videoFile(dirOf(post));
}

const info = (f) => { const s = f && stat(f); return s ? { exists: true, version: Math.floor(s.mtimeMs), size_mb: Math.round(s.size / 1e5) / 10 } : { exists: false }; };

export function getState(id) {
  const post = faceless(id);
  const dir = fdir(post);
  const settings = readJson(path.join(dir, 'settings.json')) || {};
  const script = readJson(path.join(dir, 'script.json'));
  let given = ''; try { given = fs.readFileSync(path.join(dir, 'given-script.txt'), 'utf8'); } catch { /* none */ }
  let check = null;
  if (script) {
    const r = py(['check', relOf(post)]);
    const lines = (r.out + '\n' + r.err).split('\n');
    check = { ok: r.ok, errors: lines.filter((l) => l.startsWith('ERROR ')).map((l) => l.slice(6)),
      warnings: lines.filter((l) => l.startsWith('WARNING ')).map((l) => l.slice(8)), summary: lines.find((l) => l.startsWith('OK ')) || '' };
  }
  const scriptMtime = stat(path.join(dir, 'script.json'))?.mtimeMs || 0;
  const settingsMtime = stat(path.join(dir, 'settings.json'))?.mtimeMs || 0;
  const draft = info(path.join(dir, 'draft.mp4'));
  const final = info(videoFile(dirOf(post)));
  const changed = Math.floor(Math.max(scriptMtime, settingsMtime));
  return {
    post, folder: relOf(post), settings, script, given, check, job: fJob(post),
    renders: { draft: { ...draft, out_of_date: draft.exists && draft.version < changed }, final: { ...final, out_of_date: final.exists && final.version < changed } },
    has_poster: !!stat(path.join(dir, 'poster.png')), caption: post.text || '',
  };
}

export function listFaceless() {
  return db.prepare("SELECT * FROM posts WHERE type = ? AND status != 'archived' ORDER BY folder DESC, id DESC").all(TYPE).map((p) => {
    const s = readJson(path.join(fdir(p), 'settings.json')) || {};
    return { ...p, preset: s.preset, theme: s.theme, voice: s.voice, size: s.size, has_script: !!stat(path.join(fdir(p), 'script.json')),
      has_poster: !!stat(path.join(fdir(p), 'poster.png')), job: fJob(p) };
  });
}

// --- themes: the editor saves custom themes next to the curated ones (faceless/themes/, shared through git) -------------

function pyJson(args, input) {
  const r = py(args, 60000, input === undefined ? undefined : JSON.stringify(input));
  let data = null; try { data = JSON.parse(r.out); } catch { /* not JSON */ }
  return { ...r, data };
}

export function checkTheme(theme) {
  const r = pyJson(['theme-check'], theme);
  if (!r.data) throw httpError(500, r.err || 'The theme could not be checked.');
  return r.data;
}

export function saveTheme(theme, { overwrite = false } = {}) {
  if (!theme || typeof theme !== 'object') throw httpError(400, 'Send the theme to save.');
  const r = pyJson(['theme-save', ...(overwrite ? ['--overwrite'] : [])], theme);
  if (!r.ok) throw httpError(400, errLine(r.err) || 'The theme could not be saved.');
  optionsCache = null;
  return { ...r.data, options: getOptions({ fresh: true }) };
}

export function deleteTheme(slug) {
  const r = pyJson(['theme-delete', String(slug)]);
  if (!r.ok) throw httpError(400, errLine(r.err) || 'The theme could not be deleted.');
  const using = listFaceless().filter((p) => p.theme === slug).length;
  optionsCache = null;
  return { ok: true, videos_using_it: using };
}

// A sample video in any theme (saved or being edited), for the theme gallery and editor. Estimated timing, no voice.
export function previewSpec(body = {}) {
  const r = pyJson(['preview'], { theme: body.theme, settings: body.settings, size: body.size, script: body.script });
  if (!r.ok || !r.data) throw httpError(400, errLine(r.err) || 'The preview could not be built.');
  return r.data;
}
