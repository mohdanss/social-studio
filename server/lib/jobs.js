// Generation jobs: runs the Claude CLI from the repo root with a brief for the social-manager agent.
import { prepareBrief } from './providers.js';
import { spawn } from 'node:child_process';
import { db, getSetting } from './db.js';
import { REPO_ROOT } from './paths.js';
import { listPlatforms, listPostTypes, resolveFormat } from './context.js';
import { syncContent, createPost, getPost, updatePost, backupPost, restorePost } from './posts.js';

const running = new Map(); // id -> { child, listeners:Set }

// Other job kinds (plans) plug in here: closeHooks[kind](job, params, status, code) runs when the Claude process exits.
export const closeHooks = {};

// Queue and start a job of any kind. Returns the job id.
export function enqueueJob(kind, brief, params) {
  const info = db.prepare('INSERT INTO jobs (kind, brief, params, status) VALUES (?, ?, ?, ?)').run(kind, brief, JSON.stringify(params || {}), 'queued');
  const id = Number(info.lastInsertRowid);
  run(id);
  return id;
}

export function buildBrief({ platforms, product, topic, date, what = 'text and image', shot_url, notes, type = 'image' }) {
  return `Use the social-manager agent for this job. Follow context/shared.md, the matching file in context/platforms/, context/post-types/${type}.md and everything in context/products/${product}/. Run \`node server/cli.js tracker --product ${product}\` first.

Brief
- Platforms: ${platforms.map((p) => p.platform || p).join(', ')}
- Product: ${product}
- Post type: ${type}
- Topic: ${topic || '<none given: suggest one from context/products/' + product + '/topics.md that this product has not used on these platforms, and tell me which you picked>'}
- Produce: ${what}
- Live page to screenshot: ${shot_url || '<none given: choose the best public page from the product file, or draw a diagram if a login is needed>'}
- Notes: ${notes || '<none>'}

Post folders are already created for you:
${platforms.map((p) => `- content/${p.platform || p}/${product}/${p.folder || date}/  (image format: ${p.format_label} = ${p.width} × ${p.height} px, safe margin ${p.margin} px; format slug "${p.format}")`).join('\n')}
${type === 'video' ? 'This is a VIDEO post: for each folder write post.md and record post.mp4 (or post.webm) with tools/video.py, following context/post-types/video.md. Use the canvas size given for the folder. No post.png is needed.\n' : ''}Each image must be exactly the size given for its folder. The platform file's "Image formats" section says how to lay out that format. Write post.md and post.png into those folders, then register each one with \`node server/cli.js register ... --format <format slug> --status draft\`. If a platform file, product file or shared rule is missing something you needed or is out of date, name the file and section in your reply so I can fix it. Reply with the folders, the hook for each platform, and anything I need to check or provide (for example a login for a live screenshot).`;
}

export function startGenerate(params) {
  const { platforms, product, topic, date, what, shot_url, notes, type = 'image' } = params;
  if (!Array.isArray(platforms) || !platforms.length) throw Object.assign(new Error('Pick at least one platform'), { status: 400 });
  // platforms: ["linkedin"] or [{ platform: "linkedin", format: "square" }]; no format means the platform's default.
  const all = listPlatforms();
  const posts = platforms.map((entry) => {
    const platform = typeof entry === 'string' ? entry : entry.platform;
    const plat = all.find((p) => p.slug === platform);
    const fmt = plat ? resolveFormat(plat, typeof entry === 'string' ? '' : entry.format) : null;
    return createPost({ platform, product, date, type, format: fmt?.slug || '', topic: topic || '', status: 'drafting', notes: notes ? `Brief: ${notes}` : '' });
  });
  const brief = buildBrief({ platforms: posts.map((p) => { const plat = all.find((x) => x.slug === p.platform); const f = resolveFormat(plat, p.format);
      return { platform: p.platform, folder: p.folder, format: f.slug, format_label: f.label, width: f.width, height: f.height, margin: f.margin }; }), product, topic, date, what, shot_url, notes, type });
  const info = db.prepare('INSERT INTO jobs (brief, params, status) VALUES (?, ?, ?)').run(brief, JSON.stringify({ ...params, post_ids: posts.map((p) => p.id) }), 'queued');
  const id = Number(info.lastInsertRowid);
  run(id);
  return { id, post_ids: posts.map((p) => p.id), posts: posts.map((p) => ({ id: p.id, uuid: p.uuid, platform: p.platform })) };
}

