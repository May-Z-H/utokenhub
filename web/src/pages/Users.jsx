import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtNum, fmtTime } from '../api.js';
import { Modal, Field, Empty, StatusBadge, useToast } from '../ui.jsx';

const emptyForm = { username: '', email: '', password: '', role: 'user', quota: 10, status: true };

export default function Users() {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [quotaTarget, setQuotaTarget] = useState(null);
  const [quotaDelta, setQuotaDelta] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const load = () => api('/api/users').then((d) => setUsers(d.users)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setOpen(true); };
  const openEdit = (u) => {
    setEditing(u);
    setForm({ username: u.username, email: u.email, password: '', role: u.role, quota: u.quota_usd, status: u.status });
    setOpen(true);
  };
  const save = async () => {
    setBusy(true);
    try {
      const payload = { ...form, quota: Number(form.quota) * 1e6 };
      if (editing) await api(`/api/users/${editing.id}`, { method: 'PUT', body: payload });
      else await api('/api/users', { method: 'POST', body: payload });
      toast('用户已保存', 'success'); setOpen(false); load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  const adjustQuota = async () => {
    try {
      await api(`/api/users/${quotaTarget.id}/quota`, { method: 'POST', body: { delta: Math.round(Number(quotaDelta) * 1e6) } });
      toast('额度已调整', 'success'); setQuotaTarget(null); setQuotaDelta(''); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (u) => {
    if (!window.confirm(`确定删除用户「${u.username}」？其令牌与日志将一并删除。`)) return;
    try { await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">用户管理</h2><p className="page-desc">管理账号、角色、余额与状态</p></div>
        <button className="btn btn-primary" onClick={openCreate}>＋ 新增用户</button>
      </div>
      <div className="card">
        <div className="table-wrap">
          <table>
            <thead><tr><th>用户</th><th>角色</th><th>余额</th><th>累计消耗</th><th>状态</th><th>注册时间</th><th>操作</th></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}>
                <td><div className="cell-strong">{u.username}</div><div className="cell-sub">{u.email}</div></td>
                <td><span className={`badge ${u.role === 'admin' ? 'badge-purple' : 'badge-gray'}`}>{u.role === 'admin' ? '管理员' : '普通用户'}</span></td>
                <td className="cell-strong">{fmtUsd(u.quota_usd)}</td>
                <td>{fmtUsd(u.used_quota_usd)}</td>
                <td><StatusBadge ok={u.status} /></td>
                <td className="cell-sub">{fmtTime(u.created_at)}</td>
                <td>
                  <div className="actions">
                    <button className="btn btn-sm" onClick={() => { setQuotaTarget(u); setQuotaDelta(''); }}>充值/扣减</button>
                    <button className="btn btn-sm" onClick={() => openEdit(u)}>编辑</button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(u)}>删除</button>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table>
          {!users.length && <Empty />}
        </div>
      </div>

      {open && <Modal title={editing ? `编辑用户 #${editing.id}` : '新增用户'} onClose={() => setOpen(false)}
        footer={<><button className="btn" onClick={() => setOpen(false)}>取消</button><button className="btn btn-primary" disabled={busy} onClick={save}>保存</button></>}>
        <div className="form-row">
          <Field label="用户名"><input className="input" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="邮箱"><input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        </div>
        <Field label={editing ? '重置密码（留空不修改）' : '密码（至少 6 位）'}>
          <input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <div className="form-row">
          <Field label="初始余额（USD）"><input className="input" type="number" step="0.01" value={form.quota} onChange={(e) => setForm({ ...form, quota: e.target.value })} /></Field>
          <Field label="角色">
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="user">普通用户</option><option value="admin">管理员</option>
            </select>
          </Field>
        </div>
        <label className="checkbox-row"><input type="checkbox" checked={form.status} onChange={(e) => setForm({ ...form, status: e.target.checked })} />启用账号</label>
      </Modal>}

      {quotaTarget && <Modal title={`调整额度 · ${quotaTarget.username}`} onClose={() => setQuotaTarget(null)}
        footer={<><button className="btn" onClick={() => setQuotaTarget(null)}>取消</button><button className="btn btn-primary" onClick={adjustQuota}>确认</button></>}>
        <p style={{ color: 'var(--muted)' }}>当前余额：<strong>{fmtUsd(quotaTarget.quota_usd)}</strong>。输入正数充值，负数扣减。</p>
        <Field label="变动额度（USD）"><input className="input" type="number" step="0.01" value={quotaDelta} onChange={(e) => setQuotaDelta(e.target.value)} placeholder="如 10 或 -2.5" /></Field>
      </Modal>}
    </>
  );
}
