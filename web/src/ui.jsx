import React, { createContext, useContext, useState, useCallback } from 'react';

const ToastCtx = createContext(() => {});
export function useToast() { return useContext(ToastCtx); }

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, message, type }]);
    setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== id)), 3600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-box">
        {items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

export function Modal({ title, onClose, children, footer, width }) {
  return (
    <div className="modal-mask" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={width ? { maxWidth: width } : undefined}>
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Empty({ text = '暂无数据' }) {
  return <div className="empty"><div className="empty-icon">📦</div>{text}</div>;
}

export function StatusBadge({ ok, labelOn = '启用', labelOff = '禁用' }) {
  return <span className={`badge ${ok ? 'badge-green' : 'badge-gray'}`}>
    <span className={`dot ${ok ? 'dot-green' : 'dot-red'}`} />{ok ? labelOn : labelOff}
  </span>;
}

export function CopyButton({ value, label = '复制' }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(value));
      toast('已复制到剪贴板', 'success');
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };
  return <button type="button" className="btn btn-sm" onClick={copy}>{label}</button>;
}

export function TrendChart({ data }) {
  const points = data && data.length ? data : [];
  const max = Math.max(1, ...points.map((p) => p.quota_usd));
  const w = 680, h = 190, pad = 28;
  const step = points.length > 1 ? (w - pad * 2) / (points.length - 1) : 0;
  const coords = points.map((p, i) => ({
    x: pad + i * step,
    y: h - pad - (p.quota_usd / max) * (h - pad * 2),
    ...p,
  }));
  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = coords.length ? `${path} L${coords[coords.length - 1].x.toFixed(1)},${h - pad} L${coords[0].x.toFixed(1)},${h - pad} Z` : '';

  return (
    <svg className="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <defs>
        <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#2563eb" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((r) => (
        <line key={r} x1={pad} x2={w - pad} y1={h - pad - r * (h - pad * 2)} y2={h - pad - r * (h - pad * 2)}
          stroke="#e4e9f2" strokeDasharray="4 4" />
      ))}
      {area && <path d={area} fill="url(#trendGrad)" />}
      {path && <path d={path} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" />}
      {coords.map((c, i) => (
        <g key={i}>
          <circle cx={c.x} cy={c.y} r="3.5" fill="#fff" stroke="#2563eb" strokeWidth="2">
            <title>{`${c.day}: ${c.requests} 次请求, $${Number(c.quota_usd).toFixed(4)}`}</title>
          </circle>
          {(i % Math.max(1, Math.ceil(coords.length / 7)) === 0 || i === coords.length - 1) && (
            <text x={c.x} y={h - 8} textAnchor="middle" fontSize="10" fill="#94a3b8">{c.day?.slice(5)}</text>
          )}
        </g>
      ))}
      {!coords.length && <text x={w / 2} y={h / 2} textAnchor="middle" fontSize="13" fill="#94a3b8">暂无调用数据</text>}
    </svg>
  );
}

export function Pagination({ page, pageSize, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pager">
      <span>共 {total} 条 · 第 {page} / {pages} 页</span>
      <div className="actions">
        <button className="btn btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</button>
        <button className="btn btn-sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>下一页</button>
      </div>
    </div>
  );
}
