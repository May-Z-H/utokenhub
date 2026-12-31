const TOKEN_KEY = 'tokenhub_jwt';

export function getJwt() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setJwt(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const jwt = getJwt();
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  const res = await fetch(path, {
    ...options,
    headers,
    body: options.body !== undefined && typeof options.body !== 'string'
      ? JSON.stringify(options.body)
      : options.body,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login') {
      setJwt('');
      window.dispatchEvent(new Event('auth:logout'));
    }
    throw new Error(data?.error?.message || `请求失败 (${res.status})`);
  }
  return data;
}

export function fmtUsd(v) {
  return '$' + Number(v || 0).toFixed(4);
}

export function fmtNum(v) {
  return Number(v || 0).toLocaleString('zh-CN');
}

export function fmtTime(ts) {
  if (!ts) return '—';
  return new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false });
}

export function fmtDate(ts) {
  if (!ts) return '永不过期';
  return new Date(ts * 1000).toLocaleDateString('zh-CN');
}
