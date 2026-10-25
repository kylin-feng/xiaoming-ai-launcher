/**
 * CodeMing 自定义 Provider 扩展 - 把小鸣中转站注册成 openai-compatible provider
 * 用法：在 pi 命令里加 `-e /path/to/this.js`，或放在 ~/.pi/agent/extensions/
 * 配合 `OPENAI_BASE_URL` / `OPENAI_API_KEY` 环境变量使用
 */
export default function (pi) {
  pi.registerProvider('codeming', {
    baseUrl: process.env.OPENAI_BASE_URL || 'https://aigcbox.com.cn/relay/v1',
    apiKey: process.env.OPENAI_API_KEY || '',
    api: 'openai-completions',
    models: [
      { id: 'MiniMax-M3.1-Flash', name: 'MiniMax-M3.1-Flash（最新）', input: ['text'], contextWindow: 200000, maxTokens: 8192 },
      { id: 'MiniMax-M3', name: 'MiniMax-M3', input: ['text'], contextWindow: 200000, maxTokens: 8192 },
      { id: 'MiniMax-M2.7', name: 'MiniMax-M2.7', input: ['text'], contextWindow: 200000, maxTokens: 8192 },
      { id: 'qwen-plus', name: 'qwen-plus（性价比）', input: ['text'], contextWindow: 128000, maxTokens: 8192 },
      { id: 'qwen-max', name: 'qwen-max（最强）', input: ['text'], contextWindow: 128000, maxTokens: 8192 },
      { id: 'qwen3-coder-plus', name: 'qwen3-coder-plus（代码）', input: ['text'], contextWindow: 128000, maxTokens: 8192 },
      { id: 'deepseek-chat', name: 'deepseek-chat', input: ['text'], contextWindow: 128000, maxTokens: 8192 },
      { id: 'doubao-seed-1-6-250615', name: 'doubao-seed-1-6（豆包）', input: ['text'], contextWindow: 128000, maxTokens: 8192 },
    ],
  });
}
