import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Field, CopyButton, useToast } from '../ui.jsx';

export default function Playground({ initialModel = '' }) {
  const [models, setModels] = useState([]);
  const [model, setModel] = useState(initialModel);
  const [prompt, setPrompt] = useState('用一句话介绍你自己');
  const [system, setSystem] = useState('');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(512);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [examples, setExamples] = useState(null);
  const toast = useToast();

  useEffect(() => {
    api('/api/catalog').then((d) => {
      const list = d.models.filter((m) => m.model_type === 'chat');
      setModels(list);
      if (!model && list.length) setModel(list[0].model);
    }).catch(() => {});
  }, []);
  useEffect(() => { if (initialModel) setModel(initialModel); }, [initialModel]);

  const run = async () => {
    setBusy(true);
    try {
      const messages = [];
      if (system.trim()) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt });
      const r = await api('/api/playground', {
        method: 'POST',
        body: { model, messages, extra: { temperature: Number(temperature), max_tokens: Number(maxTokens) } },
      });
      setResult(r);
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const loadExample = async () => {
    const d = await api(`/api/examples?model=${encodeURIComponent(model)}`);
    setExamples(d.examples);
  };

  const answer = result?.response?.choices?.[0]?.message?.content
    || result?.response?.content?.map?.((c) => c.text).join('')
    || result?.response?.candidates?.[0]?.content?.parts?.map?.((p) => p.text).join('')
    || JSON.stringify(result?.response ?? {});

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">Playground</h2><p className="page-desc">在线调试模型调用，自动走网关鉴权、路由、限流、计费与日志</p></div>
        <button className="btn" onClick={loadExample}>生成接入示例</button>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><div className="card-title">请求配置</div></div>
          <div className="card-body">
            <Field label="模型">
              <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>
                {models.map((m) => <option key={m.model} value={m.model}>{m.model}</option>)}
              </select>
            </Field>
            <Field label="System Prompt（可选）"><textarea className="textarea" value={system} onChange={(e) => setSystem(e.target.value)} /></Field>
            <Field label="用户输入"><textarea className="textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
            <div className="form-row">
              <Field label="temperature"><input className="input" type="number" step="0.1" min="0" max="2" value={temperature} onChange={(e) => setTemperature(e.target.value)} /></Field>
              <Field label="max_tokens"><input className="input" type="number" min="1" value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} /></Field>
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !model} onClick={run}>{busy ? '调用中...' : '发送请求'}</button>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">响应结果</div>{result && <span className={`badge ${result.status === 200 ? 'badge-green' : 'badge-red'}`}>{result.status} · {result.latency_ms} ms</span>}</div>
          <div className="card-body">
            {result ? <>
              <pre className="code-block" style={{ whiteSpace: 'pre-wrap', minHeight: 160 }}>{answer}</pre>
              <div className="cell-sub" style={{ marginTop: 10 }}>
                Tokens: {result.response?.usage?.prompt_tokens ?? '—'} / {result.response?.usage?.completion_tokens ?? '—'} ·
                状态 {result.status} · 耗时 {result.latency_ms} ms
              </div>
            </> : <div className="empty"><div className="empty-icon">✨</div>配置左侧参数后点击「发送请求」</div>}
          </div>
        </div>
      </div>

      {examples && <div className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><div className="card-title">接入示例</div><CopyButton value={examples.curl} /></div>
        <div className="card-body"><pre className="code-block">{examples.curl}</pre></div>
      </div>}
    </>
  );
}
