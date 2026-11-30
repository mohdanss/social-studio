// Content plans: the user answers a few questions, an agent proposes one topic per posting slot, the user edits
// the proposal, then confirms it into Idea posts. Drafts live in SQLite (plans, plan_entries); confirmed posts live on disk.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { REPO_ROOT, SLUG_RE, httpError } from './paths.js';
import { listPlatforms, listPostTypes, parseFrontMatter, parseTopics, productSummary, readProductFile, writeProductFile } from './context.js';
import { createPost, listPosts } from './posts.js';
import { closeHooks, enqueueJob, cancel } from './jobs.js';

export const MAX_DAYS = 92; // three months
export const CHUNK_DAYS = 28; // one agent run covers at most four weeks
export const GOALS = [
  ['awareness', 'Awareness', 'Get the product known to the right people'],
  ['trials', 'Trials', 'Send people to try it'],
  ['leads', 'Leads', 'Start conversations with likely buyers'],
  ['pilot', 'Pilot sign-ups', 'Recruit pilot users or schools'],
  ['engagement', 'Engagement', 'Get replies, questions and shares'],
];
export const MIXES = ['image', 'balanced', 'text'];
export const SHAPES = ['arc', 'standalone'];
export const BACKLOG = ['first', 'new'];
const DEFAULT_PILLARS = ['Features and modules', 'Problems we solve', 'Behind the scenes', 'Lessons learned', 'Education for buyers', 'Community and questions', 'Call to action'];
export const REASONS = {
  'different-angle': 'Take a clearly different angle on the subject.',
  'less-technical': 'Make it less technical: plainer words, less jargon.',
  'other-pillar': 'Use a different pillar from the one it had.',
  'more-concrete': 'Make it more concrete: a real feature, a real example, nothing vague.',
  'shorter': 'Make the idea narrower and simpler: one point only.',
};

// --- dates (UTC arithmetic on YYYY-MM-DD strings, so time zones never shift a day) ----------------------------------
const DAY = 864e5;
const parseD = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(t).getUTCMonth() === +m[2] - 1 ? t : null;
};
const fmtD = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (s, n) => fmtD(parseD(s) + n * DAY);
const dow = (s) => new Date(parseD(s)).getUTCDay(); // 0 = Sunday
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const todayStr = () => new Date().toLocaleDateString('en-CA');
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// --- parameters -------------------------------------------------------------------------------------------------------
function normDates(raw, { allowPast = false } = {}) {
  const s = parseD(raw.start); const e = parseD(raw.end);
  if (s === null) throw httpError(400, 'Pick a start date.');
  if (e === null) throw httpError(400, 'Pick an end date.');
  if (e < s) throw httpError(400, 'The end date is before the start date.');
  if (!allowPast && s < parseD(todayStr())) throw httpError(400, 'The start date is in the past. Pick today or later.');
  const span = Math.round((e - s) / DAY) + 1;
  if (span > MAX_DAYS) throw httpError(400, `A plan can cover at most 3 months (${MAX_DAYS} days). This one is ${span}.`);
  return { start: raw.start, end: raw.end };
}