// Generate into the idea's existing folder and identity rather than creating a sibling post.
export function startGenerateIdea(postId) {
  let post = getPost(postId);
  const latest = jobForPost(post);
  if (post.status === 'drafting' && latest?.params?.from_idea && ['failed', 'cancelled'].includes(latest.status)) {
    restorePost(post.id, `job-${latest.id}`);
    post = updatePost(post.id, latest.params.previous || { status: 'idea' });
  }
  if (post.status !== 'idea') throw bad('Only an idea can start generation. Refresh the board and try again.', 409);
  const platform = listPlatforms().find((p) => p.slug === post.platform);
  if (!platform) throw bad(`Unknown platform: ${post.platform}`);
  const type = listPostTypes().find((t) => t.slug === post.type);
  if (!type) throw bad(`Unknown post type: ${post.type}`);
  const format = resolveFormat(platform, post.format);
  const brief = buildBrief({
    platforms: [{ platform: post.platform, folder: post.folder, format: format.slug, format_label: format.label, width: format.width, height: format.height, margin: format.margin }],
    product: post.product, topic: post.topic, type: post.type,
    what: type.has_image === false ? 'text only (this post type has no image)' : 'text and image',
    notes: [post.angle && `Angle: ${post.angle}`, post.notes, 'Generate this existing idea in its assigned folder. Preserve its topic, angle, UUID and metadata; do not create a new post.'].filter(Boolean).join('\n'),
  });
  const params = { post_ids: [post.id], from_idea: true, what: type.has_image === false ? 'text only' : 'text and image', previous: { status: post.status, scheduled_at: post.scheduled_at || '' } };
  const info = db.prepare('INSERT INTO jobs (kind, brief, params, status) VALUES (?, ?, ?, ?)').run('generate', brief, JSON.stringify(params), 'queued');
  const id = Number(info.lastInsertRowid);
  try {
    backupPost(post.id, `job-${id}`);
    updatePost(post.id, { status: 'drafting' });
  } catch (e) {
    db.prepare("UPDATE jobs SET status='failed', finished_at=datetime('now') WHERE id=?").run(id);
    throw e;
  }
  run(id);
  return { id, post_ids: [post.id], posts: [{ id: post.id, uuid: post.uuid, platform: post.platform }] };
}

export const REGEN_SCOPES = ['text', 'image'];
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

