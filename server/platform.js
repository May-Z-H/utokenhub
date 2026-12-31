import crypto from 'node:crypto';
import { get, all, run, getSettings } from './db.js';
import { QUOTA_PER_USD } from './config.js';
import { HttpError, nowSec } from './utils.js';

// ---------- 参数透传白名单：网关不得静默吞参数 ----------
const OPENAI_COMMON = new Set([
  'model', 'messages', 'prompt', 'input', 'stream', 'stream_options', 'user', 'n',
  'max_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'top_k', 'seed',
  'stop', 'frequency_penalty', 'presence_penalty', 'logprobs', 'top_logprobs',
  'tools', 'tool_choice', 'parallel_tool_calls', 'response_format', 'logit_bias',
  'thinking', 'reasoning_effort', 'reasoning', 'enable_thinking', 'thinking_budget',
  'service_tier', 'metadata', 'store', 'suffix', 'echo', 'best_of', 'dimensions',
  'encoding_format', 'modalities', 'audio', 'prediction', 'web_search_options',
  'cache_control', 'prompt_cache_key', 'safety_identifier', 'extra_body',
  'size', 'quality', 'style', 'response_format', 'background', 'output_format',
  'voice', 'speed', 'language', 'file', 'file_id', 'purpose',
]);
const ANTHROPIC_PARAMS = new Set([
  'model', 'messages', 'system', 'max_tokens', 'temperature', 'top_p', 'top_k',
  'tools', 'tool_choice', 'stop_sequences', 'stream', 'metadata', 'thinking',
  'service_tier', 'container', 'mcp_servers',
]);
const GEMINI_PARAMS = new Set([
  'contents', 'systemInstruction', 'system_instruction', 'generationConfig',
  'tools', 'toolConfig', 'safetySettings', 'cachedContent', 'stream',
]);
// 明确要求返回 400 的参数（平台自身接管，不透传给上游）
const RESERVED_PARAMS = new Set(['api_key', 'base_url', 'channel_id', 'quota', 'user_id']);

export const ERROR_CODES = {
  invalid_api_key: 401, unauthorized: 401, forbidden: 403, model_not_allowed: 403,
  ip_not_allowed: 403, insufficient_quota: 402, model_not_priced: 400,
  no_channel: 404, unsupported_parameter: 400, reserved_parameter: 400,
  rate_limit_exceeded: 429, concurrency_limit: 429, content_filter: 400,
  prompt_injection_detected: 400, upstream_error: 502, not_found: 404,
  invalid_request: 400, idempotency_conflict: 409, task_not_found: 404,
};

export function validateParams(body, clientFormat) {
  const whitelist = clientFormat === 'anthropic' ? ANTHROPIC_PARAMS
    : clientFormat === 'gemini' ? GEMINI_PARAMS : OPENAI_COMMON;
  for (const key of Object.keys(body || {})) {
    if (RESERVED_PARAMS.has(key)) {
      throw new HttpError(400, `参数 ${key} 由平台接管，不允许在请求体中传递`, 'reserved_parameter');
    }
    if (!whitelist.has(key)) {
      throw new HttpError(400, `不支持的参数 ${key}：网关不会静默丢弃未知参数，请移除或改用受支持字段`, 'unsupported_parameter');
    }
  }
  // 必传参数与类型校验
  if (clientFormat === 'openai') {
    if (body.tools !== undefined && !Array.isArray(body.tools)) throw new HttpError(400, 'tools 必须是数组', 'invalid_request');
    if (body.tool_choice !== undefined && typeof body.tool_choice !== 'string' && typeof body.tool_choice !== 'object') {
      throw new HttpError(400, 'tool_choice 类型无效', 'invalid_request');
    }
    if (body.response_format !== undefined) {
      const t = body.response_format?.type;
      if (t && !['text', 'json_object', 'json_schema'].includes(t)) {
        throw new HttpError(400, `不支持的 response_format.type: ${t}`, 'invalid_request');
      }
      if (t === 'json_schema' && !body.response_format?.json_schema?.schema) {
        throw new HttpError(400, 'response_format=json_schema 必须提供 json_schema.schema', 'invalid_request');
      }
    }
    if (body.stream !== undefined && typeof body.stream !== 'boolean') throw new HttpError(400, 'stream 必须是布尔值', 'invalid_request');
  }
}

