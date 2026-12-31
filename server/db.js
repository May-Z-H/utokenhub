import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, DEFAULT_PRICES, DEFAULT_SETTINGS } from './config.js';
import { hashPassword } from './crypto.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  quota INTEGER NOT NULL DEFAULT 0,
  used_quota INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  quota INTEGER NOT NULL DEFAULT -1,
  used_quota INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  status INTEGER NOT NULL DEFAULT 1,
  model_limits TEXT NOT NULL DEFAULT '[]',
  ip_whitelist TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tokens_key ON tokens(key);
CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id);

CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'openai',
  base_url TEXT NOT NULL,
  api_key TEXT NOT NULL,
  models TEXT NOT NULL DEFAULT '[]',
  model_mapping TEXT NOT NULL DEFAULT '{}',
  weight INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  auto_disable INTEGER NOT NULL DEFAULT 1,
  response_time INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  last_check_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channels_status ON channels(status, priority);

CREATE TABLE IF NOT EXISTS model_prices (
  model TEXT PRIMARY KEY,
  input_price REAL NOT NULL DEFAULT 0,
  output_price REAL NOT NULL DEFAULT 0,
  cached_price REAL NOT NULL DEFAULT 0,
  image_price REAL NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_id INTEGER NOT NULL,
  channel_id INTEGER,
  channel_name TEXT,
  model TEXT NOT NULL,
  request_type TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  quota INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_created ON logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_user ON logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_logs_model ON logs(model, created_at DESC);

CREATE TABLE IF NOT EXISTS redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  quota INTEGER NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,
  redeemed_by INTEGER,
  redeemed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

export function all(sql, ...params) {
  return db.prepare(sql).all(...params.map(normalizeParam));
}

export function get(sql, ...params) {
  return db.prepare(sql).get(...params.map(normalizeParam));
}

export function run(sql, ...params) {
  return db.prepare(sql).run(...params.map(normalizeParam));
}

function normalizeParam(v) {
  if (v === undefined) return null;
  return v;
}

export function jsonParse(str, fallback) {
  try {
    const parsed = JSON.parse(str);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function getSetting(key, fallback = '') {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export function getSettings() {
  const rows = all('SELECT key, value FROM settings');
  const result = { ...DEFAULT_SETTINGS };
  for (const r of rows) result[r.key] = r.value;
  return result;
}

export function seed() {
  const now = Math.floor(Date.now() / 1000);
  const adminCount = get('SELECT COUNT(*) AS c FROM users').c;
  if (adminCount === 0) {
    const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
    run(
      `INSERT INTO users (username, email, password_hash, role, quota, used_quota, status, created_at, updated_at)
       VALUES (?, ?, ?, 'admin', ?, 0, 1, ?, ?)`,
      'admin', 'admin@example.com', hashPassword(adminPass), 100_000_000, now, now
    );
    console.log(`[init] 已创建默认管理员 admin / ${adminPass}（请登录后立即修改密码）`);
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', key, value);
  }

  if (get('SELECT COUNT(*) AS c FROM model_prices').c === 0) {
    const stmt = db.prepare(
      `INSERT INTO model_prices (model, input_price, output_price, cached_price, image_price, enabled, updated_at)
       VALUES (?, ?, ?, ?, 0, 1, ?)`
    );
    for (const p of DEFAULT_PRICES) {
      stmt.run(p.model, p.input_price, p.output_price, p.cached_price || 0, now);
    }
  }
}