export function buildRegenerateBrief({ post, platform, format, scope, change }) {
  const dir = `content/${post.platform}/${post.product}/${post.folder}`;
  const text = scope.includes('text'); const image = scope.includes('image');
  const what = text && image ? 'the text and the image' : text ? 'the text only' : 'the image only';
  return `Use the social-manager agent to REGENERATE part of an existing post. This is a targeted change, not a new post. Follow context/shared.md, context/platforms/${post.platform}.md, context/post-types/${post.type}.md and everything in context/products/${post.product}/.

Existing post: ${dir}/  (platform ${post.platform}, product ${post.product}, ${post.type} post, image format "${format.slug}" = ${format.label}, ${format.width} × ${format.height} px, safe margin ${format.margin} px)
Topic: ${post.topic || '<none>'}${post.angle ? `\nAngle: ${post.angle}` : ''}

Regenerate: ${what}.
${text ? '- TEXT: rewrite post.md in that folder.\n' : '- TEXT: do NOT touch post.md. Read it only as the source for the image headline and hook.\n'}${image ? (post.type === 'video' ? `- VIDEO: record a new post.mp4 (or post.webm) in that folder with tools/video.py at exactly ${format.width} × ${format.height} px, following context/post-types/video.md. Delete the old video file first.\n` : `- IMAGE: render a new post.png in that folder at exactly ${format.width} × ${format.height} px.\n`) : '- IMAGE: do NOT touch post.png.\n'}
What must change (the user's instruction; change this and nothing else):
"""
${change}
"""

Rules for this run
- Work in the existing folder. Do not create a new folder, do not change the date, platform, product, topic or image format.
- Only the files listed above may change. Keep every fact, name and number that the instruction does not ask you to change, and keep the same voice and rules as before. Do not invent anything new to fill the gap.${text && !image ? '\n- The image is not being regenerated. If the instruction would make the existing image wrong (for example it quotes the old hook), say so in your reply instead of changing it.' : ''}
- The previous version is saved in ${dir}/.history/. Leave that folder alone.
- Run the same review as for a new post (shared.md section 8 and the platform file) on what you changed${image ? ', and look at the new post.png with the Read tool' : ''}.
- Register it with \`node server/cli.js register --platform ${post.platform} --product ${post.product} --date ${post.folder} --type ${post.type} --format ${format.slug} --topic "${(post.topic || '').replace(/"/g, '\\"')}" --status draft\`.
- If a platform file, product file or shared rule was missing something you needed, name the file and section in your reply. Reply with what you changed, what you left alone, and anything I need to check.`;
}

export function startRegenerate(postId, { scope, change } = {}) {
  const post = getPost(postId);
  const parts = Array.isArray(scope) ? [...new Set(scope)].filter((s) => REGEN_SCOPES.includes(s)) : [];
  if (!parts.length) throw bad('Choose what to regenerate: the text, the image, or both.');
  const instruction = String(change || '').trim();
  if (instruction.length < 10) throw bad('Say what should change. Regenerating needs a specific instruction, for example "lead with the time saved and cut the second paragraph".');
  if (instruction.length > 4000) throw bad('The instruction is too long (4000 characters at most).');
  const type = listPostTypes().find((t) => t.slug === post.type);
  if (parts.includes('image') && type?.has_image === false) throw bad(`${type.label} posts have no image.`);
  if (post.status === 'drafting') throw bad('An agent is already working on this post.', 409);
  if (post.status === 'posted' || post.status === 'archived') throw bad(`A ${post.status} post can't be regenerated. Make a new post instead.`, 409);
  if (!parts.includes('text') && !post.text?.trim()) throw bad('The post has no text yet, so the image has nothing to match. Regenerate the text too.');
  const plat = listPlatforms().find((p) => p.slug === post.platform);
  if (!plat) throw bad(`Unknown platform: ${post.platform}`);
  const format = resolveFormat(plat, post.format);
  const brief = buildRegenerateBrief({ post, platform: plat, format, scope: parts, change: instruction });
  const prev = { status: post.status, scheduled_at: post.scheduled_at || '' };
  const info = db.prepare('INSERT INTO jobs (kind, brief, params, status) VALUES (?, ?, ?, ?)').run('regenerate', brief, JSON.stringify({ post_ids: [post.id], scope: parts, change: instruction, previous: prev }), 'queued');
  const id = Number(info.lastInsertRowid);
  backupPost(post.id, `job-${id}`);
  updatePost(post.id, { status: 'drafting' });
  run(id);
  return { id, post_ids: [post.id], posts: [{ id: post.id, uuid: post.uuid, platform: post.platform }] };
}

function appendLog(id, chunk) {
  db.prepare('UPDATE jobs SET log = log || ? WHERE id = ?').run(chunk, id);
  const r = running.get(id);
  if (r) for (const fn of r.listeners) fn({ log: chunk });
}

