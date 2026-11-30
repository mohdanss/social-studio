// The video review screen's server side: edit state by stage, timestamped notes, and the jobs behind the buttons
// (render, transcribe, plan, apply notes). Runs in an isolated temp copy of the app with stub tools and a stub agent,
// so it needs no ffmpeg, no AI account and no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const WORDS = [['Hello', 0, 0.4], ['there,', 0.4, 0.8], ['friends.', 0.9, 1.4], ['Uh', 2.2, 2.4], ['no', 2.4, 2.6], ['wait.', 2.6, 3.0],
  ['This', 3.8, 4.1], ['is', 4.1, 4.3], ['the', 4.3, 4.5], ['real', 4.5, 4.9], ['take', 4.9, 5.4], ['now.', 5.4, 5.9]];

const AGENT = `
import json, os, re, sys
brief = sys.stdin.read()
mode = os.environ.get("STUB_MODE", "ok")
if mode == "fail":
    sys.exit(3)
folder = re.search(r"Post folder: (\\S+)/", brief).group(1)
ids = re.findall(r"\\[id (n_[0-9a-f]+)\\]", brief)
if "LEARN mode" in brief:
    if mode == "learn_ok":
        json.dump({"summary": "They want tighter pacing.", "rules": [
            {"text": "Cut pauses longer than 0.4s between sentences.", "scope": "global", "from_notes": [ids[0], "n_unknown"], "why": "Two notes asked for tighter pauses."},
            {"text": "Use the brand lime for the caption highlight.", "scope": "product", "from_notes": ids[:1], "why": "A colour note."},
            {"text": "too short", "scope": "global", "from_notes": [], "why": "dropped: cannot be followed"},
            {"text": "# Not a rule", "scope": "global", "from_notes": [], "why": "dropped: heading"},
            {"text": "cut pauses longer than 0.4s between sentences.", "scope": "global", "from_notes": [], "why": "dropped: duplicate"}]},
            open(folder + "/edit/learn-proposal.json", "w"))
    elif mode == "learn_none":
        json.dump({"summary": "the notes were about this clip only.", "rules": []}, open(folder + "/edit/learn-proposal.json", "w"))
    elif mode == "learn_garbage":
        open(folder + "/edit/learn-proposal.json", "w").write("not json at all")
    print("stub learn done")
    sys.exit(0)
plan_path = folder + "/edit/edit.json"
plan = json.load(open(plan_path))
if mode == "invalid":
    open(plan_path, "w").write("{ not json")
elif mode == "ok":
    plan["zooms"] = [{"start": 4.2, "end": 5.0, "scale": 1.2, "note": "from a note"}]
    json.dump(plan, open(plan_path, "w"))
replies = []
for n, i in enumerate(ids):
    replies.append({"id": i, "outcome": "applied" if n == 0 else "not_possible", "text": "Added a zoom." if n == 0 else "That is about the picture."})
if mode != "silent":
    json.dump({"notes": replies}, open(folder + "/edit/revise-reply.json", "w"))
print("stub agent done")
`;
const STUB_EDIT = `
import sys, pathlib
folder = pathlib.Path(sys.argv[1]); draft = "--draft" in sys.argv
out = folder / "edit" / "draft.mp4" if draft else folder / "post.mp4"
out.write_bytes(b"fake video")
print("rendered", out.name)
`;
const STUB_CAPTURE = `
import sys, json, os, base64
a = sys.argv
out = a[a.index("--out") + 1]
if os.environ.get("CAPTURE_LOG"):
    json.dump(a[1:], open(os.environ["CAPTURE_LOG"], "w"))
if os.environ.get("CAPTURE_MODE") == "fail":
    sys.exit("Could not capture that page: net::ERR_NAME_NOT_RESOLVED")
open(out, "wb").write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
json.dump({"title": "Acme launch page", "url": a[1], "width": 1280, "height": 800, "file": out}, sys.stdout)
`;
const STUB_QA = `
import sys, pathlib, json
folder = pathlib.Path(sys.argv[1]); qa = folder / "edit" / "qa"; qa.mkdir(parents=True, exist_ok=True)
(qa / "qa.json").write_text(json.dumps({"file": "post.mp4", "status": "WARN", "framing": "The green box is what the video shows.",
  "checks": [{"level": "WARN", "id": "dead-air", "message": "pause at 0:03"}, {"level": "PASS", "id": "size", "message": "1080x1920"}],
  "metrics": {"lufs": -14.2}, "frames": [{"t": 0.3, "label": "hook", "path": "edit/qa/frame-00.png"}]}))
(qa / "sheet.png").write_bytes(b"png")
`;

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-review-'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  for (const name of ['server', 'context', 'tools']) fs.cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tools', 'edit.py'), STUB_EDIT);
  fs.writeFileSync(path.join(dir, 'tools', 'qa.py'), STUB_QA);
  fs.writeFileSync(path.join(dir, 'tools', 'capture.py'), STUB_CAPTURE); // no browser in the test suite
  fs.writeFileSync(path.join(dir, 'stub_agent.py'), AGENT);
  fs.mkdirSync(path.join(dir, 'content'));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const imp = (f) => import(pathToFileURL(path.join(dir, f)));
  const dbm = await imp('server/lib/db.js');
  const posts = await imp('server/lib/posts.js');
  const jobs = await imp('server/lib/jobs.js');
  const ve = await imp('server/lib/video-edit.js');
  const brief = await imp('server/lib/edit-brief.js');
  process.env.SOCIAL_AUDIO_DIR = path.join(dir, 'audio'); // the sound library lives in the temp app, for node and for the python tools it runs
  const au = await imp('server/lib/audio.js');
  const br = await imp('server/lib/broll.js');
  dbm.setSetting('claude_cmd', 'python3 stub_agent.py');
  const post = posts.createPost({ platform: 'instagram', product: 'leafline', type: 'edited-video', date: '2026-12-01', status: 'draft', topic: 'Review test' });
  const folder = path.join(dir, 'content', 'instagram', 'leafline', post.folder);
  const write = (rel, data) => { fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true }); fs.writeFileSync(path.join(folder, rel), typeof data === 'string' ? data : JSON.stringify(data)); };
  const segs = [[0, 3], [3, 6], [6, 12]].map(([a, b], id) => ({ id, words: WORDS.slice(a, b).map(([word, start, end]) => ({ word, start, end, probability: 0.9 })) }));
  const fixtures = {
    footage: () => write('source/clip.mp4', 'x'),
    transcript: () => write('edit/transcript.json', { source: 'source/clip.mp4', model: 'test', language: 'en', duration: 6.4,
      segments: segs.map((s) => ({ ...s, start: s.words[0].start, end: s.words.at(-1).end, text: s.words.map((w) => w.word).join(' ') })) }),
    plan: () => write('edit/edit.json', { keep: [{ start: 0, end: 1.5, note: 'hook' }, { start: 3.7, end: 6.0, note: 'take' }], zooms: [] }),
    render: (which = 'draft') => write(which === 'draft' ? 'edit/draft.mp4' : 'post.mp4', 'video'),
  };
  const waitIdle = async () => {
    for (let i = 0; i < 200; i++) {
      const busy = dbm.db.prepare("SELECT 1 FROM jobs WHERE kind LIKE 'edit-%' AND status IN ('running','queued')").get();
      if (!busy) { await new Promise((r) => setTimeout(r, 50)); if (!dbm.db.prepare("SELECT 1 FROM jobs WHERE kind LIKE 'edit-%' AND status IN ('running','queued')").get()) return; }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('jobs did not finish');
  };
  const cleanup = () => { delete process.env.SOCIAL_AUDIO_DIR; dbm.db.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, folder, post, posts, jobs, ve, brief, au, br, dbm, fixtures, waitIdle, cleanup, read: (rel) => JSON.parse(fs.readFileSync(path.join(folder, rel), 'utf8')) };
}

