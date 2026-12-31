import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Icon, VendorMark, vendorMeta } from '../../components/Icons.jsx';
import { PublicHeader, PublicFooter } from '../../components/PublicHeader.jsx';
import { useSession } from '../../components/useSession.js';
import { Modal, Empty, ToastProvider, useToast, CopyButton } from '../../ui.jsx';

const TYPE_LABELS = { chat: '对话模型', image: '图像生成', embedding: '向量嵌入', audio: '语音音频', video: '视频生成', other: '其他' };
const CAP_LABELS = {
  chat: '文本对话', vision: '视觉理解', video: '视频理解', audio: '音频', embedding: '向量嵌入',
  image: '图像生成', reasoning: '深度思考', tool: '工具调用', json_schema: 'JSON Schema', stream: '流式输出',
};

function InnerModels() {
  const { user, logout } = useSession();
  const toast = useToast();
  const [data, setData] = useState({ models: [], group_details: [], group_ratios: { default: 1 }, cny_per_usd: 7.2, global_multiplier: 1 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [currency, setCurrency] = useState(() => localStorage.getItem('tokenhub_currency') || 'CNY');
  const [group, setGroup] = useState('default');
  const [vendor, setVendor] = useState('all');
  const [type, setType] = useState('');
  const [billing, setBilling] = useState('all');
  const [cap, setCap] = useState('');
  const [keyword, setKeyword] = useState('');
  const [view, setView] = useState('card');
  const [priceMode, setPriceMode] = useState('price');
  const [detail, setDetail] = useState(null);
  const [examples, setExamples] = useState(null);
  const [exampleTab, setExampleTab] = useState('curl');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    api('/api/catalog')
      .then((d) => setData(d))
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const changeCurrency = (c) => { setCurrency(c); localStorage.setItem('tokenhub_currency', c); };
  const rate = Number(data.cny_per_usd || 7.2);
  const groupRatio = Number(data.group_ratios?.[group] ?? 1) * Number(data.global_multiplier || 1);

  const providers = useMemo(() => {
    const counts = {};
    for (const m of data.models) {
      const p = m.provider || '其他';
      counts[p] = (counts[p] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [data.models]);

  const allCaps = useMemo(() => [...new Set(data.models.flatMap((m) => m.capabilities || []))], [data.models]);

  const filtered = useMemo(() => data.models.filter((m) => {
    if (group && !(m.enable_groups || ['default']).includes(group)) return false;
    if (vendor !== 'all' && (m.provider || '其他') !== vendor) return false;
    if (type && m.model_type !== type) return false;
    if (billing === 'quota' && m.per_call_price > 0) return false;
    if (billing === 'per_call' && !(m.per_call_price > 0)) return false;
    if (cap && !(m.capabilities || []).includes(cap)) return false;
    if (keyword) {
      const k = keyword.toLowerCase();
      if (!m.model.toLowerCase().includes(k) && !(m.description || '').toLowerCase().includes(k) && !(m.provider || '').toLowerCase().includes(k)) return false;
    }
    return true;
  }), [data.models, group, vendor, type, billing, cap, keyword]);

  const fmtMoney = (usd) => {
    const v = Number(usd || 0) * groupRatio;
    if (v === 0) return currency === 'CNY' ? '¥0' : '$0';
    const c = currency === 'CNY' ? v * rate : v;
    const sym = currency === 'CNY' ? '¥' : '$';
    return `${sym}${c >= 10 ? c.toFixed(2) : c.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0')}`;
  };

  const goPlayground = (model) => {
    const target = `/console/playground?model=${encodeURIComponent(model)}`;
    window.location.href = user ? target : `/login?redirect=${encodeURIComponent(target)}`;
  };

  const showExamples = async (model) => {
    try {
      const d = await api(`/api/examples?model=${encodeURIComponent(model)}`);
      setExampleTab('curl');
      setExamples({ model, ...d.examples });
    } catch (e) { toast(e.message, 'error'); }
  };

  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); toast('已复制模型 ID', 'success'); }
    catch { toast('复制失败', 'error'); }
  };

  return (
    <div className="pub-site models-site">
      <PublicHeader active="models" user={user} onLogout={logout} currency={currency} onCurrencyChange={changeCurrency} />

      <section className="models-banner">
        <div className="pub-container">
          <div className="models-banner-inner">
            <div>
              <div className="section-kicker">MODEL SQUARE</div>
              <h1>模型广场</h1>
              <p>透明的四价与倍率体系，按分组查看折扣后的实际价格。所有对话模型均兼容 OpenAI SDK，部分支持 Anthropic 与 Gemini 原生协议。</p>
            </div>
            <div className="models-banner-stats">
              <div><strong>{data.models.length}</strong><span>在售模型</span></div>
              <div><strong>{providers.length}</strong><span>模型厂商</span></div>
              <div><strong>×{data.group_ratios?.[group] ?? 1}</strong><span>当前分组倍率</span></div>
            </div>
          </div>
        </div>
      </section>

      <div className="pub-container models-layout">
        <button className="btn btn-sm ms-filter-mobile-btn" onClick={() => setSidebarOpen(!sidebarOpen)}>
          <Icon name="layers" size={14} /> {sidebarOpen ? '收起筛选条件' : '展开筛选条件'}
        </button>

        {/* 左侧筛选栏 */}
        <aside className={`ms-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
          <div className="ms-filter-block">
            <div className="ms-filter-title">计费方式</div>
            <div className="ms-radio-list">
              {[['all', '全部模型'], ['quota', '按 Token 计费'], ['per_call', '按次计费']].map(([v, l]) => (
                <button key={v} className={`ms-radio ${billing === v ? 'active' : ''}`} onClick={() => setBilling(v)}>{l}</button>
              ))}
            </div>
          </div>

          <div className="ms-filter-block">
            <div className="ms-filter-title">模型分组</div>
            <div className="ms-group-list">
              {(data.group_details || [{ name: 'default', ratio: 1, desc: '默认分组', channels: 0 }]).map((g) => (
                <button key={g.name} className={`ms-group-card ${group === g.name ? 'active' : ''}`} onClick={() => setGroup(g.name)}>
                  <div className="ms-group-card-top">
                    <span>{g.name === 'default' ? '默认分组' : g.name}</span>
                    <b className={Number(g.ratio) < 1 ? 'good' : ''}>×{g.ratio}</b>
                  </div>
                  <small>{g.desc}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="ms-filter-block">
            <div className="ms-filter-title">模型类型</div>
            <div className="ms-radio-list">
              <button className={`ms-radio ${!type ? 'active' : ''}`} onClick={() => setType('')}>全部类型</button>
              {Object.entries(TYPE_LABELS).filter(([k]) => k !== 'other').map(([k, v]) => (
                <button key={k} className={`ms-radio ${type === k ? 'active' : ''}`} onClick={() => setType(k)}>{v}</button>
              ))}
            </div>
          </div>

          <div className="ms-filter-block">
            <div className="ms-filter-title">能力标签</div>
            <div className="ms-chip-wrap">
              <button className={`ms-chip ${!cap ? 'active' : ''}`} onClick={() => setCap('')}>全部</button>
              {allCaps.map((c) => <button key={c} className={`ms-chip ${cap === c ? 'active' : ''}`} onClick={() => setCap(c)}>{CAP_LABELS[c] || c}</button>)}
            </div>
          </div>

          {(group !== 'default' || vendor !== 'all' || type || billing !== 'all' || cap || keyword) && (
            <button className="btn btn-sm" style={{ width: '100%' }} onClick={() => { setGroup('default'); setVendor('all'); setType(''); setBilling('all'); setCap(''); setKeyword(''); }}>重置全部筛选</button>
          )}
        </aside>

        {/* 主内容区 */}
        <main className="ms-main">
          <div className="ms-vendor-bar">
            <button className={`ms-vendor-pill ${vendor === 'all' ? 'active' : ''}`} onClick={() => setVendor('all')}>
              全部厂商 <span>{data.models.length}</span>
            </button>
            {providers.map(([p, count]) => (
              <button key={p} className={`ms-vendor-pill ${vendor === p ? 'active' : ''}`} onClick={() => setVendor(p)}>
                <VendorMark provider={p} size={20} /> {p} <span>{count}</span>
              </button>
            ))}
          </div>

          <div className="ms-toolbar">
            <div className="ms-search">
              <Icon name="search" size={16} />
              <input placeholder="搜索模型名称、描述或厂商..." value={keyword} onChange={(e) => setKeyword(e.target.value)} />
              {keyword && <button className="ms-search-clear" onClick={() => setKeyword('')}><Icon name="close" size={13} /></button>}
            </div>
            <div className="ms-toolbar-right">
              <div className="seg-toggle">
                <button className={priceMode === 'price' ? 'active' : ''} onClick={() => setPriceMode('price')}>价格</button>
                <button className={priceMode === 'ratio' ? 'active' : ''} onClick={() => setPriceMode('ratio')}>倍率</button>
              </div>
              <div className="seg-toggle">
                <button className={view === 'card' ? 'active' : ''} onClick={() => setView('card')} title="卡片视图"><Icon name="grid" size={14} /> 卡片</button>
                <button className={view === 'table' ? 'active' : ''} onClick={() => setView('table')} title="表格视图"><Icon name="list" size={14} /> 表格</button>
              </div>
            </div>
          </div>

          <div className="ms-result-meta">
            <span>共匹配 <b>{filtered.length}</b> 个模型</span>
            <span>分组：<b>{group === 'default' ? '默认分组' : group}</b> · 结算倍率 ×{(groupRatio).toFixed(3)} · 价格含模型自身倍率</span>
          </div>

          {loading ? (
            <div className="ms-skeleton-grid">{Array.from({ length: 6 }).map((_, i) => <div className="ms-skeleton" key={i} />)}</div>
          ) : loadError ? (
            <div className="card"><div className="empty">加载失败：{loadError}<div style={{ marginTop: 12 }}><button className="btn btn-sm" onClick={() => window.location.reload()}>重新加载</button></div></div></div>
          ) : !filtered.length ? (
            <div className="card"><Empty text="没有符合条件的模型，试试调整分组或筛选条件" /></div>
          ) : view === 'card' ? (
            <div className="ms-card-grid">
              {filtered.map((m) => {
                const vm = vendorMeta(m.provider);
                const chCount = m.group_channels?.[group] ?? m.channels;
                const groupLabel = group === 'default' ? '默认分组' : group;
                return (
                  <article className="ms-model-card" key={m.model}>
                    <div className="ms-card-head">
                      <VendorMark provider={m.provider} size={40} />
                      <div className="ms-card-titlebox">
                        <div className="ms-card-modelrow">
                          <h3 className="mono" title={m.model}>{m.model}</h3>
                          <button className="icon-btn" title="复制模型 ID" onClick={() => copyText(m.model)}><Icon name="copy" size={13} /></button>
                        </div>
                        <div className="ms-card-sub">
                          <span style={{ color: vm.fg, fontWeight: 600 }}>{m.provider || '自定义'}</span>
                          <span>·</span>
                          <span>{TYPE_LABELS[m.model_type] || m.model_type}</span>
                          {m.context_window > 0 && <><span>·</span><span className="mono">{m.context_window >= 1000 ? `${Math.round(m.context_window / 1000)}K` : m.context_window} 上下文</span></>}
                        </div>
                      </div>
                    </div>

                    <p className="ms-card-desc">{m.description || '支持 OpenAI 兼容协议调用，按需选择输入、输出与缓存计费项。'}</p>

                    <div className="ms-tags">
                      {(m.capabilities || []).slice(0, 4).map((c) => <span className="ms-tag" key={c}>{CAP_LABELS[c] || c}</span>)}
                      {m.multiplier !== 1 && <span className="ms-tag tag-warn">模型倍率 ×{m.multiplier}</span>}
                    </div>

                    <div className="ms-price-box">
                      {priceMode === 'ratio' ? (
                        <div className="ms-ratio-grid">
                          <div><small>模型倍率（含分组）</small><strong>×{((m.input_price / 2) * groupRatio * (m.multiplier || 1)).toFixed(3)}</strong></div>
                          <div><small>补全倍率</small><strong>{m.completion_ratio || '—'}</strong></div>
                        </div>
                      ) : m.per_call_price > 0 && m.model_type !== 'chat' ? (
                        <div className="ms-ratio-grid">
                          <div><small>按次价格（当前分组）</small><strong className="accent-price">{fmtMoney(m.per_call_price)} <em>/ 次</em></strong></div>
                          {m.input_price > 0 && <div><small>输入 Token / 1M</small><strong>{fmtMoney(m.input_price)}</strong></div>}
                        </div>
                      ) : (
                        <>
                          <div className="ms-price-main">
                            <div><small>输入 / 1M</small><strong>{fmtMoney(m.input_price * (m.multiplier || 1))}</strong></div>
                            <div><small>输出 / 1M</small><strong>{fmtMoney(m.output_price * (m.multiplier || 1))}</strong></div>
                          </div>
                          <div className="ms-price-sub">
                            <span>缓存读 <b>{fmtMoney(m.cached_price * (m.multiplier || 1))}</b></span>
                            <span>缓存写 <b>{m.cache_write_price ? fmtMoney(m.cache_write_price * (m.multiplier || 1)) : '—'}</b></span>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="ms-card-meta">
                      <span title="该分组下在线渠道数"><i className={`status-dot ${chCount > 0 || m.channels > 0 ? 'ok' : 'idle'}`} />{chCount > 0 ? `${groupLabel} · ${chCount} 个渠道` : (m.channels ? `全平台 ${m.channels} 渠道` : '待接入渠道')}</span>
                      <span className="ms-endpoints">{(m.supported_endpoint_types || ['openai']).map((e) => <em key={e}>{e}</em>)}</span>
                    </div>

                    <div className="ms-card-actions">
                      <button className="btn btn-sm" onClick={() => setDetail(m)}>详情</button>
                      <button className="btn btn-sm" onClick={() => showExamples(m.model)}>示例</button>
                      <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={() => goPlayground(m.model)}>在线调用 <Icon name="arrowRight" size={13} /></button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="card ms-table-card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>模型</th><th>可用分组 / 端点</th><th>上下文</th><th>输入 / 1M</th><th>输出 / 1M</th><th>缓存读 / 1M</th><th>操作</th></tr>
                  </thead>
                  <tbody>
                    {filtered.map((m) => (
                      <tr key={m.model}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <VendorMark provider={m.provider} size={28} />
                            <div><div className="cell-strong mono">{m.model}</div><div className="cell-sub">{m.provider} · {TYPE_LABELS[m.model_type] || m.model_type}</div></div>
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                            {(m.enable_groups || ['default']).map((g) => <span key={g} className="badge badge-blue">{g === 'default' ? '默认' : g}</span>)}
                          </div>
                        </td>
                        <td className="mono">{m.context_window ? `${Math.round(m.context_window / 1024)}K` : '—'}</td>
                        <td className="mono cell-strong">{m.per_call_price && m.model_type !== 'chat' ? `${fmtMoney(m.per_call_price)}/次` : fmtMoney(m.input_price * (m.multiplier || 1))}</td>
                        <td className="mono">{fmtMoney(m.output_price * (m.multiplier || 1))}</td>
                        <td className="mono">{m.cached_price ? fmtMoney(m.cached_price * (m.multiplier || 1)) : '—'}</td>
                        <td>
                          <div className="actions">
                            <button className="btn btn-sm" onClick={() => setDetail(m)}>详情</button>
                            <button className="btn btn-sm" onClick={() => showExamples(m.model)}>示例</button>
                            <button className="btn btn-primary btn-sm" onClick={() => goPlayground(m.model)}>调用</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {detail && (
        <Modal title={`模型详情 · ${detail.model}`} onClose={() => setDetail(null)} width={680}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 16 }}>
            <VendorMark provider={detail.provider} size={44} />
            <div>
              <div className="mono" style={{ fontWeight: 700, fontSize: 15 }}>{detail.model}</div>
              <p style={{ margin: '6px 0 0', color: 'var(--muted)', fontSize: 13 }}>{detail.description || '暂无模型描述'}</p>
            </div>
          </div>
          <div className="price-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
            <div className="detail-price-cell"><small>输入 (原价)</small><b>${detail.input_price}</b></div>
            <div className="detail-price-cell"><small>输出 (原价)</small><b>${detail.output_price}</b></div>
            <div className="detail-price-cell"><small>缓存读 (原价)</small><b>${detail.cached_price}</b></div>
            <div className="detail-price-cell"><small>缓存写 (原价)</small><b>${detail.cache_write_price || 0}</b></div>
          </div>
          <table style={{ marginTop: 16 }}>
            <tbody>
              <tr><td style={{ width: 130, color: 'var(--muted)' }}>当前分组倍率</td><td className="mono">×{groupRatio.toFixed(3)}</td><td style={{ color: 'var(--muted)' }}>当前分组输入价</td><td className="mono cell-strong">{fmtMoney(detail.input_price * (detail.multiplier || 1))}</td></tr>
              <tr><td style={{ color: 'var(--muted)' }}>模型自身倍率</td><td className="mono">×{detail.multiplier || 1}</td><td style={{ color: 'var(--muted)' }}>当前分组输出价</td><td className="mono cell-strong">{fmtMoney(detail.output_price * (detail.multiplier || 1))}</td></tr>
              <tr><td style={{ color: 'var(--muted)' }}>兼容协议端点</td><td className="mono">{(detail.supported_endpoint_types || []).join(', ')}</td><td style={{ color: 'var(--muted)' }}>上下文窗口</td><td className="mono">{detail.context_window || '—'}</td></tr>
            </tbody>
          </table>
          <div className="ms-tags" style={{ marginTop: 14 }}>{(detail.capabilities || []).map((c) => <span className="ms-tag" key={c}>{CAP_LABELS[c] || c}</span>)}</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
            <button className="btn" onClick={() => { setDetail(null); showExamples(detail.model); }}>查看接入代码</button>
            <button className="btn btn-primary" onClick={() => goPlayground(detail.model)}>在线调试该模型</button>
          </div>
        </Modal>
      )}

      {examples && (
        <Modal title={`接入示例 · ${examples.model}`} onClose={() => setExamples(null)} width={760}>
          <div className="tabs" style={{ marginBottom: 10 }}>
            {['curl', 'python', 'java', 'go', 'json'].map((k) => (
              <button key={k} className={exampleTab === k ? 'active' : ''} onClick={() => setExampleTab(k)}>{k === 'python' ? 'Python' : k === 'curl' ? 'cURL' : k.toUpperCase()}</button>
            ))}
            <div className="spacer" /><CopyButton value={examples[exampleTab]} label="复制示例" />
          </div>
          <pre className="code-block">{examples[exampleTab]}</pre>
          <p className="hint" style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10 }}>提示：请先在用户控制台创建 sk- 前缀的 API 令牌并替换示例中的占位符。基础地址：{window.location.origin}/v1</p>
        </Modal>
      )}

      <PublicFooter user={user} />
    </div>
  );
}

export default function ModelsPage() {
  return <ToastProvider><InnerModels /></ToastProvider>;
}
