// CodeMing - 回归测试：验证「工程化执行步骤」事件（之前缺失）
// 模拟模型第一轮请求 run_command 工具，断言 runChat 发出完整的 step 事件序列：
//   请求模型(running) -> 模型返回 -> 执行命令(running) -> 执行命令(完成,含ms/ok) -> 生成回复
// 运行中态与完成态共享同一 stepId，供渲染层原地更新。
// 用法：node test/verify-steps.js
const http = require('http');
const { runChat } = require('../server/lib/llm.js');

let n = 0;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    n++;
    if (n === 1) {
      // 第一轮：模型决定调用 run_command
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        choices: [{
          message: {
            role: 'assistant',
            tool_calls: [{
              id: 'call_1',
              type: 'function',
              function: { name: 'run_command', arguments: JSON.stringify({ command: 'echo hello' }) },
            }],
          },
        }],
      }));
    } else if (n === 2) {
      // 第二轮：无工具调用，进入流式阶段
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '' } }] }));
    } else {
      // 流式最终回复
      res.setHeader('Content-Type', 'text/event-stream');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: '命令已执行' } }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [], usage: { total_tokens: 10 } }) + '\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    }
  });
});

function assert(c, m) {
  if (!c) { console.error('  FAIL:', m); process.exitCode = 1; }
  else console.log('  ok:', m);
}

(async () => {
  await new Promise((r) => server.listen(8790, '127.0.0.1', r));
  const cfg = { baseURL: 'http://127.0.0.1:8790/v1', apiKey: 'k', model: 'm', temperature: 0 };
  const events = [];
  const send = (t, p) => events.push({ type: t, payload: p });
  const toolExecutor = async (name, args) => '已执行 ' + args.command + '\nhello';

  try {
    await runChat([{ role: 'user', content: '运行 echo hello' }], cfg, [], send, '', null, toolExecutor);
    const steps = events.filter((e) => e.type === 'step').map((e) => e.payload);
    console.log('--- step 事件序列 ---');
    steps.forEach((s) => console.log('  ' + JSON.stringify(s)));
    console.log('--- 断言 ---');

    const reqModel = steps.find((s) => s.kind === 'llm' && s.title === '请求模型');
    const retModel = steps.find((s) => s.kind === 'llm' && s.title === '模型返回');
    const bashRun = steps.find((s) => s.kind === 'bash' && s.running === true);
    const bashDone = steps.find((s) => s.kind === 'bash' && s.ok === true && s.ms != null);
    const gen = steps.find((s) => s.kind === 'llm' && s.title === '生成回复');

    assert(!!reqModel, '发出「请求模型」步骤（running）');
    assert(!!retModel, '发出「模型返回」步骤（含工具数）');
    assert(!!bashRun, '发出 run_command 运行中步骤（kind=bash, running）');
    assert(!!bashDone, '发出 run_command 完成步骤（含耗时 ms + ok）');
    assert(bashRun && bashDone && bashRun.stepId === bashDone.stepId, '运行中/完成共享 stepId（原地更新，不占两行）');
    assert(bashDone && /echo hello/.test(bashDone.detail || ''), '完成步骤 detail 含命令内容');
    assert(bashRun && /echo hello/.test(bashRun.detail || ''), '运行步骤 detail 含入参摘要');
    assert(!!gen, '发出「生成回复」流式步骤');

    console.log('\n工程化执行步骤验证通过');
  } catch (e) {
    console.error('异常:', e);
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