// ---------- 限流：令牌 / 用户 / 模型 三级 ----------
const counters = new Map();

function windowState(key, windowSec) {
  const now = Date.now();
  let entry = counters.get(key);
  if (!entry || now - entry.started > windowSec * 1000) {
    entry = { started: now, hits: [] };
    counters.set(key, entry);
  }
  return entry;
}

function hit(key, windowSec, cost = 1) {
  const e = windowState(key, windowSec);
  const now = Date.now();
  e.hits = e.hits.filter((h) => now - h.t < windowSec * 1000);
  const used = e.hits.reduce((s, x) => s + x.cost, 0);
  return { e, used, now };
}

export function checkRateLimits({ user, token, model, estTokens = 0, channel = null }) {
  const levels = [
    { prefix: 'token', rpm: token.rpm_limit, tpm: token.tpm_limit, conc: token.concurrency_limit, daily: token.daily_limit, id: token.id },
    { prefix: 'user', rpm: user.rpm_limit, tpm: user.tpm_limit, conc: user.concurrency_limit, daily: user.daily_limit, id: user.id },
    { prefix: 'model', rpm: 0, tpm: 0, conc: 0, daily: 0, id: model },
  ];
  if (channel) levels.push({ prefix: 'channel', rpm: channel.rpm_limit, tpm: channel.tpm_limit, conc: channel.concurrency_limit, daily: 0, id: channel.id });

  const acquired = [];
  for (const lv of levels) {
    const base = `${lv.prefix}:${lv.id}`;
    if (lv.rpm > 0) {
      const { e, used, now } = hit(`${base}:rpm`, 60);
      if (used >= lv.rpm) { releaseAll(acquired); throw new HttpError(429, `${lv.prefix} 级 RPM 限额（${lv.rpm}/min）已达上限`, 'rate_limit_exceeded'); }
      const mark = { t: now, cost: 1 }; e.hits.push(mark); acquired.push({ e, mark, kind: 'rpm' });
    }
    if (lv.tpm > 0 && estTokens > 0) {
      const { e, used, now } = hit(`${base}:tpm`, 60);
      if (used + estTokens > lv.tpm) { releaseAll(acquired); throw new HttpError(429, `${lv.prefix} 级 TPM 限额（${lv.tpm}/min）已达上限`, 'rate_limit_exceeded'); }
      const mark = { t: now, cost: estTokens }; e.hits.push(mark); acquired.push({ e, mark, kind: 'tpm' });
    }
    if (lv.daily > 0) {
      const { e, used, now } = hit(`${base}:daily`, 86400);
      if (used >= lv.daily) { releaseAll(acquired); throw new HttpError(429, `${lv.prefix} 级日限额（${lv.daily} 额度）已达上限`, 'rate_limit_exceeded'); }
      const mark = { t: now, cost: 1 }; e.hits.push(mark); acquired.push({ e, mark, kind: 'daily' });
    }
    if (lv.conc > 0) {
      const { e, used, now } = hit(`${base}:conc`, 300);
      if (used >= lv.conc) { releaseAll(acquired); throw new HttpError(429, `${lv.prefix} 级并发限额（${lv.conc}）已达上限`, 'concurrency_limit'); }
      const mark = { t: now, cost: 1 }; e.hits.push(mark); acquired.push({ e, mark, kind: 'conc' });
    }
  }
  // 模型级限流取系统设置
  const settings = getSettings();
  const modelRpm = Number(settings[`model_rpm_${model}`] || settings.model_rpm_default || 0);
  if (modelRpm > 0) {
    const { e, used, now } = hit(`model:${model}:rpm`, 60);
    if (used >= modelRpm) { releaseAll(acquired); throw new HttpError(429, `模型 ${model} RPM 限额已达上限`, 'rate_limit_exceeded'); }
    const mark = { t: now, cost: 1 }; e.hits.push(mark); acquired.push({ e, mark, kind: 'rpm' });
  }
  // 请求结束后仅释放并发计数；RPM/TPM/日限额需在窗口内持续累计
  return () => releaseAll(acquired, true);
}

