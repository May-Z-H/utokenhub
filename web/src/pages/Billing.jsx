import React, { useEffect, useState } from 'react';
import { api, fmtUsd, fmtTime } from '../api.js';
import { Modal, Field, Empty, useToast } from '../ui.jsx';

export default function Billing({ user }) {
  const isAdmin = user.role === 'admin';
  const [wallet, setWallet] = useState(null);
  const [bills, setBills] = useState([]);
  const [subs, setSubs] = useState([]);
  const [plans, setPlans] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ user_id: user.id, amount: 10, channel: 'wechat' });
  const toast = useToast();

  const load = () => {
    api('/api/wallet').then(setWallet).catch(() => {});
    api('/api/bills').then((d) => setBills(d.bills)).catch(() => {});
    api('/api/subscriptions').then((d) => { setSubs(d.subscriptions); setPlans(d.plans); }).catch(() => {});
  };
  useEffect(() => { load(); }, []);

  const recharge = async () => {
    try { await api('/api/wallet/recharge', { method: 'POST', body: form }); toast('充值成功', 'success'); setOpen(false); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const subscribe = async (plan) => {
    try { await api('/api/subscriptions', { method: 'POST', body: { plan } }); toast('套餐已开通', 'success'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="page-head"><div><h2 className="page-title">钱包与账单</h2><p className="page-desc">余额、赠送金、订阅套餐、日账单与用量明细导出</p></div>
        <div className="actions">
          <a className="btn" href="/api/usage/export?days=30" target="_blank" rel="noreferrer">导出 CSV</a>
          {isAdmin && <button className="btn btn-primary" onClick={() => setOpen(true)}>充值</button>}
        </div>
      </div>
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="stat-label">现金余额</div><div className="stat-value">{fmtUsd(wallet?.balance_usd)}</div><div className="stat-sub">1 USD = 1,000,000 quota</div></div>
        <div className="card stat"><div className="stat-label">赠送金</div><div className="stat-value">{fmtUsd(wallet?.gift_usd)}</div><div className="stat-sub">优先消耗，欠费自动停用</div></div>
        <div className="card stat"><div className="stat-label">累计消耗</div><div className="stat-value">{fmtUsd((wallet?.used || 0) / 1e6)}</div><div className="stat-sub">含按 token 与按次计费</div></div>
      </div>

      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div className="card-title">订阅套餐（月包 token 池 + 按量兜底）</div></div>
          <div className="card-body">
            {plans.map((p) => <div key={p.plan} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div><div className="cell-strong">{p.name}</div><div className="cell-sub">池 {fmtUsd(p.monthly_pool / 1e6)} / 月 · ${p.price}</div></div>
              <button className="btn btn-sm" onClick={() => subscribe(p.plan)}>开通</button>
            </div>)}
            {subs.length > 0 && <div style={{ marginTop: 12 }}>{subs.map((s) => <div className="cell-sub" key={s.id}>
              当前：{s.plan} · 已用 {fmtUsd(s.used_pool / 1e6)} / {fmtUsd(s.monthly_pool / 1e6)} · {s.status ? '生效中' : '已过期'}
            </div>)}</div>}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">钱包流水</div></div>
          <div className="table-wrap">{wallet?.transactions?.length ? <table>
            <thead><tr><th>时间</th><th>类型</th><th>金额</th><th>渠道</th></tr></thead>
            <tbody>{wallet.transactions.slice(0, 8).map((t) => <tr key={t.id}>
              <td className="cell-sub">{fmtTime(t.created_at)}</td><td>{t.type}</td>
              <td className="cell-strong">{fmtUsd(t.amount / 1e6)}</td><td>{t.channel}</td>
            </tr>)}</tbody>
          </table> : <Empty text="暂无流水" />}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title">日账单（近 90 天 / 成本分摊）</div></div>
        <div className="table-wrap">{bills.length ? <table>
          <thead><tr><th>日期</th><th>请求数</th><th>输入 Tokens</th><th>输出 Tokens</th><th>营收</th><th>成本</th><th>毛利</th></tr></thead>
          <tbody>{bills.map((b) => <tr key={b.period}>
            <td className="mono">{b.period}</td><td>{b.requests}</td><td>{b.input_tokens}</td><td>{b.output_tokens}</td>
            <td className="cell-strong">{fmtUsd(b.quota_usd)}</td><td>{fmtUsd(b.cost_usd)}</td><td>{fmtUsd(b.quota_usd - b.cost_usd)}</td>
          </tr>)}</tbody>
        </table> : <Empty text="暂无账单" />}</div>
      </div>

      {open && <Modal title="账户充值" onClose={() => setOpen(false)} footer={<><button className="btn" onClick={() => setOpen(false)}>取消</button><button className="btn btn-primary" onClick={recharge}>确认充值</button></>}>
        <div className="form-row">
          <Field label="用户 ID"><input className="input" type="number" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} /></Field>
          <Field label="金额（USD）"><input className="input" type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        </div>
        <Field label="渠道"><select className="select" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
          <option value="wechat">微信支付</option><option value="alipay">支付宝</option><option value="stripe">Stripe</option><option value="manual">人工调整</option>
        </select></Field>
      </Modal>}
    </>
  );
}
