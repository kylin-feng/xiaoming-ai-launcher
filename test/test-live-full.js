// CodeMing - 真实中转完整能力实测：tools + compaction + 分支 + 模型切换
const fs = require('fs');
const path = require('path');
const { runChat } = require('../server/lib/llm.js');

const relay = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'relay.default.json'), 'utf8'));

const cfg = {
  baseURL: relay.baseURL,
  apiKey: relay.apiKey,
  model: relay.model,
  temperature: 0.3,
};

async function streamOnce(label, messages, opts = {}) {
  console.log('\n=== ' + label + ' ===');
  const events = [];
  const send = (t, p) => { events.push({ t, p }); };
  try {
    await runChat(messages, cfg, opts.skills || [], send, '', opts.saveMemory, opts.tools);
  } catch (e) {
    console.log('❌', e.message);
    return false;
  }
  const chunks = events.filter((e) => e.t === 'chunk').map((e) => e.p).join('');
  const skills = events.filter((e) => e.t === 'skill').map((e) => e.p);
  const mems = events.filter((e) => e.t === 'memory').map((e) => e.p);
  const tools = events.filter((e) => e.t === 'tool').map((e) => e.p);
  const usage = events.find((e) => e.t === 'usage');
  console.log('流式字节:', chunks.length, '| 技能:', skills, '| 记忆:', mems, '| 工具调用:', tools.length, '| token:', usage && usage.p.tokens);
  if (chunks) console.log('回答摘选:', chunks.slice(0, 120).replace(/\n/g, ' '));
  return true;
}

(async () => {
  // ① 工具调用（列桌面）
  await streamOnce('① 工具调用：列桌面文件', [
    { role: 'user', content: '列出我桌面的文件，只列顶层前10个' },
  ], {
    tools: async (name, args) => {
      if (name === 'list_directory') {
        const p = args.path || 'C:/Users/Administrator/Desktop';
        try {
          const e = fs.readdirSync(p, { withFileTypes: true });
          return e.slice(0, 10).map((d) => (d.isDirectory() ? '[D] ' : '[F] ') + d.name).join('\n');
        } catch (e) { return '错误：' + e.message; }
      }
      return '未知工具';
    },
  });

  // ② 记忆工具（save_memory）
  await streamOnce('② 自动记住用户信息', [
    { role: 'user', content: '记住：我叫张三，是一名产品经理，常住深圳。请保存这条记忆。' },
  ]);

  // ③ Skill 工具调用
  await streamOnce('③ Skill 调用：写周报', [
    { role: 'user', content: '帮我写个周报' },
  ], {
    skills: [{
      name: '周报生成', description: '生成结构化周报', whenToUse: '写周报时',
      icon: '📝',
      body: '请输出：1.本周完成 2.下周计划 三句话以内。',
    }],
  });

  // ④ Compaction：长对话压缩
  console.log('\n=== ④ Compaction 模拟 ===');
  const { requestLLM } = require('../server/lib/llm.js');
  try {
    const res = await requestLLM([
      { role: 'system', content: '把下面对话压缩成 80 字内的摘要，保留关键信息。' },
      { role: 'user', content: '我下周三要去北京出差' },
      { role: 'assistant', content: '好的，请提前订机票' },
      { role: 'user', content: '具体行程是周三上午 9 点到北京' },
      { role: 'assistant', content: '已记下：周三 9 点北京' },
      { role: 'user', content: '周四还要见客户张总' },
      { role: 'assistant', content: '已记下：周四见张总' },
    ], cfg, false);
    const d = await res.json();
    const s = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    console.log('✅ 压缩摘要:', (s || '').slice(0, 200));
  } catch (e) {
    console.log('❌', e.message);
  }

  // ⑤ 多轮工具（先列目录再分类）
  await streamOnce('⑤ 多轮工具：读 README 并回答', [
    { role: 'user', content: '请读 C:/Users/Administrator/AppData/Local/Programs/CodeMing/resources/skills/weekly-report/SKILL.md，然后告诉我这个技能是干嘛的' },
  ], {
    tools: async (name, args) => {
      if (name === 'read_file') {
        try { return fs.readFileSync(args.path, 'utf8').slice(0, 1500); }
        catch (e) { return '错误：' + e.message; }
      }
      return '未知工具';
    },
  });

  console.log('\n=== 全部测试完成 ===');
})();
