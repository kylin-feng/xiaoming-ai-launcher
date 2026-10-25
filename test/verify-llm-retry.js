// verify-llm-retry.js — LLM 请求层的重试与错误提示（全离线，stub 全局 fetch）
// 覆盖：5xx 自动重试 / 网络抖动重试 / 4xx 不重试 / 重试用尽提示 / onRetry 回调 / abort 不重试
'use strict';

const llm = require('../server/lib/llm.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

const CFG = { baseURL: 'https://relay.test/v1', apiKey: 'k', model: 'm', temperature: 0.3 };
const MSG = [{ role: 'user', content: 'hi' }];

function fakeRes(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body || 'err-body',
    json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
  };
}

// 替换全局 fetch，记录调用
function stub(list) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    const next = list[Math.min(calls.length - 1, list.length - 1)];
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(calls.length) : next;
  };
  return calls;
}

(async () => {
  // ---- 1. 5xx 自动重试后成功 ----
  console.log('\n[1] 5xx 自动重试');
  let calls = stub([fakeRes(500), fakeRes(500), fakeRes(200)]);
  let r = await llm.requestLLM(MSG, CFG, false);
  ok(calls.length === 3, '500 两次后第三次成功（共 3 次请求）');
  ok(r.status === 200, '最终返回成功响应');

  calls = stub([fakeRes(502), fakeRes(200)]);
  r = await llm.requestLLM(MSG, CFG, false);
  ok(calls.length === 2 && r.status === 200, '502 也重试');

  calls = stub([fakeRes(504), fakeRes(200)]);
  r = await llm.requestLLM(MSG, CFG, false);
  ok(calls.length === 2 && r.status === 200, '504 也重试');

  // ---- 2. 网络异常重试 ----
  console.log('\n[2] 网络抖动重试');
  calls = stub([new Error('ECONNRESET'), new Error('ETIMEDOUT'), fakeRes(200)]);
  r = await llm.requestLLM(MSG, CFG, false);
  ok(calls.length === 3 && r.status === 200, '网络异常重试后成功');

  // ---- 3. 4xx 不重试 ----
  console.log('\n[3] 4xx 不重试');
  calls = stub([fakeRes(401)]);
  let err = null;
  try { await llm.requestLLM(MSG, CFG, false); } catch (e) { err = e; }
  ok(calls.length === 1 && err, '401 只请求 1 次不重试');
  ok(err && /Token 无效或已过期/.test(err.message), '401 给出中文提示');

  calls = stub([fakeRes(402)]);
  err = null;
  try { await llm.requestLLM(MSG, CFG, false); } catch (e) { err = e; }
  ok(calls.length === 1 && err && /余额不足/.test(err.message), '402 不重试且提示余额');
  ok(!/已自动重试/.test(err.message), '4xx 提示里不带重试字样');

  // ---- 4. 重试用尽 ----
  console.log('\n[4] 重试用尽');
  calls = stub([fakeRes(500)]);
  err = null;
  try { await llm.requestLLM(MSG, CFG, false); } catch (e) { err = e; }
  ok(calls.length === 3, '一直 500 → 共请求 3 次（1 次 + 2 次重试）');
  ok(err && /上游服务内部错误/.test(err.message), '500 提示「上游服务内部错误」');
  ok(err && /已自动重试 2 次/.test(err.message), '提示包含已重试次数');

  // ---- 5. onRetry 回调 ----
  console.log('\n[5] onRetry 回调');
  const seen = [];
  calls = stub([fakeRes(503), fakeRes(503), fakeRes(200)]);
  await llm.requestLLM(MSG, { ...CFG, onRetry: (n) => seen.push(n) }, false);
  ok(JSON.stringify(seen) === '[1,2]', '每次重试都回调（1,2）');

  // 回调抛异常不影响请求
  calls = stub([fakeRes(500), fakeRes(200)]);
  r = await llm.requestLLM(MSG, { ...CFG, onRetry: () => { throw new Error('cb boom'); } }, false);
  ok(r.status === 200, 'onRetry 抛异常被吞掉，不影响请求');

  // ---- 6. abort 不重试 ----
  console.log('\n[6] 主动停止');
  const ac = new AbortController();
  calls = stub([fakeRes(500), fakeRes(200)]);
  const p = llm.requestLLM(MSG, { ...CFG, signal: ac.signal }, false);
  ac.abort();
  err = null;
  try { await p; } catch (e) { err = e; }
  ok(err && /已停止/.test(err.message), 'abort 后抛「已停止」而不是继续重试');
  ok(calls.length === 1, 'abort 后不再发第二次请求');

  // ---- 7. 请求体与头 ----
  console.log('\n[7] 请求体');
  calls = stub([fakeRes(200)]);
  await llm.requestLLM(MSG, CFG, false);
  const b1 = JSON.parse(calls[0].init.body);
  ok(b1.stream === false && Array.isArray(b1.tools) && b1.tool_choice === 'auto', '非流式请求带 tools + tool_choice=auto');
  ok(b1.tools.length >= 26, '工具数只增不减（当前 ' + b1.tools.length + '）');
  ok(calls[0].init.headers.Authorization === 'Bearer k', 'Authorization 头正确');
  ok(calls[0].url === 'https://relay.test/v1/chat/completions', 'URL 拼接正确');

  calls = stub([fakeRes(200)]);
  await llm.requestLLM(MSG, CFG, true);
  const b2 = JSON.parse(calls[0].init.body);
  ok(b2.stream === true && b2.tools === undefined, '流式请求不带 tools');

  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  process.exitCode = fail ? 1 : 0;
})().catch((e) => {
  console.error('测试异常:', e);
  process.exitCode = 1;
});
