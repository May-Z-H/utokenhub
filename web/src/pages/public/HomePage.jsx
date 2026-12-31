import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Icon, VendorMark, vendorMeta } from '../../components/Icons.jsx';
import { PublicHeader, PublicFooter } from '../../components/PublicHeader.jsx';
import { useSession } from '../../components/useSession.js';
import { useToast, ToastProvider } from '../../ui.jsx';

const VENDORS = [
  { name: 'OpenAI', en: 'OpenAI' }, { name: 'Anthropic', en: 'Anthropic' },
  { name: 'Google', en: 'Google Gemini' }, { name: 'DeepSeek', en: 'DeepSeek' },
  { name: 'Moonshot', en: 'Moonshot AI' }, { name: '阿里巴巴', en: '通义千问' },
  { name: '智谱', en: '智谱 AI' }, { name: '火山引擎', en: '火山引擎' },
];

const BENEFITS = [
  { icon: 'globe', title: '一套协议兼容三大生态', desc: '原生支持 OpenAI /v1/chat/completions、Anthropic /v1/messages 与 Gemini 接口。客户端只需改 base_url 和 Key，代码零改造。', tag: '统一 API', span: 'wide' },
  { icon: 'refresh', title: '智能路由与故障自愈', desc: '按权重、优先级、成本、延迟或质量调度渠道；断路器自动熔断异常上游，无缝切换备用渠道链。', tag: '高可用' },
  { icon: 'zap', title: '低延迟流式与长思考', desc: 'SSE 流式透传与协议互转，内置心跳保活与 TTFT 首字延迟统计，长思考与视频生成超时支持 300s+。', tag: 'SSE Stream' },
  { icon: 'card', title: '四价精细计费', desc: '输入、输出、缓存命中、缓存写入分开计价，叠加渠道/模型/分组倍率；支持订阅月包与按量兜底。', tag: '透明定价', span: 'wide' },
  { icon: 'lock', title: '企业级安全合规', desc: 'IP 白名单、三级限流、内容安全过滤、提示注入防护与全链路审计日志，敏感数据支持不落盘。', tag: 'Security' },
  { icon: 'layers', title: '多模态与异步任务', desc: '图片、音频、文件与视频生成统一接入，ms:// 自动换取上游 file_id，cgt- 任务 ID 全程可追踪与回调。', tag: 'Multimodal' },
];

const CODE_SAMPLES = {
  Python: (model, base) => `from openai import OpenAI\n\nclient = OpenAI(\n    api_key="sk-你的令牌",\n    base_url="${base}",\n)\n\nresp = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "你好，介绍一下你自己"}],\n    stream=True,\n)\nfor chunk in resp:\n    print(chunk.choices[0].delta.content or "", end="")`,
  cURL: (model, base) => `curl ${base}/chat/completions \\\n  -H "Authorization: Bearer sk-你的令牌" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${model}",\n    "messages": [{"role": "user", "content": "你好"}],\n    "stream": true\n  }'`,
  Node: (model, base) => `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  apiKey: process.env.TOKENHUB_KEY,\n  baseURL: "${base}",\n});\n\nconst stream = await client.chat.completions.create({\n  model: "${model}",\n  messages: [{ role: "user", content: "你好" }],\n  stream: true,\n});\nfor await (const part of stream) {\n  process.stdout.write(part.choices[0]?.delta?.content || "");\n}`,
};

