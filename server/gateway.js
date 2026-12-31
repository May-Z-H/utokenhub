import { get, all, run, jsonParse, getSettings } from './db.js';
import { authenticateApiKey } from './auth.js';
import {
  buildUpstreamRequest, channelModels, channelMapping, mapModel,
  upstreamFormatOf, transformResponse, parseUsage, transformStreamLine,
  accumulateUsage, formatSse, lineToJson,
} from './providers.js';
import {
  validateParams, checkRateLimits, chooseChannel, applyRoutingStrategy,
  recordBreaker, recordChannelSuccessStats, getIdempotency, saveIdempotency,
  calcQuotaV2, effectiveMultiplier, getGroupMultiplier, checkContentSafety,
  evaluateAlerts, recordAlert, recordCacheEntry, promptCacheKey,
  desensitize, extractText,
} from './platform.js';
import { HttpError, sendJson, getClientIp, nowSec, fetchWithTimeout, parseBody } from './utils.js';

function ipAllowed(ip, whitelist) {
  if (!whitelist || whitelist.length === 0) return true;
  if (!ip) return false;
  const cleanIp = ip.replace(/^::ffff:/, '');
  return whitelist.some((rule) => matchIpRule(cleanIp, rule.trim()));
}

function matchIpRule(ip, rule) {
  if (!rule) return false;
  if (rule === '*') return true;
  if (rule.includes('/')) {
    const [base, bitsStr] = rule.split('/');
    const bits = Number(bitsStr);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const ipNum = ipv4ToInt(ip);
    const baseNum = ipv4ToInt(base);
    if (ipNum === null || baseNum === null) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (ipNum & mask) === (baseNum & mask);
  }
  if (rule.includes('*')) {
    const regex = new RegExp('^' + rule.split('*').map(escapeRegex).join('.*') + '$');
    return regex.test(ip);
  }
  return ip === rule;
}

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    num = ((num << 8) | n) >>> 0;
  }
  return num;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function calcQuota(price, inputTokens, outputTokens, cachedTokens = 0, cacheWriteTokens = 0, multiplier = 1) {
  return calcQuotaV2(price, {
    inputTokens, outputTokens, cachedTokens, cacheWriteTokens,
  }, multiplier).quota;
}

function estimateInputTokens(body) {
  let text = extractText(body);
  if (!text) text = JSON.stringify(body);
  return Math.max(1, Math.ceil(Buffer.byteLength(text, 'utf8') / 2.5));
}

function selectChannels(model, settings) {
  const threshold = Number(settings.channel_fail_threshold || 5);
  const rows = all(`SELECT * FROM channels WHERE status = 1 AND (error_count < ? OR auto_disable = 0)`, threshold);
  const candidates = [];
  for (const ch of rows) {
    const mapping = channelMapping(ch);
    const models = channelModels(ch);
    if (models.includes(model) || Object.prototype.hasOwnProperty.call(mapping, model)) candidates.push(ch);
  }
  candidates.sort((a, b) => b.priority - a.priority || a.id - b.id);
  return candidates;
}

function recordChannelSuccess(channelId, latencyMs) {
  if (!channelId) return;
  run('UPDATE channels SET error_count = 0, response_time = ?, last_check_at = ?, last_error = NULL, updated_at = ? WHERE id = ?',
    latencyMs, nowSec(), nowSec(), channelId);
  recordChannelSuccessStats(channelId);
}

function recordChannelFailure(channel, message, settings) {
  if (!channel) return;
  const errCount = (channel.error_count || 0) + 1;
  const threshold = Number(settings.channel_fail_threshold || 5);
  const shouldDisable = settings.auto_disable_channel === 'true' && channel.auto_disable === 1 && errCount >= threshold;
  run(`UPDATE channels SET error_count = ?, last_error = ?, last_check_at = ?, status = ?, updated_at = ? WHERE id = ?`,
    errCount, String(message).slice(0, 500), nowSec(), shouldDisable ? 0 : 1, nowSec(), channel.id);
  recordBreaker({ ...channel, error_count: errCount }, settings);
  if (shouldDisable) console.warn(`[channel] #${channel.id} ${channel.name} 连续失败 ${errCount} 次，已自动禁用`);
}

