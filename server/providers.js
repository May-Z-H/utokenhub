import { PROVIDERS } from './config.js';
import { jsonParse } from './db.js';
import { parseMapping } from './utils.js';

export function getProviderType(channel) {
  return PROVIDERS[channel.type] ? channel.type : 'custom';
}

export function getAdapter(channel) {
  return PROVIDERS[getProviderType(channel)].adapter;
}

export function upstreamFormatOf(channel) {
  return getAdapter(channel); // 'openai' | 'anthropic' | 'gemini'
}

export function channelModels(channel) {
  return jsonParse(channel.models, []);
}

export function channelMapping(channel) {
  return parseMapping(channel.model_mapping);
}

/** 请求进入时的目标模型 -> 渠道实际模型 */
export function mapModel(channel, model) {
  const mapping = channelMapping(channel);
  return mapping[model] || model;
}

/** 渠道实际模型 -> 平台对外模型（用于日志与响应） */
export function reverseMapModel(channel, upstreamModel) {
  const mapping = channelMapping(channel);
  for (const [publicModel, mapped] of Object.entries(mapping)) {
    if (mapped === upstreamModel) return publicModel;
  }
  return upstreamModel;
}

function cleanBase(url) {
  return String(url || '').replace(/\/+$/, '');
}

/**
 * 构造上游请求
 * @returns {{url:string, headers:Record<string,string>, body:string, format:string, requestType:string}}
 */
