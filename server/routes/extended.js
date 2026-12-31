import { get, all, run, getSettings, jsonParse } from '../db.js';
import { PROVIDERS, QUOTA_PER_USD, CAPABILITY_TAGS } from '../config.js';
import { randomApiKey } from '../crypto.js';
import {
  ERROR_CODES, getRateSnapshot, percentile, getQps, fireWebhooks, audit,
} from '../platform.js';
import { HttpError, sendJson, parseBody, getClientIp, nowSec } from '../utils.js';

export async function handleExtended(req, res, url, user, isAdmin) {
  const p = url.pathname;
  const method = req.method;
  const ip = getClientIp(req);
  const settings = getSettings();
  const adminOnly = () => { if (!isAdmin) throw new HttpError(403, '需要管理员权限', 'forbidden'); };

  // ---------- 监控面板 ----------
  if (p === '/api/monitor' && method === 'GET') {
    adminOnly();
    const since = nowSec() - 3600;
    const latencies = all('SELECT latency_ms FROM logs WHERE created_at >= ? AND status_code = 200', since).map((r) => r.latency_ms);
    const ttfts = all('SELECT ttft_ms FROM logs WHERE created_at >= ? AND ttft_ms > 0', since).map((r) => r.ttft_ms);
    const rows = all('SELECT status_code, channel_name, ttft_ms, latency_ms, quota, cost_quota, input_tokens, output_tokens FROM logs WHERE created_at >= ?', since);
    const errors = rows.filter((r) => r.status_code !== 200).length;
    const channelStats = {};
    for (const r of rows) {
      const k = r.channel_name || 'unknown';
      channelStats[k] ||= { total: 0, success: 0, latency: 0 };
      channelStats[k].total++;
      if (r.status_code === 200) { channelStats[k].success++; channelStats[k].latency += r.latency_ms; }
    }
    const trend = all(`SELECT date(created_at,'unixepoch','localtime') AS day, COUNT(*) AS requests,
      COALESCE(SUM(quota),0) AS quota, COALESCE(SUM(cost_quota),0) AS cost
      FROM logs WHERE created_at >= ? GROUP BY day ORDER BY day`, nowSec() - 30 * 86400);
    const cacheHits = get('SELECT COUNT(*) AS c, COALESCE(SUM(tokens_saved),0) AS t FROM cache_entries').t || 0;
    return sendJson(res, 200, {
      qps: Math.round(getQps(300) * 100) / 100,
      latency: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), p99: percentile(latencies, 99) },
      ttft: { p50: percentile(ttfts, 50), p95: percentile(ttfts, 95) },
      error_rate: rows.length ? Math.round(errors / rows.length * 1000) / 10 : 0,
      total_1h: rows.length,
      channels: Object.entries(channelStats).map(([name, s]) => ({
        name, requests: s.total, success_rate: Math.round(s.success / s.total * 1000) / 10,
        avg_latency: s.success ? Math.round(s.latency / s.success) : 0,
      })),
      breakers: all('SELECT id, name, breaker_until, error_count, status FROM channels WHERE breaker_until > ?', nowSec()),
      rate_snapshot: getRateSnapshot(),
      cache: {
        hits: get('SELECT COALESCE(SUM(hit_count),0) AS c FROM cache_entries').c,
        tokens_saved: cacheHits,
        hit_logs: get('SELECT COUNT(*) AS c FROM logs WHERE cache_hit = 1').c,
      },
      trend: trend.map((t) => ({ ...t, quota_usd: t.quota / QUOTA_PER_USD, cost_usd: t.cost / QUOTA_PER_USD })),
      cost_1h: rows.reduce((s, r) => s + (r.quota || 0), 0) / QUOTA_PER_USD,
      gross_margin_1h: (rows.reduce((s, r) => s + (r.quota || 0) - (r.cost_quota || 0), 0)) / QUOTA_PER_USD,
    });
  }

  // 压测：单请求与多并发两种场景分别统计 TTFT / 吞吐 / 错误率
  if (p === '/api/monitor/benchmark' && method === 'POST') {
    adminOnly();
    const b = await parseBody(req);
    const model = String(b.model || '').trim();
    const concurrency = Math.min(50, Math.max(1, Number(b.concurrency) || 1));
    const total = Math.min(200, Math.max(1, Number(b.requests) || concurrency));
    const tag = `bench:${String(b.tag || nowSec()).slice(0, 24)}`;
    if (!get('SELECT model FROM model_prices WHERE model = ? AND enabled = 1', model)) throw new HttpError(400, '模型未定价，无法压测');
    const key = randomApiKey('sk-bench-');
    const now = nowSec();
    const info = run(`INSERT INTO tokens (user_id, name, key, quota, status, tag, created_at, updated_at)
      VALUES (?, ?, ?, -1, 1, ?, ?, ?)`, user.id, '压测临时令牌', key, tag, now, now);
    const origin = `http://${process.env.BENCH_HOST || '127.0.0.1'}:${process.env.PORT || 3100}`;
    const one = async () => {
      const t0 = Date.now();
      try {
        const r = await fetch(`${origin}/v1/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], stream: true }),
        });
        if (!r.ok) return { ok: false, latency: Date.now() - t0, ttft: 0, status: r.status };
        let ttft = 0;
        const reader = r.body.getReader();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!ttft && value.length) ttft = Date.now() - t0;
        }
        return { ok: true, latency: Date.now() - t0, ttft, status: 200 };
      } catch (e) { return { ok: false, latency: Date.now() - t0, ttft: 0, status: 0, error: e.message }; }
    };
    const results = [];
    const started = Date.now();
    let cursor = 0;
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (cursor < total) { cursor++; results.push(await one()); }
    }));
    run('DELETE FROM tokens WHERE id = ?', info.lastInsertRowid);
    const ok = results.filter((r) => r.ok);
    const elapsed = Math.max(1, Date.now() - started);
    const lats = ok.map((r) => r.latency), ttfts = ok.filter((r) => r.ttft).map((r) => r.ttft);
    const summary = {
      tag, model, concurrency, requests: total,
      success: ok.length, failed: results.length - ok.length,
      error_rate: Math.round((results.length - ok.length) / results.length * 1000) / 10,
      throughput_rps: Math.round(ok.length / (elapsed / 1000) * 100) / 100,
      elapsed_ms: elapsed,
      latency: { p50: percentile(lats, 50), p95: percentile(lats, 95), p99: percentile(lats, 99) },
      ttft: { p50: percentile(ttfts, 50), p95: percentile(ttfts, 95) },
      statuses: results.reduce((m, r) => { m[r.status] = (m[r.status] || 0) + 1; return m; }, {}),
    };
    audit(user, 'benchmark.run', tag, JSON.stringify(summary), ip);
    return sendJson(res, 200, { summary, single_request: results[0] || null });
  }

  // ---------- 告警 / 规则 / 审计 ----------
  if (p === '/api/alerts' && method === 'GET') {
    adminOnly();
    return sendJson(res, 200, { alerts: all('SELECT * FROM alerts ORDER BY id DESC LIMIT 100') });
  }
  let m = p.match(/^\/api\/alerts\/(\d+)\/resolve$/);
  if (m && method === 'POST') {
    adminOnly();
    run('UPDATE alerts SET status = 1, resolved_at = ? WHERE id = ?', nowSec(), m[1]);
    return sendJson(res, 200, { message: '告警已处理' });
  }
  if (p === '/api/alert-rules' && method === 'GET') {
    adminOnly();
    return sendJson(res, 200, { rules: all('SELECT * FROM alert_rules ORDER BY id') });
  }
  m = p.match(/^\/api\/alert-rules\/(\d+)$/);
  if (m && method === 'PUT') {
    adminOnly();
    const b = await parseBody(req);
    run('UPDATE alert_rules SET name = ?, threshold = ?, enabled = ? WHERE id = ?',
      b.name ?? get('SELECT name FROM alert_rules WHERE id = ?', m[1])?.name,
      b.threshold !== undefined ? Number(b.threshold) : get('SELECT threshold FROM alert_rules WHERE id = ?', m[1])?.threshold,
      b.enabled === false || b.enabled === 0 ? 0 : 1, m[1]);
    return sendJson(res, 200, { rule: get('SELECT * FROM alert_rules WHERE id = ?', m[1]) });
  }
  if (p === '/api/audit' && method === 'GET') {
    const limit = Math.min(200, Number(url.searchParams.get('limit')) || 50);
    const rows = isAdmin ? all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', limit)
      : all('SELECT * FROM audit_logs WHERE actor_id = ? ORDER BY id DESC LIMIT ?', user.id, limit);
    return sendJson(res, 200, { logs: rows });
  }

  // ---------- Webhook ----------
  if (p === '/api/webhooks' && method === 'GET') {
    adminOnly();
    return sendJson(res, 200, { webhooks: all('SELECT * FROM webhooks ORDER BY id DESC').map((w) => ({ ...w, events: jsonParse(w.events, []) })) });
  }
  if (p === '/api/webhooks' && method === 'POST') {
    adminOnly();
    const b = await parseBody(req);
    if (!b.url) throw new HttpError(400, '回调 URL 不能为空');
    const info = run('INSERT INTO webhooks (name, url, secret, events, status, created_at) VALUES (?, ?, ?, ?, 1, ?)',
      String(b.name || 'Webhook'), String(b.url), String(b.secret || ''), JSON.stringify(b.events || []), nowSec());
    audit(user, 'webhook.create', String(info.lastInsertRowid), b.url, ip);
    return sendJson(res, 201, { webhook: get('SELECT * FROM webhooks WHERE id = ?', info.lastInsertRowid) });
  }
  m = p.match(/^\/api\/webhooks\/(\d+)(?:\/(test))?$/);
  if (m && method === 'DELETE') {
    adminOnly();
    run('DELETE FROM webhooks WHERE id = ?', m[1]);
    return sendJson(res, 200, { message: '已删除' });
  }
  if (m && m[2] === 'test' && method === 'POST') {
    adminOnly();
    fireWebhooks('webhook.test', { at: nowSec(), by: user.username });
    return sendJson(res, 200, { message: '测试事件已派发' });
  }

  // ---------- 组织 / 成员 / 项目 ----------
  if (p === '/api/organizations' && method === 'GET') {
    const rows = isAdmin ? all('SELECT * FROM organizations ORDER BY id')
      : all('SELECT * FROM organizations WHERE id = ?', user.org_id || 0);
    return sendJson(res, 200, { organizations: rows });
  }
  if (p === '/api/organizations' && method === 'POST') {
    const b = await parseBody(req);
    if (!isAdmin) throw new HttpError(403, '只有管理员或付费用户可创建组织');
    const info = run('INSERT INTO organizations (name, owner_id, quota, used_quota, status, created_at) VALUES (?, ?, ?, 0, 1, ?)',
      String(b.name || '新组织'), user.id, Number(b.quota) || 0, nowSec());
    run('INSERT INTO org_members (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)', info.lastInsertRowid, user.id, 'owner', nowSec());
    run('UPDATE users SET org_id = ?, org_role = ? WHERE id = ?', info.lastInsertRowid, 'owner', user.id);
    return sendJson(res, 201, { organization: get('SELECT * FROM organizations WHERE id = ?', info.lastInsertRowid) });
  }
  m = p.match(/^\/api\/organizations\/(\d+)\/members$/);
  if (m && method === 'GET') {
    return sendJson(res, 200, { members: all(`SELECT om.*, u.username, u.email FROM org_members om
      LEFT JOIN users u ON u.id = om.user_id WHERE om.org_id = ? ORDER BY om.id`, m[1]) });
  }
  if (m && method === 'POST') {
    adminOnly();
    const b = await parseBody(req);
    const target = get('SELECT * FROM users WHERE id = ? OR username = ?', Number(b.user_id) || 0, String(b.username || ''));
    if (!target) throw new HttpError(404, '用户不存在');
    run('INSERT OR REPLACE INTO org_members (org_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      m[1], target.id, ['owner', 'admin', 'member'].includes(b.role) ? b.role : 'member', nowSec());
    run('UPDATE users SET org_id = ?, org_role = ? WHERE id = ?', m[1], b.role || 'member', target.id);
    audit(user, 'org.member.add', String(target.id), `org ${m[1]} role ${b.role || 'member'}`, ip);
    return sendJson(res, 200, { message: '成员已加入' });
  }

  if (p === '/api/projects' && method === 'GET') {
    const rows = isAdmin ? all('SELECT * FROM projects ORDER BY id DESC')
      : all('SELECT * FROM projects WHERE user_id = ? OR org_id = ? ORDER BY id DESC', user.id, user.org_id || 0);
    return sendJson(res, 200, { projects: rows });
  }
  if (p === '/api/projects' && method === 'POST') {
    const b = await parseBody(req);
    const info = run('INSERT INTO projects (org_id, user_id, name, tag, quota, status, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
      user.org_id || null, user.id, String(b.name || '新项目'), String(b.tag || ''),
      b.quota !== undefined ? Number(b.quota) : -1, nowSec());
    return sendJson(res, 201, { project: get('SELECT * FROM projects WHERE id = ?', info.lastInsertRowid) });
  }
  m = p.match(/^\/api\/projects\/(\d+)$/);
  if (m && method === 'DELETE') {
    const r = get('SELECT * FROM projects WHERE id = ?', m[1]);
    if (!r || (!isAdmin && r.user_id !== user.id)) throw new HttpError(404, '项目不存在');
    run('DELETE FROM projects WHERE id = ?', m[1]);
    return sendJson(res, 200, { message: '项目已删除' });
  }

  // ---------- 订阅套餐 / 钱包 ----------
  if (p === '/api/subscriptions' && method === 'GET') {
    const rows = isAdmin ? all('SELECT * FROM subscriptions ORDER BY id DESC')
      : all('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC', user.id);
    return sendJson(res, 200, { subscriptions: rows, plans: [
      { plan: 'free', name: '免费版', monthly_pool: 1e6, price: 0 },
      { plan: 'pro', name: '专业版', monthly_pool: 50e6, price: 29 },
      { plan: 'team', name: '团队版', monthly_pool: 300e6, price: 199 },
    ] });
  }
  if (p === '/api/subscriptions' && method === 'POST') {
    const b = await parseBody(req);
    if (settings.subscription_enabled !== 'true') throw new HttpError(403, '订阅套餐未启用');
    const plans = { free: 1e6, pro: 50e6, team: 300e6 };
    const plan = String(b.plan || 'pro');
    if (!plans[plan]) throw new HttpError(400, '未知套餐');
    const now = nowSec();
    const targetId = isAdmin && b.user_id ? Number(b.user_id) : user.id;
    run('UPDATE subscriptions SET status = 0 WHERE user_id = ?', targetId);
    const info = run('INSERT INTO subscriptions (user_id, org_id, plan, monthly_pool, used_pool, price, started_at, expires_at, status) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 1)',
      targetId, user.org_id || null, plan, plans[plan], plan === 'pro' ? 29 : plan === 'team' ? 199 : 0, now, now + 30 * 86400);
    fireWebhooks('subscription.created', { user_id: targetId, plan });
    return sendJson(res, 201, { subscription: get('SELECT * FROM subscriptions WHERE id = ?', info.lastInsertRowid) });
  }
  if (p === '/api/wallet' && method === 'GET') {
    const u = get('SELECT quota, gift_quota, used_quota FROM users WHERE id = ?', user.id);
    return sendJson(res, 200, {
      balance: u.quota, gift: u.gift_quota, used: u.used_quota,
      balance_usd: u.quota / QUOTA_PER_USD, gift_usd: u.gift_quota / QUOTA_PER_USD,
      transactions: all('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50', user.id),
    });
  }
  if (p === '/api/wallet/recharge' && method === 'POST') {
    adminOnly();
    const b = await parseBody(req);
    const target = get('SELECT * FROM users WHERE id = ?', Number(b.user_id));
    if (!target) throw new HttpError(404, '用户不存在');
    const amount = Math.round(Number(b.amount) * QUOTA_PER_USD);
    if (amount <= 0) throw new HttpError(400, '充值金额必须大于 0');
    run('UPDATE users SET quota = quota + ? WHERE id = ?', amount, target.id);
    const after = get('SELECT quota FROM users WHERE id = ?', target.id).quota;
    run('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, channel, remark, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      target.id, 'recharge', amount, after, String(b.channel || 'wechat'), String(b.remark || ''), nowSec());
    audit(user, 'wallet.recharge', String(target.id), `${amount}`, ip);
    fireWebhooks('wallet.recharge', { user_id: target.id, amount, channel: b.channel || 'wechat' });
    return sendJson(res, 200, { balance: after });
  }
  if (p === '/api/wallet/gift' && method === 'POST') {
    adminOnly();
    const b = await parseBody(req);
    const amount = Math.round(Number(b.amount) * QUOTA_PER_USD);
    if (amount <= 0) throw new HttpError(400, '赠送金额必须大于 0');
    run('UPDATE users SET gift_quota = gift_quota + ? WHERE id = ?', amount, Number(b.user_id));
    run('INSERT INTO wallet_transactions (user_id, type, amount, balance_after, channel, remark, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)',
      Number(b.user_id), 'gift', amount, 'promotion', String(b.remark || ''), nowSec());
    return sendJson(res, 200, { message: '赠送金已发放' });
  }

  // ---------- 账单与导出 ----------
  if (p === '/api/bills' && method === 'GET') {
    const targetId = isAdmin && url.searchParams.get('user_id') ? Number(url.searchParams.get('user_id')) : user.id;
    const rows = all(`SELECT date(created_at,'unixepoch','localtime') AS period, user_id,
      COUNT(*) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,
      COALESCE(SUM(output_tokens),0) AS output_tokens, COALESCE(SUM(quota),0) AS quota,
      COALESCE(SUM(cost_quota),0) AS cost_quota, MAX(org_id) AS org_id
      FROM logs WHERE user_id = ? AND created_at >= ? GROUP BY period ORDER BY period DESC`,
      targetId, nowSec() - 90 * 86400);
    return sendJson(res, 200, { bills: rows.map((r) => ({ ...r, quota_usd: r.quota / QUOTA_PER_USD, cost_usd: r.cost_quota / QUOTA_PER_USD })) });
  }
  if (p === '/api/usage/export' && method === 'GET') {
    const targetId = isAdmin && url.searchParams.get('user_id') ? Number(url.searchParams.get('user_id')) : user.id;
    const days = Math.min(90, Number(url.searchParams.get('days')) || 30);
    const rows = all('SELECT * FROM logs WHERE user_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 10000', targetId, nowSec() - days * 86400);
    const head = 'id,created_at,model,channel_name,request_type,input_tokens,output_tokens,cached_tokens,cache_write_tokens,quota_usd,cost_usd,ttft_ms,latency_ms,status_code,retries,tag,org_id,project_id';
    const lines = rows.map((r) => [
      r.id, new Date(r.created_at * 1000).toISOString(), csv(r.model), csv(r.channel_name), r.request_type,
      r.input_tokens, r.output_tokens, r.cached_tokens, r.cache_write_tokens,
      (r.quota / QUOTA_PER_USD).toFixed(6), (r.cost_quota / QUOTA_PER_USD).toFixed(6),
      r.ttft_ms, r.latency_ms, r.status_code, r.retries, csv(r.tag), r.org_id, r.project_id,
    ].join(','));
    audit(user, 'usage.export', String(targetId), `${rows.length} 行`, ip);
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="usage-${targetId}.csv"` });
    return res.end('\uFEFF' + [head, ...lines].join('\n'));
  }

  // ---------- 任务中心（管理侧） ----------
  if (p === '/api/tasks' && method === 'GET') {
    const rows = isAdmin ? all('SELECT * FROM tasks ORDER BY id DESC LIMIT 100')
      : all('SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 100', user.id);
    return sendJson(res, 200, { tasks: rows.map((t) => ({ ...t, result: t.result_json ? JSON.parse(t.result_json) : null })) });
  }

  // ---------- 模型广场 / 目录 ----------
  if (p === '/api/catalog' && method === 'GET') {
    const prices = all('SELECT * FROM model_prices WHERE enabled = 1 ORDER BY model_type, model');
    const channelCount = new Map();
    const groupChannelCount = new Map(); // model -> Map(group -> count)
    const latency = new Map();
    const channelsByGroup = {};
    const activeChannels = all('SELECT models, response_time, group_name, multiplier FROM channels WHERE status = 1');
    for (const ch of activeChannels) {
      const g = ch.group_name || 'default';
      channelsByGroup[g] = (channelsByGroup[g] || 0) + 1;
      for (const mm of jsonParse(ch.models, [])) {
        channelCount.set(mm, (channelCount.get(mm) || 0) + 1);
        latency.set(mm, Math.min(latency.get(mm) ?? 1e9, ch.response_time || 1e9));
        if (!groupChannelCount.has(mm)) groupChannelCount.set(mm, new Map());
        const gm = groupChannelCount.get(mm);
        gm.set(g, (gm.get(g) || 0) + 1);
      }
    }
    let groupRatios = {};
    try { groupRatios = JSON.parse(settings.group_multipliers || '{}'); } catch { /* ignore */ }
    if (!groupRatios || typeof groupRatios !== 'object') groupRatios = {};
    groupRatios = { default: 1, ...groupRatios };
    for (const g of Object.keys(channelsByGroup)) if (!(g in groupRatios)) groupRatios[g] = 1;
    const globalMultiplier = Number(settings.global_multiplier || 1);
    const inferProvider = (name) => {
      const n = name.toLowerCase();
      if (n.startsWith('gpt') || n.startsWith('o3') || n.startsWith('o4') || n.startsWith('text-embedding') || n.startsWith('dall-e')) return 'OpenAI';
      if (n.startsWith('claude')) return 'Anthropic';
      if (n.startsWith('gemini')) return 'Google';
      if (n.startsWith('deepseek')) return 'DeepSeek';
      if (n.startsWith('kimi')) return 'Moonshot';
      if (n.startsWith('qwen')) return '阿里巴巴';
      if (n.startsWith('glm')) return '智谱';
      if (n.startsWith('doubao')) return '火山引擎';
      if (n.startsWith('minimax')) return 'MiniMax';
      return xProviderLabel(name);
    };
    const xProviderLabel = (name) => name.split(/[-/]/)[0] || '自定义';
    return sendJson(res, 200, {
      models: prices.map((x) => {
        const resolvedProvider = x.provider || inferProvider(x.model);
        const isDomestic = ['DeepSeek', 'Moonshot', '阿里巴巴', '智谱', '火山引擎'].includes(resolvedProvider);
        const enableGroups = Object.keys(groupRatios).filter((g) => g === 'default'
          || (g === '国产模型' ? isDomestic : !isDomestic || g !== '国产模型'));
        const gm = groupChannelCount.get(x.model) || new Map();
        const groupChannels = {};
        for (const g of Object.keys(groupRatios)) groupChannels[g] = gm.get(g) || 0;
        return {
          ...x, capabilities: jsonParse(x.capabilities, []),
          channels: channelCount.get(x.model) || 0,
          group_channels: groupChannels,
          enable_groups: enableGroups,
          avg_latency: latency.get(x.model) === 1e9 || !latency.has(x.model) ? 0 : latency.get(x.model),
          input_price_usd: x.input_price, output_price_usd: x.output_price,
          cached_price_usd: x.cached_price, cache_write_price_usd: x.cache_write_price,
          model_ratio: Number(((x.input_price || 0) / 2).toFixed(4)),
          completion_ratio: x.input_price > 0 ? Number((x.output_price / x.input_price).toFixed(3)) : 0,
          provider: resolvedProvider,
          supported_endpoint_types: resolvedProvider === 'Anthropic' ? ['openai', 'anthropic'] : (resolvedProvider === 'Google' ? ['openai', 'gemini'] : ['openai']),
        };
      }),
      tags: CAPABILITY_TAGS,
      providers: Object.keys(PROVIDERS),
      group_ratios: groupRatios,
      group_details: Object.entries(groupRatios).map(([name, ratio]) => ({
        name, ratio: Number(ratio) || 1,
        desc: name === 'default' ? '默认分组，全渠道智能调度' : (name === '国产模型' ? '国产模型优选资源池' : '高并发低延迟专线分组'),
        channels: channelsByGroup[name] || 0,
      })),
      global_multiplier: globalMultiplier,
      cny_per_usd: Number(settings.cny_per_usd || 7.2),
      site_name: settings.site_name || 'Universal Token Hub',
    });
  }
  if (p === '/api/catalog/reviews' && method === 'GET') {
    const model = url.searchParams.get('model');
    return sendJson(res, 200, { reviews: model
      ? all('SELECT * FROM model_reviews WHERE model = ? ORDER BY id DESC LIMIT 50', model)
      : all('SELECT * FROM model_reviews ORDER BY id DESC LIMIT 50') });
  }
  if (p === '/api/catalog/reviews' && method === 'POST') {
    const b = await parseBody(req);
    run('INSERT INTO model_reviews (model, user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)',
      String(b.model || ''), user.id, Math.min(5, Math.max(1, Number(b.rating) || 5)), String(b.comment || '').slice(0, 500), nowSec());
    return sendJson(res, 201, { message: '评价已提交' });
  }

  // ---------- 错误码 / 变更日志 / 示例 ----------
  if (p === '/api/errors' && method === 'GET') {
    const docs = {
      invalid_api_key: 'API Key 缺失或无效；检查 Authorization: Bearer sk-...',
      model_not_allowed: '令牌模型白名单不包含该模型',
      ip_not_allowed: '来源 IP 不在令牌白名单内',
      insufficient_quota: '余额不足，需充值或调整额度',
      model_not_priced: '模型未配置定价，请在模型定价中添加',
      no_channel: '模型暂无可用渠道',
      unsupported_parameter: '请求包含网关不支持的参数，网关不会静默丢弃',
      reserved_parameter: '参数由平台接管，不允许在请求体中传递',
      rate_limit_exceeded: 'RPM / TPM / 日限额已达上限',
      concurrency_limit: '并发数已达上限',
      content_filter: '请求命中内容安全策略',
      prompt_injection_detected: '检测到提示注入特征',
      upstream_error: '上游渠道调用失败（含重试耗尽）',
      task_not_found: '异步任务不存在',
    };
    return sendJson(res, 200, { codes: Object.entries(ERROR_CODES).map(([code, status]) => ({ code, http_status: status, description: docs[code] || '' })) });
  }
  if (p === '/api/changelog' && method === 'GET') {
    return sendJson(res, 200, { changelog: [
      { version: '1.0.0', date: '2026-12-30', notes: ['统一 OpenAI/Anthropic/Gemini 协议网关', '多渠道加权路由、故障转移与断路器', '四价计费、倍率、兑换码与钱包'] },
      { version: '1.1.0', date: '2026-12-30', notes: ['多模态透传与异步任务中心', '三级限流、TTFT/P95 监控与告警', '组织/项目/订阅套餐、MCP Server、模型广场'] },
    ] });
  }
  if (p === '/api/examples' && method === 'GET') {
    const model = url.searchParams.get('model') || 'gpt-4o-mini';
    const base = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || '127.0.0.1:3100'}/v1`;
    const payload = JSON.stringify({ model, messages: [{ role: 'user', content: '你好' }] }, null, 2);
    return sendJson(res, 200, { examples: {
      curl: `curl ${base}/chat/completions -H "Authorization: Bearer $TOKENHUB_KEY" -H "Content-Type: application/json" -d '${JSON.stringify({ model, messages: [{ role: 'user', content: '你好' }] })}'`,
      python: `from openai import OpenAI\nclient = OpenAI(base_url="${base}", api_key="YOUR_KEY")\nprint(client.chat.completions.create(model="${model}", messages=[{"role":"user","content":"你好"}]).choices[0].message.content)`,
      java: `OpenAIClient client = OpenAIOkHttpClient.builder()\n    .baseUrl("${base}").apiKey(System.getenv("TOKENHUB_KEY")).build();\nclient.chat().completions().create(ChatCompletionCreateParams.builder()\n    .model("${model}").addUserMessage("你好").build());`,
      go: `client := openai.NewClient(option.WithBaseURL("${base}"), option.WithAPIKey(os.Getenv("TOKENHUB_KEY")))\nresp, _ := client.Chat.Completions.New(ctx, openai.ChatCompletionNewParams{\n    Model: "${model}", Messages: []openai.ChatCompletionMessageParamUnion{openai.UserMessage("你好")},\n})`,
      json: payload,
    } });
  }

  // ---------- 在线调试 ----------
  if (p === '/api/playground' && method === 'POST') {
    const b = await parseBody(req);
    const model = String(b.model || '').trim();
    if (!model) throw new HttpError(400, '缺少 model');
    const key = randomApiKey('sk-play-');
    const now = nowSec();
    const info = run(`INSERT INTO tokens (user_id, name, key, quota, status, tag, created_at, updated_at)
      VALUES (?, ?, ?, -1, 1, 'playground', ?, ?)`, user.id, 'Playground', key, now, now);
    try {
      const origin = `http://${process.env.BENCH_HOST || '127.0.0.1'}:${process.env.PORT || 3100}`;
      const t0 = Date.now();
      const r = await fetch(`${origin}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: b.messages || [{ role: 'user', content: '你好' }], stream: false, ...(b.extra || {}) }),
      });
      const data = await r.json();
      audit(user, 'playground.call', model, `status ${r.status}`, ip);
      return sendJson(res, r.status, { status: r.status, latency_ms: Date.now() - t0, response: data });
    } finally {
      run('DELETE FROM tokens WHERE id = ?', info.lastInsertRowid);
    }
  }

  // ---------- 渠道分组倍率 / 缓存统计 / 限流快照 ----------
  if (p === '/api/groups' && method === 'GET') {
    let multipliers = {};
    try { multipliers = JSON.parse(settings.group_multipliers || '{}'); } catch { /* ignore */ }
    const groups = all('SELECT group_name, COUNT(*) AS channels FROM channels GROUP BY group_name');
    return sendJson(res, 200, { groups: groups.map((g) => ({ ...g, multiplier: multipliers[g.group_name] || 1 })) });
  }
  if (p === '/api/groups' && method === 'PUT') {
    adminOnly();
    const b = await parseBody(req);
    let multipliers = {};
    try { multipliers = JSON.parse(settings.group_multipliers || '{}'); } catch { /* ignore */ }
    multipliers[String(b.group_name || 'default')] = Number(b.multiplier) || 1;
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      'group_multipliers', JSON.stringify(multipliers));
    return sendJson(res, 200, { multipliers });
  }
  if (p === '/api/cache/stats' && method === 'GET') {
    return sendJson(res, 200, {
      entries: all('SELECT * FROM cache_entries ORDER BY hit_count DESC LIMIT 20'),
      total_hits: get('SELECT COALESCE(SUM(hit_count),0) AS c FROM cache_entries').c,
      tokens_saved: get('SELECT COALESCE(SUM(tokens_saved),0) AS t FROM cache_entries').t || 0,
      estimated_saved_usd: (get('SELECT COALESCE(SUM(tokens_saved),0) AS t FROM cache_entries').t || 0) / 1e6,
    });
  }
  if (p === '/api/rate-limits' && method === 'GET') {
    return sendJson(res, 200, { snapshot: getRateSnapshot() });
  }

  return false;
}

function csv(v) {
  return `"${String(v ?? '').replace(/"/g, '""')}"`;
}
