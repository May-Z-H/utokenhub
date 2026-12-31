import React from 'react';

const PATHS = {
  home: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  dashboard: 'M4 13h6V4H4zm10 7h6V11h-6zM4 20h6v-3H4zm10-12h6V4h-6z',
  grid: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm9 0h7v7h-7z',
  layers: 'M12 3l9 5-9 5-9-5zm-9 9l9 5 9-5M3 16l9 5 9-5',
  sparkles: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9z',
  key: 'M14 7a4 4 0 1 0-4 4c.7 0 1.4-.2 2-.5L14 12.5V15h2.5v2.5H19V19h2v-3l-6.5-6.5c.3-.6.5-1.3.5-2.5zm-6 2a2 2 0 1 1 0-4 2 2 0 0 1 0 4z',
  log: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h6M9 16h6M9 8h2',
  wallet: 'M3 6a2 2 0 0 1 2-2h13v3M3 6v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-2zm13 7h3',
  gift: 'M3 8h18v4H3zm2 4h14v9H5zm7-4v13M12 8c-2 0-5-.5-5-3a2 2 0 0 1 4 0zm0 0c2 0 5-.5 5-3a2 2 0 0 0-4 0z',
  building: 'M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h4v12M2 21h20M8 7h4M8 11h4M8 15h4',
  book: 'M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5zm0 0v15M8 7h8M8 10h5',
  film: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM3 8h18M3 16h18M8 3v18M16 3v18',
  plug: 'M9 3v6M15 3v6M6 9h12v2a6 6 0 0 1-12 0zm6 8v4',
  tag: 'M3 12V4h8l10 10-7 7zM7.5 7.5h.01',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2z',
  external: 'M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 12l4 4L19 6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14l5-5-5-5m5 5H9',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2l-4.35-4.35',
  zap: 'M13 2L3 14h8l-1 8 11-13h-8z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  code: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16',
  server: 'M3 4h18v6H3zm0 10h18v6H3zM7 7h.01M7 17h.01',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5l3 2',
  card: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm-1 5h18M7 15h4',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm3 4l3 3-3 3m5 0h4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
};

export function Icon({ name, size = 18, strokeWidth = 1.8, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={`icon ${className}`} aria-hidden="true">
      <path d={PATHS[name] || PATHS.grid} />
    </svg>
  );
}

export function BrandMark({ size = 34, dark = false }) {
  return (
    <span className={`brand-mark-v2 ${dark ? 'is-dark' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 7h11a5 5 0 0 1 0 10H9" />
        <path d="M7 4L3 7l4 3M17 14l4 3-4 3" />
      </svg>
    </span>
  );
}

const VENDOR_STYLES = {
  OpenAI: { bg: '#e8f5f1', fg: '#0b6e4f', short: 'OA' },
  Anthropic: { bg: '#f7ece4', fg: '#b45309', short: 'An' },
  Google: { bg: '#e8f0fe', fg: '#1d4ed8', short: 'G' },
  DeepSeek: { bg: '#e9efff', fg: '#3457d5', short: 'DS' },
  Moonshot: { bg: '#edf2f7', fg: '#1e293b', short: 'K' },
  阿里巴巴: { bg: '#fff1e6', fg: '#c2410c', short: 'Q' },
  智谱: { bg: '#eef2ff', fg: '#4338ca', short: 'Z' },
  火山引擎: { bg: '#e6f7fb', fg: '#0e7490', short: 'V' },
};

export function vendorMeta(provider = '') {
  return VENDOR_STYLES[provider] || { bg: '#f1f5f9', fg: '#475569', short: (provider || 'AI').slice(0, 2).toUpperCase() };
}

export function VendorMark({ provider, size = 36 }) {
  const v = vendorMeta(provider);
  return (
    <span className="vendor-mark" style={{ width: size, height: size, background: v.bg, color: v.fg, fontSize: size * 0.4 }}>{v.short}</span>
  );
}
