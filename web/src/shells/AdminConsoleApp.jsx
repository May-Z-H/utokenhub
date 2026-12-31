import React from 'react';
import PortalShell from './PortalShell.jsx';
import Dashboard from '../pages/Dashboard.jsx';
import Monitor from '../pages/Monitor.jsx';
import Logs from '../pages/Logs.jsx';
import Channels from '../pages/Channels.jsx';
import Prices from '../pages/Prices.jsx';
import Users from '../pages/Users.jsx';
import Ops from '../pages/Ops.jsx';
import Settings from '../pages/Settings.jsx';
import Redemptions from '../pages/Redemptions.jsx';

const ADMIN_NAV = [
  { group: '运营与监控', items: [
    { id: 'dashboard', label: '平台总览', icon: 'dashboard' },
    { id: 'monitor', label: '实时监控与压测', icon: 'activity' },
    { id: 'logs', label: '全站调用日志', icon: 'log' },
  ]},
  { group: '渠道与模型', items: [
    { id: 'channels', label: '渠道管理', icon: 'plug' },
    { id: 'prices', label: '模型定价', icon: 'tag' },
    { id: 'go-square', label: '查看模型广场', icon: 'layers', href: '/models' },
  ]},
  { group: '用户与运维', items: [
    { id: 'users', label: '用户管理', icon: 'users' },
    { id: 'redemptions', label: '兑换码管理', icon: 'gift' },
    { id: 'ops', label: '告警与审计', icon: 'shield' },
  ]},
  { group: '系统配置', items: [
    { id: 'settings', label: '系统设置', icon: 'settings' },
  ]},
];

const ADMIN_TITLES = {
  dashboard: '平台运营总览', monitor: '实时监控与压测', logs: '全站调用日志',
  channels: '上游渠道管理', prices: '模型定价管理', users: '平台用户管理',
  redemptions: '兑换码生成与管理', ops: '告警、审计与 Webhook', settings: '系统全局设置',
};

export default function AdminConsoleApp({ user, onLogout }) {
  return (
    <PortalShell
      variant="admin"
      base="/admin"
      user={user}
      onLogout={onLogout}
      navGroups={ADMIN_NAV}
      externalLinks={[
        { label: '切换至用户控制台', href: '/console/', icon: 'users' },
        { label: '模型广场（前台）', href: '/models', icon: 'layers' },
        { label: '官网首页（前台）', href: '/', icon: 'home' },
      ]}
      titles={ADMIN_TITLES}
      topActions={[
        { label: '用户控制台', href: '/console/', icon: 'external' },
      ]}
      renderPage={(page) => {
        switch (page) {
          case 'monitor': return <Monitor />;
          case 'logs': return <Logs />;
          case 'channels': return <Channels />;
          case 'prices': return <Prices />;
          case 'users': return <Users />;
          case 'redemptions': return <Redemptions user={user} />;
          case 'ops': return <Ops />;
          case 'settings': return <Settings />;
          default: return <Dashboard user={user} />;
        }
      }}
    />
  );
}
