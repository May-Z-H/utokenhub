const BASE = process.env.BASE || 'http://127.0.0.1:3100';
let passed = 0, failed = 0;

function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✔ ${name}`); }
  else { failed++; console.error(`  ✘ ${name} ${detail}`); }
}

async function req(path, opts = {}) {
  const headers = { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) };
  const r = await fetch(BASE + path, { ...opts, headers });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await r.json() : await r.text();
  return { status: r.status, data, ct };
}

(async () => {
  console.log(`\n多页面与权限隔离测试 -> ${BASE}\n`);

  // 1. 五个独立 HTML 入口
  const pages = [
    ['/', 'assets/home-'], ['/home', 'assets/home-'],
    ['/models', 'assets/models-'], ['/pricing', 'assets/models-'],
    ['/login', 'assets/login-'], ['/register', 'assets/login-'],
    ['/console/', 'assets/console-'], ['/console/tokens', 'assets/console-'],
    ['/admin/', 'assets/admin-'], ['/admin/channels', 'assets/admin-'],
  ];
  for (const [path, marker] of pages) {
    const r = await req(path);
    check(`HTML 入口 ${path} 指向独立页面`, r.status === 200 && r.ct.includes('text/html') && r.data.includes(marker), `got ${r.status} marker=${r.data.includes(marker)}`);
  }

  // 每个入口引用的静态资源都可访问
  for (const p of ['/', '/models', '/login', '/console/', '/admin/']) {
    const html = (await req(p)).data;
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    let allOk = assets.length > 0;
    for (const a of assets) {
      const r = await req(a);
      if (r.status !== 200) allOk = false;
    }
    check(`${p} 静态资源全部 200 (${assets.length} 个)`, allOk);
  }

  // 2. 公开模型广场与官网信息免登录
  const cat = await req('/api/catalog');
  check('未登录可访问 /api/catalog', cat.status === 200 && cat.data.models.length >= 20, `status=${cat.status} count=${cat.data.models?.length}`);
  check('模型目录包含元数据与分组倍率', cat.data.models.every((m) => Array.isArray(m.capabilities) && m.provider && m.supported_endpoint_types) && Boolean(cat.data.group_ratios));
  const k32 = cat.data.models.find((m) => m.model === 'kimi-k3.2-flash');
  check('目录含 Kimi K3.2 Flash 四价元数据', Boolean(k32 && k32.cached_price > 0 && k32.cache_write_price > 0));
  const site = await req('/api/public/site');
  check('未登录可访问 /api/public/site', site.status === 200 && Boolean(site.data.site_name));
  check('未登录可获取代码示例', (await req('/api/examples?model=kimi-k3.2-flash')).status === 200);

  // 3. 未登录访问控制台数据被拒
  for (const p of ['/api/tokens', '/api/logs', '/api/users', '/api/monitor', '/api/wallet']) {
    check(`未登录 ${p} 返回 401`, (await req(p)).status === 401);
  }

  // 4. 普通用户：用户页面接口可用，管理员接口一律 403
  const uname = `portal_user_${Date.now()}`;
  const reg = await req('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: uname, password: 'pass123456', email: `${uname}@test.local` }) });
  check('注册普通用户成功', reg.status === 201 || reg.status === 200, JSON.stringify(reg.data).slice(0, 120));
  const uh = { Authorization: `Bearer ${reg.data.token}` };
  for (const p of ['/api/tokens', '/api/logs', '/api/models', '/api/wallet', '/api/bills', '/api/tasks', '/api/subscriptions', '/api/organizations', '/api/projects', '/api/dashboard']) {
    const r = await req(p, { headers: uh });
    check(`普通用户可访问 ${p}`, r.status === 200, `got ${r.status}`);
  }
  const createdTok = await req('/api/tokens', { method: 'POST', headers: uh, body: JSON.stringify({ name: 'my-own-token', user_id: 1 }) });
  check('普通用户创建令牌归属强制为自己', (await req('/api/tokens', { headers: uh })).data.tokens.some((t) => t.id === createdTok.data?.token?.id), JSON.stringify(createdTok.data).slice(0, 150));

  const adminEndpoints = [
    ['GET', '/api/channels', null], ['POST', '/api/channels', {}], ['GET', '/api/users', null],
    ['GET', '/api/settings', null], ['PUT', '/api/settings', {}], ['GET', '/api/monitor', null],
    ['POST', '/api/monitor/benchmark', {}], ['GET', '/api/alerts', null], ['GET', '/api/redemptions', null],
    ['POST', '/api/prices', { model: 'hack', input_price: 1 }], ['DELETE', '/api/logs', null],
  ];
  for (const [method, p, body] of adminEndpoints) {
    const r = await req(p, { method, headers: uh, ...(body ? { body: JSON.stringify(body) } : {}) });
    check(`普通用户 ${method} ${p} 被拒 (403)`, r.status === 403, `got ${r.status}`);
  }

  // 普通用户不能修改或删除他人的令牌（管理员 id=1 的令牌）
  const adminLogin = await req('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'admin123' }) });
  const ah = { Authorization: `Bearer ${adminLogin.data.token}` };
  const adminOwned = await req('/api/tokens', { method: 'POST', headers: ah, body: JSON.stringify({ name: 'admin-private-token' }) });
  const tid = adminOwned.data?.token?.id;
  if (tid) {
    check('普通用户篡改管理员令牌被拒 404', (await req(`/api/tokens/${tid}`, { method: 'PUT', headers: uh, body: JSON.stringify({ name: 'pwned' }) })).status === 404);
    check('普通用户删除管理员令牌被拒 404', (await req(`/api/tokens/${tid}`, { method: 'DELETE', headers: uh })).status === 404);
    await req(`/api/tokens/${tid}`, { method: 'DELETE', headers: ah });
  } else check('创建管理员私有测试令牌', false);

  // 5. 管理员全接口正常
  for (const p of ['/api/channels', '/api/users', '/api/settings', '/api/monitor', '/api/alerts', '/api/redemptions']) {
    check(`管理员可访问 ${p}`, (await req(p, { headers: ah })).status === 200);
  }

  // 清理临时普通用户与其令牌
  if (createdTok.data?.token?.id) await req(`/api/tokens/${createdTok.data.token.id}`, { method: 'DELETE', headers: uh });
  const users = (await req('/api/users', { headers: ah })).data.users || [];
  const me = users.find((u) => u.username === uname);
  if (me) await req(`/api/users/${me.id}`, { method: 'DELETE', headers: ah });

  console.log(`\n结果：${passed} 通过，${failed} 失败\n`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
