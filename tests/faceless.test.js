// The faceless server module in an isolated copy of the app: create from a script, settings validation, the writer's brief,
// and the script job's gate (a script that fails the check is put back). No AI account: the provider command is `cat`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

test('faceless videos: create, validate, brief and the script gate', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-faceless-'));
  let db;
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    for (const name of ['server', 'context', 'tools', 'faceless', '.claude']) fs.cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
    fs.mkdirSync(path.join(dir, 'content'));
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    const settings = await import(pathToFileURL(path.join(dir, 'server/lib/db.js')));
    db = settings.db;
    settings.setSetting('claude_cmd', 'cat');
    const jobs = await import(pathToFileURL(path.join(dir, 'server/lib/jobs.js')));
    const fl = await import(pathToFileURL(path.join(dir, 'server/lib/faceless.js')));
    const product = fs.readdirSync(path.join(dir, 'context/products')).find((p) => !p.startsWith('_'));
    const done = (id) => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('job timed out')), 30000);
      const check = () => { const j = db.prepare('SELECT status FROM jobs WHERE id=?').get(id); if (!['running', 'queued'].includes(j.status)) { clearTimeout(t); resolve(j.status); } else setTimeout(check, 100); };
      check();
    });

    const opts = fl.getOptions();
    assert.ok(opts.themes.length >= 5 && opts.fonts.length >= 25 && opts.presets.length >= 6);
    assert.throws(() => fl.createFaceless({ mode: 'script', script: 'too short', platform: 'instagram', product }), /Paste your script/);
    assert.throws(() => fl.createFaceless({ mode: 'generate', topic: '', platform: 'instagram', product }), /topic/);
    assert.throws(() => fl.createFaceless({ mode: 'generate', topic: 'Octopus hearts', theme: 'nope', platform: 'instagram', product }), /Unknown theme/);

    const made = fl.createFaceless({ mode: 'script', start: 'split', platform: 'instagram', product, date: '2026-12-03', preset: 'did-you-know', appearance: 'light',
      script: 'Did you know honey never spoils?\n\nArchaeologists found pots of it in Egyptian tombs, still good to eat.\n\nFollow for more.' });
    assert.equal(made.post.type, 'faceless-video');
    assert.match(made.split.message, /scenes/);
    const id = made.post.uuid;
    let st = fl.getState(id);
    assert.equal(st.check.ok, true);
    assert.equal(st.settings.appearance, 'light');
    assert.equal(st.settings.theme, opts.themes.find((t) => t.product === product).slug);
    assert.match(st.given, /honey never spoils/);

    assert.throws(() => fl.updateSettings(id, { font_display: 'Comic Neue Fake' }), /not in the font library/);
    assert.throws(() => fl.updateSettings(id, { theme_overrides: { motion: { enter: 'teleport' } } }), /motion.enter/);
    st = fl.updateSettings(id, { font_display: 'Bebas Neue', theme_overrides: { motion: { transition: 'cut' } } });
    const spec = fl.getSpec(id);
    assert.match(spec.theme.fonts.display, /Bebas Neue/);
    assert.equal(spec.theme.motion.transition, 'cut');
    assert.ok(spec.theme.logo.file);
    assert.equal(spec.narration_url, null); // no voice yet

    // A completed export remains available while a saved theme updates the live preview.
    const exportFile = path.join(dir, st.folder, 'post.mp4');
    fs.writeFileSync(exportFile, 'existing export');
    const settingsFile = path.join(dir, st.folder, 'faceless/settings.json');
    const exportTime = new Date(fs.statSync(settingsFile).mtimeMs + 100);
    fs.utimesSync(exportFile, exportTime, exportTime);
    assert.equal(fl.getState(id).renders.final.out_of_date, false);
    const updated = new Date(exportTime.getTime() + 100);
    const old = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    fs.writeFileSync(settingsFile, JSON.stringify({ ...old, theme: 'tidal-glass' }));
    fs.utimesSync(settingsFile, updated, updated);
    st = fl.getState(id);
    assert.equal(st.settings.theme, 'tidal-glass');
    assert.equal(fl.getSpec(id).theme.slug, 'tidal-glass');
    assert.equal(st.renders.final.out_of_date, true);
    assert.equal(fs.readFileSync(exportFile, 'utf8'), 'existing export');

    const brief = fl.buildWriteBrief(fl.getState(id).post, 'adapt', '');
    assert.match(brief, /faceless-writer/);
    assert.match(brief, /ADAPT mode/);
    assert.match(brief, /given-script\.txt/);

    // The writer "runs" (cat) and leaves the script alone: the check passes and nothing is restored.
    const before = fs.readFileSync(path.join(dir, st.folder, 'faceless/script.json'), 'utf8');
    const job = fl.startWrite(id, { mode: 'revise', instruction: 'Make the hook a question please' });
    assert.equal(await done(job.id), 'done');
    assert.equal(fs.readFileSync(path.join(dir, st.folder, 'faceless/script.json'), 'utf8'), before);

    // A writer that breaks the script: the previous version is put back.
    settings.setSetting('claude_cmd', `cat >/dev/null; echo '{"version":1,"scenes":[]}' > ${st.folder}/faceless/script.json`);
    const bad = fl.startWrite(id, { mode: 'revise', instruction: 'Break it on purpose for the test' });
    await done(bad.id);
    assert.equal(fs.readFileSync(path.join(dir, st.folder, 'faceless/script.json'), 'utf8'), before);
    assert.match(db.prepare('SELECT log FROM jobs WHERE id=?').get(bad.id).log, /previous script was put back/);

    // Themes: curated ones are protected, custom ones can be saved and deleted.
    const citrus = opts.themes.find((t) => t.slug === 'citrus-press');
    assert.throws(() => fl.saveTheme({ ...citrus }, { overwrite: true }), /curated/);
    const saved = fl.saveTheme({ ...citrus, slug: 'my-citrus', label: 'My citrus' });
    assert.ok(saved.options.themes.some((t) => t.slug === 'my-citrus' && t.custom));
    assert.ok(fs.existsSync(path.join(dir, 'faceless/themes/my-citrus.json')));
    fl.deleteTheme('my-citrus');
    assert.throws(() => fl.deleteTheme('citrus-press'), /curated/);
    void jobs;
  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
