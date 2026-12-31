import React, { useState } from 'react';
import { Icon, BrandMark } from './Icons.jsx';

export function PublicHeader({ active = 'home', user, onLogout, currency = 'USD', onCurrencyChange }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const go = (href) => { window.location.href = href; };
  const navItems = [
    { id: 'home', label: '首页', href: '/' },
    { id: 'models', label: '模型广场', href: '/models' },
    { id: 'features', label: '核心能力', href: '/#features' },
    { id: 'pricing', label: '计费与分组', href: '/#pricing' },
    { id: 'docs', label: '接入文档', href: '/#docs' },
  ];
  return (
    <header className="pub-header">
      <div className="pub-container pub-header-inner">
        <a href="/" className="pub-brand">
          <BrandMark size={34} />
          <span className="pub-brand-text">
            <strong>Universal Token Hub</strong>
            <small>泛在词元 · 统一模型网关</small>
          </span>
        </a>
        <nav className={`pub-nav ${mobileOpen ? 'is-open' : ''}`}>
          {navItems.map((n) => (
            <a key={n.id} href={n.href} className={active === n.id ? 'active' : ''} onClick={() => setMobileOpen(false)}>{n.label}</a>
          ))}
          <div className="pub-nav-mobile-actions">
            {user ? <a href="/console/">进入控制台</a> : <a href="/login">登录 / 注册</a>}
          </div>
        </nav>
        <div className="pub-actions">
          {onCurrencyChange && (
            <div className="currency-toggle" role="group" aria-label="货币单位">
              <button className={currency === 'CNY' ? 'active' : ''} onClick={() => onCurrencyChange('CNY')}>¥</button>
              <button className={currency === 'USD' ? 'active' : ''} onClick={() => onCurrencyChange('USD')}>$</button>
            </div>
          )}
          {user ? (
            <>
              {user.role === 'admin' && <a className="btn btn-sm pub-admin-link" href="/admin/"><Icon name="shield" size={14} /> 管理后台</a>}
              <a className="btn btn-primary btn-pub" href="/console/">控制台 <Icon name="arrowRight" size={14} /></a>
            </>
          ) : (
            <>
              <a className="pub-login-link" href="/login">登录</a>
              <a className="btn btn-primary btn-pub" href="/register">免费开始 <Icon name="arrowRight" size={14} /></a>
            </>
          )}
          <button className="pub-menu-btn" aria-label="打开菜单" onClick={() => setMobileOpen(!mobileOpen)}>
            <Icon name={mobileOpen ? 'close' : 'menu'} size={22} />
          </button>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter({ user }) {
  return (
    <footer className="pub-footer">
      <div className="pub-container">
        <div className="pub-footer-grid">
          <div className="pub-footer-brand">
            <div className="pub-brand">
              <BrandMark size={32} dark />
              <strong style={{ color: '#f8fafc', fontSize: 16 }}>Universal Token Hub</strong>
            </div>
            <p>面向开发者与企业的泛在大模型 Token 平台。<br />一套接口兼容 OpenAI、Anthropic 与 Gemini 生态。</p>
          </div>
          <div>
            <div className="pub-footer-title">产品</div>
            <a href="/models">模型广场</a>
            <a href="/console/">用户控制台</a>
            <a href="/console/playground">在线调试 Playground</a>
            <a href="/console/tokens">API 令牌管理</a>
          </div>
          <div>
            <div className="pub-footer-title">开发者</div>
            <a href="/#docs">快速接入</a>
            <a href="/models">模型与价格</a>
            <a href="/console/guide">协议与错误码</a>
            <a href="/mcp">MCP Server 端点</a>
          </div>
          <div>
            <div className="pub-footer-title">入口</div>
            <a href="/login">账号登录</a>
            <a href="/register">注册新用户</a>
            <a href="/admin/">管理员后台</a>
            {user && <span className="pub-footer-note">当前登录：{user.username}</span>}
          </div>
        </div>
        <div className="pub-footer-bottom">
          <span>© 2026 Universal Token Hub · 泛在 Token 平台</span>
          <span>兼容 OpenAI / Anthropic / Gemini · SSE 流式 · 多渠道智能路由</span>
        </div>
      </div>
    </footer>
  );
}