export function buildUpstreamRequest(channel, requestType, clientBody, upstreamModel, clientFormat) {
  const format = upstreamFormatOf(channel);
  const base = cleanBase(channel.base_url);
  const apiKey = channel.api_key || '';
  const stream = Boolean(clientBody.stream);

  // 先统一转换为 OpenAI 规范，再按上游协议输出
  let canonical = clientBody;
  if (clientFormat === 'anthropic') canonical = anthropicToOpenai(clientBody, upstreamModel, stream);
  else if (clientFormat === 'gemini') canonical = geminiToOpenai(clientBody, upstreamModel, stream);

  if (format === 'openai') {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (getProviderType(channel) === 'openrouter') {
      headers['HTTP-Referer'] = 'https://tokenhub.local';
      headers['X-Title'] = 'Universal Token Hub';
    }
    const rel = ['chat/completions', 'completions', 'embeddings', 'models'].includes(requestType)
      ? requestType : 'chat/completions';
    if (getProviderType(channel) === 'azure') {
      const mapping = channelMapping(channel);
      const apiVersion = mapping._api_version || '2024-10-21';
      const deployment = mapping[upstreamModel] || upstreamModel;
      return {
        url: `${base}/openai/deployments/${encodeURIComponent(deployment)}/${rel}?api-version=${encodeURIComponent(apiVersion)}`,
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
        body: JSON.stringify({ ...canonical, model: upstreamModel, stream: rel === 'models' ? undefined : stream }),
        format: 'openai',
        requestType: rel,
      };
    }
    return {
      url: `${base}/${rel}`,
      headers,
      body: JSON.stringify({ ...canonical, model: upstreamModel, stream: rel === 'models' ? undefined : stream }),
      format: 'openai',
      requestType: rel,
    };
  }

  if (format === 'anthropic') {
    const body = clientFormat === 'anthropic'
      ? { ...clientBody, model: upstreamModel, stream }
      : openaiToAnthropic(canonical, upstreamModel, stream);
    return {
      url: `${base}/v1/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      format: 'anthropic',
      requestType: 'messages',
    };
  }

  if (format === 'gemini') {
    const body = clientFormat === 'gemini'
      ? clientBody
      : openaiToGemini(canonical, stream);
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    return {
      url: `${base}/v1beta/models/${encodeURIComponent(upstreamModel)}:${action}`,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      format: 'gemini',
      requestType: 'generateContent',
    };
  }

  throw new Error(`不支持的供应商协议: ${format}`);
}

// ---------- 请求转换 ----------

export function openaiToAnthropic(body, model, stream) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let system = '';
  const converted = [];
  for (const m of messages) {
    if (m.role === 'system') {
      system += (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)) + '\n';
      continue;
    }
    if (m.role === 'tool') {
      converted.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }],
      });
      continue;
    }
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: String(m.content) });
      for (const tc of m.tool_calls) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input: safeJsonParse(tc.function?.arguments, {}) });
      }
      converted.push({ role: 'assistant', content: blocks });
      continue;
    }
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    converted.push({ role, content: typeof m.content === 'string' ? m.content : m.content });
  }
  const out = {
    model,
    messages: converted,
    max_tokens: body.max_tokens || body.max_completion_tokens || 4096,
    stream,
  };
  if (system.trim()) out.system = system.trim();
  for (const k of ['temperature', 'top_p', 'stop_sequences', 'tools', 'tool_choice']) {
    if (body[k] !== undefined) out[k] = body[k];
  }
  if (Array.isArray(body.stop)) out.stop_sequences = body.stop;
  return out;
}

export function openaiToGemini(body, stream) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  let systemInstruction;
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') {
      systemInstruction = { parts: [{ text: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }] };
      continue;
    }
    const role = m.role === 'assistant' ? 'model' : 'user';
    const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    contents.push({ role, parts: [{ text }] });
  }
  const generationConfig = {};
  if (body.temperature !== undefined) generationConfig.temperature = body.temperature;
  if (body.top_p !== undefined) generationConfig.topP = body.top_p;
  if (body.max_tokens !== undefined || body.max_completion_tokens !== undefined) {
    generationConfig.maxOutputTokens = body.max_tokens || body.max_completion_tokens;
  }
  if (body.stop !== undefined) generationConfig.stopSequences = Array.isArray(body.stop) ? body.stop : [body.stop];
  const out = { contents };
  if (systemInstruction) out.systemInstruction = systemInstruction;
  if (Object.keys(generationConfig).length) out.generationConfig = generationConfig;
  return out;
}

export function anthropicToOpenai(body, model, stream) {
  const messages = [];
  if (body.system) {
    messages.push({ role: 'system', content: typeof body.system === 'string' ? body.system : JSON.stringify(body.system) });
  }
  for (const m of Array.isArray(body.messages) ? body.messages : []) {
    if (m.role === 'user' && Array.isArray(m.content)) {
      const toolResults = m.content.filter((c) => c.type === 'tool_result');
      const text = m.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
      if (text) messages.push({ role: 'user', content: text });
      for (const tr of toolResults) {
        messages.push({ role: 'tool', tool_call_id: tr.tool_use_id, content: typeof tr.content === 'string' ? tr.content : JSON.stringify(tr.content) });
      }
    } else {
      messages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }
  }
  const out = { model, messages, stream };
  if (body.max_tokens !== undefined) out.max_tokens = body.max_tokens;
  if (body.temperature !== undefined) out.temperature = body.temperature;
  if (body.top_p !== undefined) out.top_p = body.top_p;
  if (Array.isArray(body.tools)) {
    out.tools = body.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    }));
  }
  return out;
}

export function geminiToOpenai(body, model, stream) {
  const messages = [];
  const sys = body.systemInstruction || body.system_instruction;
  if (sys) {
    messages.push({ role: 'system', content: extractGeminiText(sys) });
  }
  for (const c of Array.isArray(body.contents) ? body.contents : []) {
    messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: extractGeminiText(c) });
  }
  const out = { model, messages, stream };
  const gc = body.generationConfig || {};
  if (gc.temperature !== undefined) out.temperature = gc.temperature;
  if (gc.topP !== undefined) out.top_p = gc.topP;
  if (gc.maxOutputTokens !== undefined) out.max_tokens = gc.maxOutputTokens;
  return out;
}

function extractGeminiText(obj) {
  if (typeof obj === 'string') return obj;
  const parts = obj?.parts || (Array.isArray(obj?.content) ? obj.content : []);
  return parts.map((p) => p.text || '').join('');
}

// ---------- 响应转换 ----------

export function transformResponse(upstreamFormat, clientFormat, data, model, requestType = 'chat/completions') {
  if (upstreamFormat === clientFormat) return data;
  if (clientFormat === 'openai') {
    if (upstreamFormat === 'anthropic') return anthropicResponseToOpenai(data, model);
    if (upstreamFormat === 'gemini') return geminiResponseToOpenai(data, model);
  }
  if (clientFormat === 'anthropic' && upstreamFormat === 'openai') {
    return openaiResponseToAnthropic(data, model);
  }
  if (clientFormat === 'gemini' && upstreamFormat === 'openai') {
    return openaiResponseToGemini(data);
  }
  return data;
}

function openaiChoice(role, content, finishReason, extra = {}) {
  return {
    index: 0,
    message: { role, content, ...extra },
    finish_reason: finishReason,
  };
}

function anthropicResponseToOpenai(data, model) {
  const blocks = Array.isArray(data.content) ? data.content : [];
  const content = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const toolCalls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({
    id: b.id,
    type: 'function',
    function: { name: b.name, arguments: JSON.stringify(b.input || {}) },
  }));
  const stopMap = { end_turn: 'stop', max_tokens: 'length', tool_use: 'tool_calls', stop_sequence: 'stop' };
  const message = { role: 'assistant', content: content || null };
  if (toolCalls.length) message.tool_calls = toolCalls;
  return {
    id: data.id || `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: data.model || model,
    choices: [openaiChoice('assistant', content || null, stopMap[data.stop_reason] || 'stop', toolCalls.length ? { tool_calls: toolCalls } : {})],
    usage: {
      prompt_tokens: data.usage?.input_tokens || 0,
      completion_tokens: data.usage?.output_tokens || 0,
      total_tokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
      prompt_tokens_details: data.usage?.cache_read_input_tokens
        ? { cached_tokens: data.usage.cache_read_input_tokens }
        : undefined,
    },
  };
}

function geminiResponseToOpenai(data, model) {
  const cand = Array.isArray(data.candidates) ? data.candidates[0] : null;
  const parts = cand?.content?.parts || [];
  const content = parts.map((p) => p.text || '').join('');
  const finishMap = { STOP: 'stop', MAX_TOKENS: 'length', SAFETY: 'content_filter', RECITATION: 'content_filter' };
  const u = data.usageMetadata || {};
  return {
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: data.modelVersion || model,
    choices: [openaiChoice('assistant', content || null, finishMap[cand?.finishReason] || 'stop')],
    usage: {
      prompt_tokens: u.promptTokenCount || 0,
      completion_tokens: u.candidatesTokenCount || 0,
      total_tokens: u.totalTokenCount || 0,
      prompt_tokens_details: u.cachedContentTokenCount ? { cached_tokens: u.cachedContentTokenCount } : undefined,
    },
  };
}

function openaiResponseToAnthropic(data, model) {
  const choice = data.choices?.[0] || {};
  const msg = choice.message || {};
  const content = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  for (const tc of msg.tool_calls || []) {
    content.push({ type: 'tool_use', id: tc.id, name: tc.function?.name, input: safeJsonParse(tc.function?.arguments, {}) });
  }
  const stopMap = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', content_filter: 'end_turn' };
  const inputTokens = data.usage?.prompt_tokens || 0;
  const outputTokens = data.usage?.completion_tokens || 0;
  return {
    id: data.id || `msg_${Date.now()}`,
    type: 'message',
    role: 'assistant',
    model: data.model || model,
    content,
    stop_reason: stopMap[choice.finish_reason] || 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      cache_read_input_tokens: data.usage?.prompt_tokens_details?.cached_tokens || 0,
    },
  };
}

