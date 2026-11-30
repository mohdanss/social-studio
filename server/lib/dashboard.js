// Dashboard: one read-only aggregate over posts, jobs, topic backlogs and the platform/product context.
// Every section is a pure function of plain data (see `build`), so it can be checked without a database.
// The only file reads are 24-byte PNG headers, for the image size check.
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { CONTENT } from './paths.js';
import { listPlatforms, listProducts, parseTopics, resolveFormat } from './context.js';

// Every threshold in one place. Tune here.
export const THRESHOLDS = {
  stuckDraftingMinutes: 15, // a "drafting" post with no change for this long, and no running job, is stuck
  staleDays: { fresh: 7, ageing: 14 }, // days since last posted: <= fresh is fresh, <= ageing is ageing, more is stale
  lowBacklog: 3, // flag a product with fewer unused topics than this
  failedJobDays: 14, // failed or cancelled jobs older than this stop asking for attention
  upcomingDays: 14,
  activityLimit: 8,
  bottleneckDrafts: 3, // this many drafts with at most `bottleneckApproved` approved reads as a review bottleneck
  bottleneckApproved: 1,
  perKindCards: { due: 5, failed: 3, stuck: 3, draft: 3, approved: 3, mismatch: 3 }, // cards shown per kind; the rest are counted
  ranges: [7, 30, 90],
};

const DAY = 864e5;
export const ymd = (d) => d.toLocaleDateString('en-CA'); // local calendar day, YYYY-MM-DD
const sqlUtc = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z') : null); // SQLite datetime('now') is UTC
const localDate = (s) => (s ? new Date(s) : null); // scheduled_at is typed in local time
const iso = (d) => (d && !isNaN(d) ? d.toISOString() : null);
const dayDiff = (a, b) => Math.round((new Date(`${a}T12:00`) - new Date(`${b}T12:00`)) / DAY); // whole days a - b
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const inFlight = new Set(['idea', 'drafting', 'draft', 'approved', 'scheduled']);
const parse = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

// Date a post counts as posted: posted_at if present, else its folder date.
export const postedDay = (p) => (p.posted_at || p.folder || '').slice(0, 10);

// --- PNG header ------------------------------------------------------------------------------
const sizeCache = new Map(); // "path@mtime" -> { w, h } | null
export function pngSize(file, ver) {
  const key = `${file}@${ver}`;
  if (sizeCache.has(key)) return sizeCache.get(key);
  let out = null;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const b = Buffer.alloc(24);
      fs.readSync(fd, b, 0, 24, 0);
      if (b.toString('hex', 0, 8) === '89504e470d0a1a0a' && b.toString('ascii', 12, 16) === 'IHDR') out = { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    } finally { fs.closeSync(fd); }
  } catch { /* no image */ }
  if (sizeCache.size > 2000) sizeCache.clear();
  sizeCache.set(key, out);
  return out;
}

// --- sections --------------------------------------------------------------------------------
const base = (p) => ({ post_id: p.id, platform: p.platform, product: p.product, topic: p.topic || 'Untitled post' });

