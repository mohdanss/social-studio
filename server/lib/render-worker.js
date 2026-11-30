// Narrow local rendering service: agents submit render arguments, never shell commands.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { ROOT, DB_DIR, CONTENT } from './paths.js';

export const RENDER_QUEUE = path.join(DB_DIR, 'render-queue');
const inside = (file, root) => file === root || file.startsWith(root + path.sep);
export function validateRenderRequest(request) {
  const html = fs.realpathSync(request.html);
  const output = path.resolve(request.out);
  // Resolve the existing parent to reject symlink escapes before creating output files.
  const parent = fs.realpathSync(path.dirname(output));
  const tmp = fs.realpathSync(os.tmpdir());
  const roots = [fs.realpathSync(ROOT), tmp, '/private/tmp', '/tmp'].filter((p) => fs.existsSync(p)).map((p) => fs.realpathSync(p));
  if (!roots.some((root) => inside(html, root)) || !/\.html?$/i.test(html)) throw new Error('Render input must be an HTML file in the repo or temporary directory.');
  const outputRoots = [CONTENT, tmp, '/private/tmp', '/tmp'].filter((p) => fs.existsSync(p)).map((p) => fs.realpathSync(p));
  if (!outputRoots.some((root) => inside(parent, root)) || path.extname(output) !== '.png' || fs.existsSync(output) && fs.lstatSync(output).isSymbolicLink()) throw new Error('Render output must be a PNG in content/ or a temporary directory.');
  if (!/^\d{1,4}x\d{1,4}$/.test(request.size) || request.size.split('x').some((n) => Number(n) < 1 || Number(n) > 4096)) throw new Error('Render size must be between 1 and 4096 pixels.');
  if (!Array.isArray(request.fonts) || request.fonts.some((f) => typeof f !== 'string' || f.length > 300)) throw new Error('Invalid font list.');
  return [path.join(ROOT, 'tools/render.py'), '--direct', '--html', html, '--out', path.join(parent, path.basename(output)), '--size', request.size, '--wait', String(Math.min(5000, Math.max(0, Number(request.wait) || 0))), ...request.fonts.flatMap((f) => ['--font', f])];
}

export function startRenderWorker() {
  fs.mkdirSync(RENDER_QUEUE, { recursive: true, mode: 0o700 });
  let busy = false;
  const tick = () => {
    fs.writeFileSync(path.join(RENDER_QUEUE, 'heartbeat'), String(Date.now()));
    if (busy) return;
    const name = fs.readdirSync(RENDER_QUEUE).find((f) => /^[a-f0-9-]+\.request\.json$/.test(f));
    if (!name) return;
    const file = path.join(RENDER_QUEUE, name);
    const response = file.replace('.request.json', '.response.json');
    busy = true;
    const finish = (result) => {
      fs.writeFileSync(response + '.tmp', JSON.stringify(result));
      fs.renameSync(response + '.tmp', response);
      fs.rmSync(file, { force: true });
      busy = false;
    };
    try {
      const args = validateRenderRequest(JSON.parse(fs.readFileSync(file, 'utf8')));
      execFile('python3', args, { cwd: ROOT, timeout: 60000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => finish({ ok: !error, stdout, stderr: stderr || error?.message || '' }));
    } catch (e) { finish({ ok: false, stderr: e.message }); }
  };
  tick();
  const timer = setInterval(tick, 500);
  timer.unref();
  return () => { clearInterval(timer); fs.rmSync(path.join(RENDER_QUEUE, 'heartbeat'), { force: true }); };
}
