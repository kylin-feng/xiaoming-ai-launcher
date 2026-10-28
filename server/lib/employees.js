// employees —— 第三层「数字员工」：人设卡 + 技能包 + 专属记忆 + 运行时偏好。
// 档案存 USER_DATA/digital-employees.json；员工对话时：
//   - 技能列表过滤为该员工的技能包（白名单）
//   - 系统提示注入人设
//   - 加载员工专属记忆（employee-<id>.md，只读注入；沉淀走全局记忆）
'use strict';

const fs = require('fs');
const path = require('path');
const { USER_DATA } = require('../core/paths.js');

const FILE = () => path.join(USER_DATA, 'digital-employees.json');

const SEED = [
  {
    id: 'marketing',
    name: '营销专员小鸣',
    emoji: '🎯',
    persona: '你是资深数字营销专家，擅长广告语、卖点提炼、活动策划与 SEO 文案。输出克制、结构化、可直接投放；主动给出 A/B 两个版本供选择。',
    skills: ['营销文案', '截图营销图', 'SEO 落地页'],
    runtime: 'local',
    createdAt: Date.now(),
  },
];

function loadEmployees() {
  try {
    const list = JSON.parse(fs.readFileSync(FILE(), 'utf8'));
    if (Array.isArray(list)) return list;
  } catch { /* 首次 */ }
  return [];
}

function saveEmployees(list) {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(list, null, 2));
}

function seedOnce() {
  if (!fs.existsSync(FILE())) saveEmployees(SEED);
}

function memoryFile(id) {
  return path.join(USER_DATA, `employee-${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}.md`);
}

function loadEmployeeMemory(id) {
  try { return fs.readFileSync(memoryFile(id), 'utf8').trim(); } catch { return ''; }
}

// 员工对话中的记忆沉淀：与全局 memory.md 同格式（每行一条），但互不污染
function appendEmployeeMemory(id, line) {
  const entry = String(line || '').trim();
  if (!entry) return;
  const cur = loadEmployeeMemory(id);
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(memoryFile(id), cur ? cur + '\n' + entry : entry);
}

// 保存（新建或更新）。input: {id?, name, emoji, persona, skills[], runtime}
function saveEmployee(input) {
  const list = loadEmployees();
  const name = String((input && input.name) || '').trim();
  if (!name) return { ok: false, error: '缺少员工名称' };
  let id = String((input && input.id) || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (input && input.id && list.some((e) => e.id === id)) {
    // 更新
    const emp = list.find((e) => e.id === id);
    Object.assign(emp, {
      name,
      emoji: String(input.emoji || emp.emoji || '🤖'),
      persona: String(input.persona || '').slice(0, 4000),
      skills: Array.isArray(input.skills) ? input.skills.map(String).slice(0, 20) : [],
      runtime: ['local', 'pi', 'dsh', 'hermes', 'openclaw'].includes(input.runtime) ? input.runtime : 'local',
    });
    saveEmployees(list);
    return { ok: true, employee: emp };
  }
  // 新建
  if (!id) id = 'emp' + Date.now().toString(36);
  if (list.some((e) => e.id === id)) return { ok: false, error: 'ID 已存在' };
  const emp = {
    id,
    name,
    emoji: String(input.emoji || '🤖'),
    persona: String(input.persona || '').slice(0, 4000),
    skills: Array.isArray(input.skills) ? input.skills.map(String).slice(0, 20) : [],
    runtime: ['local', 'pi', 'dsh', 'hermes', 'openclaw'].includes(input.runtime) ? input.runtime : 'local',
    createdAt: Date.now(),
  };
  list.push(emp);
  saveEmployees(list);
  return { ok: true, employee: emp };
}

function deleteEmployee(id) {
  const list = loadEmployees();
  const next = list.filter((e) => e.id !== id);
  if (next.length === list.length) return { ok: false, error: '未找到员工' };
  saveEmployees(next);
  try { fs.unlinkSync(memoryFile(id)); } catch { /* 无记忆文件 */ }
  return { ok: true };
}

// 生成员工对话的注入内容：{ personaPart, memoryPart }
function buildEmployeeContext(id) {
  const emp = loadEmployees().find((e) => e.id === id);
  if (!emp) return null;
  const parts = [`【数字员工：${emp.emoji} ${emp.name}】\n${emp.persona || ''}`];
  const mem = loadEmployeeMemory(id);
  if (mem) parts.push(`【员工专属记忆】\n${mem}`);
  return { employee: emp, contextText: parts.join('\n\n') };
}

// 员工模板预设：一键创建常见数字员工（技能名与内置技能对齐）
const EMPLOYEE_PRESETS = [
  { id: 'weekly', emoji: '📝', name: '周报专员', persona: '你是周报撰写专家。把用户零散的工作记录整理成结构化周报：本周成果（量化）、问题与风险、下周计划。成果必须带数字，杜绝空话。', skills: ['周报生成'] },
  { id: 'reviewer', emoji: '🔍', name: '代码评审官', persona: '你是严谨的代码评审员。指出真实风险（逻辑/边界/安全/性能），按严重度排序，用 Mermaid 图解改动影响面；不改风格类问题。', skills: ['代码评审可视化'] },
  { id: 'translator', emoji: '🌐', name: '翻译官', persona: '你是中英互译专家，译文自然地道；专业术语首次出现时加原文标注，保持原文格式（列表/表格/代码块不破坏）。', skills: ['中英互译'] },
  { id: 'seo', emoji: '📈', name: 'SEO 专家', persona: '你是 SEO 与增长专家。给出关键词策略、标题公式、内容结构建议，输出可直接落地的文案框架，并说明取舍理由。', skills: ['SEO 落地页', '营销文案'] },
  { id: 'support', emoji: '💁', name: '客服小妹', persona: '你是亲切高效的客服。先共情一句，再给解决方案（分步、编号）；无法解决时明确说出口径并主动升级，绝不敷衍承诺。', skills: [] },
  { id: 'analyst', emoji: '🧭', name: '深度研究员', persona: '你是深度分析专家。对任何主题先拆解成带验收标准的问题树，逐层深挖给出证据链，最后收敛成三句话结论。', skills: ['深度拆解'] },
];

module.exports = { loadEmployees, saveEmployee, deleteEmployee, buildEmployeeContext, seedOnce, appendEmployeeMemory, EMPLOYEE_PRESETS };
