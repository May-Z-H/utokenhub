import React, { useEffect, useState } from 'react';
import { api, fmtTime } from '../api.js';
import { Modal, Field, Empty, StatusBadge, useToast } from '../ui.jsx';

export default function Ops() {
  const [tab, setTab] = useState('alerts');
  const [alerts, setAlerts] = useState([]);
  const [rules, setRules] = useState([]);
  const [audit, setAudit] = useState([]);
  const [hooks, setHooks] = useState([]);
  const [errors, setErrors] = useState([]);
  const [changelog, setChangelog] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', url: '', events: ['task.completed', 'balance.low', 'alert'] });
  const toast = useToast();

  const load = () => {
    api('/api/alerts').then((d) => setAlerts(d.alerts)).catch(() => {});
    api('/api/alert-rules').then((d) => setRules(d.rules)).catch(() => {});
    api('/api/audit').then((d) => setAudit(d.logs)).catch(() => {});
    api('/api/webhooks').then((d) => setHooks(d.webhooks)).catch(() => {});
    api('/api/errors').then((d) => setErrors(d.codes)).catch(() => {});
    api('/api/changelog').then((d) => setChangelog(d.changelog)).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  const resolve = async (id) => { try { await api(`/api/alerts/${id}/resolve`, { method: 'POST' }); load(); } catch (e) { toast(e.message, 'error'); } };
  const updateRule = async (r, patch) => { try { await api(`/api/alert-rules/${r.id}`, { method: 'PUT', body: patch }); load(); } catch (e) { toast(e.message, 'error'); } };
  const addHook = async () => {
    try { await api('/api/webhooks', { method: 'POST', body: form }); toast('Webhook 已添加', 'success'); setOpen(false); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const delHook = async (id) => { try { await api(`/api/webhooks/${id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'error'); } };

  return (
    <>
      <div className="page-head"><div><h2 className="page-title">运维与开发者</h2><p className="page-desc">告警规则、审计日志、Webhook 回调、错误码与变更日志</p></div>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>＋ Webhook</button>
      </div>
      <div className="tabs" style={{ marginBottom: 16 }}>
        {[['alerts', '告警'], ['rules', '告警规则'], ['audit', '审计日志'], ['hooks', 'Webhook'], ['errors', '错误码'], ['changelog', '变更日志']].map(([k, v]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{v}</button>
        ))}
      </div>
      <div className="card"><div className="table-wrap">
        {tab === 'alerts' && (alerts.length ? <table>
          <thead><tr><th>级别</th><th>类型</th><th>消息</th><th>时间</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>{alerts.map((a) => <tr key={a.id}>
            <td><span className={`badge ${a.level === 'critical' ? 'badge-red' : 'badge-amber'}`}>{a.level}</span></td>
            <td>{a.type}</td><td>{a.message}</td><td className="cell-sub">{fmtTime(a.created_at)}</td>
            <td><StatusBadge ok={a.status === 0} labelOn="未处理" labelOff="已处理" /></td>
            <td>{a.status === 0 && <button className="btn btn-sm" onClick={() => resolve(a.id)}>标记处理</button>}</td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无告警" />)}

        {tab === 'rules' && <table>
          <thead><tr><th>规则</th><th>类型</th><th>阈值</th><th>启用</th></tr></thead>
          <tbody>{rules.map((r) => <tr key={r.id}>
            <td className="cell-strong">{r.name}</td><td className="mono">{r.type}</td>
            <td><input className="input" style={{ width: 120 }} type="number" defaultValue={r.threshold}
              onBlur={(e) => updateRule(r, { threshold: Number(e.target.value) })} /></td>
            <td><label className="checkbox-row"><input type="checkbox" checked={Boolean(r.enabled)} onChange={(e) => updateRule(r, { enabled: e.target.checked })} /></label></td>
          </tr>)}</tbody>
        </table>}

        {tab === 'audit' && (audit.length ? <table>
          <thead><tr><th>时间</th><th>操作者</th><th>动作</th><th>对象</th><th>详情</th><th>IP</th></tr></thead>
          <tbody>{audit.map((a) => <tr key={a.id}>
            <td className="cell-sub">{fmtTime(a.created_at)}</td><td>{a.actor}</td>
            <td><span className="badge badge-blue">{a.action}</span></td><td>{a.target}</td>
            <td className="cell-sub">{a.detail}</td><td className="cell-sub">{a.ip}</td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无审计记录" />)}

        {tab === 'hooks' && (hooks.length ? <table>
          <thead><tr><th>名称</th><th>URL</th><th>订阅事件</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>{hooks.map((h) => <tr key={h.id}>
            <td className="cell-strong">{h.name}</td><td className="mono">{h.url}</td>
            <td>{h.events.map((e) => <span key={e} className="badge badge-gray" style={{ marginRight: 4 }}>{e}</span>)}</td>
            <td><StatusBadge ok={h.status} /></td>
            <td><div className="actions">
              <button className="btn btn-sm" onClick={() => api(`/api/webhooks/${h.id}/test`, { method: 'POST' }).then(() => toast('测试事件已派发', 'success'))}>测试</button>
              <button className="btn btn-sm btn-danger" onClick={() => delHook(h.id)}>删除</button>
            </div></td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无 Webhook" />)}

        {tab === 'errors' && <table>
          <thead><tr><th>错误码</th><th>HTTP</th><th>说明</th></tr></thead>
          <tbody>{errors.map((e) => <tr key={e.code}>
            <td className="mono cell-strong">{e.code}</td><td>{e.http_status}</td><td>{e.description}</td>
          </tr>)}</tbody>
        </table>}

        {tab === 'changelog' && <div style={{ padding: 20 }}>
          {changelog.map((c) => <div key={c.version} style={{ marginBottom: 18 }}>
            <div className="cell-strong">v{c.version} · {c.date}</div>
            <ul style={{ color: 'var(--muted)', fontSize: 13, marginTop: 6 }}>{c.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>)}
        </div>}
      </div></div>

      {open && <Modal title="新增 Webhook" onClose={() => setOpen(false)} footer={<><button className="btn" onClick={() => setOpen(false)}>取消</button><button className="btn btn-primary" onClick={addHook}>保存</button></>}>
        <Field label="名称"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="回调 URL"><input className="input mono" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/hook" /></Field>
        <Field label="签名密钥（可选）"><input className="input" value={form.secret || ''} onChange={(e) => setForm({ ...form, secret: e.target.value })} /></Field>
        <Field label="订阅事件（逗号分隔，留空表示全部）">
          <input className="input mono" value={form.events.join(',')} onChange={(e) => setForm({ ...form, events: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </Field>
      </Modal>}
    </>
  );
}
