// CodeMing - 本地 mock LLM 服务（OpenAI 兼容 /chat/completions）
// 用于无真实 Key 时做端到端调试。可独立运行：node test/mock-llm.js

const http = require('http');

function handle(req, res) {
  if (req.method === 'POST' && req.url.includes('/chat/completions')) {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw); } catch {}
      const messages = body.messages || [];
      const stream = !!body.stream;
      const hasToolResult = messages.some((m) => m.role === 'tool');

      if (!stream) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (!hasToolResult) {
          // 第一次：返回 use_skill 工具调用
          res.end(JSON.stringify({
            choices: [{
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [{
                  id: 'call_mock_1',
                  type: 'function',
                  function: { name: 'use_skill', arguments: JSON.stringify({ skill: '周报生成' }) },
                }],
              },
            }],
          }));
        } else {
          // 第二次：工具结果已注入，返回普通回答
          res.end(JSON.stringify({
            choices: [{
              message: { role: 'assistant', content: '已按「周报生成」技能指引完成（mock）。' },
            }],
          }));
        }
        return;
      }

      // 流式返回
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      const parts = ['这是', '流式', '回答，', '共', '测试', '结束。'];
      parts.forEach((p) => {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n');
      });
      res.write('data: ' + JSON.stringify({ choices: [{ delta: {} }], usage: { total_tokens: 42 } }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
}

function createMockServer() {
  return http.createServer(handle);
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8799;
  createMockServer().listen(port, () => {
    console.log('mock-llm listening on http://127.0.0.1:' + port);
  });
}

module.exports = { createMockServer };
