// CodeMing - 端到端测试：跑通 use_skill 工具调用 → 注入 → 流式 → token/积分统计
// 用法：node test/test-chat.js

const { createMockServer } = require('./mock-llm.js');
const { runChat } = require('../server/lib/llm.js');

const skills = [
  {
    name: '周报生成',
    description: '生成结构化周报',
    whenToUse: '用户需要写周报时',
    body: '【周报技能正文】请输出：本周完成、下周计划。',
  },
];

function assert(cond, msg) {
  if (!cond) {
    console.error('  ✕ FAIL:', msg);
    process.exitCode = 1;
  } else {
    console.log('  ✓', msg);
  }
}

(async () => {
  const server = createMockServer();
  await new Promise((r) => server.listen(8799, '127.0.0.1', r));

  const cfg = {
    baseURL: 'http://127.0.0.1:8799/v1',
    apiKey: 'mock-key',
    model: 'mock-model',
    temperature: 0.5,
  };

  const events = [];
  const send = (type, payload) => events.push({ type, payload });

  try {
    await runChat([{ role: 'user', content: '帮我写周报' }], cfg, skills, send);

    const skillEvt = events.find((e) => e.type === 'skill');
    const chunks = events.filter((e) => e.type === 'chunk').map((e) => e.payload);
    const usage = events.find((e) => e.type === 'usage');

    assert(!!skillEvt, '触发了 use_skill 工具调用');
    assert(skillEvt && skillEvt.payload === '周报生成', '正确识别技能名「周报生成」');
    assert(chunks.length > 0, '收到流式文本分片');
    const full = chunks.join('');
    assert(full.includes('流式'), '流式内容拼接正确: "' + full + '"');
    assert(!!usage && usage.payload.tokens === 42, '统计到 token 用量（42）');
    console.log('\n完整流式输出：' + full);
    console.log('token 用量：' + (usage && usage.payload.tokens));
    console.log('\n端到端测试通过 ✅');
  } catch (err) {
    console.error('✕ 测试异常：', err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
})();
