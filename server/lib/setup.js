// Environment checks for the Setup screen. Read-only: runs a few version commands and looks at files.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getSetting } from './db.js';
import { ROOT } from './paths.js';

const run = promisify(execFile);

async function cmd(file, args) {
  try {
    const { stdout, stderr } = await run(file, args, { timeout: 8000, cwd: ROOT });
    return { ok: true, out: (stdout || stderr).trim().split('\n')[0] };
  } catch (e) {
    return { ok: false, out: e.code === 'ENOENT' ? 'not found' : String(e.stderr || e.message).trim().split('\n')[0] };
  }
}

const check = (id, label, ok, detail, fix, required = true) => ({ id, label, ok, detail, fix, required });

export async function getSetup() {
  const major = Number(process.versions.node.split('.')[0]);
  const [claude, codex, py, pw, pil, git] = await Promise.all([
    cmd('claude', ['--version']),
    cmd('codex', ['--version']),
    cmd('python3', ['--version']),
    cmd('python3', ['-c', 'import playwright; print("playwright installed")']),
    cmd('python3', ['-c', 'import PIL; print("Pillow " + PIL.__version__)']),
    cmd('git', ['remote', 'get-url', 'origin']),
  ]);
  const chrome = ['/Applications/Google Chrome.app', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((p) => fs.existsSync(p));
  const agentsDir = path.join(ROOT, '.claude', 'agents');
  const agents = ['social-manager', 'social-writer', 'social-designer'].filter((a) => fs.existsSync(path.join(agentsDir, `${a}.md`)));

  const provider = getSetting('generation_provider');
  return {
    root: ROOT,
    checks: [
      check('node', 'Node 20 or newer', major >= 20, `v${process.versions.node}`, 'Install Node 20+ from nodejs.org, then restart the app.'),
      check('claude', 'Claude Code CLI', claude.ok, claude.out, 'Install Claude Code and run `claude` once to sign in with your own account.', provider === 'claude'),
      check('codex', 'Codex CLI', codex.ok, codex.out, 'Install Codex CLI and run `codex login`. Select it in Context.', provider === 'codex'),
      check('python', 'Python 3', py.ok, py.out, 'Install Python 3 (python.org or Homebrew).'),
      check('playwright', 'Playwright (images)', pw.ok, pw.ok ? pw.out : 'not installed', 'Run `pip3 install playwright`.'),
      check('pillow', 'Pillow (screenshot crops)', pil.ok, pil.ok ? pil.out : 'not installed', 'Run `pip3 install pillow`.'),
      check('chrome', 'Google Chrome (images)', !!chrome, chrome || 'not found', 'Install Google Chrome. Images are rendered with it.'),
      check('agents', 'Project agents', agents.length === 3, `${agents.length} of 3 in .claude/agents/`, 'Run the app from the repo root. The agents live in .claude/agents/.'),
      check('codex-guidance', 'Codex workflow guidance', fs.existsSync(path.join(ROOT, 'AGENTS.md')), 'AGENTS.md', 'Restore AGENTS.md from git.', provider === 'codex'),
      check('remote', 'Git remote', git.ok, git.ok ? git.out : 'no remote', 'Add a remote with `git remote add origin <url>` so the team shares posts and rules.', false),
    ],
  };
}
