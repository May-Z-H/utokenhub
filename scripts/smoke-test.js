import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:3100';
const MOCK = process.env.MOCK || 'http://127.0.0.1:4000';

let jwt = '';
async function api(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function check(name, cond, detail = '') {
  if (!cond) throw new Error(`FAIL ${name} ${detail}`);
  console.log(`  ✓ ${name}`);
}

async function main() {
  console.log('\n[1] 认证与首页');
  const health = await api('/api/health');
  check('健康检查', health.status === 200 && health.data.status === 'ok');
  const login = await api('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  check('管理员登录', login.status === 200 && login.data.token, JSON.stringify(login.data));
  jwt = login.data.token;
  const me = await api('/api/auth/me');
  check('获取当前用户', me.data.user.role === 'admin');
  const home = await fetch(BASE + '/');
  check('静态管理台首页', home.status === 200 && (await home.text()).includes('Universal Token Hub'));

  console.log('\n[2] 渠道与定价');
  const ch = await api('/api/channels', {
    method: 'POST',
    body: {
      name: 'Mock 上游', type: 'custom', base_url: MOCK + '/v1', api_key: 'mock-key',
      models: ['demo-chat', 'demo-claude', 'demo-gemini', 'alias-model'],
      model_mapping: 'alias-model=demo-chat',
      weight: 1, priority: 1,
    },
  });
  check('创建渠道', ch.status === 201 && ch.data.channel.id, JSON.stringify(ch.data));
  check('API Key 已脱敏', !ch.data.channel.api_key && ch.data.channel.api_key_masked.includes('*'));
  const test = await api(`/api/channels/${ch.data.channel.id}/test`, { method: 'POST' });
  check('渠道连通性测试', test.data.ok === true, JSON.stringify(test.data));

  const token = await api('/api/tokens', { method: 'POST', body: { name: 'Smoke Token', quota: 5 * 1e6 } });
  check('创建令牌（返回完整密钥一次）', token.status === 201 && token.data.token.key.startsWith('sk-'));
  const apiKey = token.data.token.key;
  const listTokens = await api('/api/tokens');
  check('令牌列表密钥脱敏', listTokens.data.tokens[0].key.includes('*'));

  console.log('\n[3] OpenAI 兼容网关');
  const g1 = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', messages: [{ role: 'user', content: '你好' }] }),
  });
  const d1 = await g1.json();
  check('非流式对话', g1.status === 200 && d1.choices[0].message.content.includes('模拟回复'), JSON.stringify(d1));
  check('返回用量', d1.usage.prompt_tokens === 12 && d1.usage.completion_tokens === 8);

  const models = await fetch(`${BASE}/v1/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  const dm = await models.json();
  check('模型列表', models.status === 200 && dm.data.some((x) => x.id === 'demo-chat'));

  const g2 = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'alias-model', messages: [{ role: 'user', content: 'hi' }] }),
  });
  const d2 = await g2.json();
  check('模型映射生效', g2.status === 200 && d2.model === 'demo-chat', JSON.stringify(d2));

  console.log('\n[4] 流式 SSE');
  const g3 = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', messages: [{ role: 'user', content: '你好' }], stream: true }),
  });
  const sse = await g3.text();
  check('SSE 流式输出', g3.status === 200 && sse.includes('"content":"你好"') && sse.includes('data: [DONE]'));
  check('SSE 携带用量', sse.includes('"completion_tokens":8'));

  console.log('\n[5] 多协议适配');
  const g4 = await fetch(`${BASE}/v1/messages`, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', max_tokens: 64, messages: [{ role: 'user', content: 'hi' }] }),
  });
  const d4 = await g4.json();
  check('OpenAI 上游 -> Anthropic 客户端', g4.status === 200 && d4.content[0].text.includes('模拟回复'), JSON.stringify(d4));

  const g5 = await fetch(`${BASE}/v1beta/models/demo-chat:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }),
  });
  const d5 = await g5.json();
  check('OpenAI 上游 -> Gemini 客户端', g5.status === 200 && d5.candidates[0].content.parts[0].text.includes('模拟回复'), JSON.stringify(d5));

  console.log('\n[6] 计费、日志与统计');
  const afterUser = await api('/api/auth/me');
  check('用户余额已扣减', afterUser.data.user.quota < login.data.user.quota, `${login.data.user.quota} -> ${afterUser.data.user.quota}`);
  const logs = await api('/api/logs?page_size=50');
  check('日志已记录', logs.data.total >= 5 && logs.data.logs[0].quota > 0);
  const dash = await api('/api/dashboard');
  check('仪表盘统计', dash.data.overview.total_requests >= 5 && dash.data.daily.length > 0);

  console.log('\n[7] 鉴权与限额');
  const bad = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST', headers: { Authorization: 'Bearer sk-invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', messages: [] }),
  });
  check('无效密钥被拒绝', bad.status === 401);
  const noPrice = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'unpriced-model', messages: [] }),
  });
  check('未定价模型被拒绝', noPrice.status === 400);

  const restricted = await api('/api/tokens', { method: 'POST', body: { name: 'Limit Token', model_limits: ['demo-chat'], ip_whitelist: ['10.0.0.0/8'] } });
  const blocked = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${restricted.data.token.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', messages: [] }),
  });
  check('IP 白名单生效', blocked.status === 403, JSON.stringify(await blocked.json()));

  console.log('\n[8] 故障转移');
  await api('/api/channels', { method: 'POST', body: {
    name: 'Broken Channel', type: 'custom', base_url: 'http://127.0.0.1:49999/v1', api_key: 'x',
    models: ['demo-chat'], priority: 10, weight: 1, auto_disable: false,
  }});
  const failover = await fetch(`${BASE}/v1/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'demo-chat', messages: [{ role: 'user', content: 'hi' }] }),
  });
  const df = await failover.json();
  check('高优先级故障渠道自动转移到正常渠道', failover.status === 200 && df.choices[0].message.content.includes('模拟回复'), JSON.stringify(df));

  console.log('\n[9] 兑换码');
  const codes = await api('/api/redemptions', { method: 'POST', body: { count: 2, quota: 1e6 } });
  check('生成兑换码', codes.status === 201 && codes.data.codes.length === 2);
  const beforeRedeem = (await api('/api/auth/me')).data.user.quota;
  const used = await api('/api/redemption/use', { method: 'POST', body: { code: codes.data.codes[0] } });
  const afterRedeem = (await api('/api/auth/me')).data.user.quota;
  check('兑换码充值到账', used.status === 200 && afterRedeem === beforeRedeem + 1e6);

  console.log('\n全部冒烟测试通过 ✅\n');
}

main().catch((e) => { console.error('\n' + e.stack + '\n'); process.exit(1); });
