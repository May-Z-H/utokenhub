import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtNum } from '../api.js';
import { TrendChart, Empty, useToast } from '../ui.jsx';

export default function Monitor() {
  const [data, setData] = useState(null);
  const [bench, setBench] = useState({ model: 'demo-chat', concurrency: 4, requests: 10 });
  const [benchResult, setBenchResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const load = () => api('/api/monitor').then(setData).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);

  const runBench = async () => {
    setBusy(true);
    try { const r = await api('/api/monitor/benchmark', { method: 'POST', body: bench }); setBenchResult(r.summary); toast('压测完成', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  if (!data) return <div className="card"><div className="empty">加载中...</div></div>;
  const cards = [
    { label: 'QPS (5min)', value: data.qps, sub: `近 1 小时 ${data.total_1h} 次请求` },
    { label: 'P50 / P95 / P99', value: `${data.latency.p50} ms`, sub: `${data.latency.p95} / ${data.latency.p99} ms` },
    { label: 'TTFT P50 / P95', value: `${data.ttft.p50} ms`, sub: `${data.ttft.p95} ms` },
    { label: '错误率', value: `${data.error_rate}%`, sub: `断路器 ${data.breakers.length} 个` },
    { label: '近 1 小时营收', value: fmtUsd(data.cost_1h), sub: `毛利 ${fmtUsd(data.gross_margin_1h)}` },
    { label: '前缀缓存', value: `${data.cache.hits} 次命中`, sub: `节省 ${fmtNum(data.cache.tokens_saved)} tokens` },
  ];

  return (
    <>
      <div className="page-head"><div><h2 className="page-title">监控面板</h2><p className="page-desc">QPS、延迟分位、渠道成功率、成本趋势与并发压测</p></div><button className="btn" onClick={load}>刷新</button></div>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        {cards.map((c) => <div className="card stat" key={c.label}><div className="stat-label">{c.label}</div><div className="stat-value" style={{ fontSize: 20 }}>{c.value}</div><div className="stat-sub">{c.sub}</div></div>)}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div className="card-title">30 日消费与成本趋势</div></div>
        <div className="card-body"><TrendChart data={(data.trend || []).map((t) => ({ ...t, quota_usd: t.quota_usd, requests: 0 }))} /></div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div className="card-title">渠道成功率（1h）</div></div>
          <div className="table-wrap">{data.channels.length ? <table>
            <thead><tr><th>渠道</th><th>请求</th><th>成功率</th><th>平均延迟</th></tr></thead>
            <tbody>{data.channels.map((c) => <tr key={c.name}>
              <td className="cell-strong">{c.name}</td><td>{c.requests}</td>
              <td><span className={`badge ${c.success_rate >= 95 ? 'badge-green' : 'badge-red'}`}>{c.success_rate}%</span></td>
              <td>{c.avg_latency} ms</td>
            </tr>)}</tbody>
          </table> : <Empty text="暂无渠道调用" />}</div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">压测（单请求 / 多并发）</div></div>
          <div className="card-body">
            <div className="form-row">
              <div className="field"><label>模型</label><input className="input" value={bench.model} onChange={(e) => setBench({ ...bench, model: e.target.value })} /></div>
              <div className="field"><label>并发数</label><input className="input" type="number" min="1" max="50" value={bench.concurrency} onChange={(e) => setBench({ ...bench, concurrency: e.target.value })} /></div>
            </div>
            <div className="field"><label>总请求数</label><input className="input" type="number" min="1" max="200" value={bench.requests} onChange={(e) => setBench({ ...bench, requests: e.target.value })} /></div>
            <button className="btn btn-primary" disabled={busy} onClick={runBench}>{busy ? '压测中...' : '开始压测'}</button>
            {benchResult && <div style={{ marginTop: 14 }}>
              <div className="cell-sub">成功 {benchResult.success} / 失败 {benchResult.failed} · 错误率 {benchResult.error_rate}% · 吞吐 {benchResult.throughput_rps} req/s</div>
              <div className="cell-sub">延迟 P50/P95/P99：{benchResult.latency.p50}/{benchResult.latency.p95}/{benchResult.latency.p99} ms</div>
              <div className="cell-sub">TTFT P50/P95：{benchResult.ttft.p50}/{benchResult.ttft.p95} ms · 耗时 {benchResult.elapsed_ms} ms</div>
            </div>}
          </div>
        </div>
      </div>

      {data.breakers.length > 0 && <div className="card"><div className="card-head"><div className="card-title">打开的断路器</div></div>
        <div className="card-body">{data.breakers.map((b) => <span key={b.id} className="badge badge-red" style={{ marginRight: 8 }}>{b.name} · 错误 {b.error_count}</span>)}</div>
      </div>}
    </>
  );
}
