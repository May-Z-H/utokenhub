import crypto from 'node:crypto';
import { get, all, run, getSettings, jsonParse } from './db.js';
import { authenticateApiKey } from './auth.js';
import { PROVIDERS } from './config.js';
import { channelModels, channelMapping, mapModel } from './providers.js';
import { calcQuotaV2, effectiveMultiplier, getGroupMultiplier, checkRateLimits, fireWebhooks, audit } from './platform.js';
import { HttpError, sendJson, parseBody, getClientIp, nowSec, fetchWithTimeout } from './utils.js';

const FILE_ID_PREFIX = 'file-';
const TASK_ID_PREFIX = 'cgt-';

function newId(prefix) {
  return prefix + crypto.randomBytes(12).toString('hex');
}

function baseOf(channel) {
  return String(channel.base_url || '').replace(/\/+$/, '');
}

function authHeaders(channel) {
  const p = PROVIDERS[channel.type] || PROVIDERS.custom;
  if (p.adapter === 'anthropic') return { 'x-api-key': channel.api_key, 'anthropic-version': '2023-06-01' };
  if (p.adapter === 'gemini') return { 'x-goog-api-key': channel.api_key };
  if (channel.type === 'azure') return { 'api-key': channel.api_key };
  return { Authorization: `Bearer ${channel.api_key}` };
}

export function pickChannelForModel(model, type = null) {
  const rows = all('SELECT * FROM channels WHERE status = 1 ORDER BY priority DESC, id DESC');
  for (const ch of rows) {
    const models = channelModels(ch);
    const mapping = channelMapping(ch);
    if (models.includes(model) || Object.prototype.hasOwnProperty.call(mapping, model)) return ch;
  }
  if (type) {
    const price = get('SELECT model FROM model_prices WHERE model_type = ? AND enabled = 1 LIMIT 1', type);
    if (price) return pickChannelForModel(price.model);
  }
  return null;
}

/** 把 ms://<file_id> 引用替换为上游 file_id，必要时先上传到上游 */
export async function resolveMediaRefs(body, channel) {
  const seen = new Map();
  const walk = async (node) => {
    if (typeof node === 'string') {
      if (!node.startsWith('ms://')) return node;
      const id = node.slice(5);
      if (seen.has(id)) return seen.get(id);
      const f = get('SELECT * FROM files WHERE file_id = ?', id);
      if (!f) throw new HttpError(400, `ms:// 引用的文件不存在: ${id}`, 'invalid_request');
      let upstreamId = f.upstream_file_id;
      if (!upstreamId) {
        upstreamId = await uploadFileToUpstream(f, channel);
        run('UPDATE files SET upstream_file_id = ? WHERE id = ?', upstreamId, f.id);
      }
      seen.set(id, upstreamId);
      return upstreamId;
    }
    if (Array.isArray(node)) return Promise.all(node.map(walk));
    if (node && typeof node === 'object') {
      for (const k of Object.keys(node)) node[k] = await walk(node[k]);
    }
    return node;
  };
  return walk(body);
}

async function uploadFileToUpstream(file, channel) {
  if (!file.content_base64) return file.file_id;
  const form = new FormData();
  const bytes = Buffer.from(file.content_base64, 'base64');
  form.append('file', new Blob([bytes], { type: file.mime || 'application/octet-stream' }), file.filename);
  form.append('purpose', 'user_data');
  const res = await fetchWithTimeout(`${baseOf(channel)}/files`, {
    method: 'POST', headers: authHeaders(channel), body: form,
  }, 60000);
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, `上传文件到上游失败: ${text.slice(0, 300)}`, 'upstream_error');
  try { return JSON.parse(text).id || file.file_id; } catch { return file.file_id; }
}