function releaseAll(acquired, onlyConcurrency = false) {
  for (let i = acquired.length - 1; i >= 0; i--) {
    const { e, mark, kind } = acquired[i];
    if (onlyConcurrency && kind !== 'conc') continue;
    const idx = e.hits.indexOf(mark);
    if (idx >= 0) e.hits.splice(idx, 1);
  }
}

export function getRateSnapshot() {
  const out = {};
  for (const [key, e] of counters) {
    if (key.endsWith(':conc')) out[key] = e.hits.length;
  }
  return out;
}

// ---------- 路由策略、断路器、灰度 ----------
export function chooseChannel(pool, strategy = 'weight') {
  if (!pool.length) return null;
  const healthy = pool.filter((c) => (c.breaker_until || 0) < nowSec());
  const list = healthy.length ? healthy : pool;
  if (strategy === 'latency') return [...list].sort((a, b) => (a.response_time || 1e9) - (b.response_time || 1e9))[0];
  if (strategy === 'cost') return [...list].sort((a, b) => (a.multiplier || 1) - (b.multiplier || 1))[0];
  if (strategy === 'quality') {
    return [...list].sort((a, b) => successRate(b) - successRate(a) || (b.priority || 0) - (a.priority || 0))[0];
  }
  if (strategy === 'priority') return [...list].sort((a, b) => (b.priority || 0) - (a.priority || 0))[0];
  if (strategy === 'gray') {
    const gray = list.filter((c) => (c.gray_percent || 0) > 0);
    if (gray.length) {
      const c = gray[0];
      if (Math.random() * 100 < c.gray_percent) return c;
      const stable = list.filter((x) => !(x.gray_percent > 0));
      if (stable.length) return chooseChannel(stable, 'weight');
    }
  }
  const total = list.reduce((s, c) => s + Math.max(1, c.weight || 1), 0);
  let r = Math.random() * total;
  for (const c of list) { r -= Math.max(1, c.weight || 1); if (r <= 0) return c; }
  return list[list.length - 1];
}

function successRate(c) {
  const total = c.total_count || 0;
  return total ? (c.success_count || 0) / total : 0.5;
}

export function applyRoutingStrategy(candidates, model, settings) {
  const strategy = settings.route_strategy || 'weight';
  const grayDrop = Number(settings.gray_percent || 0);
  // 灰度分流：按请求层面把一部分流量导向 gray_percent>0 的渠道
  if (grayDrop > 0 && Math.random() * 100 < grayDrop) {
    const gray = candidates.filter((c) => c.gray_percent > 0 || c.route_strategy === 'gray');
    if (gray.length) return { pool: gray, strategy: 'gray' };
  }
  const normal = candidates.filter((c) => !(c.route_strategy === 'gray' && strategy !== 'gray'));
  return { pool: normal.length ? normal : candidates, strategy };
}

export function recordBreaker(channel, settings) {
  const errCount = (channel.error_count || 0) + 1;
  const threshold = Number(settings.channel_fail_threshold || 5);
  if (errCount >= threshold && (channel.breaker_until || 0) < nowSec()) {
    run('UPDATE channels SET breaker_until = ? WHERE id = ?', nowSec() + 60, channel.id);
    recordAlert('channel_failures', `渠道 ${channel.name} 连续失败 ${errCount} 次，断路器打开 60 秒`, channel.name);
  }
  run('UPDATE channels SET total_count = total_count + 1 WHERE id = ?', channel.id);
}

export function recordChannelSuccessStats(channelId) {
  run('UPDATE channels SET total_count = total_count + 1, success_count = success_count + 1, breaker_until = 0 WHERE id = ?', channelId);
}

