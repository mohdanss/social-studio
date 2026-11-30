import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
test('provider jobs deliver briefs and preserve independent commands', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-providers-'));
  let db;
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    for (const name of ['server', 'context']) fs.cpSync(path.join(root, name), path.join(dir, name), { recursive: true });
    fs.mkdirSync(path.join(dir, 'content'));
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    const settings = await import(pathToFileURL(path.join(dir, 'server/lib/db.js')));
    db = settings.db;
    const jobs = await import(pathToFileURL(path.join(dir, 'server/lib/jobs.js')));
    assert.equal(settings.getSetting('generation_provider'), 'claude');
    assert.throws(() => settings.setSetting('generation_provider', 'other'), /Choose Claude or Codex/);
    assert.throws(() => settings.setSetting('codex_cmd', ' '), /cannot be empty/);
    settings.setSetting('claude_cmd', 'cat');
    settings.setSetting('codex_cmd', 'cat');
    async function run(provider, brief) {
      settings.setSetting('generation_provider', provider);
      const id = jobs.enqueueJob('plan', brief, {});
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Job timed out')), 5000);
        jobs.subscribe(id, (event) => { if (event.done) { clearTimeout(timer); resolve(); } });
      });
      return db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
    }
    const claude = await run('claude', 'CLAUDE_BRIEF');
    assert.equal(claude.status, 'done');
    assert.match(claude.log, /CLAUDE_BRIEF/);
    assert.doesNotMatch(claude.log, /Read AGENTS.md/);
    const codex = await run('codex', 'CODEX_BRIEF');
    assert.equal(codex.status, 'done');
    assert.match(codex.log, /Read AGENTS.md/);
    assert.match(codex.log, /JSON-only output contract/);
    assert.match(codex.log, /CODEX_BRIEF/);
    settings.setSetting('codex_cmd', 'exit 7');
    assert.equal((await run('codex', 'FAILURE_BRIEF')).status, 'failed');
    assert.equal(settings.getSetting('claude_cmd'), 'cat');
  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
