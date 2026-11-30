// SQLite index for posts, jobs and settings. The post folders on disk (post.md, post.png, meta.json)
// are the source of truth for content: the database can be deleted and rebuilt with a sync.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { DB_DIR } from './paths.js';

fs.mkdirSync(DB_DIR, { recursive: true });
export const db = new Database(path.join(DB_DIR, 'studio.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS posts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  platform     TEXT NOT NULL,
  product      TEXT NOT NULL,
  folder       TEXT NOT NULL,
  type         TEXT NOT NULL DEFAULT 'image',
  topic        TEXT NOT NULL DEFAULT '',
  angle        TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'idea',
  scheduled_at TEXT,
  posted_at    TEXT,
  post_url     TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  text         TEXT NOT NULL DEFAULT '',
  has_image    INTEGER NOT NULL DEFAULT 0,
  image_ver    INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (platform, product, folder)
);
CREATE INDEX IF NOT EXISTS posts_status ON posts (status);
CREATE INDEX IF NOT EXISTS posts_sched ON posts (scheduled_at);

CREATE TABLE IF NOT EXISTS jobs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL DEFAULT 'generate',
  brief       TEXT NOT NULL,
  params      TEXT NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'queued',
  log         TEXT NOT NULL DEFAULT '',
  exit_code   INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  started_at  TEXT,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Older databases predate per-post image formats.
if (!db.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === 'format')) db.exec("ALTER TABLE posts ADD COLUMN format TEXT NOT NULL DEFAULT ''");

// Older databases predate video posts.
if (!db.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === 'video_ver')) db.exec('ALTER TABLE posts ADD COLUMN video_ver INTEGER NOT NULL DEFAULT 0');

// Posts are addressed by a UUID that lives in each post's meta.json (so it survives rebuilding the database). The sync backfills it.
if (!db.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === 'uuid')) db.exec('ALTER TABLE posts ADD COLUMN uuid TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS posts_uuid ON posts (uuid)');

// Planned posts: a plan holds AI-proposed topics (entries) until the user confirms them into Idea posts.
// Drafts live only here (like jobs); once confirmed, the posts on disk are the truth.
db.exec(`
CREATE TABLE IF NOT EXISTS plans (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid       TEXT NOT NULL UNIQUE,
  product    TEXT NOT NULL,
  params     TEXT NOT NULL DEFAULT '{}',
  status     TEXT NOT NULL DEFAULT 'generating',
  fill       TEXT,
  warnings   TEXT NOT NULL DEFAULT '[]',
  error      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS plan_entries (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid      TEXT NOT NULL UNIQUE,
  plan_id   INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  date      TEXT NOT NULL,
  time      TEXT NOT NULL DEFAULT '09:00',
  title     TEXT NOT NULL,
  angle     TEXT NOT NULL DEFAULT '',
  pillar    TEXT NOT NULL DEFAULT '',
  type      TEXT NOT NULL DEFAULT 'image',
  platforms TEXT NOT NULL DEFAULT '[]',
  writing   TEXT NOT NULL DEFAULT '',
  image     TEXT NOT NULL DEFAULT '',
  basis     TEXT NOT NULL DEFAULT '',
  why       TEXT NOT NULL DEFAULT '',
  locked    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS plan_entries_plan ON plan_entries (plan_id, date);
`);

// Posts made from a plan remember which plan and the day/time they were planned for.
for (const col of ['planned_at', 'plan']) {
  if (!db.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE posts ADD COLUMN ${col} TEXT`);
}

export const DEFAULT_SETTINGS = {
  generation_provider: 'claude',
  codex_cmd: 'codex exec --sandbox workspace-write -',
  // Command used to run a generation job. The brief is sent on stdin. Run from the repo root so .claude/agents is found.
  claude_cmd: 'claude -p --permission-mode acceptEdits --allowedTools "Bash Read Write Edit Glob Grep Agent"',
};

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : DEFAULT_SETTINGS[key];
}

export function setSetting(key, value) {
  if (key === "generation_provider" && !["claude", "codex"].includes(value)) throw Object.assign(new Error("Choose Claude or Codex"), { status: 400 });
  if (key.endsWith("_cmd") && !String(value || "").trim()) throw Object.assign(new Error("Generation command cannot be empty"), { status: 400 });
  if (!(key in DEFAULT_SETTINGS)) throw Object.assign(new Error(`Unknown setting ${key}`), { status: 400 });
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

export function allSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}
