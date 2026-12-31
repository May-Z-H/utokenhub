import React, { useState } from 'react';
import { api, setJwt } from '../../api.js';
import { Icon, BrandMark } from '../../components/Icons.jsx';
import { Field, ToastProvider, useToast } from '../../ui.jsx';

function InnerAuth() {
  const isRegisterPath = window.location.pathname.startsWith('/register');
  const params = new URLSearchParams(window.location.search);
  const [mode, setMode] = useState(params.get('mode') === 'register' || isRegisterPath ? 'register' : 'login');
  const [portal, setPortal] = useState(params.get('portal') === 'admin' ? 'admin' : 'user');
  const initialRedirect = params.get('redirect');
  const [form, setForm] = useState({ username: '', email: '', password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const targetAfterLogin = () => {
    if (initialRedirect && initialRedirect.startsWith('/') && !initialRedirect.startsWith('//')) return initialRedirect;
    return portal === 'admin' ? '/admin/' : '/console/';
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (mode === 'register' && form.password !== form.confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setBusy(true);
    try {
      const body = mode === 'login'
        ? { username: form.username.trim(), password: form.password }
        : { username: form.username.trim(), email: form.email.trim(), password: form.password };
      const r = await api(`/api/auth/${mode}`, { method: 'POST', body });
      setJwt(r.token);
      toast(`欢迎，${r.user.username}`, 'success');
      setTimeout(() => { window.location.href = targetAfterLogin(); }, 200);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="auth-page-v2">
      <div className="auth-left">
        <a className="auth-left-brand" href="/">
          <BrandMark size={36} dark />
          <span>Universal Token Hub</span>
        </a>
        <div className="auth-left-body">
          <div className="hero-eyebrow" style={{ color: '#99f6e4' }}>统一模型接入 · 弹性计费</div>
          <h2>连接全球大模型，<br />从这里开始。</h2>
          <p>创建令牌、调用模型广场、实时查看用量与账单。用户与管理员拥有各自独立的工作空间。</p>
          <div className="auth-feature-list">
            <div><Icon name="check" size={16} /><span>OpenAI / Anthropic / Gemini 协议兼容</span></div>
            <div><Icon name="check" size={16} /><span>四价缓存计费与分组倍率透明可查</span></div>
            <div><Icon name="check" size={16} /><span>额度、IP 白名单与三级限流保护</span></div>
          </div>
        </div>
        <div className="auth-left-foot">
          <a href="/">返回官网首页</a>
          <a href="/models">浏览模型广场</a>
        </div>
      </div>

      <div className="auth-right">
        <div className="auth-box-v2">
          <div className="auth-box-head">
            <h1>{mode === 'login' ? '欢迎回来' : '创建新账号'}</h1>
            <p>{mode === 'login' ? '登录后继续进入你的工作空间' : '免费注册，立即获得初始体验额度'}</p>
          </div>

          <div className="auth-tabs-v2">
            <button className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>账号登录</button>
            <button className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>注册账号</button>
          </div>

          <div className="portal-select-row">
            <span>登录后进入：</span>
            <div className="seg-toggle">
              <button type="button" className={portal === 'user' ? 'active' : ''} onClick={() => setPortal('user')}>用户控制台</button>
              <button type="button" className={portal === 'admin' ? 'active' : ''} onClick={() => setPortal('admin')}>管理后台</button>
            </div>
          </div>

          {error && <div className="auth-error"><Icon name="shield" size={15} /> {error}</div>}

          <form onSubmit={submit}>
            <Field label="用户名或邮箱">
              <input className="input input-lg" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="请输入用户名" autoComplete="username" />
            </Field>
            {mode === 'register' && (
              <Field label="电子邮箱">
                <input className="input input-lg" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com（可选）" />
              </Field>
            )}
            <Field label="登录密码">
              <input className="input input-lg" type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="至少 6 位字符" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </Field>
            {mode === 'register' && (
              <Field label="确认密码">
                <input className="input input-lg" type="password" required minLength={6} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} placeholder="再次输入密码" autoComplete="new-password" />
              </Field>
            )}
            <button className="btn btn-primary btn-lg" style={{ width: '100%', marginTop: 8 }} disabled={busy}>
              {busy ? '正在验证...' : mode === 'login' ? '登 录' : '创建账号并登录'} <Icon name="arrowRight" size={16} />
            </button>
          </form>

          <div className="auth-foot-hint">
            <span>默认管理员：admin / admin123</span>
            <span>门户相互独立 · 管理员账号可访问双端</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuthPage() {
  return <ToastProvider><InnerAuth /></ToastProvider>;
}
