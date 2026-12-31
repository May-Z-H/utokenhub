import { all, run } from './db.js';

// 默认模型目录：仅用于补充缺失模型与空元数据，绝不覆盖管理员已修改的价格
export const MODEL_CATALOG = [
  { model: 'kimi-k3.2-flash', provider: 'Moonshot', model_type: 'chat', context_window: 262144, input_price: 0.2778, output_price: 1.1111, cached_price: 0.0056, cache_write_price: 0.3472, capabilities: ['chat', 'vision', 'video', 'tool', 'json_schema', 'reasoning'], description: '月之暗面新一代高速多模态模型，支持图片与视频理解（ms:// 文件直传）、深度思考与低时延流式输出，四价缓存极省成本。', quality_score: 92 },
  { model: 'kimi-k3', provider: 'Moonshot', model_type: 'chat', context_window: 1000000, input_price: 1.9, output_price: 10, cached_price: 0.19, cache_write_price: 1.9, capabilities: ['chat', 'vision', 'reasoning', 'tool', 'json_schema'], description: 'Kimi K3 旗舰开源多模态大模型，100 万超长上下文，擅长代码、Agent 工具编排与复杂推理。', quality_score: 96 },
  { model: 'kimi-k2.5', provider: 'Moonshot', model_type: 'chat', context_window: 262144, input_price: 0.6, output_price: 2.5, cached_price: 0.15, cache_write_price: 0, capabilities: ['chat', 'vision', 'tool', 'json_schema'], description: '均衡型多模态模型，兼顾日常对话、代码生成与批量任务处理成本。', quality_score: 88 },
  { model: 'deepseek-v4-pro', provider: 'DeepSeek', model_type: 'chat', context_window: 262144, input_price: 0.66, output_price: 1.99, cached_price: 0.022, cache_write_price: 0.66, capabilities: ['chat', 'reasoning', 'tool', 'json_schema'], description: 'DeepSeek V4 正式版，面向复杂推理、数学与代码场景，支持超长上下文与极致缓存命中折扣。', quality_score: 95 },
  { model: 'deepseek-v4-flash', provider: 'DeepSeek', model_type: 'chat', context_window: 131072, input_price: 0.147, output_price: 0.588, cached_price: 0.003, cache_write_price: 0.147, capabilities: ['chat', 'tool', 'json_schema', 'reasoning'], description: 'DeepSeek 轻量高速版本，高吞吐低延迟，适合高并发客服、摘要与实时交互场景。', quality_score: 87 },
  { model: 'deepseek-chat', provider: 'DeepSeek', model_type: 'chat', context_window: 131072, input_price: 0.27, output_price: 1.1, cached_price: 0.07, cache_write_price: 0, capabilities: ['chat', 'tool', 'json_schema'], description: 'DeepSeek 经典对话模型，性价比出众，广泛兼容 OpenAI SDK。', quality_score: 85 },
  { model: 'deepseek-reasoner', provider: 'DeepSeek', model_type: 'chat', context_window: 131072, input_price: 0.55, output_price: 2.19, cached_price: 0.14, cache_write_price: 0, capabilities: ['chat', 'reasoning', 'tool'], description: 'DeepSeek 深度思考推理模型，思维链可见，适合数学、算法与逻辑推演。', quality_score: 89 },
  { model: 'gpt-4o', provider: 'OpenAI', model_type: 'chat', context_window: 128000, input_price: 2.5, output_price: 10, cached_price: 1.25, cache_write_price: 0, capabilities: ['chat', 'vision', 'audio', 'tool', 'json_schema'], description: 'OpenAI 多模态旗舰模型，支持文本、图像与音频理解，工具调用与结构化输出稳定。', quality_score: 92 },
  { model: 'gpt-4o-mini', provider: 'OpenAI', model_type: 'chat', context_window: 128000, input_price: 0.15, output_price: 0.6, cached_price: 0.075, cache_write_price: 0, capabilities: ['chat', 'vision', 'tool', 'json_schema'], description: 'OpenAI 轻量级多模态模型，极低价格与快速响应，适合大规模线上应用。', quality_score: 84 },
  { model: 'gpt-4.1', provider: 'OpenAI', model_type: 'chat', context_window: 1047576, input_price: 2, output_price: 8, cached_price: 0.5, cache_write_price: 0, capabilities: ['chat', 'vision', 'tool', 'json_schema'], description: '百万上下文窗口，指令遵循与代码能力显著增强，适合大型仓库分析。', quality_score: 91 },
  { model: 'gpt-4.1-mini', provider: 'OpenAI', model_type: 'chat', context_window: 1047576, input_price: 0.4, output_price: 1.6, cached_price: 0.1, cache_write_price: 0, capabilities: ['chat', 'vision', 'tool', 'json_schema'], description: 'GPT-4.1 轻量版本，在成本与编码准确率之间取得出色平衡。', quality_score: 86 },
  { model: 'o3-mini', provider: 'OpenAI', model_type: 'chat', context_window: 200000, input_price: 1.1, output_price: 4.4, cached_price: 0.55, cache_write_price: 0, capabilities: ['chat', 'reasoning', 'tool'], description: 'OpenAI 推理专用模型，支持可调推理强度 reasoning_effort。', quality_score: 88 },
  { model: 'gpt-image-1', provider: 'OpenAI', model_type: 'image', context_window: 0, input_price: 5, output_price: 40, cached_price: 0, cache_write_price: 0, per_call_price: 0.04, capabilities: ['image'], description: '高质量文生图模型，支持 1024×1024 等多分辨率输出。', quality_score: 93 },
  { model: 'dall-e-3', provider: 'OpenAI', model_type: 'image', context_window: 0, input_price: 0, output_price: 0, cached_price: 0, cache_write_price: 0, image_price: 0.04, per_call_price: 0.04, capabilities: ['image'], description: '经典文生图模型，画面细节丰富，按张计费。', quality_score: 88 },
  { model: 'text-embedding-3-small', provider: 'OpenAI', model_type: 'embedding', context_window: 8191, input_price: 0.02, output_price: 0, cached_price: 0, cache_write_price: 0, capabilities: ['embedding'], description: '高性价比文本向量模型，适用于 RAG 知识库检索与语义匹配。', quality_score: 88 },
  { model: 'text-embedding-3-large', provider: 'OpenAI', model_type: 'embedding', context_window: 8191, input_price: 0.13, output_price: 0, cached_price: 0, cache_write_price: 0, capabilities: ['embedding'], description: '高精度文本向量模型，支持多语言检索与聚类。', quality_score: 93 },
  { model: 'claude-sonnet-4-5', provider: 'Anthropic', model_type: 'chat', context_window: 200000, input_price: 3, output_price: 15, cached_price: 0.3, cache_write_price: 3.75, capabilities: ['chat', 'vision', 'reasoning', 'tool', 'json_schema'], description: 'Anthropic 旗舰编码与 Agent 模型，原生兼容 Claude Messages 与 OpenAI 双协议，缓存写入命中显著省钱。', quality_score: 96 },
  { model: 'claude-3-7-sonnet-latest', provider: 'Anthropic', model_type: 'chat', context_window: 200000, input_price: 3, output_price: 15, cached_price: 0.3, cache_write_price: 3.75, capabilities: ['chat', 'vision', 'reasoning', 'tool'], description: '混合推理模型，支持扩展思考 thinking 预算控制。', quality_score: 90 },
  { model: 'claude-3-5-haiku-latest', provider: 'Anthropic', model_type: 'chat', context_window: 200000, input_price: 0.8, output_price: 4, cached_price: 0.08, cache_write_price: 1, capabilities: ['chat', 'vision', 'tool'], description: 'Anthropic 极速轻量模型，适合实时对话与高并发工具调用。', quality_score: 84 },
  { model: 'gemini-2.5-pro', provider: 'Google', model_type: 'chat', context_window: 1048576, input_price: 1.25, output_price: 10, cached_price: 0.3125, cache_write_price: 0, capabilities: ['chat', 'vision', 'video', 'audio', 'reasoning', 'tool'], description: 'Google 深度思考与多模态旗舰模型，原生支持视频、音频与超长文档理解。', quality_score: 94 },
  { model: 'gemini-2.5-flash', provider: 'Google', model_type: 'chat', context_window: 1048576, input_price: 0.3, output_price: 2.5, cached_price: 0.075, cache_write_price: 0, capabilities: ['chat', 'vision', 'video', 'tool', 'json_schema'], description: 'Google 高吞吐工作马模型，兼容 Gemini 原生流式与 OpenAI 协议。', quality_score: 87 },
  { model: 'qwen-plus', provider: '阿里巴巴', model_type: 'chat', context_window: 131072, input_price: 0.4, output_price: 1.2, cached_price: 0.1, cache_write_price: 0, capabilities: ['chat', 'tool', 'json_schema'], description: '阿里通义千问增强版，中文理解与指令遵循表现出色。', quality_score: 87 },
  { model: 'qwen3-max', provider: '阿里巴巴', model_type: 'chat', context_window: 262144, input_price: 0.86, output_price: 3.43, cached_price: 0.17, cache_write_price: 0, capabilities: ['chat', 'reasoning', 'tool', 'json_schema'], description: '通义千问 Qwen3 旗舰 MoE 模型，复杂任务与工具调用能力领先。', quality_score: 92 },
  { model: 'qwen-vl-max', provider: '阿里巴巴', model_type: 'chat', context_window: 131072, input_price: 0.57, output_price: 2.28, cached_price: 0, cache_write_price: 0, capabilities: ['chat', 'vision', 'video'], description: '通义千问视觉理解旗舰模型，擅长 OCR、图表解析与视频理解。', quality_score: 89 },
  { model: 'glm-4.6', provider: '智谱', model_type: 'chat', context_window: 200000, input_price: 0.6, output_price: 2.2, cached_price: 0.15, cache_write_price: 0, capabilities: ['chat', 'reasoning', 'tool', 'json_schema'], description: '智谱 GLM-4.6，200K 上下文，代码与智能体能力全面升级。', quality_score: 88 },
  { model: 'glm-4.5-flash', provider: '智谱', model_type: 'chat', context_window: 131072, input_price: 0.05, output_price: 0.2, cached_price: 0.01, cache_write_price: 0, capabilities: ['chat', 'tool'], description: '智谱超低价高速模型，适合简单问答、分类与标签抽取。', quality_score: 78 },
  { model: 'doubao-seed-1-6', provider: '火山引擎', model_type: 'chat', context_window: 262144, input_price: 0.11, output_price: 1.11, cached_price: 0.022, cache_write_price: 0, capabilities: ['chat', 'vision', 'reasoning', 'tool'], description: '火山方舟豆包 Seed 1.6，自适应思考与多模态理解，极高性价比。', quality_score: 89 },
  { model: 'doubao-embedding-v1', provider: '火山引擎', model_type: 'embedding', context_window: 4096, input_price: 0.07, output_price: 0, cached_price: 0, cache_write_price: 0, capabilities: ['embedding'], description: '火山引擎中文优化向量模型。', quality_score: 85 },
];

