#!/usr/bin/env node
// CLI used by the agents (and you): tracker, register, sync, products, new-product, plan-edit.
import { parseArgs } from 'node:util';
import { syncContent, tracker, registerPost } from './lib/posts.js';
import { listProducts, listPlatforms, createProduct } from './lib/context.js';
import { resolvePostFolder, buildEditPlanBrief, buildEditReviewBrief, runProvider, checkPlan, runQa, planFingerprint, postIdentity } from './lib/edit-brief.js';
import { buildWriteBrief } from './lib/faceless.js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './lib/paths.js';

const [cmd, ...rest] = process.argv.slice(2);
const opts = { options: {
  product: { type: 'string' }, platform: { type: 'string' }, date: { type: 'string' }, type: { type: 'string' }, format: { type: 'string' },
  topic: { type: 'string' }, angle: { type: 'string' }, status: { type: 'string' }, notes: { type: 'string' },
  scheduled: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' }, url: { type: 'string' },
  accent: { type: 'string' }, audience: { type: 'string' }, json: { type: 'boolean' }, size: { type: 'string' }, mode: { type: 'string' }, instruction: { type: 'string' },
}, allowPositionals: true };

function help() {
  console.log(`social CLI
  tracker [--product p] [--platform p] [--json]     list every post (synced from disk)
  register --platform p --product p --date YYYY-MM-DD [--type image] [--format slug] [--topic t] [--angle a] [--status draft] [--notes n] [--scheduled YYYY-MM-DDTHH:mm]
  sync                                              re-index content/ into the database
  products | platforms                              list what is configured in context/
  plan-edit <post folder> [--notes "..."] [--size 1080x1920]   ask the editor agent to plan the edit of transcribed footage (edit/edit.json)
  review-edit <post folder> [--notes "..."]                   QA a rendered edit, then have the editor agent look at it and fix framing in the plan
  faceless-script <post folder> [--mode write|adapt|revise] [--instruction "..."]   have the faceless-writer agent write, lay out or revise faceless/script.json
  new-product --name "Name" --slug name [--url u] [--accent #hex] [--status live|pilot|internal] [--audience a]`);
}

