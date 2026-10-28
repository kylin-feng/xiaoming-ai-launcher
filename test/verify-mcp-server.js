// 临时验证：codeming-mcp stdio 握手 + 工具列表 + 工具调用
'use strict';
const { spawn } = require('child_process');
const path = require('path');

const SERVER = path.join(__dirname, '..', 'server', 'mcp-server.js');
const child = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'inherit'] });

let buf = '';
const pending = new Map();
let nextId = 1;
child.stdout.on('data', (d) => {
  buf += d.toString();
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id != null && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

function call(method, params) {
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}

(async () => {
  let fail = 0;
  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  const okInit = init.result && init.result.serverInfo && init.result.serverInfo.name === 'codeming-launcher';
  console.log('initialize:', okInit ? 'PASS' : 'FAIL ' + JSON.stringify(init));
  if (!okInit) fail++;

  const list = await call('tools/list', {});
  const names = (list.result && list.result.tools || []).map((t) => t.name);
  const need = ['list_directory', 'read_file', 'generate_image', 'search_knowledge', 'browser_open', 'ai_navigate', 'use_skill', 'use_secret'];
  const missing = need.filter((n) => !names.includes(n));
  console.log(`tools/list: ${names.length} 个工具`, missing.length === 0 ? 'PASS（关键工具齐全）' : 'FAIL 缺少: ' + missing.join(','));
  if (missing.length) fail++;
  const sample = list.result.tools[0];
  if (!sample.inputSchema || !sample.description) { console.log('FAIL 工具格式缺 inputSchema/description'); fail++; }

  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  const dirRes = await call('tools/call', { name: 'list_directory', arguments: { path: path.join(__dirname, '..') } });
  const dirText = dirRes.result && dirRes.result.content && dirRes.result.content[0].text || '';
  const okDir = dirText.includes('package.json') && dirText.includes('goserver');
  console.log('tools/call list_directory:', okDir ? 'PASS（列出了 package.json/goserver）' : 'FAIL ' + dirText.slice(0, 100));
  if (!okDir) fail++;

  const badTool = await call('tools/call', { name: 'no_such_tool', arguments: {} });
  const okBad = badTool.error && badTool.error.code === -32602;
  console.log('未知工具拒绝:', okBad ? 'PASS' : 'FAIL ' + JSON.stringify(badTool).slice(0, 120));
  if (!okBad) fail++;

  // 删除类工具在无确认回调时必须拒绝（安全底线）
  const delTarget = path.join(__dirname, 'tmp-delete-target.txt');
  require('fs').writeFileSync(delTarget, '不应被删除的靶子文件');
  const del = await call('tools/call', { name: 'delete_to_recycle_bin', arguments: { path: delTarget } });
  const delText = (del.result && del.result.content && del.result.content[0].text) || '';
  const fileStillThere = require('fs').existsSync(delTarget);
  const okDel = fileStillThere && (delText.includes('取消') || delText.includes('未删除') || delText.includes('不允许'));
  console.log('删除被安全拦截:', okDel ? 'PASS（' + delText.slice(0, 40) + '…）' : `FAIL 文件仍存在=${fileStillThere} ${delText.slice(0, 100)}`);
  if (!okDel) fail++;

  console.log(fail === 0 ? '\n全部通过' : `\n${fail} 个失败`);
  child.kill();
  process.exit(fail === 0 ? 0 : 1);
})();
