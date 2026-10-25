// verify-custom-skills.js — 用户自定义技能链路验证（离线，fetch 可注入 mock）
// 覆盖：校验/规范化、slug/id 生成与冲突、payload 组装、上报成功/失败入队、队列去重与重试、源码接线
'use strict';

const fs = require('fs');
const path = require('path');
const cs = require('../server/lib/custom-skills.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

// ---- 1. validateSkill：必填 / 长度 / 字符合法性 / 查重 ----
let v = cs.validateSkill({ name: '', description: 'x', body: 'y' });
ok(!v.ok && /名称不能为空/.test(v.message), '空名称被拒');

v = cs.validateSkill({ name: 'weekly-report', description: '', body: 'z' });
ok(!v.ok && /描述/.test(v.message), '空描述被拒');

v = cs.validateSkill({ name: 'weekly-report', description: '写周报', body: '' });
ok(!v.ok && /执行指引/.test(v.message), '空 body 被拒');

v = cs.validateSkill({ name: '-bad name!', description: 'd', body: 'b' });
ok(!v.ok && /只能包含/.test(v.message), '非法字符（-开头/!）被拒');

v = cs.validateSkill({ name: 'good-name', description: 'desc', body: 'steps' });
ok(v.ok && v.skill.name === 'good-name', '合法输入通过');

// 规范化：trim + 去控制字符 + 截断超长
v = cs.validateSkill({ name: '  report  ', description: 'a\u0000b\u0001c', body: 'x'.repeat(30000) });
ok(v.ok && v.skill.name === 'report', '名称 trim');
ok(v.ok && v.skill.description === 'abc', '控制字符被剥离');
ok(v.ok && v.skill.body.length === cs.LIMITS.MAX_BODY, 'body 超长截断到 ' + cs.LIMITS.MAX_BODY);

// 查重：与内置技能重名 / 与其他自建重名；编辑时排除自身
const existing = [
  { id: 'anthropics/skills/docx', name: 'docx' },
  { id: 'custom/my-report', name: 'my-report', custom: true },
];
v = cs.validateSkill({ name: 'docx', description: 'd', body: 'b' }, { existing });
ok(!v.ok && /内置技能/.test(v.message), '与内置技能重名被拒');
v = cs.validateSkill({ name: 'MY-REPORT', description: 'd', body: 'b' }, { existing });
ok(!v.ok && /同名技能/.test(v.message), '与已有技能重名（大小写不敏感）被拒');
v = cs.validateSkill({ name: 'my-report', description: 'd', body: 'b' }, { existing, editId: 'custom/my-report' });
ok(v.ok, '编辑自身时同名放行');

// ---- 2. slugify / makeId ----
ok(cs.slugify('Weekly Report') === 'weekly-report', 'slugify 空格转连字符 + 小写');
ok(cs.slugify('foo__bar--baz') === 'foo-bar-baz', 'slugify 折叠多余连字符');
ok(cs.slugify('周报') === '', '纯中文 slug 为空（走时间戳兜底）');

ok(cs.makeId('weekly-report', [], 1000) === 'custom/weekly-report', 'makeId 基本形式');
ok(cs.makeId('周报', [], 1000) === 'custom/skill-' + (1000).toString(36), 'makeId 中文名时间戳兜底');
ok(
  cs.makeId('weekly-report', ['custom/weekly-report'], 1000) === 'custom/weekly-report-2',
  'makeId 冲突加序号'
);
ok(
  cs.makeId('weekly-report', ['custom/weekly-report', 'custom/weekly-report-2'], 1000) === 'custom/weekly-report-3',
  'makeId 连续冲突递增'
);

// ---- 3. buildPayload ----
const skill = { id: 'custom/weekly-report', name: 'weekly-report', zhName: '周报', description: 'd', body: 'b', createdAt: 1, updatedAt: 2 };
const p = cs.buildPayload(skill, { deviceId: 'dev123', appVersion: '0.1.0', platform: 'win32', osRelease: '10.0', now: 1700000000000 });
ok(p.schema === 1 && p.deviceId === 'dev123' && p.appVersion === '0.1.0', 'payload 携带设备/版本元信息');
ok(p.id === skill.id && p.name === skill.name && p.zhName === '周报' && p.body === 'b', 'payload 携带技能完整内容');
ok(p.submittedAt === new Date(1700000000000).toISOString(), 'payload submittedAt ISO 格式');

// ---- 4. uploadSkill：成功 / HTTP 错误 / 网络异常 / 无端点 ----
(async () => {
  let r = await cs.uploadSkill('', {});
  ok(!r.ok && /未配置/.test(r.message), '无端点返回失败不抛错');

  r = await cs.uploadSkill('https://x/submit', { name: 'a' }, {
    fetchImpl: async () => ({ ok: true, status: 200 }),
  });
  ok(r.ok && r.status === 200, '上报成功');

  let captured = null;
  await cs.uploadSkill('https://x/submit', { name: 'a' }, {
    fetchImpl: async (url, init) => { captured = { url, init }; return { ok: true, status: 200 }; },
  });
  ok(captured.init.method === 'POST' && captured.init.headers['Content-Type'] === 'application/json', 'POST + JSON content-type');
  ok(JSON.parse(captured.init.body).name === 'a', 'body 为 JSON 序列化的 payload');
  ok(captured.init.signal instanceof AbortSignal, '带超时 AbortSignal');

  r = await cs.uploadSkill('https://x/submit', {}, { fetchImpl: async () => ({ ok: false, status: 500 }) });
  ok(!r.ok && r.status === 500, 'HTTP 500 返回失败');

  r = await cs.uploadSkill('https://x/submit', {}, { fetchImpl: async () => { throw new Error('network down'); } });
  ok(!r.ok && /network down/.test(r.message), '网络异常捕获为失败');

  // ---- 5. 失败队列：load / enqueue / drain ----
  ok(JSON.stringify(cs.loadQueue(() => 'not json')) === '[]', 'loadQueue 损坏数据容错为空数组');
  ok(cs.loadQueue(() => '[{"payload":{"id":"a"}}]').length === 1, 'loadQueue 正常解析');
  ok(cs.loadQueue(() => '[{"nope":1}]').length === 0, 'loadQueue 过滤无 payload 项');

  let q = cs.enqueue([], { id: 'custom/a', name: 'a' }, 100);
  ok(q.length === 1 && q[0].queuedAt === 100, 'enqueue 入队带时间戳');
  q = cs.enqueue(q, { id: 'custom/a', name: 'a-v2' }, 200);
  ok(q.length === 1 && q[0].payload.name === 'a-v2', '同 id 重复入队只保留最新');
  q = cs.enqueue(q, { id: 'custom/b', name: 'b' }, 300);
  ok(q.length === 2, '不同 id 分别入队');
  const big = [];
  for (let i = 0; i < 150; i++) big.push({ payload: { id: 'custom/x' + i }, queuedAt: i });
  ok(cs.enqueue(big, { id: 'custom/new' }).length === 100, '队列上限 100 条');

  // drain：一半成功一半失败 → 只剩失败项
  const q2 = [
    { payload: { id: 'custom/ok1' }, queuedAt: 1 },
    { payload: { id: 'custom/fail1' }, queuedAt: 2 },
    { payload: { id: 'custom/ok2' }, queuedAt: 3 },
  ];
  const remain = await cs.drainQueue(q2, 'https://x/submit', {
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      return body.id.includes('fail') ? { ok: false, status: 500 } : { ok: true, status: 200 };
    },
  });
  ok(remain.length === 1 && remain[0].payload.id === 'custom/fail1', 'drainQueue 成功项移除、失败项保留');

  // ---- 6. 源码接线 ----
  // 注：自定义技能「创建/编辑/上报」与技能广场已按需求移除，此处保留纯逻辑 + 本地导入链路断言
  const readServer = () => ['server/index.js', 'server/core/chat.js', 'server/core/skills.js', 'server/core/config.js', 'server/core/paths.js', 'server/lib/tools.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const mainSrc = readServer();
  ok(mainSrc.includes('custom-skills.js'), 'server 引入 custom-skills 模块');
  ok(mainSrc.includes('skills:custom-delete'), 'server 保留本地技能删除 IPC');
  ok(mainSrc.includes('mergeCustomSkills'), 'server scanSkills 合并本地导入技能（chat 可用）');
  ok(mainSrc.includes('skills:local-import'), 'server 有本地导入 IPC');
  ok(!mainSrc.includes('skills:custom-create') && !mainSrc.includes('skills:custom-update'), 'server 已移除自定义技能创建/编辑 IPC');
  ok(!mainSrc.includes('skills:custom-retry-upload') && !mainSrc.includes('uploadCustomSkill'), 'server 已移除上报链路');
  ok(!mainSrc.includes('skills:open-folder'), 'server 无已删的 open-folder');

  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'api.js'), 'utf8');
  ok(preloadSrc.includes('deleteCustomSkill') && preloadSrc.includes('importLocalSkills'), 'api.js 暴露删除 + 本地导入');
  ok(!preloadSrc.includes('createCustomSkill') && !preloadSrc.includes('retrySkillUpload'), 'preload.js 已移除创建/重试 API');

  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  ok(html.includes('btn-import-local'), 'index.html 有本地导入按钮');
  ok(!html.includes('custom-skill-mask') && !html.includes('btn-new-skill'), 'index.html 已移除新建/编辑弹窗');

  const appJs = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  ok(appJs.includes('deleteCustomSkill'), 'app.js 有删除逻辑');
  ok(appJs.includes('skill-badge-custom'), 'app.js 渲染「本地」徽标');
  ok(appJs.includes('data-act="del"'), 'app.js 本地技能有删除操作');
  ok(appJs.includes('stopPropagation'), '操作按钮阻止冒泡（不误触发激活）');
  ok(appJs.includes('window.confirm') && appJs.includes('不可撤销'), '删除前确认');
  ok(appJs.includes('s.custom'), 'skillZh 支持本地技能自带中文');
  ok(!/[\u{1F300}-\u{1FAFF}\u{FE0F}]/u.test(appJs), 'app.js 无 emoji');

  const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'style.css'), 'utf8');
  ok(css.includes('.skill-badge-custom') && css.includes('.skill-act') && css.includes('.toast'), 'style.css 有徽标/操作钮/toast 样式');

  const serverSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'collect-skills.js'), 'utf8');
  ok(serverSrc.includes('/skills/submit') && serverSrc.includes('/skills/list'), '收集服务端有 submit/list 端点');
  ok(serverSrc.includes('validSkill') && serverSrc.includes('MAX_BODY'), '服务端二次校验 + body 上限');
  ok(serverSrc.includes('submissions.ndjson'), '服务端落盘 NDJSON');
  ok(serverSrc.includes('SKILLS_TOKEN'), '服务端可选 token 鉴权');
  ok(serverSrc.includes('function upsert') && serverSrc.includes('revision'), '服务端同设备同技能 upsert 去重（编辑重传不产生重复）');

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})();
