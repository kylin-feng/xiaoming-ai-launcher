// pi RPC 自检脚本（用真实中转配置）
const fs = require('fs');
const { PiRpcClient } = require('../server/lib/pi-client.js');
const relay = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'relay.default.json'), 'utf8'));
const cli = new PiRpcClient({
  cfg: { baseURL: relay.baseURL, apiKey: relay.apiKey, model: relay.model },
});
cli.start();
let got = { start: false, text: '', tools: [], end: false, err: '' };
const off = cli.on((ev) => {
  if (ev.type === 'agent_start') got.start = true;
  if (ev.type === 'message_update' && ev.assistantMessageEvent && ev.assistantMessageEvent.type === 'text_delta') got.text += ev.assistantMessageEvent.delta;
  if (ev.type === 'message_update' && ev.assistantMessageEvent && ev.assistantMessageEvent.type === 'toolcall_start') got.tools.push(ev.assistantMessageEvent.toolName);
  if (ev.type === 'tool_execution_start' && ev.toolName) got.tools.push(ev.toolName);
  if (ev.type === 'agent_end' || ev.type === 'agent_settled') got.end = true;
  if (ev.type === 'stderr') got.err += ev.line + '\n';
});
setTimeout(() => {
  cli.send({ type: 'prompt', message: '用一句话介绍你自己' }).catch((e) => console.log('send err:', e.message));
}, 2000);
setTimeout(() => {
  console.log('agent_start:', got.start, '| end:', got.end);
  console.log('text len:', got.text.length, '| tools:', got.tools);
  console.log('text sample:', got.text.slice(0, 150).replace(/\n/g, ' '));
  if (got.err.trim()) console.log('stderr:', got.err);
  else console.log('stderr: (empty)');
  cli.stop();
  process.exit(0);
}, 8000);
