import React, { useEffect, useState } from 'react';
import { api, fmtNum, fmtUsd, fmtTime } from '../api.js';
import { TrendChart, Empty } from '../ui.jsx';

export default function Dashboard({ user }) {
  const [data, setData] = useState(null);
  useEffect(() => { api('/api/dashboard').then(setData).catch(() => {}); }, []);

  if (!data) return <div className="card"><div className="empty">加载中...</div></div>;
  const o = data.overview;
  const stats = [
    { label: '总请求数', value: fmtNum(o.total_requests), sub: `成功 ${o.success_requests} 次 · 成功率 ${o.success_rate}%`, icon: '📈', color: 'var(--primary-soft)' },
    { label: '累计消耗', value: fmtUsd(o.total_quota_usd), sub: `今日 ${fmtUsd(o.today_quota_usd)} · ${fmtNum(o.today_requests)} 次`, icon: '💰', color: 'var(--warn-soft)' },
    { label: '账户余额', value: fmtUsd(o.my_quota_usd), sub: '可用于调用所有已定价模型', icon: '🪙', color: 'var(--success-soft)' },
    { label: '平均响应', value: `${o.avg_latency} ms`, sub: `活跃渠道 ${o.active_channels} 个 · 令牌 ${o.total_tokens} 个`, icon: '⚡', color: 'var(--purple-soft)' },
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2 className="page-title">仪表盘</h2>
          <p className="page-desc">平台调用概览、消费趋势与资源使用情况</p>
        </div>
      </div>
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        {stats.map((s) => (
          <div className="card stat" key={s.label}>
            <div className="stat-icon" style={{ background: s.color }}>{s.icon}</div>
            <div className="stat-label">{s.label}</div>
            <div className="stat-value">{s.value}</div>
            <div className="stat-sub">{s.sub}</div>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div className="card-title">近 14 日消费趋势（USD）</div><span className="badge badge-blue">实时统计</span></div>
        <div className="card-body"><TrendChart data={data.daily} /></div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div className="card-title">模型调用排行</div></div>
          <div className="table-wrap">
            {data.byModel.length ? <table>
              <thead><tr><th>模型</th><th>请求</th><th>输入 / 输出 Tokens</th><th>消耗</th></tr></thead>
              <tbody>{data.byModel.map((r) => (
                <tr key={r.model}>
                  <td className="cell-strong mono">{r.model}</td>
                  <td>{fmtNum(r.requests)}</td>
                  <td className="cell-sub">{fmtNum(r.input_tokens)} / {fmtNum(r.output_tokens)}</td>
                  <td className="cell-strong">{fmtUsd(r.quota_usd)}</td>
                </tr>
              ))}</tbody>
            </table> : <Empty text="暂无模型调用记录" />}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">渠道负载分布</div></div>
          <div className="table-wrap">
            {data.byChannel.length ? <table>
              <thead><tr><th>渠道</th><th>请求</th><th>平均延迟</th><th>消耗</th></tr></thead>
              <tbody>{data.byChannel.map((r) => (
                <tr key={r.channel_name}>
                  <td className="cell-strong">{r.channel_name}</td>
                  <td>{fmtNum(r.requests)}</td>
                  <td>{Math.round(r.avg_latency)} ms</td>
                  <td className="cell-strong">{fmtUsd(r.quota_usd)}</td>
                </tr>
              ))}</tbody>
            </table> : <Empty text="暂无渠道调用记录" />}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title">最近请求</div></div>
        <div className="table-wrap">
          {data.recentLogs.length ? <table>
            <thead><tr><th>时间</th><th>模型</th><th>渠道</th><th>Tokens</th><th>消耗</th><th>状态</th></tr></thead>
            <tbody>{data.recentLogs.map((l) => (
              <tr key={l.id}>
                <td className="cell-sub">{fmtTime(l.created_at)}</td>
                <td className="mono">{l.model}</td>
                <td>{l.channel_name || '—'}</td>
                <td className="cell-sub">{fmtNum(l.input_tokens)} / {fmtNum(l.output_tokens)}</td>
                <td>{fmtUsd(l.quota_usd)}</td>
                <td><span className={`badge ${l.status_code === 200 ? 'badge-green' : 'badge-red'}`}>{l.status_code}</span></td>
              </tr>
            ))}</tbody>
          </table> : <Empty text="暂无请求日志" />}
        </div>
      </div>
    </>
  );
}