function InnerHome() {
  const { user, logout } = useSession();
  const [currency, setCurrency] = useState(() => localStorage.getItem('tokenhub_currency') || 'CNY');
  const [models, setModels] = useState([]);
  const [site, setSite] = useState(null);
  const [heroModelIdx, setHeroModelIdx] = useState(0);
  const [lang, setLang] = useState('Python');
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api('/api/catalog').then((d) => setModels(d.models || [])).catch(() => {});
    api('/api/public/site').then(setSite).catch(() => {});
  }, []);

  const changeCurrency = (c) => {
    setCurrency(c);
    localStorage.setItem('tokenhub_currency', c);
  };

  const rate = site?.cny_per_usd || 7.2;
  const baseUrl = `${window.location.origin}/v1`;
  const showcase = useMemo(() => {
    const preferred = ['kimi-k3.2-flash', 'deepseek-v4-pro', 'claude-sonnet-4-5', 'gpt-4o', 'gemini-2.5-flash', 'qwen3-max'];
    const list = [];
    for (const id of preferred) {
      const found = models.find((m) => m.model === id);
      if (found) list.push(found);
    }
    for (const m of models) if (list.length < 6 && !list.includes(m)) list.push(m);
    return list.slice(0, 6);
  }, [models]);

  const heroModels = showcase.length ? showcase.map((m) => m.model) : ['kimi-k3.2-flash', 'claude-sonnet-4-5', 'gpt-4o-mini'];
  const heroModel = heroModels[heroModelIdx % heroModels.length];
  const priceText = (usd) => currency === 'CNY'
    ? `¥${(Number(usd || 0) * rate).toFixed(usd * rate >= 10 ? 1 : 2)}`
    : `$${Number(usd || 0).toFixed(3)}`;

  const copyCode = async (text) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { toast('复制失败，请手动选择复制', 'error'); }
  };

  return (
    <div className="pub-site">
      <div className="pub-announce">
        <div className="pub-container">
          <span><b>NEW</b> 全新接入 Kimi K3.2 Flash / DeepSeek V4 / Claude Sonnet 4.5 系列模型</span>
          <a href="/models">查看模型与价格 <Icon name="arrowRight" size={13} /></a>
        </div>
      </div>
      <PublicHeader active="home" user={user} onLogout={logout} currency={currency} onCurrencyChange={changeCurrency} />

      {/* HERO：左文右码的非对称布局 */}
      <section className="hero">
        <div className="pub-container hero-grid">
          <div className="hero-copy">
            <div className="hero-eyebrow"><span className="pulse-dot" /> 企业级 AI Token 分发与模型聚合网关</div>
            <h1>一个接口，<br />连接全球<span className="accent-underline">顶尖模型</span></h1>
            <p className="hero-lead">
              聚合 OpenAI、Claude、Gemini、Kimi、DeepSeek 等国内外主流大模型。兼容原生 SDK，改个 <code>base_url</code> 即刻切换，无需关心背后的渠道调度、重试与计费。
            </p>
            <div className="hero-cta">
              <a className="btn btn-primary btn-lg" href={user ? '/console/tokens' : '/register'}>
                {user ? '管理我的 API 令牌' : '免费获取 API Key'} <Icon name="arrowRight" size={16} />
              </a>
              <a className="btn btn-lg btn-hero-ghost" href="/models">浏览模型广场</a>
            </div>
            <div className="hero-stats">
              <div><strong>{models.length || 28}+</strong><span>上架模型</span></div>
              <div><strong>13+</strong><span>供应商适配</span></div>
              <div><strong>99.95%</strong><span>智能故障转移</span></div>
              <div><strong>&lt;50ms</strong><span>网关路由开销</span></div>
            </div>
          </div>

          <div className="hero-visual" aria-label="接口调用演示">
            <div className="code-window">
              <div className="code-window-head">
                <div className="win-dots"><span /><span /><span /></div>
                <div className="code-tabs">
                  {['Python', 'cURL', 'Node'].map((k) => (
                    <button key={k} className={lang === k ? 'active' : ''} onClick={() => setLang(k)}>{k}</button>
                  ))}
                </div>
                <button className="code-copy" onClick={() => copyCode(CODE_SAMPLES[lang](heroModel, baseUrl))}>
                  <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? '已复制' : '复制'}
                </button>
              </div>
              <pre className="hero-code"><code>{CODE_SAMPLES[lang](heroModel, baseUrl)}</code></pre>
              <div className="hero-model-bar">
                <span className="mono-label">当前模型</span>
                <select className="hero-model-select" value={heroModel} onChange={(e) => setHeroModelIdx(heroModels.indexOf(e.target.value))}>
                  {heroModels.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <span className="live-tag"><i /> 200 OK · stream</span>
              </div>
            </div>
            <div className="float-card float-card-1">
              <div className="float-icon"><Icon name="zap" size={16} /></div>
              <div><strong>智能渠道切换</strong><small>故障自动转移 · 业务无感</small></div>
            </div>
            <div className="float-card float-card-2">
              <div className="float-icon alt"><Icon name="shield" size={16} /></div>
              <div><strong>四价缓存计价</strong><small>缓存命中成本低至 2%</small></div>
            </div>
          </div>
        </div>
      </section>

      {/* 供应商墙 */}
      <section className="vendor-strip">
        <div className="pub-container">
          <p className="vendor-strip-label">深度适配国内外主流模型厂商与自建推理引擎</p>
          <div className="vendor-row">
            {VENDORS.map((v) => (
              <div className="vendor-pill" key={v.name}>
                <VendorMark provider={v.name} size={30} />
                <span>{v.en}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 核心能力 Bento */}
      <section className="pub-section" id="features">
        <div className="pub-container">
          <div className="section-head split-head">
            <div>
              <div className="section-kicker">WHY TOKEN HUB</div>
              <h2>为生产环境而生的<br />Token 基础设施</h2>
            </div>
            <p>不只是转发请求。从协议转换、路由容错、精细计费到安全审计，平台把每个上游的差异封装在统一网关之内。</p>
          </div>
          <div className="bento-grid">
            {BENEFITS.map((b) => (
              <div className={`bento-item ${b.span === 'wide' ? 'bento-wide' : ''}`} key={b.title}>
                <div className="bento-top">
                  <span className="bento-icon"><Icon name={b.icon} size={20} /></span>
                  <span className="bento-tag">{b.tag}</span>
                </div>
                <h3>{b.title}</h3>
                <p>{b.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 精选模型 */}
      <section className="pub-section pub-section-tint" id="models">
        <div className="pub-container">
          <div className="section-head split-head">
            <div>
              <div className="section-kicker">MODEL CATALOG</div>
              <h2>热门模型，透明定价</h2>
            </div>
            <div className="head-side">
              <span className="muted-text">单位：每 1M Tokens · {currency === 'CNY' ? '人民币 (CNY)' : '美元 (USD)'}</span>
              <a className="link-arrow" href="/models">查看全部模型 <Icon name="arrowRight" size={15} /></a>
            </div>
          </div>
          <div className="home-model-grid">
            {showcase.map((m) => {
              const vm = vendorMeta(m.provider);
              return (
                <a href="/models" className="home-model-card" key={m.model}>
                  <div className="home-model-top">
                    <span className="model-id mono">{m.model}</span>
                    <VendorMark provider={m.provider} size={30} />
                  </div>
                  <div className="home-model-meta">
                    <span style={{ color: vm.fg }}>{m.provider || '自定义'}</span>
                    {m.context_window > 0 && <span>{Math.round(m.context_window / 1000)}K 上下文</span>}
                  </div>
                  <div className="home-model-prices">
                    <div><small>输入</small><strong>{priceText(m.input_price)}</strong></div>
                    <div><small>输出</small><strong>{priceText(m.output_price)}</strong></div>
                    <div><small>缓存命中</small><strong>{m.cached_price ? priceText(m.cached_price) : '—'}</strong></div>
                  </div>
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* 计费与分组 */}
      <section className="pub-section" id="pricing">
        <div className="pub-container pricing-wrap">
          <div className="pricing-copy">
            <div className="section-kicker">FLEXIBLE BILLING</div>
            <h2>像用水电一样<br />清晰地为 Token 付费</h2>
            <p className="muted-lead">支持现金余额、赠送金与订阅套餐池。赠送金优先抵扣，套餐额度用完后自动按量兜底，业务永不掉线。</p>
            <ul className="check-list">
              <li><Icon name="check" size={16} /> 输入 / 输出 / 缓存读 / 缓存写 四项独立定价</li>
              <li><Icon name="check" size={16} /> 图片、视频、搜索类模型支持按次计费</li>
              <li><Icon name="check" size={16} /> 团队组织共享额度，项目独立账单与 CSV 导出</li>
              <li><Icon name="check" size={16} /> 按令牌、用户、模型三级 RPM / TPM / 并发限流</li>
            </ul>
            <a className="btn btn-primary" href={user ? '/console/billing' : '/register'}>查看钱包与充值方案 <Icon name="arrowRight" size={15} /></a>
          </div>
          <div className="group-panel card">
            <div className="group-panel-head">
              <div><strong>渠道分组倍率</strong><small>不同资源池对应独立加价系数</small></div>
              <span className="badge badge-green">实时生效</span>
            </div>
            <div className="group-list">
              {(site ? Object.entries(site.group_multipliers || {}) : [['default', 1], ['国产模型', 0.85], ['高速专线', 1.2]]).map(([name, ratio]) => (
                <div className="group-row" key={name}>
                  <div>
                    <div className="group-name">{name === 'default' ? '默认分组 default' : name}</div>
                    <div className="group-desc">{name === 'default' ? '标准通道 · 自动负载均衡与故障转移' : (name === '国产模型' ? '国产模型优选资源池，更低折扣' : '专属高速通道，更低 TTFT 与更高并发')}</div>
                  </div>
                  <span className={`ratio-pill ${Number(ratio) < 1 ? 'good' : ''}`}>×{Number(ratio)}</span>
                </div>
              ))}
            </div>
            <div className="group-formula">
              结算价 = 基础四价 × 模型倍率 × 分组倍率 × 渠道倍率
            </div>
          </div>
        </div>
      </section>

      {/* 快速开始 */}
      <section className="pub-section pub-section-dark" id="docs">
        <div className="pub-container">
          <div className="section-head split-head dark-head">
            <div>
              <div className="section-kicker">QUICK START</div>
              <h2>三步完成接入</h2>
            </div>
            <p>无需修改业务框架。无论你使用 OpenAI 官方 SDK、LangChain、Dify、Cherry Studio 还是 Claude Code，都能直接接入。</p>
          </div>
          <div className="steps-grid">
            <div className="step-card"><span className="step-no">01</span><h3>创建账户</h3><p>免费注册并领取初始额度，进入独立的用户控制台管理账户与账单。</p></div>
            <div className="step-card"><span className="step-no">02</span><h3>生成 sk- 令牌</h3><p>在「API 令牌」页创建密钥，可绑定额度上限、有效期、模型范围与 IP 白名单。</p></div>
            <div className="step-card"><span className="step-no">03</span><h3>替换 base_url</h3><p>把 SDK 的请求地址替换为下方网关地址，填入令牌即可调用全部模型。</p></div>
          </div>
          <div className="endpoint-bar">
            <span className="mono">BASE_URL = {baseUrl}</span>
            <button className="btn btn-sm btn-dark-outline" onClick={() => copyCode(baseUrl)}><Icon name="copy" size={13} /> 复制地址</button>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="pub-cta">
        <div className="pub-container pub-cta-box">
          <div>
            <h2>准备好连接全球模型了吗？</h2>
            <p>立即创建你的第一个 API Key，或先逛逛模型广场对比四价与分组倍率。</p>
          </div>
          <div className="pub-cta-actions">
            <a className="btn btn-primary btn-lg" href={user ? '/console/' : '/register'}>进入用户控制台</a>
            <a className="btn btn-lg btn-hero-ghost" href="/models">模型广场</a>
          </div>
        </div>
      </section>

      <PublicFooter user={user} />
    </div>
  );
}

export default function HomePage() {
  return <ToastProvider><InnerHome /></ToastProvider>;
}