export function needsYou({ now, posts, jobs, platformsBySlug, sizeOf }) {
  const T = THRESHOLDS;
  const all = { due: [], failed: [], stuck: [], draft: [], approved: [], mismatch: [] };

  for (const p of posts) {
    if (p.status === 'scheduled' && p.scheduled_at) {
      const at = localDate(p.scheduled_at);
      if (at && at <= now) all.due.push({ ...base(p), since: iso(at) });
    }
  }
  all.due.sort((a, b) => a.since.localeCompare(b.since));

  const activeJobPosts = new Set();
  for (const j of jobs) if (j.status === 'running' || j.status === 'queued') for (const id of parse(j.params).post_ids || []) activeJobPosts.add(id);

  for (const p of posts) {
    if (p.status === 'drafting') {
      const since = sqlUtc(p.updated_at);
      if (since && now - since > T.stuckDraftingMinutes * 60e3 && !activeJobPosts.has(p.id)) {
        const job = jobs.find((j) => (parse(j.params).post_ids || []).includes(p.id));
        all.stuck.push({ ...base(p), since: iso(since), job_id: job?.id ?? null });
      }
    }
  }
  all.stuck.sort((a, b) => a.since.localeCompare(b.since));

  // A failed or cancelled job needs you only while one of its posts is still unfinished (idea or drafting).
  const byId = new Map(posts.map((p) => [p.id, p]));
  for (const j of jobs) {
    if (j.status !== 'failed' && j.status !== 'cancelled') continue;
    const end = sqlUtc(j.finished_at || j.created_at);
    if (!end || now - end > T.failedJobDays * DAY) continue;
    const open = (parse(j.params).post_ids || []).map((id) => byId.get(id)).filter((p) => p && (p.status === 'idea' || p.status === 'drafting'));
    if (!open.length) continue;
    if (open.every((p) => all.stuck.some((s) => s.post_id === p.id))) continue; // already shown as stuck
    const prm = parse(j.params);
    all.failed.push({ job_id: j.id, job_status: j.status, platform: open[0].platform, product: prm.product || open[0].product, topic: open[0].topic || prm.topic || 'Untitled post',
      post_id: open[0].id, posts: open.length, since: iso(end) });
  }
  all.failed.sort((a, b) => a.since.localeCompare(b.since));

  for (const p of posts) {
    if (p.status === 'draft') all.draft.push({ ...base(p), since: iso(sqlUtc(p.updated_at)) });
    else if (p.status === 'approved' && !p.scheduled_at) all.approved.push({ ...base(p), since: iso(sqlUtc(p.updated_at)) });
  }
  all.draft.sort((a, b) => (a.since || '').localeCompare(b.since || '')); // oldest first
  all.approved.sort((a, b) => (a.since || '').localeCompare(b.since || ''));

  for (const p of posts) {
    if (!p.has_image || !['draft', 'approved', 'scheduled'].includes(p.status)) continue;
    const plat = platformsBySlug[p.platform];
    if (!plat) continue;
    const fmt = resolveFormat(plat, p.format);
    const real = sizeOf(p);
    if (fmt && real && (real.w !== fmt.width || real.h !== fmt.height)) {
      all.mismatch.push({ ...base(p), since: iso(sqlUtc(p.updated_at)), actual: `${real.w} × ${real.h}`, expected: `${fmt.label} ${fmt.width} × ${fmt.height}`, format: fmt.slug });
    }
  }

  const counts = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.length]));
  const items = [];
  for (const kind of ['due', 'stuck', 'failed', 'draft', 'mismatch', 'approved']) {
    all[kind].slice(0, T.perKindCards[kind]).forEach((it) => items.push({ kind, ...it }));
  }
  return { total: Object.values(counts).reduce((a, b) => a + b, 0), counts, items };
}

export function funnel({ today, posts, days, platformLabel }) {
  const cutoff = ymd(new Date(new Date(`${today}T12:00`).getTime() - days * DAY));
  const counts = { idea: 0, drafting: 0, draft: 0, approved: 0, scheduled: 0, posted: 0 };
  for (const p of posts) {
    if (!(p.status in counts)) continue;
    if (p.status === 'posted' && postedDay(p) < cutoff) continue; // open work is never hidden by the range; only the posted count follows it
    counts[p.status]++;
  }
  const stages = Object.entries(counts).map(([status, count]) => ({ status, count }));
  const T = THRESHOLDS;
  const notes = [];
  if (counts.draft >= T.bottleneckDrafts && counts.approved <= T.bottleneckApproved) {
    notes.push({ status: 'draft', text: `${counts.draft} drafts are waiting for review and ${counts.approved === 0 ? 'none are' : counts.approved + ' is'} approved. Review is the slowest step right now.` });
  }
  if (counts.approved >= 2 && counts.scheduled === 0) notes.push({ status: 'approved', text: `${counts.approved} approved posts have no date yet.` });
  if (counts.idea >= 3) notes.push({ status: 'idea', text: `${counts.idea} ideas have not been written yet.` });
  if (counts.draft + counts.approved + counts.scheduled === 0 && counts.drafting === 0) notes.push({ status: null, text: 'Nothing is lined up to publish.' });
  return { days, stages, bottleneck: notes[0]?.status ?? null, notes: notes.slice(0, 2) };
}