// `claude -p` prints nothing until it finishes. For generate and regenerate jobs we ask for stream-json and turn each event into a readable log line.
function describeEvent(ev) {
  if (ev.type === 'system' && ev.subtype === 'init') return `[session started${ev.model ? ', ' + ev.model : ''}]\n`;
  if (ev.type === 'assistant') {
    return (ev.message?.content || []).map((c) => {
      if (c.type === 'text' && c.text?.trim()) return `${c.text.trim()}\n`;
      if (c.type === 'tool_use') {
        const i = c.input || {};
        const what = i.file_path || i.command || i.pattern || i.description || i.prompt || '';
        return `> ${c.name}${what ? ': ' + String(what).replace(/\s+/g, ' ').slice(0, 160) : ''}\n`;
      }
      return '';
    }).join('');
  }
  if (ev.type === 'result') return `\n${ev.is_error ? 'Error' : 'Finished'}${ev.result ? ': ' + ev.result : ''}\n`;
  return '';
}

// Job kinds whose provider output is streamed to the log as it happens (the rest print once, at the end).
const STREAM_KINDS = new Set(['generate', 'regenerate', 'edit-plan', 'edit-revise', 'edit-learn', 'faceless-script']);

function run(id) {
  const job = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id);
  const provider = getSetting('generation_provider');
  // A job with params.exec runs that shell command instead of the AI provider (for example a video render). It gets no brief.
  let exec = ''; try { exec = JSON.parse(job.params || '{}').exec || ''; } catch { /* no params */ }
  let cmd = exec || getSetting(`${provider}_cmd`);
  const stream = !exec && provider === 'claude' && STREAM_KINDS.has(job.kind) && !/--output-format/.test(cmd);
  if (stream) cmd = cmd.replace(/^(\s*claude\b)/, '$1 --output-format stream-json --verbose');
  const shell = process.env.SHELL || '/bin/zsh';
  db.prepare("UPDATE jobs SET status='running', started_at=datetime('now') WHERE id=?").run(id);
  const child = spawn(shell, ['-lc', cmd], { cwd: REPO_ROOT, env: process.env });
  const entry = { child, listeners: new Set() };
  running.set(id, entry);
  appendLog(id, `$ ${cmd}\n(cwd ${REPO_ROOT})\n\n`);
  let buf = '';
  child.stdout.on('data', (d) => {
    if (!stream) { appendLog(id, d.toString()); return; }
    buf += d.toString();
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      let out; try { out = describeEvent(JSON.parse(line)); } catch { out = line ? line + '\n' : ''; }
      if (out) appendLog(id, out);
    }
  });
  child.stderr.on('data', (d) => appendLog(id, d.toString()));
  child.on('error', (e) => appendLog(id, `\nFailed to start: ${e.message}\n`));
  child.on('close', (code, signal) => {
    let status = signal ? 'cancelled' : code === 0 ? 'done' : 'failed';
    try {
      syncContent();
      const params = JSON.parse(job.params || '{}');
      if (status === 'done' && ['generate', 'regenerate'].includes(job.kind)) {
        const incomplete = (params.post_ids || []).filter((pid) => {
          const post = getPost(pid);
          const needsImage = post.type !== 'video' && listPostTypes().find((t) => t.slug === post.type)?.has_image !== false;
          return !post.text?.trim() || (needsImage && !post.has_image) || (post.type === 'video' && !post.video_ver);
        });
        if (incomplete.length) {
          status = 'failed';
          appendLog(id, '\nIncomplete output: required post text or image is missing. The CLI exited successfully, but generation did not finish.\n');
        }
      }
      if (closeHooks[job.kind]) closeHooks[job.kind](job, params, status, code, (m) => appendLog(id, m));
      if (params.from_idea && status !== 'done') {
        const pid = params.post_ids[0];
        restorePost(pid, `job-${id}`);
        updatePost(pid, params.previous);
        appendLog(id, `\nGeneration ${status}: the original idea was restored.\n`);
      }
      if (job.kind === 'regenerate') {
        // A regenerate that did not finish puts the old files and status back, so a failed run never leaves a half-written post.
        const pid = (params.post_ids || [])[0];
        if (pid && status !== 'done') {
          restorePost(pid, `job-${id}`);
          updatePost(pid, { status: params.previous?.status || 'draft', scheduled_at: params.previous?.scheduled_at || '' });
          appendLog(id, `\nRegenerate ${status}: the previous version of the post was restored.\n`);
        } else if (pid && getPost(pid).status === 'drafting') updatePost(pid, { status: 'draft' });
      }
      for (const pid of job.kind === 'regenerate' ? [] : params.post_ids || []) {
        const r = db.prepare('SELECT * FROM posts WHERE id = ?').get(pid);
        if (r && r.status === 'drafting') {
          // The agent registers finished posts itself; anything still "drafting" didn't finish.
          const finished = r.text && (r.type !== 'image' || r.has_image) && (r.type !== 'video' || r.video_ver);
          const nextStatus = finished ? 'draft' : 'idea';
          const notes = finished ? r.notes : `${r.notes ? r.notes + ' ' : ''}Generation job #${id} ${status}; check its log.`;
          if (params.from_idea) updatePost(pid, { status: nextStatus, notes });
          else db.prepare("UPDATE posts SET status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, notes, pid);
        }
      }
      syncContent();
    } catch (e) { appendLog(id, `\nPost-processing error: ${e.message}\n`); }
    db.prepare("UPDATE jobs SET status=?, exit_code=?, finished_at=datetime('now') WHERE id=?").run(status, code, id);
    for (const fn of entry.listeners) fn({ status, done: true });
    running.delete(id);
  });
  // The brief goes in on stdin so quoting never matters.
  child.stdin.on('error', (e) => appendLog(id, `\nBrief delivery failed: ${e.message}\n`));
  child.stdin.end(exec ? '' : prepareBrief(provider, job.brief));

}