test('the edit state moves through its stages', async () => {
  const t = await setup();
  try {
    const stage = () => t.ve.getEditState(t.post.uuid).stage;
    assert.equal(stage(), 'no-footage');
    t.fixtures.footage(); assert.equal(stage(), 'no-transcript');
    t.fixtures.transcript(); assert.equal(stage(), 'no-plan');
    t.fixtures.plan(); assert.equal(stage(), 'no-render');
    t.fixtures.render('draft');
    const s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.stage, 'ready');
    assert.equal(s.renders.draft.exists, true);
    assert.equal(s.renders.final.exists, false);
    assert.equal(s.source.name, 'clip.mp4');
    assert.equal(s.transcript.words, 12);
    assert.equal(s.plan.runs.length, 2);
    assert.equal(s.plan.cuts.find((c) => c.kind === 'join').text, 'Uh no wait.');
    assert.ok(s.plan.duration > 3 && s.plan.duration < 6);
    assert.deepEqual(s.notes, []);
    assert.equal(s.job, null);
  } finally { t.cleanup(); }
});

test('a plan that is not valid is reported, not thrown', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript();
    fs.mkdirSync(path.join(t.folder, 'edit'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 50, end: 60 }] }));
    const s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.stage, 'no-plan');
    assert.match(s.plan_error, /outside the footage/);
    assert.throws(() => t.ve.startRender(t.post.uuid, 'draft'), /not valid/);
  } finally { t.cleanup(); }
});

test('notes: add, edit, resolve and delete, with validation', async () => {
  const t = await setup();
  try {
    const a = t.ve.addNote(t.post.uuid, { t: 4.237, text: '  Make the logo bigger  ', render: 'draft' });
    assert.equal(a.t, 4.24); assert.equal(a.text, 'Make the logo bigger'); assert.equal(a.status, 'open'); assert.equal(a.render, 'draft');
    const general = t.ve.addNote(t.post.uuid, { t: null, text: 'Overall a bit long' });
    assert.equal(general.t, null);
    assert.throws(() => t.ve.addNote(t.post.uuid, { t: 1, text: '   ' }), /Write the note/);
    assert.throws(() => t.ve.addNote(t.post.uuid, { t: -1, text: 'x' }), /number of seconds/);
    assert.throws(() => t.ve.addNote(t.post.uuid, { t: 'soon', text: 'x' }), /number of seconds/);
    assert.throws(() => t.ve.addNote(t.post.uuid, { t: 1, text: 'x'.repeat(2001) }), /2000/);
    assert.equal(t.ve.updateNote(t.post.uuid, a.id, { text: 'Bigger logo, please', status: 'done' }).status, 'done');
    assert.throws(() => t.ve.updateNote(t.post.uuid, a.id, { status: 'banana' }), /Status must be/);
    assert.throws(() => t.ve.updateNote(t.post.uuid, 'n_nope', { text: 'x' }), /No such note/);
    assert.equal(t.ve.listNotes(t.posts.getPost(t.post.uuid)).length, 2);
    t.ve.deleteNote(t.post.uuid, general.id);
    assert.deepEqual(t.ve.listNotes(t.posts.getPost(t.post.uuid)).map((n) => n.id), [a.id]);
    // the file on disk is what the CLI and agents see
    assert.equal(t.read('edit/notes.json').notes[0].text, 'Bigger logo, please');
  } finally { t.cleanup(); }
});

test('a render made after the post was registered shows up (video_ver follows the file)', async () => {
  const t = await setup();
  try {
    assert.equal(t.posts.getPost(t.post.uuid).video_ver, 0, 'no video yet');
    t.fixtures.render('final');
    t.posts.syncContent();
    const first = t.posts.getPost(t.post.uuid).video_ver;
    assert.ok(first > 0, 'a re-sync picks up a video that appeared later');
    fs.utimesSync(path.join(t.folder, 'post.mp4'), new Date(), new Date(Date.now() + 5000));
    t.posts.syncContent();
    assert.ok(t.posts.getPost(t.post.uuid).video_ver > first, 're-rendering moves the version, so the player and cards reload it');
  } finally { t.cleanup(); }
});

test('only edited-video posts have an edit', async () => {
  const t = await setup();
  try {
    const other = t.posts.createPost({ platform: 'instagram', product: 'leafline', type: 'image', date: '2026-12-02', status: 'draft', topic: 'Plain' });
    assert.throws(() => t.ve.getEditState(other.uuid), /not an edited video/);
    assert.throws(() => t.ve.addNote(other.uuid, { t: 1, text: 'x' }), /not an edited video/);
  } finally { t.cleanup(); }
});

test('rendering runs as a job, one at a time, and produces the file', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    assert.throws(() => t.ve.startRender(t.post.uuid, 'sideways'), /draft" or "final/);
    const job = t.ve.startRender(t.post.uuid, 'draft');
    assert.equal(job.label, 'Render draft');
    assert.throws(() => t.ve.startRender(t.post.uuid, 'final'), /already running/);
    assert.equal(t.ve.getEditState(t.post.uuid).job.status === 'running' || t.ve.getEditState(t.post.uuid).job.status === 'queued', true);
    await t.waitIdle();
    let s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.job.status, 'done');
    assert.equal(s.renders.draft.exists, true);
    assert.equal(s.qa.status, 'WARN');
    assert.equal(s.qa.checks[0].id, 'dead-air');
    assert.equal(s.qa.has_sheet, true);
    t.ve.startRender(t.post.uuid, 'final'); await t.waitIdle();
    s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.renders.final.exists, true);
    assert.equal(s.stage, 'ready');
  } finally { t.cleanup(); }
});

test('transcribe and plan need their inputs first', async () => {
  const t = await setup();
  try {
    assert.throws(() => t.ve.startTranscribe(t.post.uuid), /no footage/);
    t.fixtures.footage();
    assert.throws(() => t.ve.startPlan(t.post.uuid), /Transcribe the footage first/);
    t.fixtures.transcript();
    const job = t.ve.startPlan(t.post.uuid, { notes: 'speaker on the left' });
    assert.equal(job.kind, 'edit-plan');
    await t.waitIdle();
    // the stub agent writes no plan for a planning brief, so the job is done but no plan exists and nothing is rendered
    assert.equal(t.ve.getEditState(t.post.uuid).stage, 'no-plan');
  } finally { t.cleanup(); }
});