export function seedCatalogMetadata() {
  // 若分组倍率仍是初始空对象，填充示例分组供模型广场展示（管理员可随时在系统设置修改）
  run(`UPDATE settings SET value = '{"default":1,"国产模型":0.85,"高速专线":1.2}' WHERE key = 'group_multipliers' AND value = '{}'`);
  const now = Math.floor(Date.now() / 1000);
  const existing = new Map(all('SELECT * FROM model_prices').map((r) => [r.model, r]));
  for (const m of MODEL_CATALOG) {
    const caps = JSON.stringify(m.capabilities || []);
    const row = existing.get(m.model);
    if (!row) {
      run(`INSERT INTO model_prices (model, input_price, output_price, cached_price, cache_write_price, image_price, per_call_price,
        model_type, context_window, capabilities, provider, multiplier, description, quality_score, enabled, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?)`,
      m.model, m.input_price, m.output_price, m.cached_price || 0, m.cache_write_price || 0,
      m.image_price || 0, m.per_call_price || 0, m.model_type || 'chat', m.context_window || 0,
      caps, m.provider || '', m.description || '', m.quality_score || 0, now);
    } else if (!row.provider || !row.description) {
      // 只回填缺失的描述性元数据，不动价格、倍率与启用状态
      run(`UPDATE model_prices SET provider = CASE WHEN provider = '' OR provider IS NULL THEN ? ELSE provider END,
        description = CASE WHEN description = '' OR description IS NULL THEN ? ELSE description END,
        context_window = CASE WHEN COALESCE(context_window,0) = 0 THEN ? ELSE context_window END,
        capabilities = CASE WHEN capabilities IS NULL OR capabilities = '[]' THEN ? ELSE capabilities END,
        cache_write_price = CASE WHEN COALESCE(cache_write_price,0) = 0 THEN ? ELSE cache_write_price END,
        quality_score = CASE WHEN COALESCE(quality_score,0) = 0 THEN ? ELSE quality_score END
        WHERE model = ?`, m.provider || '', m.description || '', m.context_window || 0, caps,
      m.cache_write_price || 0, m.quality_score || 0, m.model);
    }
  }
}
