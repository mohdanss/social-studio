import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
test('idea generation keeps its identity, rejects duplicates, completes and restores failures', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-idea-'));
  let db;
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    for (const name of ['server', 'context']) fs.cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
    fs.mkdirSync(path.join(dir, 'content'));
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    const settings = await import(pathToFileURL(path.join(dir, 'server/lib/db.js')));
    db = settings.db;
    const jobs = await import(pathToFileURL(path.join(dir, 'server/lib/jobs.js')));
    const posts = await import(pathToFileURL(path.join(dir, 'server/lib/posts.js')));
    const ctx = await import(pathToFileURL(path.join(dir, 'server/lib/context.js')));
    const platform = ctx.listPlatforms()[0].slug;
    const product = ctx.listProducts()[0].slug;
    const type = ctx.listPostTypes().find((t) => !t.has_image).slug;
    const idea = posts.createPost({ platform, product, type, topic: 'Original topic', angle: 'Original angle', notes: 'Original notes' });
    settings.setSetting('generation_provider', 'claude');
    const folder = `content/${platform}/${product}/${idea.folder}`;
    const wait = (id) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Job timed out')), 10000);
      jobs.subscribe(id, (event) => { if (event.done) { clearTimeout(timer); resolve(); } });
    });
    // Write output without registration to verify completion persists through content sync.
    settings.setSetting('claude_cmd', `cat; printf 'Generated draft' > '${folder}/post.md'`);
    const run = jobs.startGenerateIdea(idea.uuid);
    assert.equal(posts.getPost(idea.uuid).status, 'drafting');
    assert.throws(() => jobs.startGenerateIdea(idea.uuid), /Only an idea/);
    await wait(run.id);
    posts.syncContent();
    const draft = posts.getPost(idea.uuid);
    assert.equal(draft.status, 'draft');
    assert.equal(draft.folder, idea.folder);
    assert.equal(draft.angle, idea.angle);
    assert.equal(draft.text, 'Generated draft');
    const brief = db.prepare('SELECT brief FROM jobs WHERE id=?').get(run.id).brief;
    assert.match(brief, /Original angle/);
    assert.match(brief, /text only/);
    assert.equal(posts.listPosts().length, 1);
    assert.throws(() => jobs.startGenerateIdea(idea.uuid), /Only an idea/);

    for (const cancel of [false, true]) {
      posts.updatePost(idea.uuid, { status: 'idea', text: '', notes: 'Original notes' });
      settings.setSetting('claude_cmd', cancel ? 'cat; exec sleep 30' : `cat; printf 'Partial output' > '${folder}/post.md'; exit 7`);
      const failed = jobs.startGenerateIdea(idea.uuid);
      const done = wait(failed.id);
      if (cancel) jobs.cancel(failed.id);
      await done;
      posts.syncContent();
      const restored = posts.getPost(idea.uuid);
      assert.equal(restored.status, 'idea');
      assert.equal(restored.text.trim(), '');
      assert.equal(restored.notes, 'Original notes');
      assert.equal(posts.listPosts().length, 1);
    }
    // A CLI that returns success without the required image did not finish generation.
    const imageIdea = posts.createPost({ platform, product, type: 'image', topic: 'Image required' });
    settings.setSetting('claude_cmd', `cat; printf 'Caption only' > 'content/${platform}/${product}/${imageIdea.folder}/post.md'`);
    const incomplete = jobs.startGenerateIdea(imageIdea.uuid);
    await wait(incomplete.id);
    const incompleteJob = db.prepare('SELECT * FROM jobs WHERE id=?').get(incomplete.id);
    assert.equal(incompleteJob.status, 'failed');
    assert.match(incompleteJob.log, /Incomplete output/);
    assert.equal(posts.getPost(imageIdea.uuid).status, 'idea');

    // An older server marked the job failed but left its idea stuck in Drafting.
    posts.updatePost(idea.uuid, { status: 'idea', text: '' });
    const stale = db.prepare("INSERT INTO jobs (kind, brief, params, status) VALUES ('generate', '', ?, 'failed')").run(JSON.stringify({ post_ids: [idea.id], from_idea: true, previous: { status: 'idea' } }));
    posts.backupPost(idea.id, `job-${stale.lastInsertRowid}`);
    posts.updatePost(idea.uuid, { status: 'drafting' });
    settings.setSetting('claude_cmd', 'cat; exit 7');
    const retried = jobs.startGenerateIdea(idea.uuid);
    await wait(retried.id);
    assert.equal(posts.getPost(idea.uuid).status, 'idea');
    // Startup recovery also repairs jobs interrupted before they were marked failed.
    const interrupted = db.prepare("INSERT INTO jobs (kind, brief, params, status) VALUES ('generate', '', ?, 'running')").run(JSON.stringify({ post_ids: [idea.id], from_idea: true, previous: { status: 'idea' } }));
    posts.backupPost(idea.id, `job-${interrupted.lastInsertRowid}`);
    posts.updatePost(idea.uuid, { status: 'drafting' });
    jobs.recoverJobs();
    posts.syncContent();
    assert.equal(posts.getPost(idea.uuid).status, 'idea');

  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
