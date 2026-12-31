import React, { useEffect, useState } from 'react';
import { api, fmtTime } from '../api.js';
import { Modal, Field, Empty, StatusBadge, useToast } from '../ui.jsx';

const emptyForm = {
  model: '', input_price: 1, output_price: 2, cached_price: 0.25, cache_write_price: 0,
  image_price: 0, per_call_price: 0, model_type: 'chat', context_window: 0,
  capabilities: '', provider: '', multiplier: 1, description: '', quality_score: 0, enabled: true,
};

export default function Prices() {
  const [prices, setPrices] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const load = () => api('/api/prices').then((d) => setPrices(d.prices)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);

  const openEdit = (p) => {
    setForm({
      model: p.model, input_price: p.input_price, output_price: p.output_price,
      cached_price: p.cached_price, cache_write_price: p.cache_write_price,
      image_price: p.image_price, per_call_price: p.per_call_price,
      model_type: p.model_type, context_window: p.context_window,
      capabilities: (Array.isArray(p.capabilities) ? p.capabilities : []).join(','),
      provider: p.provider, multiplier: p.multiplier, description: p.description,
      quality_score: p.quality_score, enabled: Boolean(p.enabled),
    });
    setOpen(true);
  };
  const save = async () => {
    if (!form.model.trim()) return toast('请填写模型名称', 'error');
    setBusy(true);
    try {
      await api('/api/prices', { method: 'POST', body: form });
      toast('定价已保存', 'success'); setOpen(false); load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  const remove = async (p) => {
    if (!window.confirm(`确定删除模型「${p.model}」的定价？该模型将无法被调用。`)) return;
    try { await api(`/api/prices/${encodeURIComponent(p.model)}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">模型定价</h2><p className="page-desc">单位为 USD / 1M Tokens，支持输入、输出与缓存命中分别计价；未配置定价的模型会被网关拒绝</p></div>
        <button className="btn btn-primary" onClick={() => { setForm(emptyForm); setOpen(true); }}>＋ 新增定价</button>
      </div>
      <div className="card">
        <div className="table-wrap">
          {prices.length ? <table>
            <thead><tr><th>模型</th><th>类型</th><th>输入 / 1M</th><th>输出 / 1M</th><th>缓存读 / 缓存写</th><th>按次</th><th>倍率</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>{prices.map((p) => (
              <tr key={p.model}>
                <td className="cell-strong mono">{p.model}</td>
                <td><span className="badge badge-gray">{p.model_type}</span></td>
                <td className="mono">${p.input_price}</td>
                <td className="mono">${p.output_price}</td>
                <td className="mono">${p.cached_price} / ${p.cache_write_price}</td>
                <td className="mono">${p.per_call_price}</td>
                <td className="mono">×{p.multiplier}</td>
                <td><StatusBadge ok={p.enabled} /></td>
                <td><div className="actions">
                  <button className="btn btn-sm" onClick={() => openEdit(p)}>编辑</button>
                  <button className="btn btn-sm btn-danger" onClick={() => remove(p)}>删除</button>
                </div></td>
              </tr>
            ))}</tbody>
          </table> : <Empty />}
        </div>
      </div>

      {open && <Modal title={form.model ? `编辑定价 · ${form.model}` : '新增模型定价'} onClose={() => setOpen(false)}
        footer={<><button className="btn" onClick={() => setOpen(false)}>取消</button><button className="btn btn-primary" disabled={busy} onClick={save}>保存</button></>}>
        <Field label="模型名称"><input className="input mono" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="gpt-4o-mini" /></Field>
        <div className="form-row">
          <Field label="输入价格（USD / 1M）"><input className="input" type="number" step="0.001" value={form.input_price} onChange={(e) => setForm({ ...form, input_price: e.target.value })} /></Field>
          <Field label="输出价格（USD / 1M）"><input className="input" type="number" step="0.001" value={form.output_price} onChange={(e) => setForm({ ...form, output_price: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="缓存读价格（USD / 1M）"><input className="input" type="number" step="0.001" value={form.cached_price} onChange={(e) => setForm({ ...form, cached_price: e.target.value })} /></Field>
          <Field label="缓存写价格（USD / 1M）"><input className="input" type="number" step="0.001" value={form.cache_write_price} onChange={(e) => setForm({ ...form, cache_write_price: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="按次价格（USD / 次，图片/视频/搜索）"><input className="input" type="number" step="0.001" value={form.per_call_price} onChange={(e) => setForm({ ...form, per_call_price: e.target.value })} /></Field>
          <Field label="模型倍率"><input className="input" type="number" step="0.01" value={form.multiplier} onChange={(e) => setForm({ ...form, multiplier: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="模型类型"><select className="select" value={form.model_type} onChange={(e) => setForm({ ...form, model_type: e.target.value })}>
            {['chat', 'image', 'audio', 'video', 'embedding', 'rerank'].map((t) => <option key={t} value={t}>{t}</option>)}
          </select></Field>
          <Field label="上下文窗口（tokens）"><input className="input" type="number" value={form.context_window} onChange={(e) => setForm({ ...form, context_window: e.target.value })} /></Field>
        </div>
        <div className="form-row">
          <Field label="供应商"><input className="input" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} /></Field>
          <Field label="能力标签（逗号分隔）" hint="chat, vision, video, audio, tool, json_schema, stream ..."><input className="input mono" value={form.capabilities} onChange={(e) => setForm({ ...form, capabilities: e.target.value })} /></Field>
        </div>
        <Field label="模型描述"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <label className="checkbox-row"><input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />启用该定价</label>
      </Modal>}
    </>
  );
}
