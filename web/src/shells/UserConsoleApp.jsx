import React from 'react';
import PortalShell from './PortalShell.jsx';
import Dashboard from '../pages/Dashboard.jsx';
import Tokens from '../pages/Tokens.jsx';
import Logs from '../pages/Logs.jsx';
import Playground from '../pages/Playground.jsx';
import Tasks from '../pages/Tasks.jsx';
import Billing from '../pages/Billing.jsx';
import Redemptions from '../pages/Redemptions.jsx';
import Organization from '../pages/Organization.jsx';
import Guide from '../pages/Guide.jsx';

const USER_NAV = [
  { group: '我的空间', items: [
    { id: 'dashboard', label: '用量概览', icon: 'dashboard' },
    { id: 'tokens', label: 'API 令牌', icon: 'key' },
    { id: 'logs', label: '调用日志', icon: 'log' },
  ]},
  { group: '调试与开发', items: [
    { id: 'playground', label: '在线调试', icon: 'sparkles' },
    { id: 'tasks', label: '任务中心', icon: 'film' },
    { id: 'guide', label: '接入文档', icon: 'book' },
    { id: 'go-square', label: '模型广场', icon: 'layers', href: '/models' },
  ]},
  { group: '财务与团队', items: [
    { id: 'billing', label: '钱包与账单', icon: 'wallet' },
    { id: 'redemptions', label: '兑换码充值', icon: 'gift' },
    { id: 'organization', label: '组织与项目', icon: 'building' },
  ]},
];

const USER_TITLES = {
  dashboard: '用量概览', tokens: 'API 令牌', logs: '调用日志',
  playground: '在线调试 Playground', tasks: '异步任务中心', guide: '开发者接入文档',
  billing: '钱包与账单', redemptions: '兑换码充值', organization: '组织与项目',
};

export default function UserConsoleApp({ user, onLogout }) {
  const topActions = [
    { label: '模型广场', href: '/models', icon: 'layers' },
    ...(user.role === 'admin' ? [{ label: '进入管理后台', href: '/admin/', icon: 'shield', primary: true }] : []),
  ];
  return (
    <PortalShell
      variant="user"
      base="/console"
      user={user}
      onLogout={onLogout}
      navGroups={USER_NAV}
      externalLinks={[
        { label: '返回官网首页', href: '/', icon: 'home' },
        { label: '模型广场（独立页）', href: '/models', icon: 'layers' },
        ...(user.role === 'admin' ? [{ label: '切换至管理后台', href: '/admin/', icon: 'shield' }] : []),
      ]}
      titles={USER_TITLES}
      topActions={topActions}
      renderPage={(page, ctx) => {
        switch (page) {
          case 'tokens': return <Tokens user={user} />;
          case 'logs': return <Logs />;
          case 'playground': return <Playground initialModel={ctx.playgroundModel} />;
          case 'tasks': return <Tasks />;
          case 'guide': return <Guide />;
          case 'billing': return <Billing user={user} />;
          case 'redemptions': return <Redemptions user={user} />;
          case 'organization': return <Organization />;
          default: return <Dashboard user={user} />;
        }
      }}
    />
  );
}