export function upcoming({ now, today, posts, platforms }) {
  const n = THRESHOLDS.upcomingDays;
  const days = Array.from({ length: n }, (_, i) => {
    const d = new Date(`${today}T12:00`); d.setDate(d.getDate() + i);
    return { date: ymd(d), weekday: d.toLocaleDateString('en-GB', { weekday: 'short' }), day: d.getDate(), weekend: [0, 6].includes(d.getDay()), today: i === 0 };
  });
  const sched = posts.filter((p) => p.status === 'scheduled' && p.scheduled_at && localDate(p.scheduled_at) > now);
  let total = 0;
  const rows = platforms.map((pl) => {
    const cells = days.map((d) => {
      const list = sched.filter((p) => p.platform === pl.slug && ymd(localDate(p.scheduled_at)) === d.date).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
      total += list.length;
      return { date: d.date, posts: list.map((p) => ({ id: p.id, product: p.product, topic: p.topic, at: iso(localDate(p.scheduled_at)) })) };
    });
    const empty = cells.filter((c) => !c.posts.length).length;
    let longest = 0; let run = 0;
    for (const c of cells) { run = c.posts.length ? 0 : run + 1; longest = Math.max(longest, run); }
    return { platform: pl.slug, label: pl.label, cells, empty, longest_gap: longest };
  });
  return { days, rows, total };
}

export function coverage({ today, posts, products, platforms, days }) {
  const T = THRESHOLDS;
  const cutoff = ymd(new Date(new Date(`${today}T12:00`).getTime() - days * DAY));
  const stateOf = (since) => (since === null ? 'none' : since <= T.staleDays.fresh ? 'fresh' : since <= T.staleDays.ageing ? 'ageing' : 'stale');
  const rows = products.map((pr) => ({
    product: pr.slug,
    cells: platforms.map((pl) => {
      const mine = posts.filter((p) => p.product === pr.slug && p.platform === pl.slug);
      const posted = mine.filter((p) => p.status === 'posted');
      const last = posted.map(postedDay).sort().pop() || null;
      const since = last ? Math.max(0, dayDiff(today, last)) : null;
      return { platform: pl.slug, last_posted: last, days_since: since, state: stateOf(since), pipeline: mine.filter((p) => inFlight.has(p.status)).length,
        posted_in_range: posted.filter((p) => postedDay(p) >= cutoff).length };
    }),
  }));
  // Per platform, across the rows shown: how long since anything went out.
  const quiet = platforms.map((pl) => {
    const last = posts.filter((p) => p.platform === pl.slug && p.status === 'posted' && products.some((x) => x.slug === p.product)).map(postedDay).sort().pop() || null;
    const since = last ? Math.max(0, dayDiff(today, last)) : null;
    return { platform: pl.slug, label: pl.label, last_posted: last, days_since: since, state: stateOf(since) };
  });
  return { days, thresholds: T.staleDays, rows, quiet };
}

export function backlog({ posts, products, topicsBySlug }) {
  return products.map((pr) => {
    const topics = topicsBySlug[pr.slug] || [];
    const used = new Set(posts.filter((p) => p.product === pr.slug && p.status !== 'archived').map((p) => norm(p.topic)));
    const open = topics.filter((t) => !used.has(norm(t.title)));
    const next = open[0] || null;
    return { product: pr.slug, total: topics.length, used: topics.length - open.length, remaining: open.length,
      next: next && { title: next.title, text: next.text, image: next.image }, low: open.length < THRESHOLDS.lowBacklog };
  });
}