test('applying notes: the agent changes the plan, notes get replies, a draft is rendered', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    const n1 = t.ve.addNote(t.post.uuid, { t: 1.0, text: 'Zoom in on this' });
    const n2 = t.ve.addNote(t.post.uuid, { t: null, text: 'Make the speaker smile' });
    const done = t.ve.addNote(t.post.uuid, { t: 2, text: 'Already handled' });
    t.ve.updateNote(t.post.uuid, done.id, { status: 'done' });
    process.env.STUB_MODE = 'ok';
    t.ve.startRevise(t.post.uuid, {});
    await t.waitIdle();
    const notes = Object.fromEntries(t.ve.listNotes(t.posts.getPost(t.post.uuid)).map((n) => [n.id, n]));
    assert.equal(notes[n1.id].status, 'applied');
    assert.equal(notes[n1.id].reply.text, 'Added a zoom.');
    assert.equal(notes[n2.id].status, 'open');
    assert.equal(notes[n2.id].reply.outcome, 'not_possible');
    assert.equal(notes[done.id].status, 'done');
    assert.equal(notes[done.id].reply, undefined, 'a resolved note is not sent to the agent');
    assert.equal(t.read('edit/edit.json').zooms.length, 1);
    const jobs = t.dbm.db.prepare("SELECT kind, status FROM jobs WHERE kind LIKE 'edit-%' ORDER BY id").all();
    assert.deepEqual(jobs.map((j) => j.kind), ['edit-revise', 'edit-render']);
    assert.ok(jobs.every((j) => j.status === 'done'));
    assert.equal(t.ve.getEditState(t.post.uuid).renders.draft.exists, true);
    // the newest job is the draft render, and it carries the result for the person to read
    const latest = t.ve.getEditState(t.post.uuid).job;
    assert.equal(latest.kind, 'edit-render');
    assert.equal(latest.message, '1 of 2 notes applied. Check the new draft.');
    // the brief the agent got carried the note ids, the output time and the words on screen there
    const brief = t.dbm.db.prepare("SELECT brief FROM jobs WHERE kind = 'edit-revise'").get().brief;
    assert.match(brief, new RegExp(`\\[id ${n1.id}\\] at 0:01.0`));
    assert.match(brief, /words: "Hello there, \[friends\.\]|words: "[^"]*\[[^\]]+\]/);
    assert.match(brief, /about the whole video: "Make the speaker smile"/);
    assert.doesNotMatch(brief, /Already handled/);
  } finally { t.cleanup(); }
});

test('applying notes: a failed or invalid agent run restores the plan and changes no note', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    t.ve.addNote(t.post.uuid, { t: 1.0, text: 'Zoom in on this' });
    assert.ok(t.brief.checkPlan(path.relative(t.dir, t.folder)).ok); // a revise normalises the plan first, so compare against the normalised one
    const before = t.read('edit/edit.json');
    for (const mode of ['fail', 'invalid']) {
      process.env.STUB_MODE = mode;
      t.ve.startRevise(t.post.uuid, {});
      await t.waitIdle();
      const normalised = t.read('edit/edit.json');
      assert.deepEqual(normalised.keep.map((k) => [k.start, k.end]), before.keep.map((k) => [k.start, k.end]), `${mode}: plan restored`);
      assert.equal(t.ve.listNotes(t.posts.getPost(t.post.uuid))[0].status, 'open', `${mode}: note untouched`);
      assert.match(t.ve.getEditState(t.post.uuid).job.message, /nothing was changed/, mode);
    }
    assert.equal(t.dbm.db.prepare("SELECT COUNT(*) n FROM jobs WHERE kind = 'edit-render'").get().n, 0, 'nothing was rendered');
  } finally { t.cleanup(); }
});

test('applying notes: no change and no reply leaves the note open with an explanation', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    t.ve.addNote(t.post.uuid, { t: 1.0, text: 'Do something vague' });
    process.env.STUB_MODE = 'silent';
    t.ve.startRevise(t.post.uuid, {}); await t.waitIdle();
    const n = t.ve.listNotes(t.posts.getPost(t.post.uuid))[0];
    assert.equal(n.status, 'open');
    assert.equal(n.reply.outcome, 'no_change');
    assert.equal(t.ve.getEditState(t.post.uuid).job.message, 'The editor did not change the plan.');
  } finally { t.cleanup(); }
});

test('applying notes needs something to apply', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    assert.throws(() => t.ve.startRevise(t.post.uuid, {}), /no open notes/);
    assert.throws(() => t.ve.startRevise(t.post.uuid, { instruction: 'short' }), /no open notes/);
  } finally { t.cleanup(); }
});

test('qa pictures are served only from edit/qa and only as png', async () => {
  const t = await setup();
  try {
    fs.mkdirSync(path.join(t.folder, 'edit', 'qa'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'edit', 'qa', 'sheet.png'), 'png');
    const post = t.posts.getPost(t.post.uuid);
    assert.ok(t.ve.qaImagePath(post, 'sheet.png').endsWith('sheet.png'));
    assert.equal(t.ve.qaImagePath(post, 'missing.png'), null);
    for (const bad of ['../edit.json', '..%2Fedit.json', 'qa.json', 'a/b.png', '.png/../x']) assert.throws(() => t.ve.qaImagePath(post, bad), /Bad file name/, bad);
  } finally { t.cleanup(); }
});

// --- footage upload -------------------------------------------------------------------------------------------------

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
function clip({ audio = true } = {}) {
  const f = path.join(os.tmpdir(), `social-clip-${process.pid}-${audio ? 'av' : 'v'}.mp4`);
  if (!fs.existsSync(f)) {
    const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=15:d=1', ...(audio ? ['-f', 'lavfi', '-i', 'sine=f=300:d=1'] : []), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac'] : []), f];
    assert.equal(spawnSync('ffmpeg', args).status, 0);
  }
  return fs.readFileSync(f);
}
// A request body as the server sees it: a stream of chunks with a content-length header.
const body = (buf, { header = true, chunk = 4096 } = {}) => {
  const parts = []; for (let i = 0; i < buf.length; i += chunk) parts.push(buf.subarray(i, i + chunk));
  return Object.assign(Readable.from(parts), { headers: header ? { 'content-length': String(buf.length) } : {} });
};
const sourceFiles = (t) => fs.existsSync(path.join(t.folder, 'source')) ? fs.readdirSync(path.join(t.folder, 'source')) : [];

test('footage file names are made safe', async () => {
  const t = await setup();
  try {
    const n = t.ve.safeFootageName;
    assert.equal(n('My Clip (final).MOV'), 'My-Clip-final.mov');
    assert.equal(n('../../etc/evil.mp4'), 'evil.mp4');
    assert.equal(n('C:\\Users\\me\\Movies\\take 1.mp4'), 'take-1.mp4');
    assert.equal(n('.hidden.mp4'), 'hidden.mp4');
    assert.equal(n('日本語.mp4'), 'footage.mp4');
    assert.ok(n(`${'a'.repeat(300)}.mp4`).length <= 84);
    for (const bad of ['notes.txt', 'clip', 'clip.exe', '', undefined, 'clip.mp4.sh']) assert.throws(() => n(bad), /not a video file type/, String(bad));
  } finally { t.cleanup(); }
});

test('uploading footage: it lands in source/, is checked, and the post moves to the next step', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    assert.equal(t.ve.getEditState(t.post.uuid).stage, 'no-footage');
    const info = await t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'My Take 1.mp4' });
    assert.equal(info.name, 'My-Take-1.mp4');
    assert.equal(info.replaced, false);
    assert.deepEqual([info.width, info.height], [320, 240]);
    assert.ok(info.duration > 0.5 && info.duration < 2);
    assert.deepEqual(sourceFiles(t), ['My-Take-1.mp4'], 'no .part file left behind');
    const s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.stage, 'no-transcript');
    assert.equal(s.source.name, 'My-Take-1.mp4');
  } finally { t.cleanup(); }
});

test('uploading footage: bad files are refused and leave nothing behind', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const up = (buf, name, opts) => t.ve.receiveFootage(t.post.uuid, body(buf, opts), { name });
    await assert.rejects(up(clip(), 'notes.txt'), /not a video file type/);
    await assert.rejects(up(Buffer.from('this is not a video, just text pretending to be one'), 'fake.mp4'), /not a video the editor can read/);
    await assert.rejects(up(clip({ audio: false }), 'silent.mp4'), /no sound/);
    await assert.rejects(up(Buffer.alloc(0), 'empty.mp4'), /empty/);
    t.ve.LIMITS.maxBytes = 1000;
    await assert.rejects(up(clip(), 'big.mp4'), /limit is/, 'refused from the content-length, before reading');
    await assert.rejects(up(clip(), 'big.mp4', { header: false }), /larger than the/, 'refused while streaming when there is no content-length');
    t.ve.LIMITS.maxBytes = 4 * 1024 ** 3;
    assert.deepEqual(sourceFiles(t), [], 'nothing was kept, not even a partial file');
    assert.equal(t.ve.getEditState(t.post.uuid).stage, 'no-footage');
  } finally { t.cleanup(); }
});

