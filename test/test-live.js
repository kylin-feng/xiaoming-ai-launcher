// CodeMing - 真实中转连通性测试（读 relay.default.json，避开密钥打码）
// 用法：node test/test-live.js
const fs = require('fs');
const path = require('path');

const relay = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'relay.default.json'), 'utf8'));
const BASE = relay.baseURL;
const KEY = relay.apiKey;
const MODEL = relay.model || 'qwen-plus';

async function get(url, headers) {
  return fetch(url, { headers });
}

async function main() {
  console.log('Base URL:', BASE);
  console.log('Model:', MODEL);
  console.log('Token 前缀:', KEY.slice(0, 9) + '…' + KEY.slice(-4));
  console.log('邀请码列表:', JSON.stringify(relay.inviteCodes));
  console.log('');

  // 1. 模型列表
  console.log('=== 1. GET /v1/models ===');
  try {
    const r = await get(BASE + '/models', { Authorization: 'Bearer ' + KEY });
    const body = await r.text();
    console.log('HTTP', r.status, '|', body.slice(0, 200));
    if (r.ok) console.log('✅ 模型列表正常');
    else { console.log('❌ 模型列表失败'); return; }
  } catch (e) {
    console.log('❌ 网络错误:', e.message);
    return;
  }

  // 2. 简单对话
  console.log('\n=== 2. POST /chat/completions（简单对话）===');
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
      body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: '用一句话介绍你自己' }] }),
    });
    const body = await r.json();
    console.log('HTTP', r.status, '|', JSON.stringify(body).slice(0, 250));
    if (r.ok && body.choices && body.choices[0]) console.log('✅ 简单对话正常');
    else console.log('❌ 简单对话失败');
  } catch (e) {
    console.log('❌ 网络错误:', e.message);
  }

  // 3. 流式对话
  console.log('\n=== 3. 流式对话 ===');
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY },
      body: JSON.stringify({ model: MODEL, stream: true, messages: [{ role: 'user', content: '说三个字' }] }),
    });
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let acc = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      acc += dec.decode(value, { stream: true });
    }
    console.log('HTTP', r.status, '| 收到流式字节', acc.length);
    const hasContent = acc.includes('data:');
    if (r.ok && hasContent) console.log('✅ 流式正常');
    else console.log('❌ 流式失败，原始前 200 字:', acc.slice(0, 200));
  } catch (e) {
    console.log('❌ 网络错误:', e.message);
  }
}

main();
