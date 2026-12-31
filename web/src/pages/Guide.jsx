import React, { useState } from 'react';
import { CopyButton } from '../ui.jsx';

export default function Guide() {
  const [tab, setTab] = useState('openai');
  const base = window.location.origin;
  const snippets = {
    openai: `curl ${base}/v1/chat/completions \\
  -H "Authorization: Bearer $TOKENHUB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o-mini",
    "messages": [{"role": "user", "content": "你好"}],
    "stream": false
  }'`,
    sdk: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${base}/v1",
  apiKey: "$TOKENHUB_KEY",
});

const res = await client.chat.completions.create({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "你好" }],
});
console.log(res.choices[0].message.content);`,
    anthropic: `curl ${base}/v1/messages \\
  -H "x-api-key: $TOKENHUB_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-3-5-haiku-latest",
    "max_tokens": 1024,
    "messages": [{"role": "user", "content": "你好"}]
  }'`,
    gemini: `curl "${base}/v1beta/models/gemini-2.5-flash:generateContent" \\
  -H "x-goog-api-key: $TOKENHUB_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"role":"user","parts":[{"text":"你好"}]}]}'`,
  };
  const endpoints = [
    ['POST', '/v1/chat/completions', 'OpenAI 对话（支持 stream）'],
    ['POST', '/v1/completions', 'OpenAI 文本补全'],
    ['POST', '/v1/embeddings', '向量嵌入'],
    ['GET', '/v1/models', '当前可用模型列表'],
    ['POST', '/v1/messages', 'Anthropic Messages 协议'],
    ['POST', '/v1beta/models/{model}:generateContent', 'Gemini 生成内容'],
    ['POST', '/v1beta/models/{model}:streamGenerateContent', 'Gemini 流式生成'],
    ['POST', '/v1/images/generations', '图片生成（支持 ms:// 文件引用）'],
    ['POST', '/v1/audio/speech', '语音合成（二进制透传）'],
    ['POST', '/v1/audio/transcriptions', '语音转写'],
    ['POST', '/v1/files', '文件上传，返回 ms://<file_id>'],
    ['GET', '/v1/tasks/{task_id}', '异步任务查询（视频 / 音频 / 图片）'],
    ['POST', '/mcp', 'MCP Server（JSON-RPC，tools/list、tools/call）'],
  ];

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">API 接入指引</h2><p className="page-desc">一套密钥与地址，兼容多协议调用所有已接入渠道</p></div>
      </div>
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <div className="card"><div className="card-body">
          <div className="stat-label">网关 Base URL（OpenAI 兼容）</div>
          <div className="key-box" style={{ marginTop: 8 }}>{base}/v1</div>
          <div style={{ marginTop: 10 }}><CopyButton value={`${base}/v1`} label="复制 Base URL" /></div>
        </div></div>
        <div className="card"><div className="card-body">
          <div className="stat-label">鉴权方式</div>
          <p style={{ margin: '8px 0 0', color: 'var(--muted)' }}>在「API 令牌」页面创建令牌，通过 <code>Authorization: Bearer sk-...</code> 传递；Anthropic 协议用 <code>x-api-key</code>，Gemini 协议用 <code>x-goog-api-key</code>。支持 <code>Idempotency-Key</code> 幂等重试、参数白名单（未知参数明确 400）与上游 4xx 原样回传。</p>
        </div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div className="card-title">快速开始</div></div>
        <div className="card-body">
          <div className="tabs">
            {[['openai', 'cURL'], ['sdk', 'OpenAI SDK'], ['anthropic', 'Anthropic'], ['gemini', 'Gemini']].map(([k, label]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
            <div className="spacer" />
            <CopyButton value={snippets[tab]} />
          </div>
          <pre className="code-block">{snippets[tab]}</pre>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title">支持的端点</div></div>
        <div className="table-wrap"><table>
          <thead><tr><th>方法</th><th>路径</th><th>说明</th></tr></thead>
          <tbody>{endpoints.map(([m, p, desc]) => (
            <tr key={p}><td><span className="badge badge-blue">{m}</span></td><td className="mono">{p}</td><td>{desc}</td></tr>
          ))}</tbody>
        </table></div>
      </div>
    </>
  );
}
