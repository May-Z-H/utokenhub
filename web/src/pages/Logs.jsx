import React, { useEffect, useState } from 'react';
import { api, fmtNum, fmtUsd, fmtTime } from '../api.js';
import { Empty, Pagination, useToast } from '../ui.jsx';

export default function Logs() {
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ model: '', status_code: '', keyword: '' });
  const [models, setModels] = useState([]);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  useEffect(() => { api('/api/models').then((d) => setModels(d.models.map((m) => m.model))).catch(() => {}); }, []);

  const load = () => {
    setLoading(true);
    const q = new URLSearchParams({ page, page_size: 20 });
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
    api(`/api/logs?${q}`).then((d) => { setLogs(d.logs); setTotal(d.total); })
      .catch((e) => toast(e.message, 'error')).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, [page, filters]);

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">调用日志</h2><p className="page-desc">逐条记录请求模型、渠道、Token 消耗、费用与错误信息</p></div>
      </div>
      <div className="card">
        <div className="card-body" style={{ paddingBottom: 12 }}>
          <div className="toolbar">
            <input className="input" placeholder="模型名称" value={filters.model} onChange={(e) => { setPage(1); setFilters({ ...filters, model: e.target.value }); }} />
            <select className="select" value={filters.status_code} onChange={(e) => { setPage(1); setFilters({ ...filters, status_code: e.target.value }); }}>
              <option value="">全部状态</option><option value="200">成功 (200)</option><option value="402">额度不足 (402)</option><option value="500">上游错误 (500)</option><option value="502">网关错误 (502)</option>
            </select>
            <input className="input" placeholder="搜索模型 / 渠道 / 错误" value={filters.keyword} onChange={(e) => { setPage(1); setFilters({ ...filters, keyword: e.target.value }); }} />
            <div className="spacer" />
            <button className="btn" onClick={load}>刷新</button>
          </div>
        </div>
        <div className="table-wrap">
          {logs.length ? <table>
            <thead><tr><th>时间</th><th>模型</th><th>渠道</th><th>输入 / 输出 / 缓存</th><th>费用</th><th>耗时</th><th>状态</th></tr></thead>
            <tbody>{logs.map((l) => (
              <tr key={l.id}>
                <td className="cell-sub" style={{ whiteSpace: 'nowrap' }}>{fmtTime(l.created_at)}</td>
                <td className="mono cell-strong">{l.model}</td>
                <td>{l.channel_name || '—'}</td>
                <td className="cell-sub mono">{fmtNum(l.input_tokens)} / {fmtNum(l.output_tokens)} / {fmtNum(l.cached_tokens)}</td>
                <td className="cell-strong">{fmtUsd(l.quota_usd)}</td>
                <td className="cell-sub">{l.latency_ms} ms</td>
                <td>
                  <span className={`badge ${l.status_code === 200 ? 'badge-green' : 'badge-red'}`}>{l.status_code}</span>
                  {l.error_message && <div className="cell-sub" style={{ maxWidth: 240, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={l.error_message}>{l.error_message}</div>}
                </td>
              </tr>
            ))}</tbody>
          </table> : <Empty text={loading ? '加载中...' : '没有符合条件的日志'} />}
        </div>
        <Pagination page={page} pageSize={20} total={total} onChange={setPage} />
      </div>
    </>
  );
}
