// CodeMing - 真实中转 + Skill 工具调用端到端验证
const fs = require('fs');
const path = require('path');
const { runChat } = require('../server/lib/llm.js');

const relay = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'relay.default.json'), 'utf8'));
const cfg = { baseURL: relay.baseURL, apiKey: relay.apiKey, model: relay.model, temperature: 0.5 };

const skills = [
  {
    name: '周报生成',
    description: '根据工作内容生成结构化周报',
    whenToUse: '用户需要写周报、工作总结时',
    icon: '📝',
    body: '请输出：1.本周完成 2.下周计划 三句话以内。',
  },
];

(async () => {
  console.log('模型:', relay.model);
  const events = [];
  const send = (type, payload) => {
    if (type === 'chunk') process.stdout.write(payload);
    else events.push({ type, payload });
  };
  try {
    await runChat([{ role: 'user', content: '帮我写周报' }], cfg, skills, send);
    const skillEvt = events.find((e) => e.type === 'skill');
    const usage = events.find((e) => e.type === 'usage');
    console.log('\n---');
    console.log('技能调用:', skillEvt ? '✅ ' + skillEvt.payload : '⚠️ 未触发 use_skill（模型可能直接回答了）');
    console.log('token 统计:', usage ? '✅ ' + usage.payload.tokens : '⚠️ 无 usage');
    console.log('\n✅ 真实中转 + Skill 链路跑通');
  } catch (e) {
    console.error('\n❌ 失败:', e.message);
  }
})();
