import { get, all, jsonParse } from './db.js';
import { authenticateApiKey } from './auth.js';
import { buildUpstreamRequest, upstreamFormatOf } from './providers.js';
import { pickChannelForModel } from './multimodal.js';
import { HttpError, sendJson, parseBody, fetchWithTimeout, nowSec } from './utils.js';

const SERVER_INFO = { name: 'universal-token-hub', version: '1.0.0' };
const PROTOCOL = '2025-06-18';

const TOOLS = [
  {
    name: 'list_models',
    description: '列出平台上所有已定价且可用的模型及其价格与能力',
    inputSchema: { type: 'object', properties: { capability: { type: 'string', description: '可选能力过滤，如 vision / video / tool' } } },
  },
  {
    name: 'get_pricing',
    description: '查询指定模型的四价计费明细与倍率',
    inputSchema: { type: 'object', properties: { model: { type: 'string' } }, required: ['model'] },
  },
  {
    name: 'get_usage',
    description: '查询当前令牌的近期用量与消费统计',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: '统计天数，默认 7' } } },
  },
  {
    name: 'chat_completions',
    description: '通过平台网关调用大模型（自动路由到最佳渠道并计费）',
    inputSchema: {
      type: 'object',
      properties: {
        model: { type: 'string' },
        messages: { type: 'array', items: { type: 'object' } },
        max_tokens: { type: 'number' },
        temperature: { type: 'number' },
      },
      required: ['model', 'messages'],
    },
  },
  {
    name: 'get_task',
    description: '查询异步多模态任务的状态与结果',
    inputSchema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
  {
    name: 'list_tasks',
    description: '列出当前用户的异步任务',
    inputSchema: { type: 'object', properties: {} },
  },
];

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export async function handleMcp(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/mcp') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('event: endpoint\ndata: /mcp\n\n');
    // 保持连接活跃，供 MCP 客户端建立 SSE 通道
    const timer = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15000);
    res.on('close', () => clearInterval(timer));
    return;
  }
  if (req.method !== 'POST') throw new HttpError(405, 'MCP 仅支持 GET / POST');

  const key = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '';
  const auth = authenticateApiKey(key);
  if (auth.error) throw new HttpError(401, auth.error, 'invalid_api_key');
  const { token, user } = auth;

  const msg = await parseBody(req);
  if (Array.isArray(msg)) {
    const results = [];
    for (const m of msg) { const r = await handleRpc(m, { token, user }); if (r) results.push(r); }
    return sendJson(res, 200, results);
  }
  const out = await handleRpc(msg, { token, user });
  // 通知类消息无响应
  if (!out) return res.writeHead(202).end();
  return sendJson(res, 200, out);
}

async function handleRpc(msg, ctx) {
  const id = msg.id ?? null;
  const method = msg.method;
  const params = msg.params || {};
  if (!method) return rpcError(id, -32600, 'Invalid Request');
  if (id === null && String(method).startsWith('notifications/')) return null;

  if (method === 'initialize') {
    return rpcResult(id, {
      protocolVersion: PROTOCOL,
      capabilities: { tools: { listChanged: false }, resources: { subscribe: false }, prompts: {} },
      serverInfo: SERVER_INFO,
      instructions: '泛在 Token 平台 MCP Server：可查询模型与定价、查看用量、发起对话与查询异步任务。',
    });
  }
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'tools/list') return rpcResult(id, { tools: TOOLS });
  if (method === 'resources/list') {
    return rpcResult(id, { resources: [
      { uri: 'tokenhub://models', name: '模型广场', mimeType: 'application/json', description: '平台模型目录与价格' },
      { uri: 'tokenhub://usage', name: '用量摘要', mimeType: 'application/json', description: '当前令牌用量摘要' },
    ] });
  }
  if (method === 'resources/read') {
    if (params.uri === 'tokenhub://models') {
      return rpcResult(id, { contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(all('SELECT * FROM model_prices WHERE enabled = 1')) }] });
    }
    if (params.uri === 'tokenhub://usage') {
      return rpcResult(id, { contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(usage(ctx, 7)) }] });
    }
    return rpcError(id, -32002, '未知资源');
  }
  if (method === 'tools/call') {
    try {
      const result = await dispatchTool(params.name, params.arguments || {}, ctx);
      return rpcResult(id, { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result, null, 2) }], isError: false });
    } catch (e) {
      return rpcResult(id, { content: [{ type: 'text', text: e.message }], isError: true });
    }
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