test('uploading footage: an interrupted upload is cleaned up', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const buf = clip();
    const req = Object.assign(new Readable({ read() {} }), { headers: { 'content-length': String(buf.length) } });
    const p = t.ve.receiveFootage(t.post.uuid, req, { name: 'cut-off.mp4' });
    req.push(buf.subarray(0, 2000));
    setTimeout(() => req.destroy(new Error('aborted')), 30);
    await assert.rejects(p, /interrupted/);
    assert.deepEqual(sourceFiles(t), []);
  } finally { t.cleanup(); }
});

test('uploading footage: existing footage is never overwritten by accident', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    await t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'first.mp4' });
    const req = body(clip());
    await assert.rejects(t.ve.receiveFootage(t.post.uuid, req, { name: 'second.mp4' }), /already has footage \(first.mp4\)/);
    assert.equal(req.readableEnded, true, 'the refused request was read out, so the browser gets our answer and not a dropped connection');
    assert.deepEqual(sourceFiles(t), ['first.mp4']);
    // while a job is running the footage is not touched either
    t.fixtures.transcript(); t.fixtures.plan();
    t.ve.startRender(t.post.uuid, 'draft');
    await assert.rejects(t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'third.mp4', replace: true }), /already running/);
    await t.waitIdle();
  } finally { t.cleanup(); }
});

test('replacing footage archives the old footage and its whole edit, then starts over', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    await t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'old.mp4' });
    t.fixtures.transcript(); t.fixtures.plan(); t.fixtures.render('final'); t.fixtures.render('draft');
    t.ve.addNote(t.post.uuid, { t: 1, text: 'a note on the old cut' });
    t.posts.syncContent();
    assert.ok(t.posts.getPost(t.post.uuid).video_ver > 0);
    const info = await t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'new.mp4', replace: true });
    assert.equal(info.replaced, true);
    assert.deepEqual(sourceFiles(t), ['new.mp4']);
    const s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.stage, 'no-transcript');
    assert.deepEqual(s.notes, []);
    assert.equal(s.renders.final.exists, false);
    assert.equal(t.posts.getPost(t.post.uuid).video_ver, 0, 'the board forgets the old finished video');
    const kept = path.join(t.folder, info.archived);
    assert.ok(fs.existsSync(path.join(kept, 'source', 'old.mp4')));
    assert.ok(fs.existsSync(path.join(kept, 'edit', 'edit.json')));
    assert.ok(fs.existsSync(path.join(kept, 'edit', 'notes.json')));
    assert.ok(fs.existsSync(path.join(kept, 'post.mp4')));
  } finally { t.cleanup(); }
});

test('a refused replacement keeps everything the post had', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    await t.ve.receiveFootage(t.post.uuid, body(clip()), { name: 'old.mp4' });
    t.fixtures.transcript(); t.fixtures.plan();
    await assert.rejects(t.ve.receiveFootage(t.post.uuid, body(Buffer.from('not a video')), { name: 'new.mp4', replace: true }), /not a video/);
    assert.deepEqual(sourceFiles(t), ['old.mp4']);
    assert.equal(t.ve.getEditState(t.post.uuid).stage, 'no-render', 'the plan is still there');
    assert.equal(fs.existsSync(path.join(t.folder, '.history')), false, 'nothing was archived for a failed replacement');
  } finally { t.cleanup(); }
});

// --- learning from notes --------------------------------------------------------------------------------------------

async function withHandledNotes(t) {
  t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
  const a = t.ve.addNote(t.post.uuid, { t: 1.0, text: 'Cut the pause before this line' });
  const b = t.ve.addNote(t.post.uuid, { t: null, text: 'Use our lime for the captions' });
  const open = t.ve.addNote(t.post.uuid, { t: 5, text: 'Still open, not handled yet' });
  t.ve.updateNote(t.post.uuid, a.id, { status: 'done' });
  t.ve.updateNote(t.post.uuid, b.id, { status: 'applied' });
  return { a, b, open };
}
const style = (t, rel) => fs.readFileSync(path.join(t.dir, rel), 'utf8');

test('a note remembers what was on screen when it was written', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    const n = t.ve.addNote(t.post.uuid, { t: 1.0, text: 'x' });
    assert.match(n.context.words_around, /\[[^\]]+\]/, 'the word at that moment is marked');
    assert.equal(n.context.run_note, 'hook');
    assert.equal(t.ve.addNote(t.post.uuid, { t: null, text: 'whole' }).context, null);
    // no plan yet: still saved, just without context
    const t2 = await setup();
    try { assert.equal(t2.ve.addNote(t2.post.uuid, { t: 1, text: 'early' }).context, null); } finally { t2.cleanup(); }
  } finally { t.cleanup(); }
});

test('learning needs handled notes, and open notes are not used', async () => {
  const t = await setup();
  try {
    t.fixtures.footage(); t.fixtures.transcript(); t.fixtures.plan();
    t.ve.addNote(t.post.uuid, { t: 1, text: 'still open' });
    assert.equal(t.ve.getEditState(t.post.uuid).learn.eligible, 0);
    assert.throws(() => t.ve.startLearn(t.post.uuid), /nothing to learn/);
    const { a, b, open } = await withHandledNotes(t);
    assert.equal(t.ve.getEditState(t.post.uuid).learn.eligible, 2);
    process.env.STUB_MODE = 'learn_ok';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const brief = t.dbm.db.prepare("SELECT brief FROM jobs WHERE kind = 'edit-learn'").get().brief;
    assert.match(brief, /LEARN mode/);
    assert.match(brief, new RegExp(`\\[id ${a.id}\\].*CONFIRMED|\\[id ${a.id}\\].*resolved by the person`));
    assert.match(brief, new RegExp(`\\[id ${b.id}\\].*not yet confirmed`));
    assert.doesNotMatch(brief, new RegExp(open.id), 'a note that is still open is not offered');
  } finally { t.cleanup(); }
});

test('learning: the proposal is cleaned, and nothing is written until the person accepts', async () => {
  const t = await setup();
  try {
    const { a } = await withHandledNotes(t);
    const globalBefore = style(t, 'context/video-style.md');
    process.env.STUB_MODE = 'learn_ok';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const s = t.ve.getEditState(t.post.uuid);
    assert.equal(s.job.message, '2 rules suggested. Review them before they are saved.');
    const rules = s.learn.proposal.rules;
    assert.deepEqual(rules.map((r) => [r.id, r.scope]), [['r1', 'global'], ['r2', 'product']], 'too-short, heading and duplicate rules were dropped');
    assert.deepEqual(rules[0].from_notes, [a.id], 'unknown note ids are removed');
    assert.equal(style(t, 'context/video-style.md'), globalBefore, 'the style file is untouched');
    assert.equal(fs.existsSync(path.join(t.dir, 'context/products/leafline/video-style.md')), false);
    assert.equal(t.ve.getEditState(t.post.uuid).learn.eligible, 2, 'notes are still waiting');
    assert.throws(() => t.ve.startLearn(t.post.uuid), /waiting for you/, 'no second proposal on top of an unanswered one');
  } finally { t.cleanup(); }
});

