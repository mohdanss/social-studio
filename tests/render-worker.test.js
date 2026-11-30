import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateRenderRequest } from '../server/lib/render-worker.js';

test('render worker accepts only bounded PNG render requests', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'social-render-'));
  try {
    const html = path.join(dir, 'post.html');
    fs.writeFileSync(html, '<h1>Render test</h1>');
    const request = { html, out: path.join(dir, 'post.png'), size: '1080x1080', fonts: ['400 32px Arial'], wait: 800 };
    const args = validateRenderRequest(request);
    assert.ok(args.includes('--direct'));
    assert.ok(args.includes('1080x1080'));
    assert.throws(() => validateRenderRequest({ ...request, out: path.join(dir, 'script.py') }), /output/);
    assert.throws(() => validateRenderRequest({ ...request, size: '9999x1080' }), /size/);
    fs.symlinkSync('/etc/hosts', path.join(dir, 'escape.png'));
    assert.throws(() => validateRenderRequest({ ...request, out: path.join(dir, 'escape.png') }), /output/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
