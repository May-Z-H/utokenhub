import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import AdminConsoleApp from '../shells/AdminConsoleApp.jsx';
import { useSession } from '../components/useSession.js';
import { BrandMark, Icon } from '../components/Icons.jsx';
import { ToastProvider } from '../ui.jsx';
import '../styles.css';
import '../portal.css';

function Forbidden({ user, onSwitch }) {
  return (
    <div className="portal-loading">
      <div className="forbidden-card card">
        <BrandMark size={42} />
        <div className="badge badge-red" style={{ marginTop: 16 }}>403 · 非管理员账号</div>
        <h2>无权访问管理后台</h2>
        <p>当前登录账号 <b>{user.username}</b>（{user.role}）不具备管理员权限。管理后台与用户控制台已完全分离，后端接口同样会对非管理员请求返回 403。</p>
        <div className="forbidden-actions">
          <a className="btn btn-primary" href="/console/"><Icon name="users" size={15} /> 进入用户控制台</a>
          <button className="btn" onClick={onSwitch}>退出并切换管理员账号</button>
        </div>
        <a className="forbidden-home" href="/">返回官网首页</a>
      </div>
    </div>
  );
}

function AdminRoot() {
  const { user, checking, logout } = useSession();
  useEffect(() => {
    if (!checking && !user) {
      const back = window.location.pathname + window.location.search;
      window.location.replace(`/login?portal=admin&redirect=${encodeURIComponent(back)}`);
    }
  }, [checking, user]);

  if (checking || !user) {
    return <div className="portal-loading"><div className="portal-loading-box">正在验证管理员身份...</div></div>;
  }
  if (user.role !== 'admin') {
    return <Forbidden user={user} onSwitch={() => { logout(); window.location.href = '/login?portal=admin&redirect=/admin/'; }} />;
  }
  return (
    <ToastProvider>
      <AdminConsoleApp user={user} onLogout={() => { logout(); window.location.href = '/'; }} />
    </ToastProvider>
  );
}

createRoot(document.getElementById('root')).render(<AdminRoot />);
