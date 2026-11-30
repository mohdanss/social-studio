import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Repo root (the self-contained app directory)
export const ROOT = path.resolve(here, '..', '..');
// The repo root (same as ROOT) that holds .claude/agents, where Claude is launched from.
export const REPO_ROOT = ROOT;
export const CONTEXT = path.join(ROOT, 'context');
export const CONTENT = path.join(ROOT, 'content');
export const DB_DIR = path.join(ROOT, 'db');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');

export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
export const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;
export const FOLDER_RE = /^\d{4}-\d{2}-\d{2}(-[a-z0-9]+)?$/;

export function assertSlug(s, what = 'slug') {
  if (typeof s !== 'string' || !SLUG_RE.test(s)) throw httpError(400, `Invalid ${what}: ${s}`);
  return s;
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
