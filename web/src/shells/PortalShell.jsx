import React, { useEffect, useMemo, useState } from 'react';
import { fmtUsd } from '../api.js';
import { Icon, BrandMark } from '../components/Icons.jsx';

function readPage(base, validIds, fallback) {
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  const rest = p.startsWith(base) ? p.slice(base.length).replace(/^\/+/, '') : '';
  const id = rest.split('/')[0] || fallback;
  return validIds.includes(id) ? id : fallback;
}

export default function PortalShell({ variant, base, user, onLogout, navGroups, externalLinks = [], titles, renderPage, topActions = [] }) {
  const validIds = useMemo(() => navGroups.flatMap((g) => g.items.filter((i) => !i.href).map((i) => i.id)), [navGroups]);
  const [page, setPage] = useState(() => readPage(base, validIds, 'dashboard'));
  const [mobileNav, setMobileNav] = useState(false);
  const [playgroundModel, setPlaygroundModel] = useState(() => new URLSearchParams(window.location.search).get('model') || '');

  useEffect(() => {
    const onPop = () => {
      setPage(readPage(base, validIds, 'dashboard'));
      setPlaygroundModel(new URLSearchParams(window.location.search).get('model') || '');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [base, validIds]);

  const go = (id) => {
    setPlaygroundModel('');
    window.history.pushState({}, '', `${base}/${id}`);
    setPage(id);
    setMobileNav(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const isAdmin = variant === 'admin';
  return (
    <div className={`portal-shell ${isAdmin ? 'admin-shell' : 'user-shell'}`}>
      <aside className={`portal-sidebar ${mobileNav ? 'is-open' : ''}`}>
        <a className="portal-brand" href={isAdmin ? '/admin/' : '/console/'}>
          <BrandMark size={34} dark={isAdmin} />
          <div>
            <div className="portal-brand-name">{isAdmin ? 'Token Hub 管理后台' : 'Token Hub 控制台'}</div>
            <div className="portal-brand-sub">{isAdmin ? 'ADMINISTRATOR' : 'USER WORKSPACE'}</div>
          </div>
        </a>

        <nav className="portal-nav">
          {navGroups.map((g) => (
            <div className="portal-nav-group" key={g.group}>
              <div className="portal-nav-label">{g.group}</div>
              {g.items.map((i) => (
                i.href ? (
                  <a key={i.id} href={i.href} className="portal-nav-item">
                    <Icon name={i.icon} size={17} /><span>{i.label}</span>
                    <Icon name="external" size={12} className="portal-ext-icon" />
                  </a>
                ) : (
                  <button key={i.id} className={`portal-nav-item ${page === i.id ? 'active' : ''}`} onClick={() => go(i.id)}>
                    <Icon name={i.icon} size={17} /><span>{i.label}</span>
                  </button>
                )
              ))}
            </div>
          ))}

          <div className="portal-nav-group portal-nav-portals">
            <div className="portal-nav-label">门户导航</div>
            {externalLinks.map((l) => (
              <a key={l.label} href={l.href} className="portal-nav-item">
                <Icon name={l.icon} size={17} /><span>{l.label}</span>
                <Icon name="external" size={12} className="portal-ext-icon" />
              </a>
            ))}
          </div>
        </nav>

        <div className="portal-side-foot">
          <div className="portal-user-card">
            <div className="portal-avatar">{user.username.slice(0, 1).toUpperCase()}</div>
            <div className="portal-user-info">
              <strong>{user.username}</strong>
              <span>{isAdmin ? '系统管理员' : `普通用户 · ${fmtUsd(user.quota_usd)}`}</span>
            </div>
            <button className="icon-btn portal-logout" title="退出登录" onClick={onLogout}><Icon name="logout" size={16} /></button>
          </div>
        </div>
      </aside>
      {mobileNav && <div className="portal-backdrop" onClick={() => setMobileNav(false)} />}

      <div className="portal-main">
        <header className="portal-topbar">
          <div className="portal-topbar-left">
            <button className="icon-btn portal-mobile-toggle" onClick={() => setMobileNav(true)} aria-label="展开菜单"><Icon name="menu" size={20} /></button>
            <span className={`portal-badge ${isAdmin ? 'badge-admin' : 'badge-user'}`}>{isAdmin ? 'ADMIN' : 'USER'}</span>
            <span className="portal-topbar-title">{titles[page] || ''}</span>
          </div>
          <div className="portal-topbar-right">
            {isAdmin && <span className="balance-pill" title="全平台可用模型">全模型路由正常</span>}
            {!isAdmin && <a className="balance-pill" href="/console/billing" onClick={(e) => { e.preventDefault(); go('billing'); }}>余额 {fmtUsd(user.quota_usd)}</a>}
            {topActions.map((a) => (
              a.onClick ? (
                <button key={a.label} className={`btn btn-sm ${a.primary ? 'btn-primary' : ''}`} onClick={a.onClick}>{a.icon && <Icon name={a.icon} size={14} />}{a.label}</button>
              ) : (
                <a key={a.label} className={`btn btn-sm ${a.primary ? 'btn-primary' : ''}`} href={a.href}>{a.icon && <Icon name={a.icon} size={14} />}{a.label}</a>
              )
            ))}
            <button className="btn btn-sm btn-ghost" title="退出登录" onClick={onLogout}><Icon name="logout" size={15} /></button>
          </div>
        </header>
        <main className="portal-content">{renderPage(page, { go, playgroundModel, setPlaygroundModel })}</main>
      </div>
    </div>
  );
}
