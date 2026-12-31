import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'tokenhub.db');
export const WEB_DIST = path.join(ROOT_DIR, 'web', 'dist');

export const PORT = Number(process.env.PORT || 3100);
export const HOST = process.env.HOST || '127.0.0.1';

// 1 USD = 1,000,000 quota units；模型价格为每 1M tokens 的美元价格
export const QUOTA_PER_USD = 1_000_000;

export const PROVIDERS = {
  openai: {
    name: 'OpenAI',
    adapter: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini', 'o3-mini', 'text-embedding-3-small', 'text-embedding-3-large'],
  },
  azure: {
    name: 'Azure OpenAI',
    adapter: 'azure',
    defaultBaseUrl: 'https://your-resource.openai.azure.com',
    models: ['gpt-4o', 'gpt-4o-mini'],
  },
  anthropic: {
    name: 'Anthropic Claude',
    adapter: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    models: ['claude-sonnet-4-5', 'claude-3-7-sonnet-latest', 'claude-3-5-haiku-latest'],
  },
  gemini: {
    name: 'Google Gemini',
    adapter: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
  },
  deepseek: {
    name: 'DeepSeek',
    adapter: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
  },
  moonshot: {
    name: 'Moonshot Kimi',
    adapter: 'openai',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
  },
  zhipu: {
    name: '智谱 GLM',
    adapter: 'openai',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4.6', 'glm-4.5', 'glm-4-flash'],
  },
  dashscope: {
    name: '阿里云通义千问',
    adapter: 'openai',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'text-embedding-v3'],
  },
  siliconflow: {
    name: 'SiliconFlow',
    adapter: 'openai',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-32B'],
  },
  volcengine: {
    name: '火山方舟',
    adapter: 'openai',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    models: ['doubao-1.5-pro-32k-250115'],
  },
  openrouter: {
    name: 'OpenRouter',
    adapter: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet'],
  },
  ollama: {
    name: 'Ollama 本地',
    adapter: 'openai',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    models: ['llama3.2', 'qwen2.5'],
  },
  custom: {
    name: '自定义 OpenAI 兼容',
    adapter: 'openai',
    defaultBaseUrl: '',
    models: [],
  },
};

export const DEFAULT_PRICES = [
  { model: 'gpt-4o', input_price: 2.5, output_price: 10, cached_price: 1.25 },
  { model: 'gpt-4o-mini', input_price: 0.15, output_price: 0.6, cached_price: 0.075 },
  { model: 'gpt-4.1', input_price: 2, output_price: 8, cached_price: 0.5 },
  { model: 'gpt-4.1-mini', input_price: 0.4, output_price: 1.6, cached_price: 0.1 },
  { model: 'o3-mini', input_price: 1.1, output_price: 4.4, cached_price: 0.55 },
  { model: 'claude-sonnet-4-5', input_price: 3, output_price: 15, cached_price: 0.3 },
  { model: 'claude-3-7-sonnet-latest', input_price: 3, output_price: 15, cached_price: 0.3 },
  { model: 'claude-3-5-haiku-latest', input_price: 0.8, output_price: 4, cached_price: 0.08 },
  { model: 'gemini-2.5-pro', input_price: 1.25, output_price: 10, cached_price: 0.3125 },
  { model: 'gemini-2.5-flash', input_price: 0.3, output_price: 2.5, cached_price: 0.075 },
  { model: 'deepseek-chat', input_price: 0.27, output_price: 1.1, cached_price: 0.07 },
  { model: 'deepseek-reasoner', input_price: 0.55, output_price: 2.19, cached_price: 0.14 },
  { model: 'glm-4.6', input_price: 0.6, output_price: 2.2, cached_price: 0.15 },
  { model: 'qwen-plus', input_price: 0.4, output_price: 1.2, cached_price: 0.1 },
  { model: 'text-embedding-3-small', input_price: 0.02, output_price: 0, cached_price: 0 },
  { model: 'text-embedding-3-large', input_price: 0.13, output_price: 0, cached_price: 0 },
];

export const DEFAULT_SETTINGS = {
  site_name: 'Universal Token Hub',
  registration_enabled: 'true',
  default_user_quota: '10000000',   // 10 USD
  default_token_quota: '-1',        // 无限额度（受用户余额约束）
  max_retries: '3',
  request_timeout_ms: '120000',
  streaming_timeout_ms: '300000',   // 长思考 / 视频模型可调到 300s+
  heartbeat_interval_ms: '15000',   // SSE 心跳
  auto_disable_channel: 'true',
  channel_fail_threshold: '5',
  log_retention_days: '30',
  log_desensitize: 'false',         // 敏感内容脱敏存储
  store_request_content: 'false',   // 不落盘可开关
  route_strategy: 'weight',         // weight|priority|cost|latency|quality|gray
  gray_percent: '0',
  group_multipliers: '{"default":1,"国产模型":0.85,"高速专线":1.2}',
  global_multiplier: '1',
  cny_per_usd: '7.2',
  site_tagline: '企业级 AI 大模型 API 聚合与分发平台',
  model_rpm_default: '0',
  content_safety_enabled: 'false',
  prompt_injection_guard: 'false',
  sensitive_words: '',
  subscription_enabled: 'true',
  gift_quota_on_register: '0',
  task_callback_enabled: 'true',
  idempotency_enabled: 'true',
};

export const CAPABILITY_TAGS = ['chat', 'vision', 'video', 'audio', 'embedding', 'image', 'reasoning', 'tool', 'json_schema', 'stream'];