export function subscribe(id, fn) {
  const r = running.get(id);
  if (!r) return () => {};
  r.listeners.add(fn);
  return () => r.listeners.delete(fn);
}

export function cancel(id) {
  const r = running.get(id);
  if (!r) return false;
  r.child.kill('SIGTERM');
  return true;
}

// Jobs that were running when the server stopped can never finish.
export function recoverJobs() {
  db.prepare("UPDATE jobs SET status='failed', finished_at=datetime('now'), log = log || ? WHERE status IN ('running','queued')").run('\n(server restarted before the job finished)\n');
  // Include previously failed jobs to repair stale Drafting posts from older versions.
  for (const post of db.prepare("SELECT * FROM posts WHERE status='drafting'").all()) {
    const job = jobForPost(post);
    if (!job || !['failed', 'cancelled'].includes(job.status)) continue;
    if (job.kind === 'regenerate' || job.params.from_idea) {
      restorePost(post.id, `job-${job.id}`);
      updatePost(post.id, job.params.previous || { status: job.kind === 'regenerate' ? 'draft' : 'idea' });
    } else {
      updatePost(post.id, { status: 'idea' });
    }
  }
}

// The generation run a post belongs to, with its sibling posts (one run makes one post per platform).
export function jobForPost(post) {
  for (const j of db.prepare("SELECT id, kind, status, params, created_at, started_at, finished_at FROM jobs WHERE kind IN ('generate', 'regenerate') ORDER BY id DESC LIMIT 200").all()) {
    let params = {}; try { params = JSON.parse(j.params || '{}'); } catch { /* ignore */ }
    if (!(params.post_ids || []).includes(post.id)) continue;
    const siblings = params.post_ids.map((id) => db.prepare('SELECT id, uuid, platform, status FROM posts WHERE id = ?').get(id)).filter(Boolean);
    const { post_ids, ...rest } = params; // eslint-disable-line no-unused-vars
    return { id: j.id, kind: j.kind, status: j.status, created_at: j.created_at, started_at: j.started_at, finished_at: j.finished_at, params: rest, siblings };
  }
  return null;
}
