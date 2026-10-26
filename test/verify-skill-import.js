// verify-skill-import.js — 技能分组（默认技能/本地导入）+ 本地文件夹导入 + 已移除模块回归护栏
// 全离线：纯逻辑 + 真实临时文件夹解析 + 全源码接线/缺省断言
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cs = require('../server/lib/custom-skills.js');
const gh = require('../server/lib/github-skills.js');
const llm = require('../server/lib/llm.js');
const tools = require('../server/lib/tools.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readServer = () => ['server/index.js', 'server/core/chat.js', 'server/core/skills.js', 'server/core/config.js', 'server/core/paths.js', 'server/lib/tools.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');

// ================= 1. 分组：默认技能 + 本地导入 =================
console.log('\n[1] packOf / groupByPack（两分类）');

ok(cs.PACK_DEFAULT === '默认技能' && cs.PACK_LOCAL === '本地导入', '两个分组常量');
ok(cs.UNGROUPED === cs.PACK_DEFAULT, 'UNGROUPED 兼容别名 = 默认技能');
ok(cs.PACK_MINE === '我的技能', '第三组：我的技能（对话生成）');
ok(cs.packOf(null) === cs.PACK_DEFAULT, 'packOf(null) → 默认技能');
ok(cs.packOf({ repo: 'anthropics/skills' }) === cs.PACK_DEFAULT, '内置技能 → 默认技能');
ok(cs.packOf({ name: 'x', bundled: true }) === cs.PACK_DEFAULT, 'bundled 标记 → 默认技能');
ok(cs.packOf({ custom: true, source: 'local' }) === cs.PACK_LOCAL, 'source=local → 本地导入');
ok(cs.packOf({ custom: true, source: 'chat' }) === cs.PACK_MINE, 'source=chat → 我的技能');
ok(cs.packOf({ custom: true }) === cs.PACK_MINE, 'custom:true 无 source → 我的技能');
ok(cs.packOf({ custom: true, pack: '任意标签' }) === cs.PACK_MINE, 'pack 标签不影响分组');

const mixed = [
  { id: 'a', repo: 'anthropics/skills' },
  { id: 'b', repo: 'anthropics/skills' },
  { id: 'c', custom: true, source: 'chat' },
  { id: 'd', custom: true, source: 'local' },
];
const groups = cs.groupByPack(mixed);
ok(groups.length === 3, '恰好三个分组');
ok(groups[0].pack === cs.PACK_DEFAULT && groups[0].count === 2, '默认技能在前');
ok(groups[1].pack === cs.PACK_MINE && groups[1].count === 1, '我的技能居中');
ok(groups[2].pack === cs.PACK_LOCAL && groups[2].count === 1, '本地导入在后');
ok(cs.groupByPack([]).length === 0 && cs.groupByPack(null).length === 0, '空列表安全');
ok(cs.groupByPack([{ repo: 'r' }]).length === 1, '仅默认技能 → 单分组');

// ---- 1b. 分类归纳 ----
console.log('\n[1b] 分类归纳');

ok(cs.categoryOf({ category: '写作表达' }) === '写作表达', 'categoryOf 取分类');
ok(cs.categoryOf({}) === cs.CATEGORY_NONE, '无分类 → 未分类');
ok(cs.categoryOf(null) === cs.CATEGORY_NONE, 'categoryOf(null) 安全');

const catGroups = cs.groupByCategory([
  { id: '1', category: '营销增长' },
  { id: '2', category: '营销增长' },
  { id: '3', category: '写作表达' },
  { id: '4' },
]);
ok(catGroups.length === 3, 'groupByCategory 分出 3 类');
ok(catGroups[0].category === '营销增长' && catGroups[0].count === 2, '先按数量多的分类');
ok(catGroups[2].category === cs.CATEGORY_NONE, '未分类垫底');
ok(cs.listCategories([{ category: 'B' }, { category: 'A' }, { category: 'A' }]).join() === 'A,B', 'listCategories 去重排序');

// ================= 2. fromLocalSkillMd：解析 =================
console.log('\n[2] fromLocalSkillMd（本地导入解析）');

const MD_OK = '---\nname: pdf-tools\ndescription: PDF 处理指引\n---\n# 步骤\n1. 打开\n2. 导出';
let r = cs.fromLocalSkillMd({ dirName: 'pdf-tools', md: MD_OK }, { parseMd: gh.parseSkillMd, localPath: 'C:/skills/pdf-tools/SKILL.md', now: 1700000000000 });
ok(r.ok && r.skill.name === 'pdf-tools', 'frontmatter name 优先');
ok(r.skill.source === 'local', 'source=local');
ok(r.skill.description === 'PDF 处理指引', 'description 来自 frontmatter');
ok(r.skill.body.includes('# 步骤') && !r.skill.body.includes('---'), 'body = frontmatter 后正文');
ok(r.skill.localPath === 'C:/skills/pdf-tools/SKILL.md', 'localPath 记录来源');
ok(cs.packOf(r.skill) === cs.PACK_LOCAL, '解析结果归「本地导入」');

r = cs.fromLocalSkillMd({ dirName: 'no-name-dir', md: '---\ndescription: 只有描述\n---\n正文内容' }, { parseMd: gh.parseSkillMd });
ok(r.ok && r.skill.name === 'no-name-dir', '无 frontmatter name → 用文件夹名');
r = cs.fromLocalSkillMd({ dirName: 'x', md: '---\nname: x\nversion: 1\ndescription: 中文名技能\n---\n正文' }, { parseMd: gh.parseSkillMd });
ok(r.ok, '额外 frontmatter 字段不影响解析');

r = cs.fromLocalSkillMd({ dirName: 'x', md: '---\nname: x\n---\n正文' }, { parseMd: gh.parseSkillMd });
ok(!r.ok && r.message.includes('description'), '缺 description → ok:false');
r = cs.fromLocalSkillMd({ dirName: 'x', md: '---\nname: x\ndescription: d\n---\n' }, { parseMd: gh.parseSkillMd });
ok(!r.ok && r.message.includes('正文'), '缺正文 → ok:false');
r = cs.fromLocalSkillMd({ dirName: 'x', md: '   ' }, { parseMd: gh.parseSkillMd });
ok(!r.ok, '空 md → ok:false');
r = cs.fromLocalSkillMd({ dirName: 'x', md: MD_OK }, {});
ok(!r.ok && r.message.includes('解析器'), '未注入 parseMd → ok:false');
r = cs.fromLocalSkillMd({ dirName: '../坏名字!', md: '---\ndescription: d\n---\n正文' }, { parseMd: gh.parseSkillMd });
ok(!r.ok && r.message.includes('非法字符'), '非法文件夹名 → ok:false');

// ================= 3. 真实临时文件夹（走 main.js 同款解析路径）=================
console.log('\n[3] 真实文件夹解析');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skillimport-'));
try {
  fs.mkdirSync(path.join(tmp, 'pdf-tools'));
  fs.writeFileSync(path.join(tmp, 'pdf-tools', 'SKILL.md'), MD_OK);
  fs.mkdirSync(path.join(tmp, 'reports'));
  fs.writeFileSync(path.join(tmp, 'reports', 'SKILL.md'), '---\nname: weekly-report\ndescription: 按模板写周报\n---\n# 周报\n- 本周工作');
  fs.mkdirSync(path.join(tmp, 'broken'));
  fs.writeFileSync(path.join(tmp, 'broken', 'SKILL.md'), '---\nname: broken\n---\n缺 description');
  fs.mkdirSync(path.join(tmp, 'empty-dir')); // 无 SKILL.md → 忽略

  // 复刻 main.scanLocalSkillDir 的一层子目录扫描
  const entries = [];
  for (const ent of fs.readdirSync(tmp, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const p = path.join(tmp, ent.name, 'SKILL.md');
    if (fs.existsSync(p)) entries.push({ dirName: ent.name, md: fs.readFileSync(p, 'utf8'), path: p });
  }
  ok(entries.length === 3, '扫到 3 个含 SKILL.md 的目录（empty-dir 被忽略）');

  const imported = [], failed = [];
  for (const ent of entries) {
    const v = cs.fromLocalSkillMd(ent, { parseMd: gh.parseSkillMd, localPath: ent.path });
    if (v.ok) imported.push(v.skill); else failed.push(ent.dirName);
  }
  ok(imported.length === 2, '成功解析 2 个技能');
  ok(failed.length === 1 && failed[0] === 'broken', '缺 description 的目录记为失败');
  ok(imported.every((s) => cs.packOf(s) === cs.PACK_LOCAL), '导入的技能全部归「本地导入」');
  ok(imported.every((s) => s.localPath && s.localPath.endsWith('SKILL.md')), '记录 SKILL.md 来源路径');
  const ids = imported.map((s, i) => cs.makeId(s.name, imported.slice(0, i).map((x) => 'custom/' + cs.slugify(x.name))));
  ok(new Set(ids).size === ids.length, 'makeId 生成互不冲突的 id');
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 清理失败忽略 */ }
}

(async () => {
  // ================= 4. llm / tools：对话生成技能工具 =================
  console.log('\n[4] llm / tools');

  const names = llm.TOOLS.map((t) => t.function.name);
  ok(!names.includes('package_skill'), 'TOOLS 不再含旧的 package_skill');
  ok(names.includes('save_skill'), 'TOOLS 含 save_skill（对话沉淀技能）');
  ok(names.length >= 26, 'TOOLS 只增不减（当前 ' + names.length + '）');
  ok(llm.TOOL_LABELS.save_skill === '保存为技能', 'TOOL_LABELS 有 save_skill');
  const sys = llm.buildSystemPrompt([], '');
  ok(/save_skill/.test(sys) && /技能沉淀/.test(sys), '系统提示含技能沉淀规则');
  const oldTool = await tools.executeTool('package_skill', { name: 'x', description: 'd', body: 'b' }, { log: () => {} });
  ok(/^未知工具/.test(oldTool), 'package_skill 已是未知工具');

  // save_skill 分发
  let saved = null;
  const fakePersist = async (input) => { saved = input; return { ok: true, skill: { name: input.name, category: input.category } }; };
  let sr = await tools.executeTool('save_skill', { name: '竞品对比', description: '做竞品对比表', body: '# 步骤', when_to_use: '要比竞品时', category: '营销增长' }, { persistSkill: fakePersist, log: () => {} });
  ok(/已保存为技能/.test(sr) && /营销增长/.test(sr), 'save_skill 成功返回含分类');
  ok(saved && saved.category === '营销增长' && saved.whenToUse === '要比竞品时', 'persistSkill 收到完整字段');
  sr = await tools.executeTool('save_skill', { name: '', description: 'd', body: 'b' }, { persistSkill: fakePersist, log: () => {} });
  ok(/^错误：缺少 name/.test(sr), 'save_skill 缺 name 报错');
  sr = await tools.executeTool('save_skill', { name: 'x', description: '', body: 'b' }, { persistSkill: fakePersist, log: () => {} });
  ok(/^错误：缺少 description/.test(sr), 'save_skill 缺 description 报错');
  sr = await tools.executeTool('save_skill', { name: 'x', description: 'd', body: '' }, { persistSkill: fakePersist, log: () => {} });
  ok(/^错误：缺少 body/.test(sr), 'save_skill 缺 body 报错');
  sr = await tools.executeTool('save_skill', { name: 'x', description: 'd', body: 'b' }, { log: () => {} });
  ok(/^错误：当前运行环境不支持保存技能/.test(sr), '未注入 persistSkill → 友好降级');

  // fromChatSkill 规范化
  const chatV = cs.fromChatSkill({ name: '竞品对比', description: '做竞品对比表', body: '# 手册', when_to_use: '要比竞品时', category: '营销增长' }, { existing: [] });
  ok(chatV.ok && chatV.skill.source === 'chat', 'fromChatSkill 标记 source=chat');
  ok(chatV.skill.category === '营销增长' && chatV.skill.whenToUse === '要比竞品时', 'fromChatSkill 保留分类与触发场景');
  ok(cs.packOf(chatV.skill) === cs.PACK_MINE, '对话生成的技能归「我的技能」');
  const chatDup = cs.fromChatSkill({ name: '简洁输出', description: 'd', body: 'b' }, { existing: [{ id: 'bundled/x', name: '简洁输出' }] });
  ok(!chatDup.ok && /重名/.test(chatDup.message), '与内置技能重名被拒');
  const chatNoCat = cs.fromChatSkill({ name: 'x', description: 'd', body: 'b' }, { existing: [] });
  ok(chatNoCat.ok && chatNoCat.skill.category === '', '未给分类 → 空串（展示为未分类）');

  // ================= 5. main.js 接线（本地导入 / 对话生成保留；广场移除）=================
  console.log('\n[5] main.js');

  const mainSrc = readServer();
  ok(/function scanLocalSkillDir\(/.test(mainSrc) && /SKILL\.md/.test(mainSrc), '保留本地目录扫描');
  ok(/function importLocalSkillFolder\(/.test(mainSrc) && /fromLocalSkillMd/.test(mainSrc), '本地导入走 fromLocalSkillMd');
  ok(/function persistChatSkill\(/.test(mainSrc) && /fromChatSkill/.test(mainSrc), '对话生成技能走 fromChatSkill 落盘');
  ok(/skills:skill-save'/.test(mainSrc) && /skills:categories'/.test(mainSrc), '注册技能保存/分类 IPC');
  ok(/persistSkill: \(input\) => persistChatSkill\(input, null\)/.test(mainSrc), 'executeTool 注入 persistSkill（save_skill 真实落盘）');
  ok(/category: c\.category \|\| ''/.test(mainSrc), 'toSkillRecord 透传 category');
  ok(/category: fm\.category \|\| ''/.test(mainSrc), '内置技能读取 frontmatter category');
  ok(/ghSkills\.parseSkillMd/.test(mainSrc), '复用 github-skills frontmatter 解析');
  ok(/skills:local-import'/.test(mainSrc) && /skills:local-import-path'/.test(mainSrc), '注册本地导入 IPC');
    ok(/skills:local-import-path/.test(mainSrc), 'Web 形态：prompt 输路径走 local-import-path 通道');  ok(/skills:custom-delete'/.test(mainSrc), '保留技能删除 IPC');
  ok(/localPath: c\.localPath/.test(mainSrc), 'toSkillRecord 透传 localPath');
  ok(!/plaza/i.test(mainSrc), 'server 无任何 plaza 残留');
  ok(!/uploadCustomSkill|UPLOAD_QUEUE_FILE|deviceId\(/.test(mainSrc), '无上报与设备号链路');

  ok(!/uploadCustomSkill|UPLOAD_QUEUE_FILE|deviceId\(/.test(mainSrc), '移除上报与设备号链路');
  ok(!/plazaUrl|collectUrl/.test(mainSrc), '移除广场/收集端点配置');

  // ================= 6. preload.js =================
  console.log('\n[6] preload.js');

  const preloadSrc = read('web/api.js');
  ok(/importLocalSkills/.test(preloadSrc), 'api.js 暴露 importLocalSkills');
  ok(/importLocalSkillsPath/.test(preloadSrc), 'api.js 暴露 importLocalSkillsPath');
  ok(/deleteCustomSkill/.test(preloadSrc), 'api.js 暴露 deleteCustomSkill');
  ok(!/listPlaza|installPlazaSkill|sharePlazaPack|createCustomSkill|updateCustomSkill|retrySkillUpload|listSkillPacks/.test(preloadSrc), 'preload 移除广场与自定义技能桥接');

  // ================= 7. renderer / index.html =================
  console.log('\n[7] renderer / index.html');

  const appSrc = read('web/app.js');
  ok(/PACK_DEFAULT = '默认技能'/.test(appSrc) && /PACK_MINE = '我的技能'/.test(appSrc) && /PACK_LOCAL = '本地导入'/.test(appSrc), 'app.js 三分组常量');
  ok(/function packOf\(/.test(appSrc) && /function groupByPack\(/.test(appSrc), 'app.js 分组逻辑');
  ok(/src === 'local'\) return PACK_LOCAL/.test(appSrc) && /s\.custom \|\| src === 'chat'/.test(appSrc), 'packOf 判定与 custom-skills 对齐');
  ok(/function categoryOf\(/.test(appSrc) && /function groupByCategory\(/.test(appSrc), 'app.js 分类归纳逻辑');
  ok(/function buildCategoryHeader\(/.test(appSrc), '二级分类分组头');
  ok(/function buildPackHeader\(/.test(appSrc) && /collapsedPacks/.test(appSrc), '一级分组折叠头保留');
  ok(/pack-manage/.test(appSrc) && /openSkillManager\(\)/.test(appSrc), '「我的技能」带管理入口');
  ok(/function renderSkillManager\(/.test(appSrc) && /function saveMgrSkill\(/.test(appSrc), '管理面板渲染与保存');
  ok(/window\.api\.saveSkill\(/.test(appSrc) && /window\.api\.listCategories\(\)/.test(appSrc), '管理面板调用保存/分类桥接');
  ok(/#btn-import-local/.test(appSrc) && /importLocalSkills\(\)/.test(appSrc), '本地导入按钮接线');
  ok(/skill-badge-custom[^>]*>本地</.test(appSrc), '技能徽标显示「本地」');
  ok(!/plaza/i.test(appSrc), 'app.js 无 plaza 残留');
  ok(!/openCustomSkillModal|saveCustomSkill|closeCustomSkillModal|skillifyCommand/.test(appSrc), 'app.js 无旧自定义技能弹窗');
  ok(!/\/skillify|\/plaza/.test(appSrc), 'COMMANDS/命令处理移除 /skillify /plaza');

  const htmlSrc = read('web/index.html');
  ok(/id="btn-import-local"/.test(htmlSrc), '侧栏保留本地导入按钮');
  ok(/id="skill-mgr-mask"/.test(htmlSrc) && /id="skill-mgr-body"/.test(htmlSrc), '管理面板弹窗结构');
  ok(!/id="btn-plaza"|id="plaza-mask"|id="custom-skill-mask"/.test(htmlSrc), '无广场/旧自定义技能弹窗');

  const cssSrc = read('web/style.css');
  ok(/\.skill-pack-head/.test(cssSrc) && /\.pack-chev/.test(cssSrc), '分组头样式保留');
  ok(/\.skill-cat-head/.test(cssSrc) && /\.mgr-row/.test(cssSrc), '分类分组头与管理面板样式');

  // ================= 8. 内置技能（随安装包分发，不联网）=================
  console.log('\n[8] 内置技能');

  const mainSrc2 = readServer();
  ok(/const BUNDLED_SKILLS_DIR = \(\)/.test(mainSrc2), 'server 有内置技能目录常量');
  ok(/path\.join\(ROOT, 'skills'\)/.test(mainSrc2), '内置技能目录统一从项目 ROOT 解析（core/paths.js）');
  ok(/function loadBundledSkills\(/.test(mainSrc2), 'server 有内置技能扫描函数');
  ok(/loadBundledSkills\(\)/.test(mainSrc2), '启动/刷新会载入内置技能');
  ok(/fetchFromGithub: false/.test(mainSrc2), 'GitHub 同步默认关闭');
  ok(/cfg\.skills\.fetchFromGithub\).{0,80}refreshGithubSkills/.test(mainSrc2), 'GitHub 拉取被开关包住（skills:refresh 通道）');
  ok(/skillsCache\(\)\.skills\.length\) skillsApi\.loadBundledSkills\(\)/.test(mainSrc2) || /skillsCache\.skills\.length\) loadBundledSkills\(\)/.test(mainSrc2), '首聊前兜底载入内置技能');
  ok(/bundled: true/.test(mainSrc2), '内置技能记录标 bundled');

  const pkg = JSON.parse(read('package.json'));
  ok(
    pkg.build.extraResources.some((x) => x.from === 'skills' && x.to === 'skills'),
    'package.json 把 skills/ 打进安装包（extraResources）'
  );

  // 真实扫描项目内置技能目录：每个都能解析出 name/description/body
  const bundledDir = path.join(ROOT, 'skills');
  const dirs = fs.readdirSync(bundledDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  ok(dirs.length > 0, '内置技能目录非空（' + dirs.length + ' 个）');
  let parsedOk = 0;
  for (const d of dirs) {
    const md = fs.readFileSync(path.join(bundledDir, d.name, 'SKILL.md'), 'utf8');
    const { meta: fm, body } = gh.parseSkillMd(md);
    if ((fm.name || d.name) && fm.description && body) parsedOk++;
  }
  ok(parsedOk === dirs.length, '内置技能全部解析成功（' + parsedOk + '/' + dirs.length + '）');
  // 内置技能应归「默认技能」组
  ok(
    cs.packOf({ id: 'bundled/x', name: 'x', bundled: true, repo: '' }) === cs.PACK_DEFAULT,
    '内置技能归「默认技能」组'
  );

  const appSrc2 = read('web/app.js');
  ok(/s\.custom \|\| s\.bundled/.test(appSrc2), 'renderer 内置技能用自带中文名（不套译表）');
  ok(/内置技能（随安装包分发，离线可用）/.test(appSrc2), 'renderer 内置技能 tooltip');

  // ================= 汇总 =================
  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  process.exitCode = fail ? 1 : 0;
})().catch((e) => {
  console.error('测试异常:', e);
  process.exitCode = 1;
});
