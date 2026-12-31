import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtTime } from '../api.js';
import { Modal, Field, Empty, useToast, StatusBadge } from '../ui.jsx';

export default function Organization() {
  const [orgs, setOrgs] = useState([]);
  const [members, setMembers] = useState([]);
  const [projects, setProjects] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState('');
  const [form, setForm] = useState({});
  const toast = useToast();

  const load = () => {
    api('/api/organizations').then((d) => { setOrgs(d.organizations); if (!selected && d.organizations[0]) setSelected(d.organizations[0].id); }).catch(() => {});
    api('/api/projects').then((d) => setProjects(d.projects)).catch(() => {});
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (selected) api(`/api/organizations/${selected}/members`).then((d) => setMembers(d.members)).catch(() => {}); }, [selected]);

  const submit = async () => {
    try {
      if (open === 'org') await api('/api/organizations', { method: 'POST', body: form });
      if (open === 'member') await api(`/api/organizations/${selected}/members`, { method: 'POST', body: form });
      if (open === 'project') await api('/api/projects', { method: 'POST', body: form });
      toast('已保存', 'success'); setOpen(''); setForm({}); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const delProject = async (id) => {
    try { await api(`/api/projects/${id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head"><div><h2 className="page-title">组织与项目</h2><p className="page-desc">团队共享额度、成员角色（Owner/Admin/Member）、项目独立账单与成本 tag</p></div>
        <div className="actions"><button className="btn" onClick={() => { setOpen('org'); setForm({}); }}>＋ 组织</button><button className="btn btn-primary" onClick={() => { setOpen('project'); setForm({}); }}>＋ 项目</button></div>
      </div>
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div className="card-title">组织</div></div>
          <div className="table-wrap">{orgs.length ? <table>
            <thead><tr><th>名称</th><th>额度</th><th>已用</th><th>状态</th><th>创建时间</th></tr></thead>
            <tbody>{orgs.map((o) => <tr key={o.id} onClick={() => setSelected(o.id)} style={{ cursor: 'pointer', background: selected === o.id ? 'var(--primary-soft)' : undefined }}>
              <td className="cell-strong">{o.name}</td><td>{fmtUsd(o.quota / 1e6)}</td><td>{fmtUsd(o.used_quota / 1e6)}</td>
              <td><StatusBadge ok={o.status} /></td><td className="cell-sub">{fmtTime(o.created_at)}</td>
            </tr>)}</tbody>
          </table> : <Empty text="暂无组织" />}</div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">成员（组织 #{selected || '—'}）</div><button className="btn btn-sm" onClick={() => { setOpen('member'); setForm({}); }}>添加成员</button></div>
          <div className="table-wrap">{members.length ? <table>
            <thead><tr><th>用户</th><th>邮箱</th><th>角色</th><th>加入时间</th></tr></thead>
            <tbody>{members.map((m) => <tr key={m.id}><td className="cell-strong">{m.username}</td><td className="cell-sub">{m.email}</td>
              <td><span className={`badge ${m.role === 'owner' ? 'badge-purple' : m.role === 'admin' ? 'badge-blue' : 'badge-gray'}`}>{m.role}</span></td>
              <td className="cell-sub">{fmtTime(m.created_at)}</td></tr>)}</tbody>
          </table> : <Empty text="暂无成员" />}</div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">项目与成本分摊 tag</div></div>
        <div className="table-wrap">{projects.length ? <table>
          <thead><tr><th>项目</th><th>成本 tag</th><th>额度</th><th>所属用户</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>{projects.map((p) => <tr key={p.id}>
            <td className="cell-strong">{p.name}</td><td><span className="badge badge-blue">{p.tag || '—'}</span></td>
            <td>{p.quota < 0 ? '不限' : fmtUsd(p.quota / 1e6)}</td><td>#{p.user_id}</td>
            <td><StatusBadge ok={p.status} /></td>
            <td><button className="btn btn-sm btn-danger" onClick={() => delProject(p.id)}>删除</button></td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无项目" />}</div>
      </div>

      {open && <Modal title={{ org: '新建组织', member: '添加成员', project: '新建项目' }[open]} onClose={() => setOpen('')}
        footer={<><button className="btn" onClick={() => setOpen('')}>取消</button><button className="btn btn-primary" onClick={submit}>保存</button></>}>
        {open === 'org' && <Field label="组织名称"><input className="input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>}
        {open === 'member' && <>
          <Field label="用户名"><input className="input" value={form.username || ''} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="角色"><select className="select" value={form.role || 'member'} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="member">Member</option><option value="admin">Admin</option><option value="owner">Owner</option>
          </select></Field>
        </>}
        {open === 'project' && <>
          <Field label="项目名称"><input className="input" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="成本分摊 tag" hint="日志会带上该 tag，便于按项目对账"><input className="input mono" value={form.tag || ''} onChange={(e) => setForm({ ...form, tag: e.target.value })} /></Field>
        </>}
      </Modal>}
    </>
  );
}