function openaiResponseToGemini(data) {
  const choice = data.choices?.[0] || {};
  const u = data.usage || {};
  return {
    candidates: [{
      content: { parts: [{ text: choice.message?.content || '' }], role: 'model' },
      finishReason: choice.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP',
    }],
    usageMetadata: {
      promptTokenCount: u.prompt_tokens || 0,
      candidatesTokenCount: u.completion_tokens || 0,
      totalTokenCount: u.total_tokens || 0,
    },
  };
}

// ---------- 用量解析 ----------

export function parseUsage(upstreamFormat, data) {
  if (!data || typeof data !== 'object') return { inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0 };
  if (upstreamFormat === 'anthropic') {
    const u = data.usage || data.message_delta?.usage || {};
    return {
      inputTokens: u.input_tokens || 0,
      outputTokens: u.output_tokens || 0,
      cachedTokens: u.cache_read_input_tokens || 0,
      cacheWriteTokens: u.cache_creation_input_tokens || 0,
    };
  }
  if (upstreamFormat === 'gemini') {
    const u = data.usageMetadata || {};
    return {
      inputTokens: u.promptTokenCount || 0,
      outputTokens: u.candidatesTokenCount || 0,
      cachedTokens: u.cachedContentTokenCount || 0,
      cacheWriteTokens: u.cacheCreationTokenCount || 0,
    };
  }
  const u = data.usage || {};
  return {
    inputTokens: u.prompt_tokens || 0,
    outputTokens: u.completion_tokens || 0,
    cachedTokens: u.prompt_tokens_details?.cached_tokens || u.cached_tokens || 0,
    cacheWriteTokens: u.prompt_tokens_details?.cache_write_tokens || u.cache_write_tokens || 0,
  };
}

