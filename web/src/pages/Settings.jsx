import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Field, useToast } from '../ui.jsx';

const LABELS = {
  site_name: '站点名称',
  registration_enabled: '开放用户注册',
  default_user_quota: '新用户初始额度（quota 单位，1 USD = 1,000,000）',
  default_token_quota: '新令牌默认额度（-1 为不限）',
  max_retries: '上游失败最大重试渠道数',
  request_timeout_ms: '普通请求超时（毫秒）',
  streaming_timeout_ms: '流式 / 长思考 / 视频超时（毫秒，可设 300000+）',
  heartbeat_interval_ms: 'SSE 心跳间隔（毫秒）',
  auto_disable_channel: '连续失败自动禁用渠道',
  channel_fail_threshold: '自动禁用失败阈值（次）',
  log_retention_days: '日志保留天数',
  log_desensitize: '日志敏感内容脱敏存储',
  store_request_content: '请求内容落盘（合规开关，默认关闭）',
  route_strategy: '全局路由策略（weight/priority/cost/latency/quality/gray）',
  gray_percent: '灰度分流百分比',
  group_multipliers: '分组倍率 JSON（如 {"vip":1.2}）',
  global_multiplier: '全局倍率（前台价 = 成本 × 倍率）',
  model_rpm_default: '模型级默认 RPM（0 为不限）',
  content_safety_enabled: '内容安全敏感词拦截',
  prompt_injection_guard: '提示注入特征检测',
  sensitive_words: '敏感词（逗号分隔）',
  subscription_enabled: '启用订阅套餐',
  gift_quota_on_register: '注册赠送金（quota 单位）',
  task_callback_enabled: '异步任务完成回调',
  idempotency_enabled: '幂等键（重试不重复扣费）',
};

export default function Settings() {
  const [settings, setSettings] = useState({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { api('/api/settings').then((d) => setSettings(d.settings)).catch((e) => toast(e.message, 'error')); }, []);

  const set = (k, v) => setSettings((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setBusy(true);
    try { await api('/api/settings', { method: 'PUT', body: settings }); toast('设置已保存', 'success'); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="page-head">
        <div><h2 className="page-title">系统设置</h2><p className="page-desc">全局网关行为、注册策略与默认额度配置</p></div>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? '保存中...' : '保存设置'}</button>
      </div>
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="card-body">
          {Object.entries(LABELS).map(([key, label]) => (
            <Field key={key} label={label}>
              {settings[key] === 'true' || settings[key] === 'false' ? (
                <label className="checkbox-row">
                  <input type="checkbox" checked={settings[key] === 'true'} onChange={(e) => set(key, String(e.target.checked))} />
                  {settings[key] === 'true' ? '已开启' : '已关闭'}
                </label>
              ) : (
                <input className="input" value={settings[key] ?? ''} onChange={(e) => set(key, e.target.value)} />
              )}
            </Field>
          ))}
        </div>
      </div>
    </>
  );
}