function table(rows, cols) {
  if (!rows.length) return console.log('(none)');
  const w = cols.map((c) => Math.min(60, Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').length))));
  const line = (r) => cols.map((c, i) => String(r[c] ?? '').slice(0, 60).padEnd(w[i])).join('  ');
  console.log(line(Object.fromEntries(cols.map((c) => [c, c]))));
  console.log(w.map((n) => '-'.repeat(n)).join('  '));
  rows.forEach((r) => console.log(line(r)));
}

try {
  const { values: v, positionals } = parseArgs({ args: rest, ...opts });
  if (cmd === 'tracker') {
    const rows = tracker({ product: v.product, platform: v.platform });
    if (v.json) console.log(JSON.stringify(rows, null, 2));
    else table(rows, ['platform', 'product', 'date', 'format', 'status', 'topic', 'angle']);
  } else if (cmd === 'register') {
    if (!v.platform || !v.product || !v.date) throw new Error('--platform, --product and --date are required');
    const r = registerPost({ platform: v.platform, product: v.product, date: v.date, type: v.type, format: v.format, topic: v.topic, angle: v.angle,
      status: v.status, notes: v.notes, scheduled_at: v.scheduled });
    console.log(`registered ${r.platform}/${r.product}/${r.folder} [${r.status}] ${r.topic}`);
  } else if (cmd === 'sync') {
    console.log(JSON.stringify(syncContent()));
  } else if (cmd === 'products') {
    table(listProducts().map((p) => ({ slug: p.slug, name: p.name, status: p.status, url: p.url, files: p.files.join(', ') })), ['slug', 'name', 'status', 'url', 'files']);
  } else if (cmd === 'platforms') {
    table(listPlatforms().map((p) => ({ slug: p.slug, label: p.label, formats: p.formats.map((f) => `${f.slug} ${f.width}x${f.height}${f.slug === p.default_format ? '*' : ''}`).join(', '), text_limit: p.text_limit })), ['slug', 'label', 'formats', 'text_limit']);
  } else if (cmd === 'plan-edit') {
    if (positionals.length !== 1) throw new Error('usage: plan-edit <post folder> [--notes "..."] [--size 1080x1920]');
    if (v.size && !/^\d{3,4}x\d{3,4}$/.test(v.size)) throw new Error('--size must look like 1080x1920');
    const folder = resolvePostFolder(positionals[0]);
    const code = await runProvider(buildEditPlanBrief({ folder, notes: v.notes, size: v.size }));
    const gate = checkPlan(folder);
    console.log(`\n--- plan check ---\n${gate.out}`);
    if (code !== 0 || !gate.ok) {
      console.error(code !== 0 ? `The provider exited with code ${code}.` : 'The plan did not pass the check.');
      process.exit(1);
    }
    console.log(`Next: python3 tools/edit.py ${folder} --draft`);
  } else if (cmd === 'review-edit') {
    if (positionals.length !== 1) throw new Error('usage: review-edit <post folder> [--notes "..."]');
    const folder = resolvePostFolder(positionals[0]);
    const qa = runQa(folder);
    console.log(qa.out);
    if (!qa.ran) throw new Error('QA could not run. Render first: python3 tools/edit.py ' + folder + ' --draft');
    const before = planFingerprint(folder);
    const code = await runProvider(buildEditReviewBrief({ folder, notes: v.notes }));
    const gate = checkPlan(folder);
    if (!gate.ok) { console.error(`\nThe plan no longer passes the check:\n${gate.out}`); process.exit(1); }
    if (code !== 0) { console.error(`The provider exited with code ${code}.`); process.exit(1); }
    console.log(planFingerprint(folder) === before ? '\nThe plan was not changed.' : `\nThe plan was changed. Render it: python3 tools/edit.py ${folder}`);
  } else if (cmd === 'faceless-script') {
    if (positionals.length !== 1) throw new Error('usage: faceless-script <post folder> [--mode write|adapt|revise] [--instruction "..."]');
    const abs = path.resolve(REPO_ROOT, positionals[0]);
    if (!fs.existsSync(path.join(abs, 'faceless', 'settings.json'))) throw new Error(`No faceless/settings.json in ${positionals[0]}. Run: python3 tools/faceless.py init ${positionals[0]} --preset explainer [--script-file f.txt]`);
    const rel = path.relative(REPO_ROOT, abs);
    const { platform, product } = postIdentity(rel);
    const mode = v.mode || (fs.existsSync(path.join(abs, 'faceless', 'given-script.txt')) ? 'adapt' : 'write');
    if (!['write', 'adapt', 'revise'].includes(mode)) throw new Error('--mode must be write, adapt or revise');
    if (mode === 'revise' && !(v.instruction || '').trim()) throw new Error('--instruction is required for revise');
    const code = await runProvider(buildWriteBrief({ platform, product, folder: path.basename(rel), topic: '' }, mode, v.instruction || ''));
    const r = spawnSync('python3', ['tools/faceless.py', 'check', rel], { cwd: REPO_ROOT, encoding: 'utf8' });
    console.log(`\n--- script check ---\n${r.stdout}${r.stderr}`);
    if (code !== 0 || r.status !== 0) process.exit(1);
    console.log(`Next: python3 tools/faceless.py render ${rel} --draft`);
  } else if (cmd === 'new-product') {
    const p = createProduct({ name: v.name, slug: v.slug, url: v.url, accent: v.accent, status: v.status, audience: v.audience });
    console.log(`created context/products/${p.slug}/ (edit product.md and topics.md)`);
  } else { help(); process.exit(cmd ? 1 : 0); }
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