// ---------- 流式转换 ----------

export function formatSse(data) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

/** 将上游 SSE 行转换为发往客户端的 SSE 文本；返回 null 表示该行无需透传 */
export function transformStreamLine(upstreamFormat, clientFormat, line, state, model) {
  const payload = lineToJson(line);
  if (!payload) return null;

  if (upstreamFormat === clientFormat) {
    const usage = parseUsage(upstreamFormat, payload);
    accumulateUsage(state, usage);
    return line;
  }

  // -> OpenAI 客户端
  if (clientFormat === 'openai') {
    if (upstreamFormat === 'anthropic') {
      return anthropicStreamToOpenai(payload, state, model);
    }
    if (upstreamFormat === 'gemini') {
      return geminiStreamToOpenai(payload, state, model);
    }
  }

  // OpenAI -> Anthropic 客户端
  if (clientFormat === 'anthropic' && upstreamFormat === 'openai') {
    return openaiStreamToAnthropic(payload, state, model);
  }

  // OpenAI -> Gemini 客户端
  if (clientFormat === 'gemini' && upstreamFormat === 'openai') {
    return openaiStreamToGemini(payload, state, model);
  }

  return null;
}

export function lineToJson(line) {
  const text = String(line || '').trim();
  if (!text.startsWith('data:')) return null;
  const raw = text.slice(5).trim();
  if (!raw || raw === '[DONE]') return null;
  try { return JSON.parse(raw); } catch { return null; }
}

export function accumulateUsage(state, usage) {
  if (!usage) return;
  state.inputTokens = Math.max(state.inputTokens || 0, usage.inputTokens || 0);
  state.outputTokens = Math.max(state.outputTokens || 0, usage.outputTokens || 0);
  state.cachedTokens = Math.max(state.cachedTokens || 0, usage.cachedTokens || 0);
  state.cacheWriteTokens = Math.max(state.cacheWriteTokens || 0, usage.cacheWriteTokens || 0);
}

