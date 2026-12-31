import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtNum, fmtDate } from '../api.js';
import { Modal, Field, Empty, StatusBadge, CopyButton, useToast } from '../ui.jsx';

const emptyForm = {
  name: '', user_id: '', quota: -1, expires_at: '', status: true,
  model_limits: '', ip_whitelist: '', prefix: 'sk-',
  project_id: '', rpm_limit: 0, tpm_limit: 0, concurrency_limit: 0, daily_limit: 0, tag: '',
};
const toDateInput = (ts) => ts ? new Date(ts * 1000).toISOString().slice(0, 10) : '';
const fromDateInput = (s) => s ? Math.floor(new Date(s + 'T23:59:59').getTime() / 1000) : null;

export default function Tokens({ user }) {
  const [tokens, setTokens] = useState([]);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const isAdmin = user.role === 'admin';

  const load = () => api('/api/tokens').then((d) => setTokens(d.tokens)).catch((e) => toast(e.message, 'error'));
  useEffect(() => {
    load();
    if (isAdmin) api('/api/users').then((d) => setUsers(d.users)).catch(() => {});
  }, [isAdmin]);

  const openCreate = () => { setEditing(null); setForm({ ...emptyForm, user_id: isAdmin ? '' : String(user.id) }); setOpen(true); };
  const openEdit = (t) => {
    setEditing(t);
    setForm({
      name: t.name, user_id: String(t.user_id), quota: t.quota,
      expires_at: toDateInput(t.expires_at), status: t.status,
      model_limits: t.model_limits.join('\n'), ip_whitelist: t.ip_whitelist.join('\n'), prefix: 'sk-',
      project_id: t.project_id || '', rpm_limit: t.rpm_limit, tpm_limit: t.tpm_limit,
      concurrency_limit: t.concurrency_limit, daily_limit: t.daily_limit, tag: t.tag || '',
    });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) return toast('请填写令牌名称', 'error');
    setBusy(true);
    try {
      const payload = {
        name: form.name, quota: form.quota === '' ? -1 : Number(form.quota),
        expires_at: fromDateInput(form.expires_at), status: form.status,
        model_limits: form.model_limits, ip_whitelist: form.ip_whitelist, prefix: form.prefix,
        project_id: form.project_id || null, rpm_limit: Number(form.rpm_limit) || 0,
        tpm_limit: Number(form.tpm_limit) || 0, concurrency_limit: Number(form.concurrency_limit) || 0,
        daily_limit: Number(form.daily_limit) || 0, tag: form.tag,
      };
      if (isAdmin && !editing && form.user_id) payload.user_id = Number(form.user_id);
      const r = editing
        ? await api(`/api/tokens/${editing.id}`, { method: 'PUT', body: payload })
        : await api('/api/tokens', { method: 'POST', body: payload });
      setOpen(false);
      if (!editing) setCreatedKey(r.token.key);
      toast(editing ? '令牌已更新' : '令牌已创建', 'success');
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const toggle = async (t) => {
    try { await api(`/api/tokens/${t.id}`, { method: 'PUT', body: { status: !t.status } }); toast('状态已更新', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (t) => {
    if (!window.confirm(`确定删除令牌「${t.name}」？使用此令牌的请求将立即失效。`)) return;
    try { await api(`/api/tokens/${t.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">API 令牌</h2><p className="page-desc">管理访问密钥、额度上限、模型范围与 IP 白名单</p></div>
        <button className="btn btn-primary" onClick={openCreate}>＋ 创建令牌</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          {tokens.length ? <table>
            <thead><tr><th>名称 / 密钥</th><th>额度</th><th>已用</th><th>过期时间</th><th>模型限制</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>{tokens.map((t) => (
              <tr key={t.id}>
                <td>
                  <div className="cell-strong">{t.name}</div>
                  <div className="cell-sub mono">{t.key}</div>
                </td>
                <td>{t.quota < 0 ? <span className="badge badge-blue">不限</span> : fmtUsd(t.quota / 1e6)}</td>
                <td>{fmtUsd(t.used_quota / 1e6)}</td>
                <td className="cell-sub">{t.expires_at ? fmtDate(t.expires_at) : '永不过期'}</td>
                <td className="cell-sub">{t.model_limits.length ? t.model_limits.slice(0, 2).join(', ') + (t.model_limits.length > 2 ? '...' : '') : '全部模型'}</td>
                <td><StatusBadge ok={t.status && !t.expired} labelOff={t.expired ? '已过期' : '禁用'} /></td>
                <td>
                  <div className="actions">
                    <button className="btn btn-sm" onClick={() => toggle(t)}>{t.status ? '禁用' : '启用'}</button>
                    <button className="btn btn-sm" onClick={() => openEdit(t)}>编辑</button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(t)}>删除</button>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table> : <Empty text="还没有令牌，创建一个令牌即可开始调用网关" />}
        </div>
      </div>

      {createdKey && <Modal title="令牌已创建" onClose={() => setCreatedKey('')} footer={<button className="btn btn-primary" onClick={() => setCreatedKey('')}>我已保存</button>}>
        <p>请立即复制并妥善保存，<strong>完整密钥仅显示这一次</strong>：</p>
        <div className="key-box" style={{ marginBottom: 14 }}>{createdKey}</div>
        <CopyButton value={createdKey} label="复制完整密钥" />
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 16 }}>调用示例：<code>Authorization: Bearer {createdKey.slice(0, 12)}...</code></p>
      </Modal>}

      {open && <Modal
        title={editing ? `编辑令牌 #${editing.id}` : '创建 API 令牌'}
        onClose={() => setOpen(false)}
        footer={<>
          <button className="btn" onClick={() => setOpen(false)}>取消</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? '保存中...' : '保存'}</button>
        </>}
      >
        <Field label="令牌名称"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：生产环境应用" /></Field>
        {isAdmin && !editing && <Field label="所属用户" hint="不选择则归属于当前管理员">
          <select className="select" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })}>
            <option value="">当前管理员（{user.username}）</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.username} · 余额 {fmtUsd(u.quota_usd)}</option>)}
          </select>
        </Field>}
        <div className="form-row">
          <Field label="令牌额度（USD）" hint="-1 表示不限制，仍受用户余额约束">
            <input className="input" type="number" step="0.01" value={form.quota < 0 ? -1 : form.quota / 1e6} onChange={(e) => {
              const v = Number(e.target.value);
              setForm({ ...form, quota: v < 0 ? -1 : Math.round(v * 1e6) });
            }} />
          </Field>
          <Field label="过期日期" hint="留空表示永不过期">
            <input className="input" type="date" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
          </Field>
        </div>
        {!editing && <Field label="密钥前缀" hint="默认 sk-，便于兼容 OpenAI 客户端">
          <input className="input mono" value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })} />
        </Field>}
        <Field label="允许的模型（每行一个）" hint="留空表示不限制模型">
          <textarea className="textarea mono" value={form.model_limits} onChange={(e) => setForm({ ...form, model_limits: e.target.value })} placeholder="gpt-4o-mini&#10;deepseek-chat" />
        </Field>
        <Field label="IP 白名单（每行一条，支持 CIDR 与通配符）" hint="留空表示不限制来源 IP，如 192.168.1.0/24">
          <textarea className="textarea mono" value={form.ip_whitelist} onChange={(e) => setForm({ ...form, ip_whitelist: e.target.value })} />
        </Field>
        <div className="form-row">
          <Field label="成本分摊 tag"><input className="input mono" value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} /></Field>
          <Field label="项目 ID（可分项目）"><input className="input" type="number" value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="RPM 限额"><input className="input" type="number" value={form.rpm_limit} onChange={(e) => setForm({ ...form, rpm_limit: e.target.value })} /></Field>
          <Field label="TPM 限额"><input className="input" type="number" value={form.tpm_limit} onChange={(e) => setForm({ ...form, tpm_limit: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="并发数"><input className="input" type="number" value={form.concurrency_limit} onChange={(e) => setForm({ ...form, concurrency_limit: e.target.value })} /></Field>
          <Field label="日限额（quota）"><input className="input" type="number" value={form.daily_limit} onChange={(e) => setForm({ ...form, daily_limit: e.target.value })} /></Field>
        </div>
        <label className="checkbox-row"><input type="checkbox" checked={form.status} onChange={(e) => setForm({ ...form, status: e.target.checked })} />启用令牌</label>
      </Modal>}
    </>
  );
}
