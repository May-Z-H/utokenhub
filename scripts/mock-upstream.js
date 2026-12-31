// 本地模拟上游供应商，便于无真实 API Key 时验证网关全链路
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 4000);

function send(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  let body = {};
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { /* ignore */ }

  if (req.method === 'GET' && p === '/v1/models') {
    return send(res, 200, { object: 'list', data: ['demo-chat', 'demo-claude', 'demo-gemini'].map((id) => ({ id, object: 'model' })) });
  }
  if (req.method === 'GET' && p === '/v1beta/models') {
    return send(res, 200, { models: [{ name: 'models/demo-gemini' }] });
  }
  if (p === '/v1/files' && req.method === 'POST') {
    return send(res, 200, { id: 'file-mock-' + Date.now(), object: 'file', bytes: 12 });
  }
  if (p === '/v1/images/generations' && req.method === 'POST') {
    return send(res, 200, { created: Math.floor(Date.now() / 1000), data: [{ url: 'https://example.com/mock.png', revised_prompt: body.prompt }] });
  }
  if (p === '/v1/audio/speech' && req.method === 'POST') {
    res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
    return res.end(Buffer.from('ID3mock-audio'));
  }
  if ((p === '/v1/audio/transcriptions' || p === '/v1/audio/translations') && req.method === 'POST') {
    return send(res, 200, { text: '模拟转录文本', task: 'transcribe' });
  }
  if (p === '/v1/videos/generations' && req.method === 'POST') {
    return send(res, 200, { id: 'task-mock-1', status: 'queued', model: body.model });
  }
  if (p.startsWith('/v1/videos/generations/') && req.method === 'GET') {
    return send(res, 200, { status: 'succeeded', video_url: 'https://example.com/mock.mp4' });
  }
  if (p === '/v1/chat/completions' && req.method === 'POST') {
    const model = body.model || 'demo-chat';
    if (model === 'demo-400') {
      return send(res, 400, { error: { message: 'mock upstream 400', type: 'invalid_request_error', code: 'bad_model' } });
    }
    if (body.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const chunk = (delta, finish = null, usage) => res.write('data: ' + JSON.stringify({
        id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model,
        choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}),
      }) + '\n\n');
      chunk({ role: 'assistant', content: '你好' });
      chunk({ content: '，这是流式响应' });
      chunk({}, 'stop', { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 });
      res.end('data: [DONE]\n\n');
      return;
    }
    return send(res, 200, {
      id: 'chatcmpl-mock', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model,
      choices: [{ index: 0, message: { role: 'assistant', content: `模拟回复：${model}` }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20, prompt_tokens_details: { cached_tokens: 2 } },
    });
  }
  if (p === '/v1/messages' && req.method === 'POST') {
    return send(res, 200, {
      id: 'msg_mock', type: 'message', role: 'assistant', model: body.model,
      content: [{ type: 'text', text: 'Claude 模拟回复' }], stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 6, cache_read_input_tokens: 1 },
    });
  }
  const gm = p.match(/^\/v1beta\/models\/([^:]+):(streamGenerateContent|generateContent)$/);
  if (gm && req.method === 'POST') {
    const isStream = gm[2] === 'streamGenerateContent';
    const payload = {
      candidates: [{ content: { parts: [{ text: 'Gemini 模拟回复' }], role: 'model' }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 7, totalTokenCount: 16 },
    };
    if (isStream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify(payload) + '\n\n');
      return res.end();
    }
    return send(res, 200, payload);
  }
  return send(res, 404, { error: { message: `Mock 上游未实现: ${req.method} ${p}` } });
});

server.listen(PORT, '127.0.0.1', () => console.log(`[mock-upstream] http://127.0.0.1:${PORT}`));