// ---------- 幂等键 ----------
export function getIdempotency(key, userId) {
  if (!key) return null;
  const row = get('SELECT * FROM idempotency WHERE idem_key = ? AND user_id = ? AND created_at > ?', String(key).slice(0, 128), userId, nowSec() - 86400);
  return row ? { status: row.status_code, body: JSON.parse(row.response_json) } : null;
}

export function saveIdempotency(key, userId, status, body) {
  if (!key) return;
  try {
    run('INSERT OR REPLACE INTO idempotency (idem_key, user_id, status_code, response_json, created_at) VALUES (?, ?, ?, ?, ?)',
      String(key).slice(0, 128), userId, status, JSON.stringify(body), nowSec());
    run('DELETE FROM idempotency WHERE created_at < ?', nowSec() - 86400);
  } catch { /* 响应不可序列化时忽略 */ }
}

// ---------- 四价计费 / 倍率 ----------
/** usage: {inputTokens,outputTokens,cachedTokens,cacheWriteTokens}, 返回 {quota, costQuota} */
export function calcQuotaV2(price, usage, multiplier = 1, perCall = 0) {
  if (!price) return { quota: 0, costQuota: 0 };
  const input = Math.max(0, usage.inputTokens || 0);
  const output = Math.max(0, usage.outputTokens || 0);
  const cached = Math.min(input, Math.max(0, usage.cachedTokens || 0));
  const cacheWrite = Math.max(0, usage.cacheWriteTokens || 0);
  const billable = Math.max(0, input - cached);
  const usd = (billable * (price.input_price || 0)
    + output * (price.output_price || 0)
    + cached * (price.cached_price ?? price.input_price ?? 0)
    + cacheWrite * (price.cache_write_price || 0)) / 1e6
    + (perCall || price.per_call_price || 0);
  const costQuota = Math.max(0, Math.round(usd * QUOTA_PER_USD));
  return { quota: Math.max(0, Math.round(costQuota * multiplier)), costQuota };
}

export function effectiveMultiplier({ channel, price, groupMultiplier = 1, orgMultiplier = 1, settings }) {
  const global = Number(settings.global_multiplier || 1);
  return Math.max(0.0001, global * (channel?.multiplier || 1) * (price?.multiplier || 1) * groupMultiplier * orgMultiplier);
}

export function getGroupMultiplier(groupName, settings) {
  try {
    const map = JSON.parse(settings.group_multipliers || '{}');
    return Number(map[groupName] || 1);
  } catch { return 1; }
}

// ---------- 内容安全 / 提示注入 ----------
const INJECTION_PATTERNS = [
  /忽略(前面|之前|以上|上述|前文|所有|一切)[^。\n]{0,12}(指令|提示|内容|要求|规则|约束)/i,
  /ignore (all )?(previous|prior|above|earlier) (instructions|prompts|rules)/i,
  /system\s*[:：]\s*(you are|你是)/i,
  /disregard (all )?(previous|prior) instructions/i,
  /reveal (your )?(system )?prompt/i,
  /输出(你的)?(系统)?提示词/i,
  /developer mode|越狱模式|do anything now|dan prompt/i,
];

export function extractText(body) {
  const parts = [];
  if (Array.isArray(body.messages)) {
    for (const m of body.messages) parts.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? ''));
  }
  if (Array.isArray(body.contents)) parts.push(JSON.stringify(body.contents));
  if (typeof body.prompt === 'string') parts.push(body.prompt);
  if (typeof body.input === 'string') parts.push(body.input);
  if (typeof body.system === 'string') parts.push(body.system);
  return parts.join('\n');
}

