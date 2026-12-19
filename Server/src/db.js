import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import Database from "better-sqlite3"
import { config } from "./config.js"

mkdirSync(dirname(config.dbPath), { recursive: true })

export const db = new Database(config.dbPath)
db.pragma("journal_mode = WAL")
db.pragma("synchronous = NORMAL")
db.pragma("foreign_keys = ON")
db.pragma("busy_timeout = 5000")
db.pragma("temp_store = MEMORY")

db.exec(`
CREATE TABLE IF NOT EXISTS surveys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  intro TEXT NOT NULL DEFAULT '',
  outro TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
  deadline_at INTEGER,
  max_responses INTEGER,
  strict_ip INTEGER NOT NULL DEFAULT 0,
  response_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  closed_at INTEGER
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('single','multiple','text','textarea')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  required INTEGER NOT NULL DEFAULT 1,
  max_selections INTEGER,
  placeholder TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_questions_survey ON questions(survey_id, position);

CREATE TABLE IF NOT EXISTS options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  allow_input INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_options_question ON options(question_id, position);

CREATE TABLE IF NOT EXISTS votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  device_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  ua_hash TEXT,
  created_at INTEGER NOT NULL,
  duration_ms INTEGER,
  UNIQUE(survey_id, device_hash)
);
CREATE INDEX IF NOT EXISTS idx_votes_survey ON votes(survey_id, id);
CREATE INDEX IF NOT EXISTS idx_votes_survey_ip ON votes(survey_id, ip_hash);

CREATE TABLE IF NOT EXISTS vote_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vote_id INTEGER NOT NULL REFERENCES votes(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  option_ids TEXT,
  text_value TEXT,
  UNIQUE(vote_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_answers_vote ON vote_answers(vote_id);
CREATE INDEX IF NOT EXISTS idx_answers_question ON vote_answers(question_id);

CREATE TABLE IF NOT EXISTS temp_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked INTEGER NOT NULL DEFAULT 0,
  lookup_key TEXT
);
CREATE INDEX IF NOT EXISTS idx_temp_survey ON temp_accounts(survey_id);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('admin','temp')),
  survey_id INTEGER,
  temp_account_id INTEGER,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  credential_version TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_temp ON admin_sessions(temp_account_id);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  survey_id INTEGER NOT NULL,
  device_hash TEXT NOT NULL,
  answer TEXT NOT NULL,
  pow_salt TEXT NOT NULL,
  pow_difficulty INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_challenges_expires ON challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_challenges_device ON challenges(survey_id, device_hash);

CREATE TABLE IF NOT EXISTS passes (
  token_hash TEXT PRIMARY KEY,
  survey_id INTEGER NOT NULL,
  device_hash TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_passes_expires ON passes(expires_at);
`)

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

ensureColumn("temp_accounts", "lookup_key", "TEXT")
ensureColumn("admin_sessions", "credential_version", "TEXT")
ensureColumn("challenges", "ip_hash", "TEXT NOT NULL DEFAULT ''")
ensureColumn("options", "allow_input", "INTEGER NOT NULL DEFAULT 0")
db.exec("CREATE INDEX IF NOT EXISTS idx_temp_lookup ON temp_accounts(lookup_key)")
db.exec("CREATE INDEX IF NOT EXISTS idx_challenges_ip ON challenges(ip_hash, expires_at)")

db.pragma("user_version = 3")

export function cleanupExpired(now = Date.now()) {
  db.prepare("DELETE FROM challenges WHERE expires_at < ?").run(now)
  db.prepare("DELETE FROM passes WHERE expires_at < ?").run(now - 3_600_000)
  db.prepare("DELETE FROM admin_sessions WHERE expires_at < ?").run(now)
}

export function startCleanupLoop() {
  const timer = setInterval(() => {
    try {
      cleanupExpired()
    } catch (err) {
      console.error("[cleanup]", err)
    }
  }, 60_000)
  timer.unref()
  return timer
}
