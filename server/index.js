import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { PORT, HOST, WEB_DIST } from './config.js';
import { seed } from './db.js';
import { migrate } from './schema-extra.js';
import { seedCatalogMetadata } from './catalog-seed.js';
import { handleAdmin, handlePublicAuth } from './routes/admin.js';
import { handleGateway } from './gateway.js';
import { handleMultimodal } from './multimodal.js';
import { sendError, sendJson } from './utils.js';

seed();
migrate();
seedCatalogMetadata();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function resolveHtmlEntry(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home') return 'index.html';
  if (clean === '/models' || clean === '/pricing' || clean === '/square') return 'models.html';
  if (clean === '/login' || clean === '/register') return 'login.html';
  if (clean === '/console' || clean.startsWith('/console/')) return 'console/index.html';
  if (clean === '/admin' || clean.startsWith('/admin/')) return 'admin/index.html';
  return null;
}

function serveStatic(res, pathname) {
  const rel = pathname.replace(/^\/+/, '');
  const assetPath = path.resolve(WEB_DIST, rel);
  let file = null;
  if (rel && (assetPath.startsWith(WEB_DIST + path.sep)) && fs.existsSync(assetPath) && fs.statSync(assetPath).isFile()) {
    file = assetPath;
  } else {
    const entry = resolveHtmlEntry(pathname) || 'index.html';
    file = path.join(WEB_DIST, entry);
  }
  if (!fs.existsSync(file)) {
    return sendJson(res, 200, { message: 'Universal Token Hub API 正在运行。请先执行 npm run build 生成页面，或访问 /api/health。' });
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-api-key,anthropic-version');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const p = url.pathname;

    if (p === '/api/health') return sendJson(res, 200, { status: 'ok', timestamp: Math.floor(Date.now() / 1000) });
    if (p.startsWith('/api/')) {
      const authResult = handlePublicAuth(req, res, url);
      if (authResult) return await authResult;
      return await handleAdmin(req, res, url);
    }
    if (p === '/v1' || p.startsWith('/v1/') || p.startsWith('/v1beta/')) {
      if (await handleMultimodal(req, res, url)) return;
      return await handleGateway(req, res, url);
    }
    if (p === '/mcp' || p.startsWith('/mcp/')) {
      const { handleMcp } = await import('./mcp.js');
      return await handleMcp(req, res, url);
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(res, p);
    return sendJson(res, 404, { error: { message: 'Not Found' } });
  } catch (err) {
    return sendError(res, err);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Universal Token Hub 已启动`);
  console.log(`  管理台 / API: http://${HOST}:${PORT}`);
  console.log(`  网关兼容端点: http://${HOST}:${PORT}/v1/chat/completions`);
  console.log(`  默认管理员: admin / ${process.env.ADMIN_PASSWORD || 'admin123'}\n`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
