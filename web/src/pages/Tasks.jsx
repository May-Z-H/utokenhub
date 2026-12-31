import React, { useEffect, useState } from 'react';
import { api, fmtTime, fmtUsd } from '../api.js';
import { Modal, Empty, useToast } from '../ui.jsx';

const STATUS = { pending: '排队中', running: '执行中', succeeded: '已完成', failed: '失败', cancelled: '已取消' };

export default function Tasks() {
  const [tasks, setTasks] = useState([]);
  const [detail, setDetail] = useState(null);
  const toast = useToast();
  const load = () => api('/api/tasks').then((d) => setTasks(d.tasks)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  return (
    <>
      <div className="page-head"><div><h2 className="page-title">任务中心</h2><p className="page-desc">图片 / 视频 / 音频异步任务的 task_id 查询、结果与回调状态</p></div><button className="btn" onClick={load}>刷新</button></div>
      <div className="card"><div className="table-wrap">
        {tasks.length ? <table>
          <thead><tr><th>task_id</th><th>模型</th><th>类型</th><th>状态</th><th>进度</th><th>费用</th><th>创建时间</th><th>操作</th></tr></thead>
          <tbody>{tasks.map((t) => <tr key={t.id}>
            <td className="mono cell-strong">{t.task_id}</td>
            <td className="mono">{t.model}</td><td>{t.type}</td>
            <td><span className={`badge ${t.status === 'succeeded' ? 'badge-green' : t.status === 'failed' ? 'badge-red' : 'badge-blue'}`}>{STATUS[t.status] || t.status}</span></td>
            <td>{t.progress}%</td><td>{fmtUsd(t.quota / 1e6)}</td><td className="cell-sub">{fmtTime(t.created_at)}</td>
            <td><button className="btn btn-sm" onClick={() => setDetail(t)}>结果</button></td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无异步任务，可通过 /v1/videos/generations 创建" />}
      </div></div>
      {detail && <Modal title={`任务结果 · ${detail.task_id}`} onClose={() => setDetail(null)}>
        <div className="cell-sub">状态 {STATUS[detail.status]} · 回调 {detail.callback_url || '无'}</div>
        <pre className="code-block" style={{ marginTop: 12, whiteSpace: 'pre-wrap' }}>{detail.error || JSON.stringify(detail.result, null, 2) || '暂无结果'}</pre>
      </Modal>}
    </>
  );
}
