import { get } from './db.js';
import { verifyToken } from './crypto.js';
import { HttpError, nowSec } from './utils.js';

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const payload = verifyToken(token);
  if (!payload?.uid) return next(new HttpError(401, '未登录或登录已过期', 'unauthorized'));
  const user = get('SELECT * FROM users WHERE id = ?', payload.uid);
  if (!user) return next(new HttpError(401, '用户不存在', 'unauthorized'));
  if (user.status !== 1) return next(new HttpError(403, '账号已被禁用', 'forbidden'));
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return next(new HttpError(403, '需要管理员权限', 'forbidden'));
  next();
}

export function authenticateApiKey(apiKey) {
  if (!apiKey) return { error: '缺少 API Key，请在 Authorization 中提供 Bearer sk-...' };
  const token = get('SELECT * FROM tokens WHERE key = ?', apiKey);
  if (!token) return { error: '无效的 API Key' };
  if (token.status !== 1) return { error: 'API Token 已禁用' };
  if (token.expires_at && token.expires_at < nowSec()) return { error: 'API Token 已过期' };
  const user = get('SELECT * FROM users WHERE id = ?', token.user_id);
  if (!user) return { error: '关联用户不存在' };
  if (user.status !== 1) return { error: '账号已被禁用' };
  return { token, user };
}
