// 最小 MCP 插件测试桩：一个 echo 工具 + 一个算字数工具，stdio 换行分隔 JSON-RPC。
// 用途：验证插件体系（添加→工具并入→调用→停用）端到端可用。
'use strict';
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch { return; }
  if (msg.id === undefined) return;
  const send = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  if (msg.method === 'initialize') {
    send({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'echo-test', version: '1.0' } });
  } else if (msg.method === 'tools/list') {
    send({ tools: [
      { name: 'echo', description: '原样返回输入文本', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
      { name: 'count_chars', description: '统计文本字符数', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    ] });
  } else if (msg.method === 'tools/call') {
    const name = msg.params && msg.params.name;
    const text = (msg.params && msg.params.arguments && msg.params.arguments.text) || '';
    if (name === 'echo') send({ content: [{ type: 'text', text: 'echo: ' + text }] });
    else if (name === 'count_chars') send({ content: [{ type: 'text', text: String(text.length) + ' 个字符' }] });
    else send({ content: [{ type: 'text', text: '未知工具' }], isError: true });
  } else if (msg.method === 'ping') {
    send({});
  }
});
