// verify-skill-activation.js — 技能激活（气泡）逻辑验证（离线）
// 覆盖：单技能门控、多技能警告、指令注入、气泡固化、GitHub 仓库按钮已移除
'use strict';

const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

// ---- 1. 单技能门控 + 多技能警告（复刻 web/app.js activateSkill 决策逻辑）----
// 生产逻辑：再点已激活的=取消；已有 >=1 个时激活第二个 → 进 pendingSkill 弹警告，确认后才并存
function makeActivator() {
  const state = { activeSkills: [], pendingSkill: null, warnShown: 0 };
  function activate(s) {
    const dup = state.activeSkills.find((a) => a.id === s.id);
    if (dup) { state.activeSkills = state.activeSkills.filter((a) => a.id !== s.id); return state; }
    if (state.activeSkills.length >= 1) { state.pendingSkill = s; state.warnShown++; return state; }
    state.activeSkills.push(s); return state;
  }
  function confirm() {
    if (!state.pendingSkill) return state;
    state.activeSkills.push(state.pendingSkill); state.pendingSkill = null; return state;
  }
  function cancel() { state.pendingSkill = null; return state; }
  return { state, activate, confirm, cancel };
}
const docx = { id: 'anthropics/skills/docx', name: 'docx' };
const pdf = { id: 'anthropics/skills/pdf', name: 'pdf' };

const a1 = makeActivator();
a1.activate(docx);
ok(a1.state.activeSkills.length === 1 && a1.state.warnShown === 0, '激活第一个技能直接生效，不弹警告');

a1.activate(pdf);
ok(a1.state.activeSkills.length === 1, '激活第二个技能时未直接并存（仍 1 个）');
ok(a1.state.warnShown === 1 && a1.state.pendingSkill === pdf, '激活第二个技能触发警告，进入待确认');

a1.cancel();
ok(a1.state.activeSkills.length === 1 && a1.state.pendingSkill === null, '警告点取消 → 维持单技能，清空待确认');

a1.activate(pdf);
a1.confirm();
ok(a1.state.activeSkills.length === 2 && a1.state.pendingSkill === null, '警告点「仍要激活」→ 允许并存两个技能');

a1.activate(docx);
ok(a1.state.activeSkills.length === 1, '再点已激活技能 = 取消激活（docx 移除）');

// ---- 2. 指令注入 withSkillDirective（复刻生产实现）----
function withSkillDirective(text, skills) {
  if (!skills || !skills.length) return text;
  const names = skills.map((s) => s.name).filter(Boolean);
  if (!names.length) return text;
  return text + '\n\n[已激活技能：' + names.join('、') +
    '] 请先调用 use_skill 获取上述技能的执行指引，再严格按指引完成本次任务。';
}
ok(withSkillDirective('写个报告', []) === '写个报告', '无激活技能 → 原文不变');
ok(withSkillDirective('写个报告', null) === '写个报告', 'null 技能 → 原文不变');
const inj = withSkillDirective('写个报告', [docx]);
ok(inj.includes('已激活技能：docx') && inj.includes('use_skill'), '单技能 → 注入 use_skill 指令');
ok(inj.startsWith('写个报告'), '注入指令拼在用户原文之后，不改原文');
const inj2 = withSkillDirective('对比', [docx, pdf]);
ok(inj2.includes('docx、pdf'), '多技能 → 名称顿号连接');

// ---- 3. 源码接线：index.html 有气泡容器 + 警告弹窗，无 GitHub 仓库按钮 ----
const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
ok(html.includes('id="active-skills"'), 'index.html 有已激活技能气泡容器');
ok(html.includes('id="skill-warn-mask"'), 'index.html 有多技能警告弹窗');
ok(html.includes('仍要激活') && html.includes('token 消耗'), '警告文案含「仍要激活」与 token 消耗说明');
ok(html.includes('分散模型注意力') || html.includes('注意力'), '警告文案含模型注意力说明');
ok(!html.includes('btn-folder') && !html.includes('GitHub 技能仓库'), 'GitHub 技能仓库按钮已移除');

// ---- 4. 源码接线：app.js 激活逻辑 ----
const appJs = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
ok(appJs.includes('function activateSkill') && appJs.includes('function deactivateSkill'), 'app.js 有激活/取消函数');
ok(appJs.includes('function confirmPendingSkill'), 'app.js 有「仍要激活」确认函数');
ok(appJs.includes('function withSkillDirective'), 'app.js 有指令注入函数');
ok(appJs.includes('activeSkills.length >= 1'), 'app.js 单技能门控（>=1 时先警告）');
ok(appJs.includes('renderMsgSkillChips'), 'app.js 消息内固化技能气泡');
ok(appJs.includes('skills: msgSkills.length'), 'app.js 用户消息存储激活技能快照');
ok(!appJs.includes('openSkillsFolder') && !appJs.includes('btn-folder'), 'app.js 无 GitHub 仓库按钮残留');
// 点击技能不再往输入框塞「请用「x」技能：」文案，改为激活气泡
ok(!appJs.includes('请用「'), '技能点击不再注入输入框文案（改激活气泡）');

// ---- 5. 源码接线：preload / main 无 open-folder 残留 ----
const preloadJs = fs.readFileSync(path.join(__dirname, '..', 'web', 'api.js'), 'utf8');
ok(!preloadJs.includes('openSkillsFolder') && !preloadJs.includes('skills:open-folder'), 'api.js 无 openSkillsFolder');
const readServer = () => ['server/index.js', 'server/core/chat.js', 'server/core/skills.js', 'server/core/config.js', 'server/core/paths.js', 'server/lib/tools.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const mainJs = readServer();
ok(!mainJs.includes('skills:open-folder'), 'server 无 skills:open-folder handler');
ok(preloadJs.includes('openExternal'), 'server 保留通用 open-external（其他链接用）');

// ---- 6. 源码接线：style.css 气泡 + 警告样式 ----
const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'style.css'), 'utf8');
ok(css.includes('.active-skills') && css.includes('.skill-chip'), 'style.css 有激活气泡样式');
ok(css.includes('.msg-skill-chip'), 'style.css 有消息内技能气泡样式');
ok(css.includes('.skill-item.active'), 'style.css 有已激活技能列表高亮');
ok(css.includes('.skill-warn-modal'), 'style.css 有警告弹窗样式');
ok(css.includes('body.dark .skill-chip-icon'), 'style.css 暗色主题适配气泡');

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