export function activity({ now, posts, jobs, product, days }) {
  const since = now.getTime() - days * DAY;
  const ev = [];
  const label = { idea: 'Idea added', drafting: 'Drafting started', draft: 'Draft ready for review', approved: 'Approved', scheduled: 'Scheduled', posted: 'Marked posted' };
  for (const p of posts) {
    const at = sqlUtc(p.updated_at);
    if (!at || at.getTime() < since || !label[p.status]) continue;
    ev.push({ type: p.status, label: label[p.status], at: iso(at), post_id: p.id, platform: p.platform, product: p.product, topic: p.topic || 'Untitled post' });
  }
  for (const j of jobs) {
    const at = sqlUtc(j.finished_at);
    if (!at || at.getTime() < since || !['done', 'failed', 'cancelled'].includes(j.status)) continue;
    const prm = parse(j.params);
    if (product && prm.product !== product) continue;
    ev.push({ type: `job_${j.status}`, label: { done: 'Generation finished', failed: 'Generation failed', cancelled: 'Generation cancelled' }[j.status], at: iso(at), job_id: j.id,
      product: prm.product, platform: (prm.platforms || []).map((x) => x.platform || x)[0], topic: prm.topic || '' });
  }
  return ev.sort((a, b) => b.at.localeCompare(a.at)).slice(0, THRESHOLDS.activityLimit);
}

export function outputMix({ today, posts, platforms, days }) {
  const cutoff = ymd(new Date(new Date(`${today}T12:00`).getTime() - days * DAY));
  const made = posts.filter((p) => ['draft', 'approved', 'scheduled', 'posted'].includes(p.status) && p.folder.slice(0, 10) >= cutoff);
  const by_platform = platforms.map((pl) => ({ slug: pl.slug, label: pl.label, count: made.filter((p) => p.platform === pl.slug).length }));
  const fmt = new Map();
  for (const p of made) {
    if (!p.has_image) continue;
    const pl = platforms.find((x) => x.slug === p.platform);
    const f = pl && resolveFormat(pl, p.format);
    if (!f) continue;
    const e = fmt.get(f.slug) || { slug: f.slug, label: f.label, count: 0 };
    e.count++; fmt.set(f.slug, e);
  }
  return { days, total: made.length, by_platform, by_format: [...fmt.values()].sort((a, b) => b.count - a.count) };
}

// --- assembly --------------------------------------------------------------------------------
// Pure: everything it needs is in `input`.
export function build(input) {
  const { now, products, platforms, jobs, topicsBySlug, sizeOf } = input;
  const days = THRESHOLDS.ranges.includes(input.days) ? input.days : 30;
  const product = products.some((p) => p.slug === input.product) ? input.product : '';
  const today = ymd(now);
  const live = input.posts.filter((p) => p.status !== 'archived');
  const shown = product ? live.filter((p) => p.product === product) : live;
  const shownProducts = product ? products.filter((p) => p.slug === product) : products;
  const platformsBySlug = Object.fromEntries(platforms.map((p) => [p.slug, p]));
  return {
    generated_at: now.toISOString(),
    today,
    filters: { product, days },
    thresholds: THRESHOLDS,
    totals: { posts: live.length },
    needs: needsYou({ now, posts: live, jobs, platformsBySlug, sizeOf }),
    funnel: funnel({ today, posts: shown, days }),
    upcoming: upcoming({ now, today, posts: live, platforms }),
    coverage: coverage({ today, posts: shown, products: shownProducts, platforms, days }),
    backlog: backlog({ posts: live, products, topicsBySlug }),
    activity: activity({ now, posts: shown, jobs, product, days }),
    mix: outputMix({ today, posts: shown, platforms, days }),
  };
}

export function getDashboard({ product = '', days = 30 } = {}) {
  const posts = db.prepare('SELECT id, platform, product, folder, type, format, status, scheduled_at, posted_at, topic, angle, has_image, image_ver, updated_at FROM posts').all();
  const jobs = db.prepare('SELECT id, status, params, created_at, started_at, finished_at FROM jobs ORDER BY id DESC LIMIT 200').all();
  const products = listProducts();
  return build({
    now: new Date(), posts, jobs, products, platforms: listPlatforms().map(({ body, ...p }) => p), product, days: Number(days),
    topicsBySlug: Object.fromEntries(products.map((p) => [p.slug, parseTopics(p.slug)])),
    sizeOf: (p) => pngSize(path.join(CONTENT, p.platform, p.product, p.folder, 'post.png'), p.image_ver),
  });
}
