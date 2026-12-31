import { db } from './db.js';

/** 幂等扩展列：已存在的列会被 SQLite 忽略 */
export function migrate() {
  const columns = {
    users: {
      org_id: 'INTEGER', project_id: 'INTEGER', org_role: "TEXT NOT NULL DEFAULT 'owner'",
      gift_quota: 'INTEGER NOT NULL DEFAULT 0', daily_limit: 'INTEGER NOT NULL DEFAULT 0',
      rpm_limit: 'INTEGER NOT NULL DEFAULT 0', tpm_limit: 'INTEGER NOT NULL DEFAULT 0',
      concurrency_limit: 'INTEGER NOT NULL DEFAULT 0', tags: "TEXT NOT NULL DEFAULT ''",
    },
    tokens: {
      project_id: 'INTEGER', rpm_limit: 'INTEGER NOT NULL DEFAULT 0', tpm_limit: 'INTEGER NOT NULL DEFAULT 0',
      concurrency_limit: 'INTEGER NOT NULL DEFAULT 0', daily_limit: 'INTEGER NOT NULL DEFAULT 0',
      tag: "TEXT NOT NULL DEFAULT ''",
    },
    channels: {
      group_name: "TEXT NOT NULL DEFAULT 'default'", rpm_limit: 'INTEGER NOT NULL DEFAULT 0',
      tpm_limit: 'INTEGER NOT NULL DEFAULT 0', concurrency_limit: 'INTEGER NOT NULL DEFAULT 0',
      timeout_ms: 'INTEGER NOT NULL DEFAULT 0', multiplier: 'REAL NOT NULL DEFAULT 1',
      route_strategy: "TEXT NOT NULL DEFAULT 'weight'", gray_percent: 'INTEGER NOT NULL DEFAULT 0',
      breaker_until: 'INTEGER NOT NULL DEFAULT 0', success_count: 'INTEGER NOT NULL DEFAULT 0',
      total_count: 'INTEGER NOT NULL DEFAULT 0',
    },
    model_prices: {
      cache_write_price: 'REAL NOT NULL DEFAULT 0', per_call_price: 'REAL NOT NULL DEFAULT 0',
      model_type: "TEXT NOT NULL DEFAULT 'chat'", context_window: 'INTEGER NOT NULL DEFAULT 0',
      capabilities: "TEXT NOT NULL DEFAULT '[]'", provider: "TEXT NOT NULL DEFAULT ''",
      multiplier: 'REAL NOT NULL DEFAULT 1', description: "TEXT NOT NULL DEFAULT ''",
      quality_score: 'REAL NOT NULL DEFAULT 0',
    },
    logs: {
      ttft_ms: 'INTEGER NOT NULL DEFAULT 0', retries: 'INTEGER NOT NULL DEFAULT 0',
      cache_write_tokens: 'INTEGER NOT NULL DEFAULT 0', tag: "TEXT NOT NULL DEFAULT ''",
      idempotency_key: "TEXT NOT NULL DEFAULT ''", org_id: 'INTEGER NOT NULL DEFAULT 0',
      project_id: 'INTEGER NOT NULL DEFAULT 0', cost_quota: 'INTEGER NOT NULL DEFAULT 0',
      cache_hit: 'INTEGER NOT NULL DEFAULT 0', upstream_status: 'INTEGER NOT NULL DEFAULT 0',
    },
  };

  for (const [table, cols] of Object.entries(columns)) {
    const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name));
    for (const [name, def] of Object.entries(cols)) {
      if (!existing.has(name)) {
        try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`); }
        catch (e) { if (!String(e.message).includes('duplicate column')) throw e; }
      }
    }
  }

  db.exec(`
CREATE TABLE IF NOT EXISTS organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner_id INTEGER NOT NULL,
  quota INTEGER NOT NULL DEFAULT 0, used_quota INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS org_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', created_at INTEGER NOT NULL,
  UNIQUE(org_id, user_id)
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER, user_id INTEGER NOT NULL,
  name TEXT NOT NULL, tag TEXT NOT NULL DEFAULT '', quota INTEGER NOT NULL DEFAULT -1,
  status INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, org_id INTEGER,
  plan TEXT NOT NULL, monthly_pool INTEGER NOT NULL, used_pool INTEGER NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 0, started_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  status INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type TEXT NOT NULL,
  amount INTEGER NOT NULL, balance_after INTEGER NOT NULL, channel TEXT NOT NULL DEFAULT '',
  remark TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL,
  token_id INTEGER, model TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  progress INTEGER NOT NULL DEFAULT 0, request_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT, error TEXT, callback_url TEXT, quota INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT, file_id TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL,
  filename TEXT NOT NULL, mime TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0,
  url TEXT NOT NULL DEFAULT '', content_base64 TEXT, upstream_file_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'warn',
  message TEXT NOT NULL, context TEXT NOT NULL DEFAULT '', status INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, resolved_at INTEGER
);
CREATE TABLE IF NOT EXISTS alert_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL,
  threshold REAL NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id INTEGER NOT NULL DEFAULT 0,
  actor TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL,
  secret TEXT NOT NULL DEFAULT '', events TEXT NOT NULL DEFAULT '[]',
  status INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS idempotency (
  id INTEGER PRIMARY KEY AUTOINCREMENT, idem_key TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL,
  status_code INTEGER NOT NULL, response_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cache_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, cache_key TEXT NOT NULL UNIQUE, model TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0, tokens_saved INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, last_hit_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period TEXT NOT NULL, user_id INTEGER NOT NULL,
  org_id INTEGER NOT NULL DEFAULT 0, requests INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
  quota INTEGER NOT NULL DEFAULT 0, cost_quota INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, UNIQUE(period, user_id)
);
CREATE TABLE IF NOT EXISTS model_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, model TEXT NOT NULL, user_id INTEGER NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5, comment TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
`);

  // 默认告警规则
  if (db.prepare('SELECT COUNT(*) AS c FROM alert_rules').get().c === 0) {
    const now = Math.floor(Date.now() / 1000);
    const stmt = db.prepare('INSERT INTO alert_rules (name, type, threshold, enabled, created_at) VALUES (?, ?, ?, 1, ?)');
    for (const r of [
      ['渠道连续失败', 'channel_failures', 3],
      ['延迟飙升', 'high_latency', 10000],
      ['余额不足', 'low_balance', 1000000],
      ['异常大请求', 'large_request', 50000],
      ['错误率过高', 'error_rate', 20],
    ]) stmt.run(...r, now);
  }
  // 默认组织
  if (db.prepare('SELECT COUNT(*) AS c FROM organizations').get().c === 0) {
    const now = Math.floor(Date.now() / 1000);
    const owner = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get();
    if (owner) {
      const info = db.prepare('INSERT INTO organizations (name, owner_id, quota, used_quota, status, created_at) VALUES (?, ?, 0, 0, 1, ?)')
        .run('默认组织', owner.id, now);
      db.prepare('INSERT INTO org_members (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)')
        .run(info.lastInsertRowid, owner.id, 'owner', now);
      db.prepare('UPDATE users SET org_id = ?, org_role = ? WHERE id = ?').run(info.lastInsertRowid, 'owner', owner.id);
    }
  }
}

export function ensureColumn(table, name, def) {
  const existing = db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
  if (!existing.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