export async function handleMultimodal(req, res, url) {
  const p = url.pathname;
  const isMultimodal = p === '/v1/files' || p.startsWith('/v1/files/')
    || p === '/v1/images/generations' || p.startsWith('/v1/audio/')
    || p === '/v1/videos/generations' || p.startsWith('/v1/tasks');
  if (!isMultimodal) return false;

  const settings = getSettings();
  const ip = getClientIp(req);
  const apiKey = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim() : (req.headers['x-api-key'] || '');
  const auth = authenticateApiKey(apiKey);
  if (auth.error) throw new HttpError(401, auth.error, 'invalid_api_key');
  const { token, user } = auth;

  // ---------- 文件上传 ----------
  if (p === '/v1/files' && req.method === 'POST') {
    const b = await parseBody(req, 60 * 1024 * 1024);
    const content = b.content_base64 || b.content || '';
    if (!content) throw new HttpError(400, '请提供 content_base64（base64 文件内容）', 'invalid_request');
    const fileId = newId(FILE_ID_PREFIX);
    const bytes = Buffer.from(String(content).replace(/^data:[^,]+,/, ''), 'base64');
    run(`INSERT INTO files (file_id, user_id, filename, mime, size, url, content_base64, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      fileId, user.id, String(b.filename || 'upload.bin'), String(b.mime || ''), bytes.length,
      `ms://${fileId}`, settings.store_request_content === 'true' ? String(content).slice(0, 8 * 1024 * 1024) : null, nowSec());
    audit(user, 'file.upload', fileId, `${b.filename} (${bytes.length}B)`, ip);
    return sendJson(res, 200, {
      id: fileId, object: 'file', bytes: bytes.length, filename: b.filename || 'upload.bin',
      purpose: b.purpose || 'user_data', ms_uri: `ms://${fileId}`, created_at: nowSec(),
    });
  }

  const fileMatch = p.match(/^\/v1\/files\/([^/]+)(?:\/(content))?$/);
  if (fileMatch && req.method === 'GET') {
    const f = get('SELECT * FROM files WHERE file_id = ? AND user_id = ?', decodeURIComponent(fileMatch[1]), user.id);
    if (!f) throw new HttpError(404, '文件不存在', 'not_found');
    if (fileMatch[2] === 'content') {
      if (!f.content_base64) throw new HttpError(404, '文件内容未落盘（store_request_content=false）', 'not_found');
      const buf = Buffer.from(f.content_base64, 'base64');
      res.writeHead(200, { 'Content-Type': f.mime || 'application/octet-stream', 'Content-Length': buf.length });
      return res.end(buf);
    }
    return sendJson(res, 200, { id: f.file_id, object: 'file', bytes: f.size, filename: f.filename, ms_uri: `ms://${f.file_id}`, upstream_file_id: f.upstream_file_id || null });
  }

  // ---------- 任务中心 ----------
  if (p === '/v1/tasks' && req.method === 'GET') {
    const rows = all('SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 50', user.id);
    return sendJson(res, 200, { object: 'list', data: rows.map(formatTask) });
  }
  const taskMatch = p.match(/^\/v1\/tasks\/([^/]+)(?:\/(cancel))?$/);
  if (taskMatch) {
    const t = get('SELECT * FROM tasks WHERE task_id = ? AND user_id = ?', decodeURIComponent(taskMatch[1]), user.id);
    if (!t) throw new HttpError(404, '任务不存在', 'task_not_found');
    if (taskMatch[2] === 'cancel' && req.method === 'POST') {
      if (!['pending', 'running'].includes(t.status)) throw new HttpError(400, '任务已结束，无法取消');
      run('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?', 'cancelled', nowSec(), t.id);
      return sendJson(res, 200, formatTask({ ...t, status: 'cancelled' }));
    }
    if (req.method === 'GET') return sendJson(res, 200, formatTask(t));
    throw new HttpError(405, '不支持的方法');
  }

  // ---------- 图片 / 音频 / 视频生成与转录 ----------
  if (req.method !== 'POST') throw new HttpError(405, '不支持的方法');
  const body = await parseBody(req, 60 * 1024 * 1024);
  const model = String(body.model || '').trim();
  if (!model) throw new HttpError(400, '缺少 model 参数', 'invalid_request');
  const modelLimits = jsonParse(token.model_limits, []);
  if (modelLimits.length && !modelLimits.includes(model)) throw new HttpError(403, `Token 无权访问模型 ${model}`, 'model_not_allowed');
  const price = get('SELECT * FROM model_prices WHERE model = ? AND enabled = 1', model);
  if (!price) throw new HttpError(400, `模型 ${model} 未配置定价`, 'model_not_priced');
  const channel = pickChannelForModel(model);
  if (!channel) throw new HttpError(404, `模型 ${model} 暂无可用渠道`, 'no_channel');

  const release = checkRateLimits({ user, token, model, estTokens: 0, channel });
  try {
    const multiplier = effectiveMultiplier({ channel, price, groupMultiplier: getGroupMultiplier(channel.group_name, settings), settings });
    const { quota, costQuota } = calcQuotaV2(price, {}, multiplier, price.per_call_price);
    const remaining = (user.quota || 0) + (user.gift_quota || 0);
    if (remaining < quota) throw new HttpError(402, '余额不足', 'insufficient_quota');

    const targetModel = mapModel(channel, model);
    const payload = await resolveMediaRefs({ ...body, model: targetModel }, channel);
    const endpoint = p.replace(/^\/v1\//, '');
    const asyncMode = Boolean(body.async || body.background) || endpoint === 'videos/generations';

    if (asyncMode) {
      const taskId = newId(TASK_ID_PREFIX);
      run(`INSERT INTO tasks (task_id, user_id, token_id, model, type, status, progress, request_json, callback_url, quota, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?, ?)`,
        taskId, user.id, token.id, model, endpoint, JSON.stringify(payload).slice(0, 20000),
        String(body.callback_url || ''), quota, nowSec(), nowSec());
      setImmediate(() => runTask(taskId, channel, endpoint, payload, user, token, price, quota, costQuota, settings).catch((e) => console.error('[task]', e.message)));
      audit(user, 'task.create', taskId, `${endpoint} ${model}`, ip);
      return sendJson(res, 202, {
        task_id: taskId, status: 'pending', model, type: endpoint,
        poll_url: `/v1/tasks/${taskId}`, created: nowSec(),
      });
    }

    const resp = await callUpstream(channel, endpoint, payload, settings);
    charge(user, token, price, quota, costQuota, model, endpoint, token.id, ip);
    audit(user, 'multimodal.call', model, endpoint, ip);
    if (resp.binary) {
      res.writeHead(200, { 'Content-Type': resp.contentType, 'Content-Length': resp.buffer.length });
      return res.end(resp.buffer);
    }
    return sendJson(res, 200, resp.json);
  } finally {
    release();
  }
}

function formatTask(t) {
  return {
    task_id: t.task_id, model: t.model, type: t.type, status: t.status, progress: t.progress,
    result: t.result_json ? JSON.parse(t.result_json) : null, error: t.error,
    created_at: t.created_at, updated_at: t.updated_at, finished_at: t.finished_at,
    quota_usd: t.quota / 1e6,
  };
}

async function callUpstream(channel, endpoint, payload, settings, timeout, method = 'POST') {
  const res = await fetchWithTimeout(`${baseOf(channel)}/${endpoint}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders(channel) },
    body: method === 'POST' ? JSON.stringify(payload) : undefined,
  }, timeout || Number(channel.timeout_ms || 0) || Number(settings.request_timeout_ms || 120000));
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('audio/') || ct.includes('video/') || ct.includes('application/octet-stream')) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok) throw new HttpError(res.status, `上游返回错误: ${buf.toString('utf8').slice(0, 300)}`, 'upstream_error');
    return { binary: true, buffer: buf, contentType: ct };
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch {
    throw new HttpError(res.ok ? 502 : res.status, `上游返回非 JSON: ${text.slice(0, 300)}`, 'upstream_error');
  }
  if (!res.ok) {
    const err = new HttpError(res.status, json?.error?.message || text.slice(0, 300), 'upstream_error');
    err.body = json;
    throw err;
  }
  return { json };
}

function charge(user, token, price, quota, costQuota, model, endpoint, tokenId, ip) {
  run('UPDATE users SET quota = quota - ?, used_quota = used_quota + ? WHERE id = ?', quota, quota, user.id);
  run('UPDATE tokens SET used_quota = used_quota + ? WHERE id = ?', quota, tokenId);
  run(`INSERT INTO logs (user_id, token_id, channel_id, channel_name, model, request_type, quota, cost_quota,
       status_code, ip, tag, org_id, project_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 200, ?, ?, ?, ?, ?)`,
    user.id, tokenId, null, null, model, endpoint, quota, costQuota, ip, token.tag || '',
    user.org_id || 0, token.project_id || 0, nowSec());
}

async function runTask(taskId, channel, endpoint, payload, user, token, price, quota, costQuota, settings) {
  const task = get('SELECT * FROM tasks WHERE task_id = ?', taskId);
  if (!task || task.status !== 'pending') return;
  run('UPDATE tasks SET status = ?, progress = 10, updated_at = ? WHERE id = ?', 'running', nowSec(), task.id);
  try {
    // 异步任务上游若返回自己的 task id，则轮询一次上游任务状态
    const resp = await callUpstream(channel, endpoint, payload, settings, Number(settings.streaming_timeout_ms || 300000));
    const result = resp.binary
      ? { object: 'file', base64: resp.buffer.toString('base64'), content_type: resp.contentType }
      : resp.json;
    const upstreamTaskId = result?.id || result?.task_id || null;
    if (upstreamTaskId) {
      try {
        const poll = await callUpstream(channel, `${endpoint}/${encodeURIComponent(upstreamTaskId)}`, {}, settings, 30000, 'GET');
        Object.assign(result, { upstream_status: poll.json });
      } catch { /* 上游不支持查询时忽略 */ }
    }
    charge(user, token, price, quota, costQuota, task.model, endpoint, token.id, '');
    run('UPDATE tasks SET status = ?, progress = 100, result_json = ?, updated_at = ?, finished_at = ? WHERE id = ?',
      'succeeded', JSON.stringify(result).slice(0, 4 * 1024 * 1024), nowSec(), nowSec(), task.id);
    const done = { task_id: taskId, status: 'succeeded', model: task.model, result };
    fireWebhooks('task.completed', done);
    if (task.callback_url && settings.task_callback_enabled === 'true') {
      fetch(task.callback_url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(done),
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }
  } catch (e) {
    run('UPDATE tasks SET status = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?',
      'failed', String(e.message).slice(0, 1000), nowSec(), nowSec(), task.id);
    fireWebhooks('task.failed', { task_id: taskId, status: 'failed', model: task.model, error: e.message });
  }
}