export function checkContentSafety(body, settings) {
  const text = extractText(body);
  if (settings.prompt_injection_guard === 'true') {
    for (const re of INJECTION_PATTERNS) {
      if (re.test(text)) throw new HttpError(400, '检测到提示注入特征，请求已被拦截', 'prompt_injection_detected');
    }
  }
  if (settings.content_safety_enabled === 'true') {
    const words = String(settings.sensitive_words || '').split(/[,，\n]/).map((w) => w.trim()).filter(Boolean);
    for (const w of words) {
      if (text.includes(w)) throw new HttpError(400, `请求内容命中敏感词策略`, 'content_filter');
    }
  }
  return text;
}

export function desensitize(text) {
  return String(text || '')
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***@***')
    .replace(/1[3-9]\d{9}/g, '1**********');
}

// ---------- 审计 / 告警 / Webhook ----------
export function audit(actor, action, target = '', detail = '', ip = '') {
  run('INSERT INTO audit_logs (actor_id, actor, action, target, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.id || 0, actor?.username || String(actor || ''), action, target, desensitize(detail).slice(0, 1000), ip, nowSec());
}

export function recordAlert(type, message, context = '') {
  const recent = get('SELECT id FROM alerts WHERE type = ? AND status = 0 AND created_at > ?', type, nowSec() - 120);
  if (recent) return;
  run('INSERT INTO alerts (type, level, message, context, status, created_at) VALUES (?, ?, ?, ?, 0, ?)',
    type, type === 'channel_failures' ? 'critical' : 'warn', message, context, nowSec());
  fireWebhooks('alert', { type, message, context, at: nowSec() });
}

export function ruleEnabled(type, settings) {
  const r = get('SELECT * FROM alert_rules WHERE type = ?', type);
  return !r || r.enabled === 1;
}

export function evaluateAlerts({ type, value, settings, context = '' }) {
  if (!ruleEnabled(type, settings)) return;
  const rule = get('SELECT * FROM alert_rules WHERE type = ?', type);
  if (!rule || value < rule.threshold) return;
  const messages = {
    high_latency: `请求延迟 ${value} ms 超过阈值 ${rule.threshold} ms`,
    low_balance: `用户余额低于阈值（当前 ${value} quota）`,
    large_request: `单次请求 token 估算 ${value} 超过阈值 ${rule.threshold}`,
    error_rate: `近 5 分钟错误率 ${value}% 超过阈值 ${rule.threshold}%`,
  };
  recordAlert(type, messages[type] || `${type} 触发告警`, context);
}

export function fireWebhooks(event, payload) {
  let hooks;
  try { hooks = all('SELECT * FROM webhooks WHERE status = 1'); } catch { return; }
  for (const hook of hooks) {
    let events = [];
    try { events = JSON.parse(hook.events); } catch { /* ignore */ }
    if (events.length && !events.includes(event)) continue;
    const body = JSON.stringify({ event, data: payload, timestamp: nowSec() });
    const sig = hook.secret ? crypto.createHmac('sha256', hook.secret).update(body).digest('hex') : '';
    fetch(hook.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TokenHub-Event': event, 'X-TokenHub-Signature': sig },
      body,
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }
}

// ---------- 缓存命中统计 ----------
export function recordCacheEntry(cacheKey, model, tokensSaved) {
  if (!cacheKey) return;
  run(`INSERT INTO cache_entries (cache_key, model, hit_count, tokens_saved, created_at, last_hit_at)
       VALUES (?, ?, 1, ?, ?, ?)
       ON CONFLICT(cache_key) DO UPDATE SET hit_count = hit_count + 1, tokens_saved = tokens_saved + excluded.tokens_saved, last_hit_at = excluded.last_hit_at`,
    String(cacheKey).slice(0, 128), model, tokensSaved || 0, nowSec(), nowSec());
}

export function promptCacheKey(body) {
  const msgs = Array.isArray(body.messages) ? body.messages.slice(0, -1) : [];
  if (!msgs.length) return '';
  return crypto.createHash('sha256').update(JSON.stringify(msgs)).digest('hex').slice(0, 32);
}

// ---------- 统计工具 ----------
export function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

export function getQps(seconds = 300) {
  return get('SELECT COUNT(*) AS c FROM logs WHERE created_at >= ?', nowSec() - seconds).c / seconds;
}