function usage(ctx, days) {
  const since = nowSec() - Math.max(1, Math.min(90, Number(days) || 7)) * 86400;
  return get(`SELECT COUNT(*) AS requests, COALESCE(SUM(input_tokens),0) AS input_tokens,
    COALESCE(SUM(output_tokens),0) AS output_tokens, COALESCE(SUM(quota),0) AS quota
    FROM logs WHERE token_id = ? AND created_at >= ?`, ctx.token.id, since);
}

function dispatchTool(name, args, ctx) {
  const limits = jsonParse(ctx.token.model_limits, []);
  if (name === 'list_models') {
    let rows = all('SELECT * FROM model_prices WHERE enabled = 1 ORDER BY model');
    if (args.capability) rows = rows.filter((r) => jsonParse(r.capabilities, []).includes(args.capability));
    if (limits.length) rows = rows.filter((r) => limits.includes(r.model));
    return rows.map((r) => ({
      model: r.model, type: r.model_type, provider: r.provider,
      input: r.input_price, output: r.output_price, cache_read: r.cached_price,
      cache_write: r.cache_write_price, per_call: r.per_call_price,
      multiplier: r.multiplier, capabilities: jsonParse(r.capabilities, []),
    }));
  }
  if (name === 'get_pricing') {
    const p = get('SELECT * FROM model_prices WHERE model = ?', args.model);
    if (!p) throw new Error(`模型 ${args.model} 不存在`);
    return { ...p, capabilities: jsonParse(p.capabilities, []) };
  }
  if (name === 'get_usage') return { ...usage(ctx, args.days), quota_usd: usage(ctx, args.days).quota / 1e6 };
  if (name === 'list_tasks') {
    return all('SELECT task_id, model, type, status, progress, created_at FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 20', ctx.user.id);
  }
  if (name === 'get_task') {
    const t = get('SELECT * FROM tasks WHERE task_id = ? AND user_id = ?', args.task_id, ctx.user.id);
    if (!t) throw new Error('任务不存在');
    return { task_id: t.task_id, status: t.status, progress: t.progress, result: t.result_json ? JSON.parse(t.result_json) : null, error: t.error };
  }
  if (name === 'chat_completions') {
    return chat(args, ctx, limits);
  }
  throw new Error(`未知工具: ${name}`);
}

async function chat(args, ctx, limits) {
  const model = String(args.model || '');
  const price = get('SELECT * FROM model_prices WHERE model = ? AND enabled = 1', model);
  if (!price) throw new Error(`模型 ${model} 未定价`);
  if (limits.length && !limits.includes(model)) throw new Error(`令牌无权访问模型 ${model}`);
  const channel = pickChannelForModel(model);
  if (!channel) throw new Error(`模型 ${model} 无可用渠道`);
  const body = {
    model, messages: args.messages,
    ...(args.max_tokens ? { max_tokens: args.max_tokens } : {}),
    ...(args.temperature !== undefined ? { temperature: args.temperature } : {}),
  };
  const req = buildUpstreamRequest(channel, 'chat/completions', body, model, 'openai');
  const res = await fetchWithTimeout(req.url, { method: 'POST', headers: req.headers, body: req.body }, 120000);
  const text = await res.text();
  if (!res.ok) throw new Error(`上游错误 ${res.status}: ${text.slice(0, 300)}`);
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('上游返回非 JSON'); }
  const format = upstreamFormatOf(channel);
  const answer = format === 'openai' ? json.choices?.[0]?.message?.content
    : format === 'anthropic' ? json.content?.map((c) => c.text).join('')
      : json.candidates?.[0]?.content?.parts?.map((p) => p.text).join('');
  return { model, channel: channel.name, content: answer || '', usage: json.usage || json.usageMetadata || {} };
}
