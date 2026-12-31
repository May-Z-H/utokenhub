import React, { useEffect, useState } from 'react';
import { api, fmtTime } from '../api.js';
import { Modal, Field, Empty, StatusBadge, useToast } from '../ui.jsx';

const emptyForm = {
  name: '', type: 'openai', base_url: '', api_key: '', models: '',
  model_mapping: '', weight: 1, priority: 0, status: true, auto_disable: true,
  group_name: 'default', rpm_limit: 0, tpm_limit: 0, concurrency_limit: 0,
  timeout_ms: 0, multiplier: 1, route_strategy: 'weight', gray_percent: 0,
};

export default function Channels() {
  const [channels, setChannels] = useState([]);
  const [providers, setProviders] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const load = () => api('/api/channels').then((d) => setChannels(d.channels)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); api('/api/providers').then((d) => setProviders(d.providers)); }, []);

  const onTypeChange = (type) => {
    const p = providers.find((x) => x.type === type);
    setForm((f) => ({ ...f, type, base_url: p?.defaultBaseUrl || '', models: (p?.models || []).join('\n') }));
  };
  const openCreate = () => { setEditing(null); setForm(emptyForm); setOpen(true); };
  const openEdit = (ch) => {
    setEditing(ch);
    setForm({
      name: ch.name, type: ch.type, base_url: ch.base_url, api_key: '',
      models: ch.models.join('\n'),
      model_mapping: Object.entries(ch.model_mapping || {}).map(([k, v]) => `${k}=${v}`).join('\n'),
      weight: ch.weight, priority: ch.priority, status: ch.status, auto_disable: ch.auto_disable,
      group_name: ch.group_name, rpm_limit: ch.rpm_limit, tpm_limit: ch.tpm_limit,
      concurrency_limit: ch.concurrency_limit, timeout_ms: ch.timeout_ms,
      multiplier: ch.multiplier, route_strategy: ch.route_strategy, gray_percent: ch.gray_percent,
    });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) return toast('请填写渠道名称', 'error');
    setBusy(true);
    try {
      const payload = {
        ...form,
        models: form.models,
        model_mapping: form.model_mapping,
        weight: Number(form.weight), priority: Number(form.priority),
      };
      if (editing) await api(`/api/channels/${editing.id}`, { method: 'PUT', body: payload });
      else await api('/api/channels', { method: 'POST', body: payload });
      toast(editing ? '渠道已更新' : '渠道已创建', 'success');
      setOpen(false); load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const doAction = async (ch, action) => {
    toast(`正在${action === 'test' ? '测试' : '同步模型'}：${ch.name}...`);
    try {
      const r = await api(`/api/channels/${ch.id}/${action}`, { method: 'POST' });
      if (r.ok) toast(action === 'test' ? `${ch.name} 连接正常 (${r.latency_ms} ms)` : `同步完成，共 ${r.models.length} 个模型`, 'success');
      else toast(`${ch.name} 检测失败：${r.message}`, 'error');
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const remove = async (ch) => {
    if (!window.confirm(`确定删除渠道「${ch.name}」？`)) return;
    try { await api(`/api/channels/${ch.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">渠道管理</h2><p className="page-desc">接入多个模型供应商，按优先级与权重智能调度，支持故障转移</p></div>
        <button className="btn btn-primary" onClick={openCreate}>＋ 新增渠道</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          {channels.length ? <table>
            <thead><tr>
              <th>渠道</th><th>供应商</th><th>模型</th><th>权重 / 优先级</th><th>状态</th><th>延迟 / 错误</th><th>操作</th>
            </tr></thead>
            <tbody>{channels.map((ch) => (
              <tr key={ch.id}>
                <td>
                  <div className="cell-strong">{ch.name}</div>
                  <div className="cell-sub mono">{ch.base_url}</div>
                </td>
                <td><span className="badge badge-blue">{ch.provider_name}</span>
                  {ch.group_name !== 'default' && <div className="cell-sub">分组 {ch.group_name}</div>}
                  <div className="cell-sub">×{ch.multiplier} · {ch.route_strategy}</div>
                </td>
                <td>
                  <div style={{ maxWidth: 260 }}>
                    {ch.models.slice(0, 3).map((m) => <span key={m} className="badge badge-gray" style={{ margin: '1px 3px 1px 0' }}>{m}</span>)}
                    {ch.models.length > 3 && <span className="cell-sub">+{ch.models.length - 3}</span>}
                  </div>
                </td>
                <td><span className="mono">{ch.weight} / P{ch.priority}</span></td>
                <td><StatusBadge ok={ch.status} /></td>
                <td>
                  <div className="cell-sub">{ch.response_time ? `${ch.response_time} ms` : '未测试'}</div>
                  {ch.error_count > 0 && <span className="badge badge-red">错误 {ch.error_count}</span>}
                </td>
                <td>
                  <div className="actions">
                    <button className="btn btn-sm" onClick={() => doAction(ch, 'test')}>测试</button>
                    <button className="btn btn-sm" onClick={() => doAction(ch, 'sync-models')}>同步</button>
                    <button className="btn btn-sm" onClick={() => openEdit(ch)}>编辑</button>
                    <button className="btn btn-sm btn-danger" onClick={() => remove(ch)}>删除</button>
                  </div>
                </td>
              </tr>
            ))}</tbody>
          </table> : <Empty text="还没有渠道，点击右上角「新增渠道」接入第一个供应商" />}
        </div>
      </div>

      {open && <Modal
        title={editing ? `编辑渠道 #${editing.id}` : '新增渠道'}
        onClose={() => setOpen(false)}
        footer={<>
          <button className="btn" onClick={() => setOpen(false)}>取消</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? '保存中...' : '保存'}</button>
        </>}
      >
        <div className="form-row">
          <Field label="渠道名称"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：OpenAI 主渠道" /></Field>
          <Field label="供应商类型">
            <select className="select" value={form.type} onChange={(e) => onTypeChange(e.target.value)} disabled={Boolean(editing)}>
              {providers.map((p) => <option key={p.type} value={p.type}>{p.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Base URL" hint="API 根地址，OpenAI 兼容类型一般需包含 /v1">
          <input className="input mono" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="https://api.openai.com/v1" />
        </Field>
        <Field label="API Key" hint={editing ? `已配置：${editing.api_key_masked || '无'}，留空表示不修改` : '渠道的供应商密钥，仅管理员可见'}>
          <input className="input mono" type="password" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} placeholder={editing ? '留空保持原密钥' : 'sk-...'} />
        </Field>
        <Field label="支持模型（每行一个）" hint="需要与上游实际模型名一致； Azure 填写部署名">
          <textarea className="textarea mono" value={form.models} onChange={(e) => setForm({ ...form, models: e.target.value })} placeholder="gpt-4o&#10;gpt-4o-mini" />
        </Field>
        <Field label="模型映射（可选）" hint="每行一条「对外模型=上游模型」，也支持 JSON；Azure 可用 _api_version=2024-10-21 指定版本">
          <textarea className="textarea mono" value={form.model_mapping} onChange={(e) => setForm({ ...form, model_mapping: e.target.value })} placeholder="my-gpt4=gpt-4o" />
        </Field>
        <div className="form-row">
          <Field label="权重"><input className="input" type="number" min="1" value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} /></Field>
          <Field label="优先级（越大越优先）"><input className="input" type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="渠道分组" hint="分组倍率可在系统设置中配置"><input className="input" value={form.group_name} onChange={(e) => setForm({ ...form, group_name: e.target.value })} /></Field>
          <Field label="路由策略"><select className="select" value={form.route_strategy} onChange={(e) => setForm({ ...form, route_strategy: e.target.value })}>
            <option value="weight">加权轮询</option><option value="priority">优先级</option>
            <option value="cost">最低成本</option><option value="latency">最低延迟</option>
            <option value="quality">最高成功率</option><option value="gray">灰度渠道</option>
          </select></Field>
        </div>
        <div className="form-row">
          <Field label="成本倍率"><input className="input" type="number" step="0.01" value={form.multiplier} onChange={(e) => setForm({ ...form, multiplier: e.target.value })} /></Field>
          <Field label="灰度流量 %"><input className="input" type="number" value={form.gray_percent} onChange={(e) => setForm({ ...form, gray_percent: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="RPM 限额（0 不限）"><input className="input" type="number" value={form.rpm_limit} onChange={(e) => setForm({ ...form, rpm_limit: e.target.value })} /></Field>
          <Field label="TPM 限额（0 不限）"><input className="input" type="number" value={form.tpm_limit} onChange={(e) => setForm({ ...form, tpm_limit: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="并发上限（0 不限）"><input className="input" type="number" value={form.concurrency_limit} onChange={(e) => setForm({ ...form, concurrency_limit: e.target.value })} /></Field>
          <Field label="独立超时 ms（0 用全局）" hint="长思考/视频建议 300000+"><input className="input" type="number" value={form.timeout_ms} onChange={(e) => setForm({ ...form, timeout_ms: e.target.value })} /></Field>
        </div>
        <div style={{ display: 'flex', gap: 22 }}>
          <label className="checkbox-row"><input type="checkbox" checked={form.status} onChange={(e) => setForm({ ...form, status: e.target.checked })} />启用渠道</label>
          <label className="checkbox-row"><input type="checkbox" checked={form.auto_disable} onChange={(e) => setForm({ ...form, auto_disable: e.target.checked })} />连续失败自动禁用</label>
        </div>
      </Modal>}
    </>
  );
}