test('accepting writes the chosen rules, reworded, to the right files and marks the notes learned', async () => {
  const t = await setup();
  try {
    await withHandledNotes(t);
    process.env.STUB_MODE = 'learn_ok';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const res = t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', text: '  Cut pauses longer than 0.3s   between sentences.  ' }, { id: 'r2', scope: 'product' }] });
    assert.equal(res.added.length, 2);
    const g = style(t, 'context/video-style.md');
    assert.match(g, /## Learned from review notes\n[^\n]*override[^\n]*\n- Cut pauses longer than 0\.3s between sentences\. \(\d{4}-\d{2}-\d{2}, leafline\/2026-12-01\)\n$/, 'the rule sits under the precedence line, at the end of the section');
    assert.doesNotMatch(g, /No learned rules yet/, 'the "no rules yet" placeholder is gone');
    assert.match(g, /override any rule above where they conflict/, 'the precedence sentence stays');
    const p = style(t, 'context/products/leafline/video-style.md');
    assert.match(p, /^# Video editing style: leafline/);
    assert.match(p, /## Learned from review notes\n- Use the brand lime for the caption highlight\./);
    const st = t.ve.getEditState(t.post.uuid);
    assert.equal(st.learn.proposal, null);
    assert.equal(st.learn.eligible, 0, 'those notes are not offered again');
    assert.ok(st.learn.product_file.endsWith('video-style.md'));
    assert.ok(t.ve.listNotes(t.posts.getPost(t.post.uuid)).filter((n) => n.learned).every((n) => n.learned.rules === 2));
    // a second rule lands under the first, in the same section, and the section stays last
    process.env.STUB_MODE = 'learn_ok';
    const more = t.ve.addNote(t.post.uuid, { t: 2, text: 'another handled note' }); t.ve.updateNote(t.post.uuid, more.id, { status: 'done' });
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const again = t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', text: 'Start the first caption within 0.5s of the first word.' }, { id: 'r2' }] });
    assert.deepEqual([again.added.length, again.skipped], [1, 1], 'the product rule from before is already there, so only the new one is added');
    const g2 = style(t, 'context/video-style.md');
    assert.ok(g2.indexOf('Cut pauses longer than 0.3s') < g2.indexOf('Start the first caption'));
    assert.equal(g2.split('## Learned from review notes').length, 2, 'one learned section only');
    // accepting a rule that is already there adds nothing
    t.ve.addNote(t.post.uuid, { t: 3, text: 'dup' }); const d = t.ve.listNotes(t.posts.getPost(t.post.uuid)).at(-1); t.ve.updateNote(t.post.uuid, d.id, { status: 'done' });
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const dup = t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', text: 'Start the first caption within 0.5s of the first word.' }] });
    assert.deepEqual([dup.added.length, dup.skipped], [0, 1]);
  } finally { t.cleanup(); }
});

test('accepting a bad rule writes nothing at all', async () => {
  const t = await setup();
  try {
    await withHandledNotes(t);
    process.env.STUB_MODE = 'learn_ok';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const before = style(t, 'context/video-style.md');
    assert.throws(() => t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', text: 'A perfectly fine rule about pauses.' }, { id: 'r2', text: '# sneaky heading' }] }), /plain sentence/);
    assert.throws(() => t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r9' }] }), /Unknown suggestion/);
    assert.throws(() => t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', scope: 'everywhere' }] }), /scope must be/);
    assert.throws(() => t.ve.resolveLearn(t.post.uuid, { rules: [{ id: 'r1', text: 'x'.repeat(300) }] }), /280 characters/);
    assert.equal(style(t, 'context/video-style.md'), before, 'the first, valid rule was not written either');
    assert.ok(t.ve.getEditState(t.post.uuid).learn.proposal, 'the proposal is still there to fix');
  } finally { t.cleanup(); }
});

test('dismissing suggestions writes nothing and stops the notes being offered again', async () => {
  const t = await setup();
  try {
    await withHandledNotes(t);
    process.env.STUB_MODE = 'learn_ok';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    const before = style(t, 'context/video-style.md');
    const res = t.ve.resolveLearn(t.post.uuid, { rules: [] });
    assert.equal(res.dismissed, true);
    assert.equal(style(t, 'context/video-style.md'), before);
    const st = t.ve.getEditState(t.post.uuid);
    assert.deepEqual([st.learn.proposal, st.learn.eligible], [null, 0]);
    assert.throws(() => t.ve.resolveLearn(t.post.uuid, { rules: [] }), /no suggested rules/);
  } finally { t.cleanup(); }
});

test('learning: no rules means the notes are marked done with a reason; garbage changes nothing', async () => {
  const t = await setup();
  try {
    await withHandledNotes(t);
    process.env.STUB_MODE = 'learn_garbage';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    let st = t.ve.getEditState(t.post.uuid);
    assert.match(st.job.message, /did not write any suggestions/);
    assert.equal(st.learn.eligible, 2, 'the notes stay available to try again');
    process.env.STUB_MODE = 'fail';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    assert.equal(t.ve.getEditState(t.post.uuid).learn.eligible, 2, 'a failed run changes nothing');
    process.env.STUB_MODE = 'learn_none';
    t.ve.startLearn(t.post.uuid); await t.waitIdle();
    st = t.ve.getEditState(t.post.uuid);
    assert.match(st.job.message, /^Nothing general to learn: the notes were about this clip only\./);
    assert.deepEqual([st.learn.proposal, st.learn.eligible], [null, 0]);
  } finally { t.cleanup(); }
});

test('the style file can be read and edited from the Context screen', async () => {
  const t = await setup();
  try {
    const ctx = await import(pathToFileURL(path.join(t.dir, 'server/lib/context.js')));
    assert.match(ctx.readContextFile('video-style'), /# Video editing style/);
    ctx.writeContextFile('video-style', undefined, '# Video editing style\n\n## Learned from review notes\n- mine\n');
    assert.match(style(t, 'context/video-style.md'), /- mine/);
  } finally { t.cleanup(); }
});

// --- sound library ----------------------------------------------------------------------------------------------------

function audioClip(kind = 'music', seconds = 5, ext = 'wav') {
  const f = path.join(os.tmpdir(), `social-audio-${process.pid}-${kind}-${seconds}.${ext}`);
  if (!fs.existsSync(f)) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=${kind === 'music' ? 330 : 1200}:d=${seconds}`, f]).status, 0);
  return fs.readFileSync(f);
}
const starters = (t, only) => assert.equal(spawnSync('python3', ['tools/make_sounds.py', ...(only ? ['--only', only] : [])], { cwd: t.dir, env: process.env }).status, 0);
const pyList = (t) => spawnSync('python3', ['tools/audio_lib.py', 'list'], { cwd: t.dir, encoding: 'utf8', env: process.env }).stdout;
const meta = (o = {}) => ({ file: 'rain.wav', kind: 'music', name: 'Soft Rain', tags: 'calm, rain', license: 'Pixabay, free for commercial use', ...o });

test('sound tags and metadata are cleaned, and a sound must be findable by tag', async () => {
  const t = await setup();
  try {
    assert.deepEqual(t.au.cleanTags('Calm,  Upbeat_Pop , calm, !!, x'), ['calm', 'upbeat-pop']);
    assert.deepEqual(t.au.cleanTags(['Lo Fi', 'chill']), ['lo-fi', 'chill']);
    assert.throws(() => t.au.cleanTags(''), /at least one tag/);
    assert.throws(() => t.au.cleanTags('a, !'), /at least one tag/);
    assert.throws(() => t.au.cleanTags(Array.from({ length: 11 }, (_, i) => `tag-${i}`)), /10 tags at most/);
  } finally { t.cleanup(); }
});

test('the starter sounds can be created from the app, once, and the python tools see them', async () => {
  const t = await setup();
  try {
    let l = t.au.listSounds();
    assert.deepEqual([l.items.length, l.starters_missing.length, l.starters_total], [0, 13, 13]);
    const made = t.au.createStarters();
    assert.equal(made.made.length, 13);
    l = t.au.listSounds();
    assert.equal(l.items.length, 13);
    assert.deepEqual(l.starters_missing, []);
    assert.ok(l.items.every((i) => !i.missing && i.tags.length && i.license && i.source === 'generated'));
    assert.deepEqual(t.au.createStarters().made, [], 'nothing is made twice');
    assert.match(pyList(t), /lofi-bounce \| music \| 24.0s \| 80bpm/);
  } finally { t.cleanup(); }
});

test('uploading a sound: it is checked, catalogued, and the editor tools can use it', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const item = await t.au.addSound(body(audioClip('music', 5)), meta());
    assert.deepEqual([item.id, item.kind, item.source, item.loop], ['soft-rain', 'music', 'uploaded', true]);
    assert.deepEqual(item.tags, ['calm', 'rain']);
    assert.ok(item.duration > 4.5 && item.duration < 5.5);
    assert.ok(fs.existsSync(path.join(t.dir, 'audio', item.file)));
    assert.deepEqual(fs.readdirSync(path.join(t.dir, 'audio', 'music')).filter((f) => f.endsWith('.part')), [], 'no partial file left');
    assert.match(pyList(t), /soft-rain \| music \| 5\.\d+s \| tags: calm, rain/, 'the python tools read the catalog the app wrote');
    const second = await t.au.addSound(body(audioClip('music', 5)), meta());
    assert.equal(second.id, 'soft-rain-2', 'the same name gets a new id');
    const fx = await t.au.addSound(body(audioClip('sfx', 1)), meta({ kind: 'sfx', name: 'Beep', tags: 'beep', file: 'beep.wav' }));
    assert.equal(fx.kind, 'sfx');
    assert.ok(t.au.soundFile('beep').endsWith('beep.wav'));
    assert.equal(t.au.soundFile('nope'), null);
  } finally { t.cleanup(); }
});

test('uploading a sound: wrong files are refused and leave nothing behind', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const up = (buf, m, o) => t.au.addSound(body(buf, o), m);
    await assert.rejects(up(audioClip(), meta({ file: 'x.txt' })), /not an audio file type/);
    await assert.rejects(up(audioClip(), meta({ kind: 'jingle' })), /music or a sound effect/);
    await assert.rejects(up(audioClip(), meta({ tags: '' })), /at least one tag/);
    await assert.rejects(up(audioClip(), meta({ license: '' })), /licence/);
    await assert.rejects(up(audioClip(), meta({ name: '  ' })), /name/);
    await assert.rejects(up(Buffer.from('this is not audio'), meta()), /no audio/);
    await assert.rejects(up(Buffer.alloc(0), meta()), /empty/);
    await assert.rejects(up(clip(), meta({ file: 'movie.wav' })), /video file/, 'a video is not a sound');
    await assert.rejects(up(audioClip('sfx', 20), meta({ kind: 'sfx', name: 'Long', file: 'long.wav' })), /15 seconds at most/);
    await assert.rejects(up(audioClip('music', 1), meta({ name: 'Short', file: 'short.wav' })), /3 seconds to 20 minutes/);
    t.au.AUDIO_LIMITS.music = 1000;
    await assert.rejects(up(audioClip('music', 5), meta()), /limit is/);
    await assert.rejects(up(audioClip('music', 5), meta(), { header: false }), /larger than the/);
    t.au.AUDIO_LIMITS.music = 100 * 1024 ** 2;
    const req = Object.assign(new Readable({ read() {} }), { headers: { 'content-length': '99999' } });
    const p = t.au.addSound(req, meta()); req.push(Buffer.alloc(500)); setTimeout(() => req.destroy(new Error('aborted')), 30);
    await assert.rejects(p, /interrupted/);
    assert.equal(t.au.listSounds().items.length, 0, 'nothing was catalogued');
    const left = ['music', 'sfx'].flatMap((k) => fs.existsSync(path.join(t.dir, 'audio', k)) ? fs.readdirSync(path.join(t.dir, 'audio', k)) : []);
    assert.deepEqual(left, [], 'and no file was kept, not even a partial one');
  } finally { t.cleanup(); }
});

test('sounds can be renamed and retagged, and one in use cannot be deleted', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const item = await t.au.addSound(body(audioClip('music', 5)), meta());
    const up = t.au.updateSound(item.id, { name: 'Rain bed', tags: 'ambient, rain', mood: 'calm', license: 'CC0' });
    assert.deepEqual([up.name, up.tags, up.mood, up.license], ['Rain bed', ['ambient', 'rain'], 'calm', 'CC0']);
    assert.throws(() => t.au.updateSound(item.id, { tags: '' }), /at least one tag/);
    assert.throws(() => t.au.updateSound(item.id, { license: ' ' }), /licence/);
    assert.throws(() => t.au.updateSound('nope', { name: 'x' }), /No such sound/);
    // a plan that uses it
    t.fixtures.footage(); t.fixtures.transcript();
    fs.mkdirSync(path.join(t.folder, 'edit'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 0, end: 1.5 }, { start: 3.7, end: 6 }], audio: { music: { track: item.id } } }));
    assert.deepEqual(t.au.soundUsage(item.id), ['Review test']);
    assert.throws(() => t.au.deleteSound(item.id), /used by the edit: Review test/);
    assert.ok(fs.existsSync(path.join(t.dir, 'audio', item.file)), 'the file is still there');
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 0, end: 1.5 }] }));
    t.au.deleteSound(item.id);
    assert.equal(fs.existsSync(path.join(t.dir, 'audio', item.file)), false);
    assert.equal(t.au.listSounds().items.length, 0);
  } finally { t.cleanup(); }
});

test('a catalog entry cannot point outside the audio folder', async () => {
  const t = await setup();
  try {
    fs.mkdirSync(path.join(t.dir, 'audio'), { recursive: true });
    fs.writeFileSync(path.join(t.dir, 'secret.txt'), 'x');
    fs.writeFileSync(path.join(t.dir, 'audio', 'library.json'), JSON.stringify({ items: [{ id: 'evil', kind: 'music', file: '../secret.txt', name: 'x', tags: ['x'] }] }));
    assert.equal(t.au.soundFile('evil'), null);
  } finally { t.cleanup(); }
});

test('changing the music and effects of an edit directly, with the plan protected', async () => {
  const t = await setup();
  try {
    starters(t, 'pop,whoosh,lofi-bounce,calm-pad');
    t.fixtures.footage(); t.fixtures.transcript();
    fs.mkdirSync(path.join(t.folder, 'edit'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 0, end: 1.5 }, { start: 3.7, end: 6.0 }], zooms: [{ start: 4.2, end: 5.0, scale: 1.1 }],
      audio: { sfx: [{ sound: 'whoosh', join: 1 }, { sound: 'pop', zoom: 1 }] } }));
    const sound = () => t.ve.getEditState(t.post.uuid).plan.sound;
    assert.equal(sound().music, null);
    t.ve.setSound(t.post.uuid, { music: { track: 'lofi-bounce' } });
    assert.deepEqual([sound().music.track, sound().music.volume_db, sound().music.duck], ['lofi-bounce', -12, true]);
    t.ve.setSound(t.post.uuid, { music: { volume_db: -18, track: 'calm-pad', ignored: 'x' } });
    assert.deepEqual([sound().music.track, sound().music.volume_db], ['calm-pad', -18], 'settings merge into the existing music');
    assert.deepEqual(Object.fromEntries(sound().sfx.map((e) => [e.sound, e.index])), { whoosh: 0, pop: 1 }, 'each effect carries its position in the plan, so it can be removed by number');
    const popIndex = sound().sfx.find((e) => e.sound === 'pop').index;
    t.ve.setSound(t.post.uuid, { remove_sfx: [popIndex] });
    assert.deepEqual(sound().sfx.map((e) => e.sound), ['whoosh']);
    // refused changes leave the plan exactly as it was
    const before = fs.readFileSync(path.join(t.folder, 'edit', 'edit.json'), 'utf8');
    assert.throws(() => t.ve.setSound(t.post.uuid, { music: { track: 'not-a-track' } }), /not a music track in the library/);
    assert.throws(() => t.ve.setSound(t.post.uuid, { music: { volume_db: 5 } }), /volume_db must be a number/);
    assert.throws(() => t.ve.setSound(t.post.uuid, { music: { track: 'pop' } }), /not a music track/, 'an effect is not music');
    assert.throws(() => t.ve.setSound(t.post.uuid, { music: 'calm-pad' }), /must be an object/);
    assert.throws(() => t.ve.setSound(t.post.uuid, { remove_sfx: ['0'] }), /list of effect numbers/);
    assert.equal(fs.readFileSync(path.join(t.folder, 'edit', 'edit.json'), 'utf8'), before, 'the plan file is byte-for-byte unchanged');
    t.ve.setSound(t.post.uuid, { music: null });
    assert.equal(sound().music, null);
    // not while a job is running
    t.fixtures.plan(); t.ve.startRender(t.post.uuid, 'draft');
    assert.throws(() => t.ve.setSound(t.post.uuid, { music: { track: 'calm-pad' } }), /already running/);
    await t.waitIdle();
  } finally { t.cleanup(); }
});

// --- B-roll -----------------------------------------------------------------------------------------------------------

function imageClip(ext = 'png', w = 320, h = 200) {
  const f = path.join(os.tmpdir(), `social-broll-${process.pid}-${w}x${h}.${ext}`);
  if (!fs.existsSync(f)) assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=red:s=${w}x${h}:d=1`, '-frames:v', '1', f]).status, 0);
  return fs.readFileSync(f);
}
const bmeta = (o = {}) => ({ file: 'launch.png', name: 'Launch page', description: 'the launch announcement page', ...o });
const brollList = (t) => spawnSync('python3', ['tools/broll_lib.py', 'list', path.relative(t.dir, t.folder)], { cwd: t.dir, encoding: 'utf8' }).stdout;
const leftovers = (t) => (fs.existsSync(path.join(t.folder, 'broll')) ? fs.readdirSync(path.join(t.folder, 'broll')).filter((f) => f.startsWith('.')) : []);

test('a page address is checked before anything runs', async () => {
  const t = await setup();
  try {
    assert.equal(t.br.cleanUrl(' https://example.com/a?b=1 '), 'https://example.com/a?b=1');
    assert.equal(t.br.cleanUrl('http://127.0.0.1:3000/x'), 'http://127.0.0.1:3000/x', 'your own products on localhost are fine');
    for (const bad of ['', '   ', 'example.com', 'ftp://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'https://user:pw@example.com', `https://example.com/${'a'.repeat(2100)}`, 'data:text/html,hi']) {
      assert.throws(() => t.br.cleanUrl(bad), /address|web address|http and https|username/, bad.slice(0, 40));
    }
  } finally { t.cleanup(); }
});

test('capturing a page: it becomes B-roll with its title, and what was asked reaches the tool', async () => {
  const t = await setup();
  try {
    process.env.CAPTURE_LOG = path.join(t.dir, 'capture-args.json');
    const a = await t.br.captureBroll(t.post.uuid, { url: 'https://acme.example/launch', selector: '#hero', full_page: true });
    assert.deepEqual([a.kind, a.source, a.url, a.name, a.width, a.height], ['image', 'screenshot', 'https://acme.example/launch', 'Acme launch page', 1280, 800]);
    assert.equal(a.description, 'Screenshot of Acme launch page');
    assert.ok(fs.existsSync(path.join(t.folder, a.file)));
    assert.deepEqual(leftovers(t), [], 'no temporary capture left behind');
    const args = JSON.parse(fs.readFileSync(process.env.CAPTURE_LOG, 'utf8'));
    assert.equal(args[0], 'https://acme.example/launch');
    assert.deepEqual([args.includes('--selector'), args[args.indexOf('--selector') + 1], args.includes('--full-page')], [true, '#hero', true]);
    assert.match(brollList(t), /acme-launch-page \| image \| 1280x800 \| Acme launch page \| shows: Screenshot of Acme launch page \| screenshot/, 'the python tools read the catalog');
    const b = await t.br.captureBroll(t.post.uuid, { url: 'https://acme.example/pricing', name: 'Pricing', description: 'the pricing table' });
    assert.deepEqual([b.name, b.description], ['Pricing', 'the pricing table']);
    const c = await t.br.captureBroll(t.post.uuid, { url: 'https://acme.example/launch' });
    assert.equal(c.id, 'acme-launch-page-2', 'the same page twice gets a new id');
    await assert.rejects(t.br.captureBroll(t.post.uuid, { url: 'https://acme.example/', selector: 'a\nb' }), /selector is not valid/);
  } finally { delete process.env.CAPTURE_LOG; t.cleanup(); }
});

test('a page that cannot be captured says why and leaves nothing', async () => {
  const t = await setup();
  try {
    process.env.CAPTURE_MODE = 'fail';
    await assert.rejects(t.br.captureBroll(t.post.uuid, { url: 'https://nope.invalid/' }), /Could not capture that page: net::ERR_NAME_NOT_RESOLVED/);
    assert.equal(t.br.listBroll(t.post.uuid).assets.length, 0);
    assert.deepEqual(leftovers(t), []);
  } finally { delete process.env.CAPTURE_MODE; t.cleanup(); }
});

test('uploading B-roll: pictures and clips are checked and catalogued', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const img = await t.br.addBroll(t.post.uuid, body(imageClip()), bmeta());
    assert.deepEqual([img.id, img.kind, img.source, img.width, img.height, img.duration], ['launch-page', 'image', 'upload', 320, 200, null]);
    const vid = await t.br.addBroll(t.post.uuid, body(clip()), bmeta({ file: 'demo.mp4', name: 'Demo', description: 'a screen recording of the demo' }));
    assert.deepEqual([vid.kind, vid.width, vid.height], ['video', 320, 240]);
    assert.ok(vid.duration >= 0.8 && vid.duration < 1.5);
    const again = await t.br.addBroll(t.post.uuid, body(imageClip()), bmeta());
    assert.equal(again.id, 'launch-page-2');
    assert.deepEqual(leftovers(t), []);
    const list = t.br.listBroll(t.post.uuid);
    assert.deepEqual(list.assets.map((a) => [a.id, a.missing, a.used]), [['launch-page', false, 0], ['demo', false, 0], ['launch-page-2', false, 0]]);
    assert.match(brollList(t), /demo \| video \| 320x240 \| \d+\.\ds/);
    assert.ok(t.br.brollFile(t.post.uuid, 'demo').endsWith('demo.mp4'));
    assert.equal(t.br.brollFile(t.post.uuid, 'nope'), null);
  } finally { t.cleanup(); }
});

test('uploading B-roll: wrong files are refused and leave nothing behind', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const up = (buf, m, o) => t.br.addBroll(t.post.uuid, body(buf, o), m);
    await assert.rejects(up(imageClip(), bmeta({ file: 'x.pdf' })), /not a picture or video type/);
    await assert.rejects(up(imageClip(), bmeta({ description: '' })), /what it shows/);
    await assert.rejects(up(imageClip(), bmeta({ name: ' ' })), /short name/);
    await assert.rejects(up(Buffer.from('not a picture'), bmeta()), /not a image the editor can read/);
    await assert.rejects(up(Buffer.from('not a clip'), bmeta({ file: 'c.mp4' })), /not a video the editor can read/);
    await assert.rejects(up(Buffer.alloc(0), bmeta()), /empty/);
    t.br.BROLL_LIMITS.image = 100;
    await assert.rejects(up(imageClip(), bmeta()), /limit is/);
    await assert.rejects(up(imageClip(), bmeta(), { header: false }), /larger than the/);
    t.br.BROLL_LIMITS.image = 25 * 1024 ** 2;
    t.br.BROLL_LIMITS.video_seconds = 0.5;
    await assert.rejects(up(clip(), bmeta({ file: 'long.mp4' })), /0.5 seconds at most/);
    t.br.BROLL_LIMITS.video_seconds = 120;
    const req = Object.assign(new Readable({ read() {} }), { headers: { 'content-length': '99999' } });
    const p = t.br.addBroll(t.post.uuid, req, bmeta()); req.push(Buffer.alloc(500)); setTimeout(() => req.destroy(new Error('aborted')), 30);
    await assert.rejects(p, /interrupted/);
    assert.equal(t.br.listBroll(t.post.uuid).assets.length, 0);
    assert.deepEqual(fs.existsSync(path.join(t.folder, 'broll')) ? fs.readdirSync(path.join(t.folder, 'broll')) : [], [], 'no file kept, not even a partial one');
  } finally { t.cleanup(); }
});

test('B-roll can be renamed, and one the plan uses cannot be deleted', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const a = await t.br.addBroll(t.post.uuid, body(imageClip()), bmeta());
    const up = t.br.updateBroll(t.post.uuid, a.id, { name: 'Hero shot', description: 'the page hero' });
    assert.deepEqual([up.name, up.description], ['Hero shot', 'the page hero']);
    assert.throws(() => t.br.updateBroll(t.post.uuid, a.id, { description: ' ' }), /what it shows/);
    assert.throws(() => t.br.updateBroll('nope-nope', 'x', {}), /No such post/);
    assert.throws(() => t.br.updateBroll(t.post.uuid, 'nope', { name: 'x' }), /No such B-roll/);
    t.fixtures.footage(); t.fixtures.transcript();
    fs.mkdirSync(path.join(t.folder, 'edit'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 0, end: 1.5 }, { start: 3.7, end: 6 }], broll: [{ asset: a.id, start: 4.2, duration: 1 }] }));
    assert.equal(t.br.listBroll(t.post.uuid).assets[0].used, 1);
    assert.throws(() => t.br.deleteBroll(t.post.uuid, a.id), /used once in the edit/);
    assert.ok(fs.existsSync(path.join(t.folder, a.file)), 'the file is still there');
    fs.writeFileSync(path.join(t.folder, 'edit', 'edit.json'), JSON.stringify({ keep: [{ start: 0, end: 1.5 }] }));
    t.br.deleteBroll(t.post.uuid, a.id);
    assert.equal(fs.existsSync(path.join(t.folder, a.file)), false);
    assert.equal(t.br.listBroll(t.post.uuid).assets.length, 0);
  } finally { t.cleanup(); }
});