export function normalizeParams(raw = {}, opts) {
  if (!SLUG_RE.test(String(raw.product || '')) || !productSummary(raw.product)) throw httpError(400, 'Pick a product.');
  const { start, end } = normDates(raw, opts);
  const days = [...new Set((Array.isArray(raw.days) ? raw.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  if (!days.length) throw httpError(400, 'Pick at least one posting day.');
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time) ? raw.time : '09:00';
  const skip = [...new Set((Array.isArray(raw.skip) ? raw.skip : []).filter((d) => parseD(d) !== null))].sort();
  const goal = GOALS.some((g) => g[0] === raw.goal) ? raw.goal : 'awareness';
  const pillars = (Array.isArray(raw.pillars) ? raw.pillars : []).slice(0, 10).map((p) => ({ label: clip(p.label, 40), weight: [1, 2, 3].includes(Number(p.weight)) ? Number(p.weight) : 2 })).filter((p) => p.label);
  const all = listPlatforms();
  const platforms = [];
  for (const entry of Array.isArray(raw.platforms) ? raw.platforms : []) {
    const slug = typeof entry === 'string' ? entry : entry?.platform;
    const plat = all.find((p) => p.slug === slug);
    if (!plat) throw httpError(400, `Unknown platform: ${slug}`);
    if (platforms.some((p) => p.platform === slug)) continue;
    const format = plat.formats.some((f) => f.slug === entry?.format) ? entry.format : plat.default_format;
    platforms.push({ platform: slug, format });
  }
  if (!platforms.length) throw httpError(400, 'Pick at least one platform.');
  const out = {
    product: raw.product, start, end, days, time, skip, goal, pillars,
    mix: MIXES.includes(raw.mix) ? raw.mix : 'balanced', shape: SHAPES.includes(raw.shape) ? raw.shape : 'arc',
    backlog: BACKLOG.includes(raw.backlog) ? raw.backlog : 'first', platforms, note: clip(raw.note, 200),
  };
  if (!slotsFor(out).length) throw httpError(400, 'None of the chosen posting days fall in that date range (or all are skipped).');
  return out;
}

// Every date the plan should fill: each chosen weekday between start and end, minus skipped dates.
export function slotsFor(p) {
  const out = [];
  for (let d = p.start; parseD(d) <= parseD(p.end); d = addDays(d, 1)) {
    if (p.days.includes(dow(d)) && !p.skip.includes(d)) out.push({ date: d, time: p.time });
  }
  return out;
}

// Lightweight check for the wizard summary; never throws.
export function previewSlots(raw = {}) {
  try {
    const { start, end } = normDates(raw);
    const days = (Array.isArray(raw.days) ? raw.days : []).map(Number);
    const slots = slotsFor({ start, end, days, skip: Array.isArray(raw.skip) ? raw.skip : [], time: '09:00' });
    return { count: slots.length, first: slots[0]?.date || null, last: slots.at(-1)?.date || null, chunks: chunkSlots(slots).length, span: Math.round((parseD(end) - parseD(start)) / DAY) + 1 };
  } catch (e) { return { count: 0, error: e.message }; }
}

export function chunkSlots(slots) {
  if (!slots.length) return [];
  const first = parseD(slots[0].date); const out = [];
  for (const s of slots) {
    const i = Math.floor((parseD(s.date) - first) / DAY / CHUNK_DAYS);
    (out[i] ||= []).push(s);
  }
  return out.filter(Boolean);
}

// --- product facts for the wizard -------------------------------------------------------------------------------------
function productMeta(slug) {
  const { data } = parseFrontMatter(readProductFile(slug, 'product.md'));
  const pillars = Array.isArray(data.pillars) && data.pillars.length ? data.pillars.map((x) => clip(x, 40)) : DEFAULT_PILLARS;
  return { pillars, post_time: /^\d{2}:\d{2}$/.test(data.post_time) ? data.post_time : '09:00', timezone: typeof data.timezone === 'string' ? data.timezone : '' };
}

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function usedTopics(product) {
  return listPosts({ product }).filter((p) => p.status !== 'archived' && p.topic).map((p) => p.topic);
}

export function planOptions(product) {
  if (!SLUG_RE.test(String(product || '')) || !productSummary(product)) throw httpError(404, 'No such product');
  const meta = productMeta(product);
  const used = new Set(usedTopics(product).map(norm));
  const backlog = parseTopics(product);
  const posts = listPosts({ product }).filter((p) => p.status !== 'archived');
  const last = posts.map((p) => p.folder.slice(0, 10)).sort().at(-1) || null;
  const upcoming = posts.filter((p) => p.folder.slice(0, 10) >= todayStr()).length;
  return { ...meta, goals: GOALS.map(([key, label, hint]) => ({ key, label, hint })), max_days: MAX_DAYS,
    backlog: { total: backlog.length, unused: backlog.filter((t) => !used.has(norm(t.title))).length }, last_post: last, upcoming };
}

// --- reading plans ----------------------------------------------------------------------------------------------------
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

function entryOut(r) { return { id: r.uuid, date: r.date, time: r.time, title: r.title, angle: r.angle, pillar: r.pillar, type: r.type,
  platforms: J(r.platforms, []), writing: r.writing, image: r.image, basis: r.basis, why: r.why, locked: !!r.locked }; }

export function planOut(row) {
  const params = J(row.params, {});
  const entries = db.prepare('SELECT * FROM plan_entries WHERE plan_id = ? ORDER BY date, time, id').all(row.id).map(entryOut);
  const slots = slotsFor(params);
  const taken = new Set(entries.map((e) => e.date));
  const fill = J(row.fill, null);
  return { id: row.uuid, product: row.product, status: row.status, params, entries, slots, empty: slots.filter((s) => !taken.has(s.date)).map((s) => s.date),
    fill: fill && { index: fill.index, total: fill.chunks.length, replace: fill.replace.map((id) => entryUuid(id)).filter(Boolean), dates: fill.chunks.flat().map((s) => s.date), job_id: fill.jobs.at(-1) || null },
    warnings: J(row.warnings, []), error: row.error, created_at: row.created_at, updated_at: row.updated_at };
}

const entryUuid = (id) => db.prepare('SELECT uuid FROM plan_entries WHERE id = ?').get(id)?.uuid || null;

export function getPlanRow(uuid) {
  const r = db.prepare('SELECT * FROM plans WHERE uuid = ?').get(String(uuid));
  if (!r) throw httpError(404, 'No such plan');
  return r;
}
export const getPlan = (uuid) => planOut(getPlanRow(uuid));

export function listPlans({ product } = {}) {
  const rows = db.prepare(`SELECT * FROM plans WHERE status != 'discarded' ${product ? 'AND product = ?' : ''} ORDER BY id DESC LIMIT 50`).all(...(product ? [product] : []));
  return rows.map((r) => { const p = J(r.params, {}); const n = db.prepare('SELECT COUNT(*) n FROM plan_entries WHERE plan_id = ?').get(r.id).n;
    return { id: r.uuid, product: r.product, status: r.status, start: p.start, end: p.end, entries: n, slots: slotsFor(p).length, busy: !!r.fill, created_at: r.created_at }; });
}

const save = (row, patch) => {
  const keys = Object.keys(patch);
  if (!keys.length) { db.prepare("UPDATE plans SET updated_at = datetime('now') WHERE id = ?").run(row.id); return; }
  db.prepare(`UPDATE plans SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
    .run({ id: row.id, ...Object.fromEntries(keys.map((k) => [k, typeof patch[k] === 'object' && patch[k] !== null ? JSON.stringify(patch[k]) : patch[k]])) });
};

// --- creating and filling ---------------------------------------------------------------------------------------------
export function createPlan(raw) {
  const params = normalizeParams(raw);
  const uuid = randomUUID();
  const info = db.prepare('INSERT INTO plans (uuid, product, params, status) VALUES (?, ?, ?, ?)').run(uuid, params.product, JSON.stringify(params), 'generating');
  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(info.lastInsertRowid);
  startFill(row, { slots: slotsFor(params), replace: [] });
  return getPlan(uuid);
}

const busy = (row) => { if (row.fill) throw httpError(409, 'The plan is already being generated. Wait for it to finish, or stop it.'); };
const editable = (row) => { if (row.status === 'confirmed') throw httpError(409, 'This plan is already confirmed. Make a new plan instead.'); if (row.status === 'discarded') throw httpError(404, 'No such plan'); };

function startFill(row, { slots, replace, reasons = [], note = '' }) {
  busy(row);
  if (!slots.length) throw httpError(400, 'There is nothing to generate.');
  const fill = { chunks: chunkSlots([...slots].sort((a, b) => a.date.localeCompare(b.date))), replace, reasons, note: clip(note, 200), index: 0, jobs: [] };
  save(row, { fill, error: '' });
  launchChunk(row.id);
}

function launchChunk(planId) {
  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
  const fill = J(row.fill, null);
  const params = J(row.params, {});
  const slots = fill.chunks[fill.index];
  const out = `db/plans/plan-${row.id}-${Date.now()}-c${fill.index}.json`;
  fs.mkdirSync(path.join(REPO_ROOT, 'db', 'plans'), { recursive: true });
  const brief = buildPlanBrief({ row, params, fill, slots, out });
  const jobId = enqueueJob('plan', brief, { product: row.product, plan: row.uuid, chunk: fill.index, out });
  fill.jobs.push(jobId);
  save(row, { fill });
}

function buildPlanBrief({ row, params, fill, slots, out }) {
  const entries = db.prepare('SELECT * FROM plan_entries WHERE plan_id = ? ORDER BY date').all(row.id);
  const replacing = new Set(fill.replace);
  const keep = entries.filter((e) => !replacing.has(e.id));
  const drop = entries.filter((e) => replacing.has(e.id));
  const used = new Set([...usedTopics(row.product), ...entries.map((e) => e.title)].map(norm));
  const unused = parseTopics(row.product).filter((t) => !used.has(norm(t.title)));
  const recent = [...new Set(usedTopics(row.product))].slice(-40);
  const wlabel = { 1: 'low', 2: 'medium', 3: 'high' };
  const types = listPostTypes().filter((t) => t.status === 'active').map((t) => t.slug);
  const pillarLabels = (params.pillars.length ? params.pillars : productMeta(row.product).pillars.map((label) => ({ label, weight: 2 })));
  const goal = GOALS.find((g) => g[0] === params.goal);
  const mixText = { image: 'Mostly image posts (about 80% image, the rest text).', balanced: 'A balance: about 60% image posts, 40% text posts.', text: 'Mostly text posts (about 70% text, the rest image).' }[params.mix];
  const shapeText = params.shape === 'arc'
    ? 'Plan it as ONE story across the whole range: early posts set up the problem and basics, middle posts go deep, the last post wraps up with the call to action. Order the slots so the story builds.'
    : 'Each post must stand on its own. Vary pillars so two neighbouring posts never share one.';
  const platText = params.platforms.map((p) => p.platform).join(', ');
  const total = fill.chunks.length;
  return `Use the social-planner agent for this job. It is PLANNING ONLY: propose topics, never write posts or images. Follow context/shared.md and everything in context/products/${row.product}/. Run \`node server/cli.js tracker --product ${row.product}\` first.

Plan brief (part ${fill.index + 1} of ${total}${total > 1 ? `; the whole plan runs ${params.start} to ${params.end}` : ''})
- Product: ${row.product}
- Goal: ${goal[1]} (${goal[2]})
- Platforms: ${platText} (one topic is adapted to every platform, so each topic must work on all of them)
- Pillars and weights: ${pillarLabels.map((p) => `${p.label} (${wlabel[p.weight]})`).join('; ')}. A higher weight means a larger share of the slots.
- Post types allowed: ${types.join(', ')}. ${mixText}
- Shape: ${shapeText}
- Backlog: ${params.backlog === 'first' ? 'Use the unused backlog topics below first where they fit a slot (use the exact title), then invent new ones.' : 'Do NOT reuse backlog topics. Propose new ones.'}
- Extra note from the user: ${params.note || '<none>'}
${fill.reasons.length || fill.note ? `\nWhat the user wants different this time:\n${fill.reasons.map((r) => `- ${REASONS[r]}`).join('\n')}${fill.note ? `\n- ${fill.note}` : ''}\n` : ''}
Slots to fill (exactly one entry per slot, using that exact date):
${slots.map((s, i) => `Slot ${i + 1}: ${s.date} (${WD[dow(s.date)]}) ${s.time}`).join('\n')}

Unused backlog topics:
${unused.length ? unused.map((t) => `- ${t.title}`).join('\n') : '- (none)'}

Already posted or planned for this product. Do not repeat these or come close to them:
${[...recent, ...keep.map((e) => e.title)].map((t) => `- ${t}`).join('\n') || '- (none)'}
${keep.length ? `\nAlready in this plan (keep the story coherent with these; dates in brackets):\n${keep.map((e) => `- [${e.date}] ${e.title} (${e.pillar})`).join('\n')}\n` : ''}${drop.length ? `\nBeing replaced. Propose something clearly different from each:\n${drop.map((e) => `- [${e.date}] ${e.title}`).join('\n')}\n` : ''}
Facts: every topic must be about something the product really does today (check the product files and its repo). Respect the product's own rules (for example pilot wording, no real personal data, no invented numbers). Put where each idea comes from in "basis".

Output: write ONE JSON file to ${out} and nothing else. Do not create post folders, do not run register, do not edit any other file. Format:
{"entries":[{"date":"YYYY-MM-DD","title":"","angle":"","pillar":"","type":"${types.join('|')}","writing":"","image":"","basis":"","why":""}]}
- date: one of the slot dates above, each used exactly once.
- title: the topic, at most 90 characters, plain words.
- angle: one line on the point of view. pillar: one of the pillar names above, spelled exactly.
- writing: 1 to 2 sentences telling the writer what to cover and how to end. image: 1 to 2 sentences on what the image shows (empty string for a text post).
- basis: where the idea comes from (a product file section, a repo file, or "backlog"). why: why it fits this slot.
Reply with one line saying how many entries you wrote.`;
}

function readOutput(rel) {
  const p = path.resolve(REPO_ROOT, rel);
  if (!p.startsWith(path.join(REPO_ROOT, 'db', 'plans') + path.sep)) throw new Error('Bad output path');
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { throw new Error('The planner did not write its output file.'); }
  try { fs.rmSync(p, { force: true }); } catch { /* keep going */ }
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let data;
  try { data = JSON.parse(body); } catch { throw new Error('The planner wrote output that is not valid JSON.'); }
  const list = Array.isArray(data) ? data : data?.entries;
  if (!Array.isArray(list)) throw new Error('The planner output has no "entries" list.');
  return list;
}

// Turn one raw agent entry into a clean row, or return a reason it was dropped.
function cleanEntry(raw, { slotMap, types, pillars, seen }) {
  if (!raw || typeof raw !== 'object') return { drop: 'not an object' };
  const date = String(raw.date || '').trim();
  const slot = slotMap.get(date);
  if (!slot) return { drop: `date ${date || '(none)'} is not one of the slots` };
  const title = clip(raw.title, 90);
  if (title.length < 3) return { drop: `no title on ${date}` };
  if (seen.has(norm(title))) return { drop: `"${title}" repeats an earlier topic` };
  const type = types.includes(raw.type) ? raw.type : types[0];
  const pillar = pillars.find((p) => norm(p) === norm(raw.pillar)) || clip(raw.pillar, 40);
  return { row: { date, time: slot.time, title, angle: clip(raw.angle, 160), pillar, type, writing: clip(raw.writing, 400),
    image: type === 'text' ? '' : clip(raw.image, 400), basis: clip(raw.basis, 160), why: clip(raw.why, 140) } };
}

function ingest(row, fill, rel) {
  const params = J(row.params, {});
  const slots = fill.chunks[fill.index];
  const list = readOutput(rel);
  const entries = db.prepare('SELECT * FROM plan_entries WHERE plan_id = ?').all(row.id);
  const types = listPostTypes().filter((t) => t.status === 'active').map((t) => t.slug);
  const pillars = (params.pillars.length ? params.pillars.map((p) => p.label) : productMeta(row.product).pillars);
  const seen = new Set([...entries.map((e) => e.title), ...usedTopics(row.product)].map(norm));
  const slotMap = new Map(slots.map((s) => [s.date, s]));
  const warnings = [];
  const fresh = new Map(); // date -> row (first valid entry per slot wins)
  for (const raw of list) {
    const r = cleanEntry(raw, { slotMap, types, pillars, seen });
    if (r.drop) { warnings.push(`Dropped an entry: ${r.drop}.`); continue; }
    if (fresh.has(r.row.date)) { warnings.push(`Dropped a second entry for ${r.row.date}.`); continue; }
    seen.add(norm(r.row.title)); fresh.set(r.row.date, r.row);
  }
  if (!fresh.size) throw new Error('The planner returned no usable entries.' + (warnings.length ? ` ${warnings[0]}` : ''));
  const replacing = entries.filter((e) => fill.replace.includes(e.id));
  const ins = db.prepare(`INSERT INTO plan_entries (uuid, plan_id, date, time, title, angle, pillar, type, platforms, writing, image, basis, why)
    VALUES (@uuid, @plan_id, @date, @time, @title, @angle, @pillar, @type, @platforms, @writing, @image, @basis, @why)`);
  db.transaction(() => {
    for (const r of fresh.values()) {
      // Replace the old entry for this slot only once a new one is in hand; otherwise the old one stays.
      for (const old of replacing.filter((e) => e.date === r.date)) db.prepare('DELETE FROM plan_entries WHERE id = ?').run(old.id);
      ins.run({ ...r, uuid: randomUUID(), plan_id: row.id, platforms: JSON.stringify(params.platforms) });
    }
  })();
  const missing = slots.filter((s) => !fresh.has(s.date));
  if (missing.length) warnings.push(`${missing.length} slot${missing.length > 1 ? 's' : ''} got no topic (${missing.map((s) => s.date).join(', ')}). Use "Fill empty slots".`);
  return warnings;
}

function failFill(row, message) {
  const n = db.prepare('SELECT COUNT(*) n FROM plan_entries WHERE plan_id = ?').get(row.id).n;
  save(row, { fill: null, error: message, status: row.status === 'generating' ? (n ? 'review' : 'failed') : row.status });
}

closeHooks.plan = (job, params, status, code, log) => {
  const row = db.prepare('SELECT * FROM plans WHERE uuid = ?').get(params.plan);
  if (!row) return;
  const fill = J(row.fill, null);
  if (!fill || fill.jobs.at(-1) !== job.id) return; // stale job (plan discarded or restarted)
  try {
    if (status !== 'done') {
      failFill(row, status === 'cancelled' ? 'You stopped this run.' : `Generation provider exited with code ${code}. Open the job log to see why.`);
      return;
    }
    const warnings = ingest(row, fill, params.out);
    const all = [...J(row.warnings, []), ...warnings].slice(-30);
    fill.index += 1;
    if (fill.index < fill.chunks.length) { save(row, { fill, warnings: all }); launchChunk(row.id); return; }
    save(row, { fill: null, warnings: all, error: '', status: row.status === 'generating' ? 'review' : row.status });
  } catch (e) {
    log(`\nPlan ingest error: ${e.message}\n`);
    failFill(db.prepare('SELECT * FROM plans WHERE id = ?').get(row.id), e.message);
  }
};

// Plans that were mid-generation when the server stopped can never finish.
export function recoverPlans() {
  for (const r of db.prepare('SELECT * FROM plans WHERE fill IS NOT NULL').all()) failFill(r, 'The server restarted before this finished. Use "Fill empty slots" to continue.');
}

export function stopPlan(uuid) {
  const row = getPlanRow(uuid);
  const fill = J(row.fill, null);
  if (!fill) return { stopped: false };
  return { stopped: cancel(fill.jobs.at(-1)) };
}

export function discardPlan(uuid) {
  const row = getPlanRow(uuid);
  const fill = J(row.fill, null);
  save(row, { fill: null, status: 'discarded' });
  if (fill) cancel(fill.jobs.at(-1));
  db.prepare('DELETE FROM plan_entries WHERE plan_id = ?').run(row.id);
  return { ok: true };
}

// --- editing ----------------------------------------------------------------------------------------------------------
function entryRow(row, eid) {
  const e = db.prepare('SELECT * FROM plan_entries WHERE uuid = ? AND plan_id = ?').get(String(eid), row.id);
  if (!e) throw httpError(404, 'No such entry');
  return e;
}

function cleanPatch(row, patch) {
  const params = J(row.params, {});
  const out = {};
  if (patch.title !== undefined) { out.title = clip(patch.title, 90); if (out.title.length < 3) throw httpError(400, 'Give the topic a title.'); }
  for (const [k, n] of [['angle', 160], ['pillar', 40], ['writing', 400], ['image', 400], ['basis', 160], ['why', 140]]) if (patch[k] !== undefined) out[k] = clip(patch[k], n);
  if (patch.type !== undefined) {
    if (!listPostTypes().some((t) => t.slug === patch.type && t.status === 'active')) throw httpError(400, `Post type "${patch.type}" is not available.`);
    out.type = patch.type;
  }
  if (patch.date !== undefined) {
    if (parseD(patch.date) === null) throw httpError(400, 'That date is not valid.');
    if (patch.date < params.start || patch.date > params.end) throw httpError(400, `Pick a date between ${params.start} and ${params.end}.`);
    out.date = patch.date;
  }
  if (patch.time !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.time)) throw httpError(400, 'Time must look like 09:00.'); out.time = patch.time; }
  if (patch.platforms !== undefined) {
    const all = listPlatforms(); const list = [];
    for (const p of Array.isArray(patch.platforms) ? patch.platforms : []) {
      const plat = all.find((x) => x.slug === p.platform);
      if (!plat) throw httpError(400, `Unknown platform: ${p.platform}`);
      list.push({ platform: plat.slug, format: plat.formats.some((f) => f.slug === p.format) ? p.format : plat.default_format });
    }
    if (!list.length) throw httpError(400, 'An entry needs at least one platform.');
    out.platforms = JSON.stringify(list);
  }
  if (patch.locked !== undefined) out.locked = patch.locked ? 1 : 0;
  return out;
}

function patchEntry(row, e, patch) {
  const out = cleanPatch(row, patch);
  const keys = Object.keys(out);
  if (!keys.length) return;
  if (out.type === 'text') out.image = '';
  db.prepare(`UPDATE plan_entries SET ${Object.keys(out).map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...out, id: e.id });
  save(row, {});
}

export function updateEntry(uuid, eid, patch = {}) {
  const row = getPlanRow(uuid); editable(row);
  patchEntry(row, entryRow(row, eid), patch);
  return getPlan(uuid);
}

export function addEntry(uuid, body = {}) {
  const row = getPlanRow(uuid); editable(row);
  const params = J(row.params, {});
  const raw = { type: 'image', time: params.time, platforms: params.platforms, ...body };
  const out = cleanPatch(row, raw);
  if (!out.title) throw httpError(400, 'Give the topic a title.');
  if (!out.date) throw httpError(400, 'Pick a date.');
  db.prepare(`INSERT INTO plan_entries (uuid, plan_id, date, time, title, angle, pillar, type, platforms, writing, image, basis, why)
    VALUES (@uuid, @plan_id, @date, @time, @title, @angle, @pillar, @type, @platforms, @writing, @image, @basis, @why)`).run({
    uuid: randomUUID(), plan_id: row.id, angle: '', pillar: '', writing: '', image: '', basis: 'Added by hand', why: '', ...out,
    time: out.time || params.time, type: out.type || 'image', platforms: out.platforms || JSON.stringify(params.platforms) });
  save(row, {});
  return getPlan(uuid);
}

export function removeEntry(uuid, eid) {
  const row = getPlanRow(uuid); editable(row);
  const e = entryRow(row, eid);
  const fill = J(row.fill, null);
  if (fill && fill.replace.includes(e.id)) throw httpError(409, 'This topic is being regenerated right now.');
  db.prepare('DELETE FROM plan_entries WHERE id = ?').run(e.id);
  save(row, {});
  return getPlan(uuid);
}

function reasonsOf(body) {
  const reasons = (Array.isArray(body.reasons) ? body.reasons : []).filter((r) => REASONS[r]);
  return { reasons: [...new Set(reasons)], note: clip(body.note, 200) };
}

export function regenerateEntry(uuid, eid, body = {}) {
  const row = getPlanRow(uuid); editable(row); busy(row);
  const e = entryRow(row, eid);
  if (e.locked) throw httpError(409, 'This topic is locked. Unlock it to regenerate.');
  startFill(row, { slots: [{ date: e.date, time: e.time }], replace: [e.id], ...reasonsOf(body) });
  return getPlan(uuid);
}

// scope "unlocked" keeps locked topics; "all" replaces everything. Empty slots are always filled too.
export function regeneratePlan(uuid, body = {}) {
  const row = getPlanRow(uuid); editable(row); busy(row);
  const scope = body.scope === 'all' ? 'all' : 'unlocked';
  const entries = db.prepare('SELECT * FROM plan_entries WHERE plan_id = ?').all(row.id).filter((e) => scope === 'all' || !e.locked);
  const params = J(row.params, {});
  const taken = new Set(db.prepare('SELECT date FROM plan_entries WHERE plan_id = ?').all(row.id).map((e) => e.date));
  const slots = new Map(entries.map((e) => [e.date, { date: e.date, time: e.time }]));
  for (const s of slotsFor(params)) if (!taken.has(s.date) && !slots.has(s.date)) slots.set(s.date, s);
  startFill(row, { slots: [...slots.values()], replace: entries.map((e) => e.id), ...reasonsOf(body) });
  return getPlan(uuid);
}

// Fill given dates (or every empty cadence slot) with new topics, without touching existing ones.
export function fillSlots(uuid, body = {}) {
  const row = getPlanRow(uuid); editable(row); busy(row);
  const params = J(row.params, {});
  const taken = new Set(db.prepare('SELECT date FROM plan_entries WHERE plan_id = ?').all(row.id).map((e) => e.date));
  let dates = Array.isArray(body.dates) && body.dates.length ? body.dates.filter((d) => parseD(d) !== null && d >= params.start && d <= params.end) : slotsFor(params).map((s) => s.date).filter((d) => !taken.has(d));
  dates = [...new Set(dates)];
  if (!dates.length) throw httpError(400, 'Every slot already has a topic.');
  startFill(row, { slots: dates.map((date) => ({ date, time: params.time })), replace: [], ...reasonsOf(body) });
  return getPlan(uuid);
}

export function extendPlan(uuid, body = {}) {
  const row = getPlanRow(uuid); editable(row); busy(row);
  const params = J(row.params, {});
  if (parseD(body.end) === null || body.end <= params.end) throw httpError(400, 'Pick an end date after the current one.');
  normDates({ start: params.start, end: body.end }, { allowPast: true });
  const next = { ...params, end: body.end };
  const fresh = slotsFor(next).filter((s) => s.date > params.end);
  if (!fresh.length) throw httpError(400, 'No posting days fall in the added dates.');
  save(row, { params: next });
  startFill(db.prepare('SELECT * FROM plans WHERE id = ?').get(row.id), { slots: fresh, replace: [] });
  return getPlan(uuid);
}

// --- confirming -------------------------------------------------------------------------------------------------------
const topicBlock = (e) => `- **${e.title}**\n  - Text: ${e.writing || e.angle || 'Write the post for this topic.'}\n  - Image: ${e.image || 'Typographic image matching the headline.'}\n`;

export function confirmPlan(uuid, { addToBacklog = false } = {}) {
  const row = getPlanRow(uuid); editable(row); busy(row);
  const entries = db.prepare('SELECT * FROM plan_entries WHERE plan_id = ? ORDER BY date, time, id').all(row.id).map(entryOut);
  if (!entries.length) throw httpError(400, 'The plan has no topics to confirm.');
  const plats = listPlatforms(); const types = listPostTypes();
  for (const e of entries) { // check everything first so a bad entry never leaves a half-confirmed plan
    if (!e.platforms.length) throw httpError(400, `"${e.title}" has no platform.`);
    if (!types.some((t) => t.slug === e.type && t.status === 'active')) throw httpError(400, `"${e.title}" has an unavailable post type.`);
    for (const p of e.platforms) if (!plats.find((x) => x.slug === p.platform)?.formats.some((f) => f.slug === p.format)) throw httpError(400, `"${e.title}" uses a platform or image size that no longer exists.`);
  }
  const existing = new Set(listPosts({ product: row.product }).filter((p) => p.status !== 'archived').map((p) => `${p.platform}|${norm(p.topic)}`));
  const created = []; let skipped = 0;
  for (const e of entries) {
    const notes = [e.writing && `Writing guidance: ${e.writing}`, e.type !== 'text' && e.image && `Image guidance: ${e.image}`].filter(Boolean).join('\n');
    for (const p of e.platforms) {
      if (existing.has(`${p.platform}|${norm(e.title)}`)) { skipped++; continue; }
      const post = createPost({ platform: p.platform, product: row.product, date: e.date, type: e.type, format: p.format, topic: e.title, angle: e.angle,
        status: 'idea', notes, planned_at: `${e.date}T${e.time}`, plan: uuid });
      created.push({ id: post.uuid, platform: post.platform, folder: post.folder });
    }
  }
  let backlog = 0;
  if (addToBacklog) {
    const have = new Set(parseTopics(row.product).map((t) => norm(t.title)));
    const add = entries.filter((e) => !have.has(norm(e.title)));
    if (add.length) {
      let txt = ''; try { txt = readProductFile(row.product, 'topics.md'); } catch { txt = '# Topic backlog\n\n'; }
      writeProductFile(row.product, 'topics.md', txt.replace(/\s*$/, '\n\n') + add.map(topicBlock).join('\n'));
      backlog = add.length;
    }
  }
  save(row, { status: 'confirmed', error: '' });
  return { created, skipped, backlog };
}
