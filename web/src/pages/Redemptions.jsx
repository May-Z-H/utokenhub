import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtTime } from '../api.js';
import { Modal, Field, Empty, CopyButton, useToast } from '../ui.jsx';

export default function Redemptions({ user }) {
  const isAdmin = user.role === 'admin';
  const [codes, setCodes] = useState([]);
  const [form, setForm] = useState({ count: 5, quota: 10 });
  const [generated, setGenerated] = useState([]);
  const [open, setOpen] = useState(false);
  const [redeemCode, setRedeemCode] = useState('');
  const toast = useToast();

  const load = () => { if (isAdmin) api('/api/redemptions').then((d) => setCodes(d.redemptions)).catch(() => {}); };
  useEffect(() => { load(); }, [isAdmin]);

  const generate = async () => {
    try {
      const r = await api('/api/redemptions', { method: 'POST', body: { count: Number(form.count), quota: Number(form.quota) * 1e6 } });
      setGenerated(r.codes); toast(`已生成 ${r.codes.length} 个兑换码`, 'success'); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const redeem = async () => {
    try {
      const r = await api('/api/redemption/use', { method: 'POST', body: { code: redeemCode } });
      toast(`充值成功，到账 ${fmtUsd(r.quota_usd)}`, 'success'); setRedeemCode('');
    } catch (e) { toast(e.message, 'error'); }
  };
  const remove = async (c) => {
    try { await api(`/api/redemptions/${c.id}`, { method: 'DELETE' }); toast('已删除', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">兑换码</h2><p className="page-desc">管理员批量生成额度兑换码，用户兑换后即时到账</p></div>
        {isAdmin && <button className="btn btn-primary" onClick={() => setOpen(true)}>＋ 生成兑换码</button>}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div className="card-title">兑换额度</div></div>
        <div className="card-body" style={{ display: 'flex', gap: 10, alignItems: 'center', maxWidth: 560 }}>
          <input className="input mono" placeholder="输入兑换码" value={redeemCode} onChange={(e) => setRedeemCode(e.target.value)} />
          <button className="btn btn-primary" onClick={redeem}>立即兑换</button>
        </div>
      </div>

      {isAdmin && <div className="card">
        <div className="card-head"><div className="card-title">兑换码记录</div></div>
        <div className="table-wrap">
          {codes.length ? <table>
            <thead><tr><th>兑换码</th><th>额度</th><th>状态</th><th>创建时间</th><th>兑换时间</th><th>操作</th></tr></thead>
            <tbody>{codes.map((c) => (
              <tr key={c.id}>
                <td className="mono cell-strong">{c.code}</td>
                <td>{fmtUsd(c.quota / 1e6)}</td>
                <td><span className={`badge ${c.status ? 'badge-gray' : 'badge-green'}`}>{c.status ? '已使用' : '未使用'}</span></td>
                <td className="cell-sub">{fmtTime(c.created_at)}</td>
                <td className="cell-sub">{fmtTime(c.redeemed_at)}</td>
                <td>{!c.status && <div className="actions"><CopyButton value={c.code} /><button className="btn btn-sm btn-danger" onClick={() => remove(c)}>删除</button></div>}</td>
              </tr>
            ))}</tbody>
          </table> : <Empty text="暂无兑换码" />}
        </div>
      </div>}

      {open && <Modal title="生成兑换码" onClose={() => setOpen(false)}
        footer={<><button className="btn" onClick={() => setOpen(false)}>取消</button><button className="btn btn-primary" onClick={generate}>生成</button></>}>
        <div className="form-row">
          <Field label="数量（最多 100）"><input className="input" type="number" min="1" max="100" value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></Field>
          <Field label="每个额度（USD）"><input className="input" type="number" step="0.01" min="0.01" value={form.quota} onChange={(e) => setForm({ ...form, quota: e.target.value })} /></Field>
        </div>
      </Modal>}

      {generated.length > 0 && <Modal title="兑换码已生成" onClose={() => setGenerated([])}
        footer={<><CopyButton value={generated.join('\n')} label="复制全部" /><button className="btn btn-primary" onClick={() => setGenerated([])}>完成</button></>}>
        <div className="key-box">{generated.join('\n')}</div>
      </Modal>}
    </>
  );
}
