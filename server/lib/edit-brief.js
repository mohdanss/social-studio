// Edit planning: builds the brief for the social-editor agent and runs it with the configured provider command.
// The agent writes <post folder>/edit/edit.json; tools/edit_plan.py check is the gate that makes the file safe to render.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getSetting } from './db.js';
import { prepareBrief } from './providers.js';
import { REPO_ROOT, CONTENT } from './paths.js';

// Accepts an absolute path or one relative to the repo root; returns the path relative to the repo root.
export function resolvePostFolder(folder) {
  const abs = path.resolve(REPO_ROOT, folder);
  if (!fs.statSync(abs, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Post folder not found: ${folder}`);
  if (!fs.existsSync(path.join(abs, 'edit', 'transcript.json'))) {
    throw new Error(`No transcript in ${folder}/edit/. Run: python3 tools/ingest.py ${folder} --file <video>  then  python3 tools/transcribe.py ${folder}`);
  }
  return path.relative(REPO_ROOT, abs);
}

// content/<platform>/<product>/<date> gives the platform and product; anything else is just a folder.
export function postIdentity(rel) {
  const parts = path.relative(CONTENT, path.resolve(REPO_ROOT, rel)).split(path.sep);
  return parts.length >= 3 && !parts[0].startsWith('..') ? { platform: parts[0], product: parts[1] } : {};
}

export function buildEditPlanBrief({ folder, notes, size }) {
  const { platform, product } = postIdentity(folder);
  const [w, h] = (size || '1080x1920').split('x');
  return `Use the social-editor agent for this job. It is EDIT PLANNING ONLY: write the plan, never render. Follow context/video-style.md${product ? ` and everything in context/products/${product}/ that applies to video` : ''}.

Brief
- Post folder: ${folder}/  (the transcript is already in ${folder}/edit/transcript.json)
${platform ? `- Platform: ${platform}, product: ${product}\n` : ''}- Output size: ${w} × ${h} px
- Notes from the person who recorded it: ${notes || '<none: use your judgment from the transcript>'}

Write ${folder}/edit/edit.json, run \`python3 tools/edit_plan.py check ${folder}\` until it reports the file valid, and read ${folder}/edit/edit.report.txt before you reply. Set "output" to ${w} × ${h}. Reply with the output length, what you cut and why, and what I need to check before rendering.`;
}

// Runs the provider command and streams its output to this terminal. Resolves to the process exit code.
export function runProvider(brief, { stdout = process.stdout, stderr = process.stderr } = {}) {
  const provider = getSetting('generation_provider');
  const cmd = getSetting(`${provider}_cmd`);
  const shell = process.env.SHELL || '/bin/zsh';
  stderr.write(`$ ${cmd}\n(cwd ${REPO_ROOT})\n\n`);
  return new Promise((resolve) => {
    const child = spawn(shell, ['-lc', cmd], { cwd: REPO_ROOT, env: process.env });
    child.stdout.on('data', (d) => stdout.write(d));
    child.stderr.on('data', (d) => stderr.write(d));
    child.on('error', (e) => { stderr.write(`Failed to start: ${e.message}\n`); resolve(1); });
    child.on('close', (code) => resolve(code ?? 1));
    child.stdin.on('error', () => {});
    child.stdin.end(prepareBrief(provider, brief));
  });
}

export function buildEditReviewBrief({ folder, notes }) {
  const { platform, product } = postIdentity(folder);
  return `Use the social-editor agent in REVIEW mode (see "REVIEW mode" in .claude/agents/social-editor.md). Follow context/video-style.md.

Brief
- Post folder: ${folder}/
${platform ? `- Platform: ${platform}, product: ${product}\n` : ''}- The QA report is ${folder}/edit/qa.txt and its pictures are in ${folder}/edit/qa/ (sheet.png and source-framing.png). Look at them with the Read tool.
- Notes from the person who recorded it: ${notes || '<none>'}

Fix what you can in ${folder}/edit/edit.json (framing, zooms, caption position, dead air), validate with \`python3 tools/edit_plan.py check ${folder}\`, and confirm with one draft render and QA as the agent file describes. Never render the final post.mp4. Reply with the verdict, what you saw, exactly what you changed and why, and what I still need to check.`;
}

export function runQa(folder) {
  const r = spawnSync('python3', ['tools/qa.py', folder], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}`, ran: r.status === 0 || r.status === 1 };
}

export function planFingerprint(folder) {
  try { return fs.readFileSync(path.join(REPO_ROOT, folder, 'edit', 'edit.json'), 'utf8'); } catch { return ''; }
}

// The gate: whatever the agent said, the plan must pass the checker.
export function checkPlan(folder) {
  const r = spawnSync('python3', ['tools/edit_plan.py', 'check', folder], { cwd: REPO_ROOT, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}` };
}
