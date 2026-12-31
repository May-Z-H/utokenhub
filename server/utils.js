export class HttpError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function sendJson(res, status, data) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function sendError(res, err) {
  if (res.headersSent) return;
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal_error';
  const message = err instanceof HttpError ? err.message : (err?.message || '服务器内部错误');
  if (status >= 500) console.error('[error]', err);
  sendJson(res, status, { error: { message, type: code } });
}

export async function parseBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, '请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return req.socket?.remoteAddress || '';
}

export function nowSec() {
  return Math.floor(Date.now() / 1000);
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function maskKey(key, visible = 8) {
  const s = String(key || '');
  if (!s) return '';
  if (s.length <= visible * 2) return `${s.slice(0, 2)}****${s.slice(-2)}`;
  return `${s.slice(0, visible)}${'*'.repeat(12)}${s.slice(-4)}`;
}

export function parseList(value) {
  if (Array.isArray(value)) return value.map((x) => String(x).trim()).filter(Boolean);
  if (typeof value === 'string') {
    return value.split(/[\n,，]+/).map((x) => x.trim()).filter(Boolean);
  }
  return [];
}

export function parseMapping(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const obj = JSON.parse(value);
      return obj && typeof obj === 'object' ? obj : {};
    } catch {
      const map = {};
      for (const line of value.split('\n')) {
        const idx = line.indexOf('=');
        if (idx > 0) map[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
      return map;
    }
  }
  return {};
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 120_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