function openaiChunk(model, delta, finishReason = null, usage = undefined) {
  return formatSse({
    id: `chatcmpl-${Date.now()}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
    ...(usage ? { usage } : {}),
  });
}

function anthropicStreamToOpenai(payload, state, model) {
  const t = payload.type;
  if (t === 'message_start') {
    accumulateUsage(state, parseUsage('anthropic', payload.message?.usage));
    return openaiChunk(model, { role: 'assistant', content: '' });
  }
  if (t === 'content_block_delta') {
    const d = payload.delta || {};
    if (d.type === 'text_delta') return openaiChunk(model, { content: d.text || '' });
    if (d.type === 'input_json_delta') {
      return formatSse({
        id: `chatcmpl-${Date.now()}`, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model,
        choices: [{ index: 0, delta: { tool_calls: [{ index: state.toolIndex || 0, function: { arguments: d.partial_json || '' } }] }, finish_reason: null }],
      });
    }
  }
  if (t === 'content_block_start' && payload.content_block?.type === 'tool_use') {
    state.toolIndex = (state.toolIndex || 0) + 1;
    return formatSse({
      id: `chatcmpl-${Date.now()}`, object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model,
      choices: [{ index: 0, delta: { tool_calls: [{ index: state.toolIndex - 1, id: payload.content_block.id, type: 'function', function: { name: payload.content_block.name, arguments: '' } }] }, finish_reason: null }],
    });
  }
  if (t === 'message_delta') {
    accumulateUsage(state, parseUsage('anthropic', payload.usage));
    const stopMap = { end_turn: 'stop', max_tokens: 'length', tool_use: 'tool_calls' };
    return openaiChunk(model, {}, stopMap[payload.delta?.stop_reason] || 'stop');
  }
  if (t === 'message_stop') {
    return 'data: [DONE]\n\n';
  }
  return null;
}

function geminiStreamToOpenai(payload, state, model) {
  accumulateUsage(state, parseUsage('gemini', payload));
  const cand = payload.candidates?.[0];
  const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
  if (!state.started) {
    state.started = true;
    const first = openaiChunk(model, { role: 'assistant', content: text });
    if (cand?.finishReason) {
      return first + openaiChunk(model, {}, cand.finishReason === 'MAX_TOKENS' ? 'length' : 'stop');
    }
    return first;
  }
  if (cand?.finishReason) {
    return openaiChunk(model, {}, cand.finishReason === 'MAX_TOKENS' ? 'length' : 'stop');
  }
  return text ? openaiChunk(model, { content: text }) : null;
}

function openaiStreamToAnthropic(payload, state, model) {
  const choice = payload.choices?.[0];
  accumulateUsage(state, parseUsage('openai', payload));
  if (!state.started) {
    state.started = true;
    state.blockOpen = false;
    return `event: message_start\ndata: ${JSON.stringify({
      type: 'message_start',
      message: { id: payload.id || `msg_${Date.now()}`, type: 'message', role: 'assistant', content: [], model, usage: { input_tokens: state.inputTokens || 0, output_tokens: 0 } },
    })}\n\n`;
  }
  const delta = choice?.delta || {};
  let out = '';
  if (delta.content && !state.blockOpen) {
    state.blockOpen = true;
    out += `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`;
  }
  if (delta.content) {
    out += `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: delta.content } })}\n\n`;
  }
  if (choice?.finish_reason) {
    if (state.blockOpen) {
      out += `event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`;
      state.blockOpen = false;
    }
    const stopMap = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use' };
    out += `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: stopMap[choice.finish_reason] || 'end_turn', stop_sequence: null }, usage: { output_tokens: state.outputTokens || 0 } })}\n\n`;
    out += `event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`;
  }
  return out || null;
}

function openaiStreamToGemini(payload, state) {
  accumulateUsage(state, parseUsage('openai', payload));
  const choice = payload.choices?.[0];
  const text = choice?.delta?.content || '';
  return formatSse({
    candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: choice?.finish_reason ? (choice.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP') : undefined }],
    usageMetadata: { promptTokenCount: state.inputTokens, candidatesTokenCount: state.outputTokens, totalTokenCount: state.inputTokens + state.outputTokens },
  });
}

function safeJsonParse(str, fallback) {
  try { return JSON.parse(str); } catch { return fallback; }
}