function writeLog(entry) {
  run(
    `INSERT INTO logs (user_id, token_id, channel_id, channel_name, model, request_type, input_tokens, output_tokens,
      cached_tokens, cache_write_tokens, quota, cost_quota, latency_ms, ttft_ms, retries, status_code, upstream_status,
      error_message, ip, tag, idempotency_key, org_id, project_id, cache_hit, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.user_id, entry.token_id, entry.channel_id || null, entry.channel_name || null, entry.model, entry.request_type,
    entry.input_tokens || 0, entry.output_tokens || 0, entry.cached_tokens || 0, entry.cache_write_tokens || 0,
    entry.quota || 0, entry.cost_quota || 0, entry.latency_ms || 0, entry.ttft_ms || 0, entry.retries || 0,
    entry.status_code || 0, entry.upstream_status || 0,
    entry.error_message ? (getSettings().log_desensitize === 'true' ? desensitize(entry.error_message) : String(entry.error_message)).slice(0, 1000) : null,
    entry.ip || '', entry.tag || '', entry.idempotency_key || '', entry.org_id || 0, entry.project_id || 0,
    entry.cache_hit ? 1 : 0, nowSec()
  );
}

export async function handleGateway(req, res, url) {
  const pathname = url.pathname;
  const settings = getSettings();
  const ip = getClientIp(req);

  if (pathname === '/v1/models' && req.method === 'GET') {
    const auth = authenticateApiKey(req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim() : '');
    if (auth.error) throw new HttpError(401, auth.error, 'invalid_api_key');
    const models = new Set();
    for (const ch of all('SELECT models FROM channels WHERE status = 1')) {
      for (const m of jsonParse(ch.models, [])) models.add(m);
    }
    return sendJson(res, 200, {
      object: 'list',
      data: [...models].sort().map((id) => ({ id, object: 'model', created: nowSec(), owned_by: 'tokenhub' })),
    });
  }

  let clientFormat = 'openai';
  let requestType = 'chat/completions';
  let model = '';
  let body = {};
  let isGeminiStream = false;

  if (pathname === '/v1/chat/completions' && req.method === 'POST') {
    requestType = 'chat/completions';
  } else if (pathname === '/v1/completions' && req.method === 'POST') {
    requestType = 'completions';
  } else if (pathname === '/v1/embeddings' && req.method === 'POST') {
    requestType = 'embeddings';
  } else if (pathname === '/v1/messages' && req.method === 'POST') {
    requestType = 'messages';
    clientFormat = 'anthropic';
  } else if (pathname.startsWith('/v1beta/models/') && req.method === 'POST') {
    clientFormat = 'gemini';
    const m = pathname.match(/^\/v1beta\/models\/([^:]+):(streamGenerateContent|generateContent)$/);
    if (!m) throw new HttpError(404, '未知的 Gemini 接口');
    model = decodeURIComponent(m[1]);
    isGeminiStream = m[2] === 'streamGenerateContent';
    requestType = 'generateContent';
  } else {
    throw new HttpError(404, `未知的接口: ${pathname}`, 'not_found');
  }

  body = await parseBody(req);
  if (isGeminiStream) body.stream = true;
  if (clientFormat !== 'gemini') model = String(body.model || '').trim();
  if (!model) throw new HttpError(400, '缺少 model 参数', 'invalid_request');

  const apiKey = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : (req.headers['x-api-key'] || '');
  const auth = authenticateApiKey(apiKey || (clientFormat === 'gemini' ? req.headers['x-goog-api-key'] : ''));
  if (auth.error) throw new HttpError(401, auth.error, 'invalid_api_key');
  const { token, user } = auth;

  // 参数白名单 / 结构化输出校验：不静默吞参数
  validateParams(body, clientFormat);
  // 内容安全与提示注入防护
  checkContentSafety(body, settings);

  const modelLimits = jsonParse(token.model_limits, []);
  if (modelLimits.length && !modelLimits.includes(model)) throw new HttpError(403, `Token 无权访问模型 ${model}`, 'model_not_allowed');
  if (!ipAllowed(ip, jsonParse(token.ip_whitelist, []))) throw new HttpError(403, '来源 IP 不在 Token 白名单内', 'ip_not_allowed');

  const price = get('SELECT * FROM model_prices WHERE model = ? AND enabled = 1', model);
  if (!price) throw new HttpError(400, `模型 ${model} 未配置定价，请联系管理员在「模型定价」中添加`, 'model_not_priced');

  const stream = Boolean(body.stream) || isGeminiStream;
  const estInput = estimateInputTokens(body);
  const estOutput = Math.min(Number(body.max_tokens || body.max_completion_tokens || 1024), 8192);
  const idemKey = settings.idempotency_enabled === 'true' ? (req.headers['idempotency-key'] || '') : '';
  if (idemKey) {
    const cached = getIdempotency(idemKey, user.id);
    if (cached) return sendJson(res, cached.status, cached.body);
  }

  const releaseLimits = checkRateLimits({ user, token, model, estTokens: estInput + estOutput });
  const candidates = selectChannels(model, settings);
  const { pool, strategy } = applyRoutingStrategy(candidates, model, settings);
  if (!pool.length) {
    releaseLimits();
    writeLog({ user_id: user.id, token_id: token.id, model, request_type: requestType, status_code: 404, error_message: '无可用渠道', ip });
    throw new HttpError(404, `模型 ${model} 暂无可用渠道`, 'no_channel');
  }

  const groupMultiplier = getGroupMultiplier('default', settings);
  const multiplier = effectiveMultiplier({ channel: pool[0], price, groupMultiplier, settings });
  const estimated = calcQuotaV2(price, { inputTokens: estInput, outputTokens: estOutput }, multiplier, price.per_call_price).quota;
  const remainingUser = user.quota + (user.gift_quota || 0);
  const remainingToken = token.quota < 0 ? Infinity : token.quota;
  const reserve = Math.min(estimated, Math.max(0, Math.min(remainingUser, remainingToken)));
  if (reserve <= 0) {
    releaseLimits();
    writeLog({ user_id: user.id, token_id: token.id, model, request_type: requestType, status_code: 402, error_message: '额度不足', ip });
    throw new HttpError(402, '余额不足，请先充值或联系管理员', 'insufficient_quota');
  }
  consumeQuota(user.id, reserve);
  if (token.quota >= 0) run('UPDATE tokens SET quota = quota - ? WHERE id = ?', reserve, token.id);

  const maxRetries = Math.max(1, Number(settings.max_retries || 3));
  const attempts = [];
  const usedChannelIds = new Set();
  const startedAt = Date.now();
  let lastError = '上游请求失败';
  let lastStatus = 502;
  let lastBody = null;
  let success = false;
  let finalChannel = null;
  let usageState = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  let ttftMs = 0;

  try {
    for (let attempt = 0; attempt < Math.min(maxRetries, pool.length); attempt++) {
      const remaining = pool.filter((c) => !usedChannelIds.has(c.id) && (c.breaker_until || 0) < nowSec());
      const topPriority = remaining.length ? Math.max(...remaining.map((c) => c.priority || 0)) : 0;
      const tier = remaining.filter((c) => (c.priority || 0) === topPriority);
      const channel = chooseChannel(tier.length ? tier : remaining, strategy);
      if (!channel) break;
      usedChannelIds.add(channel.id);

      const upstreamModel = mapModel(channel, model);
      const upstreamFormat = upstreamFormatOf(channel);
      let upstreamReq;
      try {
        upstreamReq = buildUpstreamRequest(channel, requestType, body, upstreamModel, clientFormat);
      } catch (e) {
        lastError = e.message;
        attempts.push({ channel: channel.name, error: e.message });
        continue;
      }

      const controller = new AbortController();
      const onClose = () => { if (!res.writableEnded) controller.abort(); };
      res.on('close', onClose);
      const channelTimeout = Number(channel.timeout_ms || 0)
        || (stream ? Number(settings.streaming_timeout_ms || 300000) : Number(settings.request_timeout_ms || 120000));

      let upstreamRes;
      try {
        upstreamRes = await fetchWithTimeout(upstreamReq.url, {
          method: 'POST', headers: upstreamReq.headers, body: upstreamReq.body, signal: controller.signal,
        }, channelTimeout);
      } catch (e) {
        lastError = `连接渠道 ${channel.name} 失败: ${e.message}`;
        lastStatus = 502;
        attempts.push({ channel: channel.name, error: lastError });
        recordChannelFailure(channel, lastError, settings);
        res.off('close', onClose);
        continue;
      }

      if (!upstreamRes.ok) {
        const errText = (await upstreamRes.text().catch(() => '')).slice(0, 4000);
        let msg = errText;
        try { msg = JSON.parse(errText)?.error?.message || errText; } catch { /* keep raw */ }
        lastStatus = upstreamRes.status;
        lastError = msg || upstreamRes.statusText;
        lastBody = tryParse(errText);
        attempts.push({ channel: channel.name, error: lastError });
        recordChannelFailure(channel, lastError, settings);
        res.off('close', onClose);
        // 上游 4xx 原样回传（429 可换渠道重试）
        if (upstreamRes.status >= 400 && upstreamRes.status < 500 && upstreamRes.status !== 429) break;
        continue;
      }

      success = true;
      finalChannel = channel;
      usageState = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, ttftMs: 0 };
      try {
        if (stream && upstreamRes.body) {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache', Connection: 'keep-alive',
            'X-TokenHub-Channel': encodeURIComponent(channel.name),
            'X-TokenHub-Request-Id': `req_${startedAt}`,
          });
          const heartbeat = startHeartbeat(res, Number(settings.heartbeat_interval_ms || 15000), clientFormat);
          try {
            await pumpStream(upstreamRes.body, res, upstreamFormat, clientFormat, usageState, model, body);
          } finally { clearInterval(heartbeat); }
        } else {
          const raw = await upstreamRes.text();
          let json;
          try { json = JSON.parse(raw); } catch {
            res.off('close', onClose);
            throw new HttpError(502, `渠道 ${channel.name} 返回了非 JSON 响应: ${raw.slice(0, 200)}`);
          }
          accumulateUsage(usageState, parseUsage(upstreamFormat, json));
          const converted = transformResponse(upstreamFormat, clientFormat, json, model, requestType);
          sendJson(res, 200, converted);
          saveIdempotency(idemKey, user.id, 200, converted);
        }
        recordChannelSuccess(channel.id, Date.now() - startedAt);
      } catch (e) {
        if (!res.headersSent) {
          lastStatus = 502; lastError = `处理渠道 ${channel.name} 响应失败: ${e.message}`;
          success = false; attempts.push({ channel: channel.name, error: lastError });
          recordChannelFailure(channel, lastError, settings);
        } else {
          console.error('[gateway] 流式传输中断:', e.message);
        }
      } finally { res.off('close', onClose); }

      if (success) {
        ttftMs = usageState.ttftMs || 0;
        settleQuota(user, token, price, reserve, usageState, multiplier, finalChannel, settings);
        writeLog({
          user_id: user.id, token_id: token.id, channel_id: channel.id, channel_name: channel.name,
          model, request_type: requestType,
          input_tokens: usageState.inputTokens, output_tokens: usageState.outputTokens,
          cached_tokens: usageState.cachedTokens, cache_write_tokens: usageState.cacheWriteTokens,
          quota: calcQuotaV2(price, usageState, multiplier, price.per_call_price).quota,
          cost_quota: calcQuotaV2(price, usageState, 1, price.per_call_price).costQuota,
          latency_ms: Date.now() - startedAt, ttft_ms: ttftMs, retries: attempts.length,
          status_code: 200, ip, tag: token.tag || '', idempotency_key: idemKey,
          org_id: user.org_id || 0, project_id: token.project_id || 0,
          cache_hit: usageState.cachedTokens > 0,
        });
        if (usageState.cachedTokens > 0) recordCacheEntry(promptCacheKey(body), model, usageState.cachedTokens);
        afterRequest({ user, token, model, latency: Date.now() - startedAt, tokens: usageState.inputTokens + usageState.outputTokens, settings });
        return;
      }
    }
  } finally {
    releaseLimits();
  }

  // 全部失败：归还预扣额度；4xx 原样回传
  consumeQuota(user.id, -reserve);
  if (token.quota >= 0) run('UPDATE tokens SET quota = quota + ? WHERE id = ?', reserve, token.id);
  writeLog({
    user_id: user.id, token_id: token.id, model, request_type: requestType,
    status_code: lastStatus, upstream_status: lastStatus, error_message: lastError,
    latency_ms: Date.now() - startedAt, retries: attempts.length, ip,
    tag: token.tag || '', idempotency_key: idemKey, org_id: user.org_id || 0, project_id: token.project_id || 0,
  });
  if (lastBody && lastStatus >= 400 && lastStatus < 500) {
    return sendJson(res, lastStatus, { ...lastBody, tokenhub: { attempted: attempts.length, upstream_status: lastStatus } });
  }
  throw new HttpError(lastStatus, `上游渠道调用失败: ${lastError}${attempts.length > 1 ? `（已尝试 ${attempts.length} 个渠道）` : ''}`, 'upstream_error');
}

function tryParse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** 优先消耗赠送金，再消耗现金余额 */
function consumeQuota(userId, amount) {
  if (amount === 0) return;
  const u = get('SELECT gift_quota, quota FROM users WHERE id = ?', userId);
  if (!u) return;
  if (amount > 0) {
    const fromGift = Math.min(u.gift_quota, amount);
    run('UPDATE users SET gift_quota = gift_quota - ?, quota = quota - ? WHERE id = ?', fromGift, amount - fromGift, userId);
  } else {
    const back = -amount;
    run('UPDATE users SET quota = quota + ? WHERE id = ?', back, userId);
  }
}

function settleQuota(user, token, price, reserve, usage, multiplier, channel, settings) {
  const { quota: actual, costQuota } = calcQuotaV2(price, usage, multiplier, price.per_call_price);
  const diff = actual - reserve;
  if (diff > 0) {
    consumeQuota(user.id, diff);
    if (token.quota >= 0) run('UPDATE tokens SET quota = quota - ?, used_quota = used_quota + ? WHERE id = ?', diff, actual, token.id);
    else run('UPDATE tokens SET used_quota = used_quota + ? WHERE id = ?', actual, token.id);
  } else {
    consumeQuota(user.id, diff);
    if (token.quota >= 0) run('UPDATE tokens SET quota = quota + ?, used_quota = used_quota + ? WHERE id = ?', -diff, actual, token.id);
    else run('UPDATE tokens SET used_quota = used_quota + ? WHERE id = ?', actual, token.id);
  }
  run('UPDATE users SET used_quota = used_quota + ? WHERE id = ?', actual, user.id);
  // 月度订阅池消耗
  const sub = get('SELECT * FROM subscriptions WHERE user_id = ? AND status = 1 AND expires_at > ? ORDER BY id DESC LIMIT 1', user.id, nowSec());
  if (sub) run('UPDATE subscriptions SET used_pool = used_pool + ? WHERE id = ?', actual, sub.id);
}

function afterRequest({ user, token, model, latency, tokens, settings }) {
  evaluateAlerts({ type: 'high_latency', value: latency, settings, context: model });
  evaluateAlerts({ type: 'large_request', value: tokens, settings, context: `${model}/${user.username}` });
  const fresh = get('SELECT quota, gift_quota FROM users WHERE id = ?', user.id);
  evaluateAlerts({ type: 'low_balance', value: (fresh?.quota || 0) + (fresh?.gift_quota || 0), settings, context: user.username });
  const recent = all('SELECT status_code FROM logs WHERE created_at > ?', nowSec() - 300);
  if (recent.length >= 5) {
    const errRate = recent.filter((x) => x.status_code !== 200).length / recent.length * 100;
    evaluateAlerts({ type: 'error_rate', value: errRate, settings });
  }
  if ((fresh?.quota || 0) + (fresh?.gift_quota || 0) < Number(settings.default_user_quota || 0) * 0.1) {
    recordAlert('low_balance', `用户 ${user.username} 余额不足，请及时充值`, String(fresh?.quota || 0));
  }
}

function startHeartbeat(res, intervalMs, clientFormat) {
  if (!intervalMs || intervalMs < 1000) return null;
  return setInterval(() => {
    if (res.writableEnded) return;
    try { res.write(clientFormat === 'anthropic' ? ': heartbeat\n\n' : ': tokenhub-heartbeat\n\n'); } catch { /* ignore */ }
  }, intervalMs);
}

async function pumpStream(upstreamBody, res, upstreamFormat, clientFormat, usageState, model, requestBody) {
  const reader = upstreamBody.getReader();
  const decoder = new TextDecoder();
  const needConvert = upstreamFormat !== clientFormat;
  const startedAt = Date.now();
  let buffer = '';
  let emittedBytes = 0;
  let finished = false;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      buffer += chunk;

      if (!needConvert) {
        res.write(value);
        emittedBytes += value.length;
        if (!usageState.ttftMs && hasContent(chunk, upstreamFormat)) usageState.ttftMs = Date.now() - startedAt;
        let idx;
        while ((idx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, idx).replace(/\r$/, '');
          buffer = buffer.slice(idx + 1);
          const payload = lineToJson(line);
          if (payload) accumulateUsage(usageState, parseUsage(upstreamFormat, payload));
          if (line.includes('[DONE]')) finished = true;
        }
        continue;
      }

      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        const out = transformStreamLine(upstreamFormat, clientFormat, line, usageState, model);
        if (out) {
          res.write(clientFormat === 'anthropic' && upstreamFormat === 'openai' ? out : out + '\n');
          emittedBytes += Buffer.byteLength(out);
          if (!usageState.ttftMs && hasContent(out, clientFormat)) usageState.ttftMs = Date.now() - startedAt;
          if (out.includes('data: [DONE]')) finished = true;
        }
      }
    }
    if (buffer.trim()) {
      if (!needConvert) {
        const payload = lineToJson(buffer);
        if (payload) accumulateUsage(usageState, parseUsage(upstreamFormat, payload));
      } else {
        const out = transformStreamLine(upstreamFormat, clientFormat, buffer, usageState, model);
        if (out) res.write(clientFormat === 'anthropic' && upstreamFormat === 'openai' ? out : out + '\n');
      }
    }
    if (needConvert && clientFormat === 'anthropic' && !finished) {
      res.write(`event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: usageState.outputTokens } })}\n\n`);
      res.write(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
    }
    if (needConvert && clientFormat !== 'anthropic' && !finished) {
      res.write(formatSse({ id: `chatcmpl-${Date.now()}`, object: 'chat.completion.chunk', created: nowSec(), model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: {
        prompt_tokens: usageState.inputTokens, completion_tokens: usageState.outputTokens, total_tokens: usageState.inputTokens + usageState.outputTokens,
      } }));
      res.write('data: [DONE]\n\n');
    }
    if (usageState.inputTokens === 0) usageState.inputTokens = estimateInputTokens(requestBody);
    if (usageState.outputTokens === 0 && emittedBytes > 0) usageState.outputTokens = Math.max(1, Math.ceil(emittedBytes / 3));
  } finally {
    reader.releaseLock();
    if (!res.writableEnded) res.end();
  }
}

function hasContent(text, format) {
  if (format === 'anthropic') return text.includes('text_delta');
  if (format === 'gemini') return text.includes('"text"');
  return text.includes('"content"') || text.includes('"delta"');
}