test('a B-roll catalog entry cannot point outside the post\'s broll folder', async () => {
  const t = await setup();
  try {
    fs.mkdirSync(path.join(t.folder, 'broll'), { recursive: true });
    fs.writeFileSync(path.join(t.folder, 'secret.txt'), 'x');
    fs.writeFileSync(path.join(t.folder, 'broll', 'assets.json'), JSON.stringify({ assets: [{ id: 'evil', kind: 'image', file: '../secret.txt', name: 'x', description: 'x' }] }));
    assert.equal(t.br.brollFile(t.post.uuid, 'evil'), null);
  } finally { t.cleanup(); }
});

test('placing B-roll on the plan directly, with the plan protected', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const t = await setup();
  try {
    const a = await t.br.addBroll(t.post.uuid, body(imageClip()), bmeta());
    const b = await t.br.addBroll(t.post.uuid, body(imageClip()), bmeta({ name: 'Second', description: 'another picture' }));
    t.fixtures.footage(); t.fixtures.transcript();
    fs.mkdirSync(path.join(t.folder, 'edit'), { recursive: true });
    const planFile = path.join(t.folder, 'edit', 'edit.json');
    fs.writeFileSync(planFile, JSON.stringify({ keep: [{ start: 0, end: 1.5 }, { start: 3.7, end: 6.0 }], broll_wanted: [{ at: 4.5, what: 'the pricing page' }, { what: 'the founder tweet' }] }));
    const shots = () => t.ve.getEditState(t.post.uuid).plan.broll;
    t.br.setBroll(t.post.uuid, { add: { asset: a.id, at_output: 2.0, duration: 1.0 } });
    assert.equal(shots().length, 1);
    assert.equal(shots()[0].asset, a.id);
    assert.ok(Math.abs(shots()[0].out_start - 2.0) < 0.05, 'the moment the person was watching becomes the shot\'s start');
    assert.equal(shots()[0].mode, 'cutaway');
    t.br.setBroll(t.post.uuid, { update: { index: 0, duration: 1.4, mode: 'card', position: 'bottom', asset: 'ignored', start: 99 } });
    assert.deepEqual([Math.round((shots()[0].out_end - shots()[0].out_start) * 10) / 10, shots()[0].mode, shots()[0].position, shots()[0].asset], [1.4, 'card', 'bottom', a.id], 'only the shot\'s settings change: not which asset, not when');
    assert.ok(Math.abs(shots()[0].out_start - 2.0) < 0.05, '...and still starts where it did');
    // refused changes leave the plan byte for byte as it was
    const before = fs.readFileSync(planFile, 'utf8');
    const refused = [[{ add: { asset: b.id, at_output: 2.5, duration: 1 } }, /could not be placed.*overlap/],
      [{ add: { asset: b.id, at_output: 0.4, duration: 1 } }, /first 1s on the speaker/],
      [{ add: { asset: b.id, at_output: 99, duration: 1 } }, /could not be placed/],
      [{ add: { asset: 'ghost', at_output: 4.5 } }, /not in this post's B-roll/],
      [{ add: { asset: b.id } }, /needs an asset and at_output/],
      [{ update: { index: 7, duration: 2 } }, /number of a shot/],
      [{ update: { index: 0, mode: 'wipe' } }, /mode must be one of/],
      [{ remove: ['0'] }, /list of shot numbers/]];
    for (const [req, why] of refused) { assert.throws(() => t.br.setBroll(t.post.uuid, req), why, JSON.stringify(req)); assert.equal(fs.readFileSync(planFile, 'utf8'), before, `unchanged after ${JSON.stringify(req)}`); }
    t.br.setBroll(t.post.uuid, { dismiss_wanted: [0] });
    assert.deepEqual(t.ve.getEditState(t.post.uuid).plan.broll_wanted.map((w) => w.what), ['the founder tweet']);
    t.br.setBroll(t.post.uuid, { remove: [0] });
    assert.equal(shots().length, 0);
    t.fixtures.plan(); t.ve.startRender(t.post.uuid, 'draft');
    assert.throws(() => t.br.setBroll(t.post.uuid, { remove: [0] }), /already running/);
    await t.waitIdle();
  } finally { t.cleanup(); }
});
