import { all, get, run, getSettings, jsonParse } from '../db.js';
import { requireAuth } from '../auth.js';
import { hashPassword, verifyPassword, signToken, randomApiKey, randomCode } from '../crypto.js';
import { PROVIDERS, DEFAULT_SETTINGS, QUOTA_PER_USD } from '../config.js';
import { HttpError, sendJson, parseBody, nowSec, maskKey, parseList, parseMapping, fetchWithTimeout } from '../utils.js';

const PUBLIC_GET_PATHS = new Set(['/api/catalog', '/api/examples', '/api/errors', '/api/public/site']);

export function handleAdmin(req, res, url) {
  return new Promise((resolve, reject) => {
    if (req.method === 'GET' && PUBLIC_GET_PATHS.has(url.pathname)) {
      req.user = { id: 0, username: 'guest', role: 'guest' };
      return Promise.resolve(dispatch(req, res, url)).then(resolve, reject);
    }
    requireAuth(req, res, (err) => {
      if (err) return reject(err);
      Promise.resolve(dispatch(req, res, url)).then(resolve, reject);
    });
  });
}

async function dispatch(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const user = req.user;
  const isAdmin = user.role === 'admin';

  if (p === '/api/public/site' && method === 'GET') {
    const s = getSettings();
    return sendJson(res, 200, {
      site_name: s.site_name || 'Universal Token Hub',
      site_tagline: s.site_tagline || '企业级 AI 大模型 API 聚合与分发平台',
      registration_enabled: s.registration_enabled === 'true',
      cny_per_usd: Number(s.cny_per_usd || 7.2),
      group_multipliers: jsonParse(s.group_multipliers, { default: 1 }),
      global_multiplier: Number(s.global_multiplier || 1),
      model_count: get('SELECT COUNT(*) AS c FROM model_prices WHERE enabled = 1').c,
      active_channel_count: get('SELECT COUNT(*) AS c FROM channels WHERE status = 1').c,
    });
  }

  // ---------- 认证与公共接口 ----------
  if (p === '/api/auth/me' && method === 'GET') {
    return sendJson(res, 200, { user: publicUser(user) });
  }
  if (p === '/api/providers' && method === 'GET') {
    return sendJson(res, 200, { providers: Object.entries(PROVIDERS).map(([type, cfg]) => ({ type, ...cfg })) });
  }
  if (p === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { status: 'ok', timestamp: nowSec() });
  }

  // ---------- 仪表盘 ----------
  if (p === '/api/dashboard' && method === 'GET') {
    const whereUser = isAdmin ? '' : ' WHERE user_id = ?';
    const userParam = isAdmin ? [] : [user.id];
    const totalRequests = get(`SELECT COUNT(*) AS c FROM logs${whereUser}`, ...userParam).c;
    const successRequests = get(`SELECT COUNT(*) AS c FROM logs${whereUser ? whereUser + ' AND' : ' WHERE'} status_code = 200`, ...userParam).c;
    const totalQuota = get(`SELECT COALESCE(SUM(quota),0) AS s FROM logs${whereUser}`, ...userParam).s;
    const avgLatency = get(`SELECT COALESCE(AVG(latency_ms),0) AS a FROM logs${whereUser ? whereUser + ' AND' : ' WHERE'} status_code = 200`, ...userParam).a;
    const todayStart = nowSec() - (nowSec() % 86400);
    const today = get(`SELECT COUNT(*) AS c, COALESCE(SUM(quota),0) AS q FROM logs${whereUser ? whereUser + ' AND' : ' WHERE'} created_at >= ?`, ...userParam, todayStart);

    const daily = all(
      `SELECT date(created_at, 'unixepoch', 'localtime') AS day, COUNT(*) AS requests, COALESCE(SUM(quota),0) AS quota
       FROM logs ${isAdmin ? '' : 'WHERE user_id = ?'} ${isAdmin ? 'WHERE' : 'AND'} created_at >= ?
       GROUP BY day ORDER BY day`,
      ...(isAdmin ? [] : [user.id]), nowSec() - 14 * 86400
    ).map((r) => ({ ...r, quota_usd: r.quota / QUOTA_PER_USD }));

    const byModel = all(
      `SELECT model, COUNT(*) AS requests, COALESCE(SUM(quota),0) AS quota, COALESCE(SUM(input_tokens),0) AS input_tokens, COALESCE(SUM(output_tokens),0) AS output_tokens
       FROM logs ${isAdmin ? '' : 'WHERE user_id = ?'} ${isAdmin ? 'WHERE' : 'AND'} created_at >= ?
       GROUP BY model ORDER BY requests DESC LIMIT 10`,
      ...(isAdmin ? [] : [user.id]), nowSec() - 30 * 86400
    ).map((r) => ({ ...r, quota_usd: r.quota / QUOTA_PER_USD }));

    const byChannel = isAdmin ? all(
      `SELECT channel_name, COUNT(*) AS requests, COALESCE(SUM(quota),0) AS quota, COALESCE(AVG(latency_ms),0) AS avg_latency
       FROM logs WHERE created_at >= ? AND channel_name IS NOT NULL
       GROUP BY channel_name ORDER BY requests DESC LIMIT 10`, nowSec() - 30 * 86400
    ).map((r) => ({ ...r, quota_usd: r.quota / QUOTA_PER_USD })) : [];

    const recentLogs = all(
      `SELECT * FROM logs${whereUser} ORDER BY id DESC LIMIT 8`, ...userParam
    ).map(formatLog);

    return sendJson(res, 200, {
      overview: {
        total_users: isAdmin ? get('SELECT COUNT(*) AS c FROM users').c : 1,
        active_channels: isAdmin ? get('SELECT COUNT(*) AS c FROM channels WHERE status = 1').c : 0,
        total_tokens: get(`SELECT COUNT(*) AS c FROM tokens${whereUser}`, ...userParam).c,
        total_requests: totalRequests, success_requests: successRequests,
        success_rate: totalRequests ? Math.round(successRequests / totalRequests * 1000) / 10 : 0,
        total_quota: totalQuota, total_quota_usd: totalQuota / QUOTA_PER_USD,
        today_requests: today.c, today_quota_usd: today.q / QUOTA_PER_USD,
        avg_latency: Math.round(avgLatency),
        my_quota: user.quota, my_quota_usd: user.quota / QUOTA_PER_USD,
      },
      daily, byModel, byChannel, recentLogs,
    });
  }

  // ---------- 模型列表 ----------
  if (p === '/api/models' && method === 'GET') {
    const prices = all('SELECT * FROM model_prices ORDER BY model');
    const channelModels = new Map();
    for (const ch of all('SELECT models, status FROM channels WHERE status = 1')) {
      for (const m of jsonParse(ch.models, [])) {
        channelModels.set(m, (channelModels.get(m) || 0) + 1);
      }
    }
    return sendJson(res, 200, {
      models: prices.map((m) => ({ ...m, channels: channelModels.get(m.model) || 0 })),
    });
  }

  // ---------- 兑换码使用 ----------
  if (p === '/api/redemption/use' && method === 'POST') {
    const body = await parseBody(req);
    const code = String(body.code || '').trim().toUpperCase();
    const row = get('SELECT * FROM redemptions WHERE code = ?', code);
    if (!row) throw new HttpError(404, '兑换码不存在');
    if (row.status !== 0) throw new HttpError(400, '兑换码已被使用');
    run('UPDATE redemptions SET status = 1, redeemed_by = ?, redeemed_at = ? WHERE id = ?', user.id, nowSec(), row.id);
    run('UPDATE users SET quota = quota + ?, updated_at = ? WHERE id = ?', row.quota, nowSec(), user.id);
    return sendJson(res, 200, { message: '充值成功', quota: row.quota, quota_usd: row.quota / QUOTA_PER_USD });
  }

  // 管理员专属资源（其余用户接口按 user.id 做归属隔离）
  const adminOnlyRoute =
    p === '/api/channels' || p.startsWith('/api/channels/') ||
    p === '/api/users' || p.startsWith('/api/users/') ||
    p === '/api/redemptions' || p.startsWith('/api/redemptions/') ||
    p === '/api/settings' ||
    (p === '/api/prices' || p.startsWith('/api/prices/') ? method !== 'GET' : false) ||
    (p === '/api/logs' && method === 'DELETE');
  if (adminOnlyRoute && !isAdmin) throw new HttpError(403, '需要管理员权限', 'forbidden');

  // ---------- 渠道 ----------
  if (p === '/api/channels' && method === 'GET') {
    const rows = all('SELECT * FROM channels ORDER BY priority DESC, id DESC');
    return sendJson(res, 200, { channels: rows.map(formatChannel) });
  }

  if (p === '/api/channels' && method === 'POST') {
    const b = await parseBody(req);
    const name = String(b.name || '').trim();
    const type = String(b.type || 'custom');
    if (!name) throw new HttpError(400, '渠道名称不能为空');
    if (!PROVIDERS[type]) throw new HttpError(400, '不支持的供应商类型');
    const baseUrl = String(b.base_url || PROVIDERS[type].defaultBaseUrl || '').trim();
    if (!baseUrl) throw new HttpError(400, 'Base URL 不能为空');
    const models = parseList(b.models);
    const now = nowSec();
    const info = run(
      `INSERT INTO channels (name, type, base_url, api_key, models, model_mapping, weight, priority, status, auto_disable,
        group_name, rpm_limit, tpm_limit, concurrency_limit, timeout_ms, multiplier, route_strategy, gray_percent, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      name, type, baseUrl, String(b.api_key || ''), JSON.stringify(models),
      JSON.stringify(parseMapping(b.model_mapping)),
      Math.max(1, Number(b.weight) || 1), Number(b.priority) || 0,
      b.status === false || b.status === 0 ? 0 : 1,
      b.auto_disable === false || b.auto_disable === 0 ? 0 : 1,
      String(b.group_name || 'default'), Number(b.rpm_limit) || 0, Number(b.tpm_limit) || 0,
      Number(b.concurrency_limit) || 0, Number(b.timeout_ms) || 0, Number(b.multiplier) || 1,
      String(b.route_strategy || 'weight'), Number(b.gray_percent) || 0, now, now
    );
    ensurePrices(models);
    const ch = get('SELECT * FROM channels WHERE id = ?', info.lastInsertRowid);
    return sendJson(res, 201, { channel: formatChannel(ch) });
  }

  let m = p.match(/^\/api\/channels\/(\d+)$/);
  if (m && method === 'GET') {
    const ch = get('SELECT * FROM channels WHERE id = ?', m[1]);
    if (!ch) throw new HttpError(404, '渠道不存在');
    return sendJson(res, 200, { channel: formatChannel(ch) });
  }
  if (m && method === 'PUT') {
    const ch = get('SELECT * FROM channels WHERE id = ?', m[1]);
    if (!ch) throw new HttpError(404, '渠道不存在');
    const b = await parseBody(req);
    const models = b.models !== undefined ? parseList(b.models) : jsonParse(ch.models, []);
    const apiKey = b.api_key !== undefined && b.api_key !== '' ? String(b.api_key) : ch.api_key;
    run(
      `UPDATE channels SET name=?, type=?, base_url=?, api_key=?, models=?, model_mapping=?, weight=?, priority=?, status=?, auto_disable=?,
        group_name=?, rpm_limit=?, tpm_limit=?, concurrency_limit=?, timeout_ms=?, multiplier=?, route_strategy=?, gray_percent=?, updated_at=? WHERE id=?`,
      b.name !== undefined ? String(b.name).trim() : ch.name,
      b.type !== undefined ? String(b.type) : ch.type,
      b.base_url !== undefined ? String(b.base_url).trim() : ch.base_url,
      apiKey,
      JSON.stringify(models),
      b.model_mapping !== undefined ? JSON.stringify(parseMapping(b.model_mapping)) : ch.model_mapping,
      b.weight !== undefined ? Math.max(1, Number(b.weight) || 1) : ch.weight,
      b.priority !== undefined ? Number(b.priority) || 0 : ch.priority,
      b.status !== undefined ? (b.status === 0 || b.status === false ? 0 : 1) : ch.status,
      b.auto_disable !== undefined ? (b.auto_disable === 0 || b.auto_disable === false ? 0 : 1) : ch.auto_disable,
      b.group_name !== undefined ? String(b.group_name) : ch.group_name,
      b.rpm_limit !== undefined ? Number(b.rpm_limit) || 0 : ch.rpm_limit,
      b.tpm_limit !== undefined ? Number(b.tpm_limit) || 0 : ch.tpm_limit,
      b.concurrency_limit !== undefined ? Number(b.concurrency_limit) || 0 : ch.concurrency_limit,
      b.timeout_ms !== undefined ? Number(b.timeout_ms) || 0 : ch.timeout_ms,
      b.multiplier !== undefined ? Number(b.multiplier) || 1 : ch.multiplier,
      b.route_strategy !== undefined ? String(b.route_strategy) : ch.route_strategy,
      b.gray_percent !== undefined ? Number(b.gray_percent) || 0 : ch.gray_percent,
      nowSec(), ch.id
    );
    ensurePrices(models);
    return sendJson(res, 200, { channel: formatChannel(get('SELECT * FROM channels WHERE id = ?', ch.id)) });
  }
  if (m && method === 'DELETE') {
    const info = run('DELETE FROM channels WHERE id = ?', m[1]);
    if (!info.changes) throw new HttpError(404, '渠道不存在');
    return sendJson(res, 200, { message: '渠道已删除' });
  }

  m = p.match(/^\/api\/channels\/(\d+)\/(test|sync-models)$/);
  if (m && method === 'POST') {
    const ch = get('SELECT * FROM channels WHERE id = ?', m[1]);
    if (!ch) throw new HttpError(404, '渠道不存在');
    const started = Date.now();
    try {
      if (m[2] === 'test') {
        const result = await testChannel(ch, getSettings());
        const latency = Date.now() - started;
        run('UPDATE channels SET response_time=?, error_count=0, last_check_at=?, last_error=NULL, updated_at=? WHERE id=?', latency, nowSec(), nowSec(), ch.id);
        return sendJson(res, 200, { ok: true, latency_ms: latency, message: result });
      }
      const upstreamModels = await syncChannelModels(ch, getSettings());
      const merged = [...new Set([...jsonParse(ch.models, []), ...upstreamModels])];
      run('UPDATE channels SET models=?, updated_at=? WHERE id=?', JSON.stringify(merged), nowSec(), ch.id);
      ensurePrices(merged);
      return sendJson(res, 200, { ok: true, models: merged, added: upstreamModels.length });
    } catch (e) {
      run('UPDATE channels SET error_count=error_count+1, last_check_at=?, last_error=?, updated_at=? WHERE id=?', nowSec(), String(e.message).slice(0, 500), nowSec(), ch.id);
      return sendJson(res, 200, { ok: false, latency_ms: Date.now() - started, message: e.message });
    }
  }

  // ---------- 令牌 ----------
  if (p === '/api/tokens' && method === 'GET') {
    const rows = isAdmin
      ? all('SELECT * FROM tokens ORDER BY id DESC')
      : all('SELECT * FROM tokens WHERE user_id = ? ORDER BY id DESC', user.id);
    return sendJson(res, 200, {
      tokens: rows.map((t) => ({
        ...t,
        key: maskKey(t.key),
        model_limits: jsonParse(t.model_limits, []),
        ip_whitelist: jsonParse(t.ip_whitelist, []),
        status: Boolean(t.status),
      })),
    });
  }

  if (p === '/api/tokens' && method === 'POST') {
    const b = await parseBody(req);
    const name = String(b.name || '').trim();
    if (!name) throw new HttpError(400, '令牌名称不能为空');
    const ownerId = isAdmin ? (Number(b.user_id) || user.id) : user.id;
    if (!get('SELECT id FROM users WHERE id = ?', ownerId)) throw new HttpError(404, '所属用户不存在');
    const key = randomApiKey(String(b.prefix || 'sk-').replace(/[^a-zA-Z0-9-]/g, ''));
    const now = nowSec();
    const quota = b.quota === undefined || b.quota === '' || b.quota === null ? -1 : Number(b.quota);
    const expiresAt = b.expires_at ? Number(b.expires_at) : null;
    const info = run(
      `INSERT INTO tokens (user_id, name, key, quota, used_quota, expires_at, status, model_limits, ip_whitelist,
        project_id, rpm_limit, tpm_limit, concurrency_limit, daily_limit, tag, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ownerId, name, key, Number.isFinite(quota) ? quota : -1, expiresAt,
      b.status === false || b.status === 0 ? 0 : 1,
      JSON.stringify(parseList(b.model_limits)), JSON.stringify(parseList(b.ip_whitelist)),
      b.project_id ? Number(b.project_id) : null, Number(b.rpm_limit) || 0, Number(b.tpm_limit) || 0,
      Number(b.concurrency_limit) || 0, Number(b.daily_limit) || 0, String(b.tag || ''), now, now
    );
    const t = get('SELECT * FROM tokens WHERE id = ?', info.lastInsertRowid);
    return sendJson(res, 201, { token: formatToken(t, true) });
  }

  m = p.match(/^\/api\/tokens\/(\d+)$/);
  if (m && method === 'PUT') {
    const t = get('SELECT * FROM tokens WHERE id = ?', m[1]);
    if (!t || (!isAdmin && t.user_id !== user.id)) throw new HttpError(404, '令牌不存在');
    const b = await parseBody(req);
    const quota = b.quota !== undefined ? (b.quota === '' || b.quota === null ? -1 : Number(b.quota)) : t.quota;
    const expiresAt = b.expires_at !== undefined ? (b.expires_at ? Number(b.expires_at) : null) : t.expires_at;
    run(
      `UPDATE tokens SET name=?, quota=?, expires_at=?, status=?, model_limits=?, ip_whitelist=?,
        project_id=?, rpm_limit=?, tpm_limit=?, concurrency_limit=?, daily_limit=?, tag=?, updated_at=? WHERE id=?`,
      b.name !== undefined ? String(b.name).trim() : t.name,
      Number.isFinite(quota) ? quota : t.quota,
      expiresAt,
      b.status !== undefined ? (b.status === 0 || b.status === false ? 0 : 1) : t.status,
      b.model_limits !== undefined ? JSON.stringify(parseList(b.model_limits)) : t.model_limits,
      b.ip_whitelist !== undefined ? JSON.stringify(parseList(b.ip_whitelist)) : t.ip_whitelist,
      b.project_id !== undefined ? (b.project_id ? Number(b.project_id) : null) : t.project_id,
      b.rpm_limit !== undefined ? Number(b.rpm_limit) || 0 : t.rpm_limit,
      b.tpm_limit !== undefined ? Number(b.tpm_limit) || 0 : t.tpm_limit,
      b.concurrency_limit !== undefined ? Number(b.concurrency_limit) || 0 : t.concurrency_limit,
      b.daily_limit !== undefined ? Number(b.daily_limit) || 0 : t.daily_limit,
      b.tag !== undefined ? String(b.tag) : t.tag,
      nowSec(), t.id
    );
    return sendJson(res, 200, { token: formatToken(get('SELECT * FROM tokens WHERE id = ?', t.id)) });
  }
  if (m && method === 'DELETE') {
    const t = get('SELECT user_id FROM tokens WHERE id = ?', m[1]);
    if (t && !isAdmin && t.user_id !== user.id) throw new HttpError(404, '令牌不存在');
    const info = run('DELETE FROM tokens WHERE id = ?', m[1]);
    if (!info.changes) throw new HttpError(404, '令牌不存在');
    return sendJson(res, 200, { message: '令牌已删除' });
  }

  // ---------- 用户 ----------
  if (p === '/api/users' && method === 'GET') {
    const rows = all('SELECT * FROM users ORDER BY id DESC');
    return sendJson(res, 200, { users: rows.map(publicUser) });
  }
  if (p === '/api/users' && method === 'POST') {
    const b = await parseBody(req);
    const username = String(b.username || '').trim();
    const email = String(b.email || '').trim();
    const password = String(b.password || '');
    if (!username || !email || password.length < 6) throw new HttpError(400, '用户名、邮箱必填，密码至少 6 位');
    const now = nowSec();
    const quota = b.quota !== undefined ? Number(b.quota) : Number(getSettings().default_user_quota || 0);
    const info = run(
      `INSERT INTO users (username, email, password_hash, role, quota, used_quota, status,
        org_id, org_role, gift_quota, daily_limit, rpm_limit, tpm_limit, concurrency_limit, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      username, email, hashPassword(password), b.role === 'admin' ? 'admin' : 'user', Number.isFinite(quota) ? quota : 0,
      b.org_id ? Number(b.org_id) : null, ['owner', 'admin', 'member'].includes(b.org_role) ? b.org_role : 'member',
      Number(b.gift_quota) || 0, Number(b.daily_limit) || 0, Number(b.rpm_limit) || 0,
      Number(b.tpm_limit) || 0, Number(b.concurrency_limit) || 0, String(b.tags || ''), now, now
    );
    return sendJson(res, 201, { user: publicUser(get('SELECT * FROM users WHERE id = ?', info.lastInsertRowid)) });
  }

  m = p.match(/^\/api\/users\/(\d+)$/);
  if (m && method === 'PUT') {
    const target = get('SELECT * FROM users WHERE id = ?', m[1]);
    if (!target) throw new HttpError(404, '用户不存在');
    const b = await parseBody(req);
    run(
      `UPDATE users SET username=?, email=?, role=?, quota=?, status=?, password_hash=?,
        org_id=?, org_role=?, gift_quota=?, daily_limit=?, rpm_limit=?, tpm_limit=?, concurrency_limit=?, tags=?, updated_at=? WHERE id=?`,
      b.username !== undefined ? String(b.username).trim() : target.username,
      b.email !== undefined ? String(b.email).trim() : target.email,
      b.role !== undefined ? (b.role === 'admin' ? 'admin' : 'user') : target.role,
      b.quota !== undefined ? Number(b.quota) : target.quota,
      b.status !== undefined ? (b.status === 0 || b.status === false ? 0 : 1) : target.status,
      b.password ? hashPassword(String(b.password)) : target.password_hash,
      b.org_id !== undefined ? (b.org_id ? Number(b.org_id) : null) : target.org_id,
      b.org_role !== undefined ? String(b.org_role) : target.org_role,
      b.gift_quota !== undefined ? Number(b.gift_quota) || 0 : target.gift_quota,
      b.daily_limit !== undefined ? Number(b.daily_limit) || 0 : target.daily_limit,
      b.rpm_limit !== undefined ? Number(b.rpm_limit) || 0 : target.rpm_limit,
      b.tpm_limit !== undefined ? Number(b.tpm_limit) || 0 : target.tpm_limit,
      b.concurrency_limit !== undefined ? Number(b.concurrency_limit) || 0 : target.concurrency_limit,
      b.tags !== undefined ? String(b.tags) : target.tags,
      nowSec(), target.id
    );
    return sendJson(res, 200, { user: publicUser(get('SELECT * FROM users WHERE id = ?', target.id)) });
  }
  if (m && method === 'DELETE') {
    if (Number(m[1]) === user.id) throw new HttpError(400, '不能删除当前登录账号');
    const info = run('DELETE FROM users WHERE id = ?', m[1]);
    if (!info.changes) throw new HttpError(404, '用户不存在');
    return sendJson(res, 200, { message: '用户已删除' });
  }

  m = p.match(/^\/api\/users\/(\d+)\/quota$/);
  if (m && method === 'POST') {
    const target = get('SELECT * FROM users WHERE id = ?', m[1]);
    if (!target) throw new HttpError(404, '用户不存在');
    const b = await parseBody(req);
    const delta = Number(b.delta || 0);
    const newQuota = b.set_quota !== undefined ? Number(b.set_quota) : target.quota + delta;
    if (!Number.isFinite(newQuota)) throw new HttpError(400, '额度参数无效');
    run('UPDATE users SET quota = ?, updated_at = ? WHERE id = ?', Math.round(newQuota), nowSec(), target.id);
    return sendJson(res, 200, { user: publicUser(get('SELECT * FROM users WHERE id = ?', target.id)) });
  }

  // ---------- 模型定价 ----------
  if (p === '/api/prices' && method === 'GET') {
    return sendJson(res, 200, { prices: all('SELECT * FROM model_prices ORDER BY model') });
  }
  if (p === '/api/prices' && method === 'POST') {
    const b = await parseBody(req);
    const model = String(b.model || '').trim();
    if (!model) throw new HttpError(400, '模型名称不能为空');
    run(
      `INSERT INTO model_prices (model, input_price, output_price, cached_price, cache_write_price, image_price, per_call_price,
        model_type, context_window, capabilities, provider, multiplier, description, quality_score, enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(model) DO UPDATE SET
         input_price=excluded.input_price, output_price=excluded.output_price, cached_price=excluded.cached_price,
         cache_write_price=excluded.cache_write_price, image_price=excluded.image_price, per_call_price=excluded.per_call_price,
         model_type=excluded.model_type, context_window=excluded.context_window, capabilities=excluded.capabilities,
         provider=excluded.provider, multiplier=excluded.multiplier, description=excluded.description,
         quality_score=excluded.quality_score, enabled=excluded.enabled, updated_at=excluded.updated_at`,
      model, Number(b.input_price) || 0, Number(b.output_price) || 0, Number(b.cached_price) || 0,
      Number(b.cache_write_price) || 0, Number(b.image_price) || 0, Number(b.per_call_price) || 0,
      String(b.model_type || 'chat'), Number(b.context_window) || 0,
      JSON.stringify(Array.isArray(b.capabilities) ? b.capabilities : parseList(b.capabilities)),
      String(b.provider || ''), Number(b.multiplier) || 1, String(b.description || ''),
      Number(b.quality_score) || 0, b.enabled === false || b.enabled === 0 ? 0 : 1, nowSec()
    );
    return sendJson(res, 200, { price: get('SELECT * FROM model_prices WHERE model = ?', model) });
  }
  m = p.match(/^\/api\/prices\/(.+)$/);
  if (m && method === 'DELETE') {
    const model = decodeURIComponent(m[1]);
    run('DELETE FROM model_prices WHERE model = ?', model);
    return sendJson(res, 200, { message: '定价已删除' });
  }

  // ---------- 日志 ----------
  if (p === '/api/logs' && method === 'GET') {
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get('page_size')) || 20));
    const clauses = [];
    const params = [];
    if (!isAdmin) { clauses.push('user_id = ?'); params.push(user.id); }
    for (const key of ['channel_id', 'model', 'status_code', ...(isAdmin ? ['user_id'] : [])]) {
      const v = url.searchParams.get(key);
      if (v !== null && v !== '') { clauses.push(`${key} = ?`); params.push(v); }
    }
    const keyword = url.searchParams.get('keyword');
    if (keyword) { clauses.push('(model LIKE ? OR error_message LIKE ? OR channel_name LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`); }
    const start = url.searchParams.get('start');
    const end = url.searchParams.get('end');
    if (start) { clauses.push('created_at >= ?'); params.push(Number(start)); }
    if (end) { clauses.push('created_at <= ?'); params.push(Number(end)); }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    const total = get(`SELECT COUNT(*) AS c FROM logs ${where}`, ...params).c;
    const rows = all(`SELECT * FROM logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize);
    return sendJson(res, 200, { total, page, page_size: pageSize, logs: rows.map(formatLog) });
  }
  if (p === '/api/logs' && method === 'DELETE') {
    const days = Number(url.searchParams.get('days')) || Number(getSettings().log_retention_days || 30);
    const info = run('DELETE FROM logs WHERE created_at < ?', nowSec() - days * 86400);
    return sendJson(res, 200, { deleted: info.changes });
  }

  // ---------- 兑换码 ----------
  if (p === '/api/redemptions' && method === 'GET') {
    return sendJson(res, 200, { redemptions: all('SELECT * FROM redemptions ORDER BY id DESC LIMIT 200') });
  }
  if (p === '/api/redemptions' && method === 'POST') {
    const b = await parseBody(req);
    const count = Math.min(100, Math.max(1, Number(b.count) || 1));
    const quota = Math.round(Number(b.quota) || 0);
    if (quota <= 0) throw new HttpError(400, '额度必须大于 0');
    const now = nowSec();
    const codes = [];
    for (let i = 0; i < count; i++) {
      const code = randomCode();
      run('INSERT INTO redemptions (code, quota, status, created_at) VALUES (?, ?, 0, ?)', code, quota, now);
      codes.push(code);
    }
    return sendJson(res, 201, { codes });
  }
  m = p.match(/^\/api\/redemptions\/(\d+)$/);
  if (m && method === 'DELETE') {
    const info = run('DELETE FROM redemptions WHERE id = ? AND status = 0', m[1]);
    if (!info.changes) throw new HttpError(404, '兑换码不存在或已使用');
    return sendJson(res, 200, { message: '兑换码已删除' });
  }

  // ---------- 系统设置 ----------
  if (p === '/api/settings' && method === 'GET') {
    return sendJson(res, 200, { settings: getSettings(), defaults: DEFAULT_SETTINGS });
  }
  if (p === '/api/settings' && method === 'PUT') {
    const b = await parseBody(req);
    for (const [k, v] of Object.entries(b)) {
      if (!(k in DEFAULT_SETTINGS)) continue;
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
    }
    return sendJson(res, 200, { settings: getSettings() });
  }

  const { handleExtended } = await import('./extended.js');
  if (await handleExtended(req, res, url, user, isAdmin)) return;
  throw new HttpError(404, `未知接口: ${p}`);
}

// ---------- 辅助 ----------

function publicUser(u) {
  return {
    id: u.id, username: u.username, email: u.email, role: u.role,
    quota: u.quota, quota_usd: u.quota / QUOTA_PER_USD,
    used_quota: u.used_quota, used_quota_usd: u.used_quota / QUOTA_PER_USD,
    gift_quota: u.gift_quota || 0, gift_quota_usd: (u.gift_quota || 0) / QUOTA_PER_USD,
    org_id: u.org_id || null, org_role: u.org_role || 'member',
    rpm_limit: u.rpm_limit || 0, tpm_limit: u.tpm_limit || 0,
    concurrency_limit: u.concurrency_limit || 0, daily_limit: u.daily_limit || 0,
    status: Boolean(u.status), created_at: u.created_at,
  };
}

function formatChannel(ch) {
  const { api_key, ...rest } = ch;
  return {
    ...rest,
    api_key: '',
    api_key_masked: api_key ? maskKey(api_key, 6) : '',
    models: jsonParse(ch.models, []),
    model_mapping: jsonParse(ch.model_mapping, {}),
    status: Boolean(ch.status),
    auto_disable: Boolean(ch.auto_disable),
    provider_name: PROVIDERS[ch.type]?.name || ch.type,
    adapter: PROVIDERS[ch.type]?.adapter || 'openai',
  };
}

function formatToken(t, reveal = false) {
  return {
    ...t,
    key: reveal ? t.key : maskKey(t.key),
    model_limits: jsonParse(t.model_limits, []),
    ip_whitelist: jsonParse(t.ip_whitelist, []),
    status: Boolean(t.status),
    expired: Boolean(t.expires_at && t.expires_at < nowSec()),
  };
}

function formatLog(l) {
  return { ...l, quota_usd: l.quota / QUOTA_PER_USD };
}

function ensurePrices(models) {
  const now = nowSec();
  for (const model of models) {
    if (!get('SELECT model FROM model_prices WHERE model = ?', model)) {
      run('INSERT INTO model_prices (model, input_price, output_price, cached_price, image_price, enabled, updated_at) VALUES (?, 1, 2, 0.25, 0, 1, ?)', model, now);
    }
  }
}

async function testChannel(ch, settings) {
  const base = String(ch.base_url).replace(/\/+$/, '');
  const adapter = PROVIDERS[ch.type]?.adapter || 'openai';
  let url, headers, body;
  if (adapter === 'anthropic') {
    url = `${base}/v1/messages`;
    headers = { 'x-api-key': ch.api_key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    body = JSON.stringify({ model: jsonParse(ch.models, [])[0] || 'claude-3-5-haiku-latest', max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] });
  } else if (adapter === 'gemini') {
    url = `${base}/v1beta/models`;
    headers = { 'x-goog-api-key': ch.api_key };
    body = undefined;
  } else if (ch.type === 'azure') {
    const mapping = jsonParse(ch.model_mapping, {});
    const version = mapping._api_version || '2024-10-21';
    url = `${base}/openai/deployments?api-version=${version}`;
    headers = { 'api-key': ch.api_key };
    body = undefined;
  } else {
    url = `${base}/models`;
    headers = { Authorization: `Bearer ${ch.api_key}` };
    body = undefined;
  }
  const res = await fetchWithTimeout(url, { method: body ? 'POST' : 'GET', headers, body }, Math.min(20000, Number(settings.request_timeout_ms || 20000)));
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  return `连接正常（HTTP ${res.status}）`;
}

async function syncChannelModels(ch, settings) {
  const base = String(ch.base_url).replace(/\/+$/, '');
  const adapter = PROVIDERS[ch.type]?.adapter || 'openai';
  let url, headers;
  if (adapter === 'anthropic') {
    url = `${base}/v1/models`;
    headers = { 'x-api-key': ch.api_key, 'anthropic-version': '2023-06-01' };
  } else if (adapter === 'gemini') {
    url = `${base}/v1beta/models`;
    headers = { 'x-goog-api-key': ch.api_key };
  } else if (ch.type === 'azure') {
    const mapping = jsonParse(ch.model_mapping, {});
    url = `${base}/openai/deployments?api-version=${mapping._api_version || '2024-10-21'}`;
    headers = { 'api-key': ch.api_key };
  } else {
    url = `${base}/models`;
    headers = { Authorization: `Bearer ${ch.api_key}` };
  }
  const res = await fetchWithTimeout(url, { headers }, Math.min(20000, Number(settings.request_timeout_ms || 20000)));
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  if (Array.isArray(json.data)) return json.data.map((x) => x.id).filter(Boolean);
  if (Array.isArray(json.models)) return json.models.map((x) => x.id || x.name?.replace(/^models\//, '')).filter(Boolean);
  return [];
}

export function handlePublicAuth(req, res, url) {
  const p = url.pathname;
  if (p === '/api/auth/login' && req.method === 'POST') {
    return parseBody(req).then((b) => {
      const username = String(b.username || '').trim();
      const user = get('SELECT * FROM users WHERE username = ? OR email = ?', username, username);
      if (!user || !verifyPassword(b.password, user.password_hash)) throw new HttpError(401, '用户名或密码错误');
      if (user.status !== 1) throw new HttpError(403, '账号已被禁用');
      return sendJson(res, 200, { token: signToken({ uid: user.id }), user: publicUser(user) });
    });
  }
  if (p === '/api/auth/register' && req.method === 'POST') {
    return parseBody(req).then((b) => {
      if (getSettings().registration_enabled !== 'true') throw new HttpError(403, '当前已关闭用户注册');
      const username = String(b.username || '').trim();
      const email = String(b.email || `${username}@local`).trim();
      const password = String(b.password || '');
      if (!username || password.length < 6) throw new HttpError(400, '用户名必填，密码至少 6 位');
      if (get('SELECT id FROM users WHERE username = ? OR email = ?', username, email)) throw new HttpError(400, '用户名或邮箱已存在');
      const now = nowSec();
      const quota = Number(getSettings().default_user_quota || 0);
      const gift = Number(getSettings().gift_quota_on_register || 0);
      const info = run(
        `INSERT INTO users (username, email, password_hash, role, quota, gift_quota, used_quota, status, created_at, updated_at)
         VALUES (?, ?, ?, 'user', ?, ?, 0, 1, ?, ?)`,
        username, email, hashPassword(password), Number.isFinite(quota) ? quota : 0, Number.isFinite(gift) ? gift : 0, now, now
      );
      const user = get('SELECT * FROM users WHERE id = ?', info.lastInsertRowid);
      return sendJson(res, 201, { token: signToken({ uid: user.id }), user: publicUser(user) });
    });
  }
  return null;
}
