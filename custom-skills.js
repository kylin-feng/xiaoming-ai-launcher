// custom-skills.js — 用户自定义技能：校验 / 规范化 / 上报服务端（纯模块，可单测）
//
// 职责：
//   - validateSkill：表单输入校验 + 规范化（name/description/body 必填，长度上限，去控制字符）
//   - slugify / makeId：生成稳定 id（custom/<slug>），中文名或无法转写时用时间戳兜底
//   - buildPayload：组装上报数据（deviceId/appVersion/os/技能字段/时间戳）
//   - uploadSkill：POST JSON 到收集端点（fetch 可注入，带超时），返回 { ok, status, message }
//   - queue：上报失败进本地队列，成功后清空；drainQueue 重试（文件 IO 由调用方注入）
// 不含 Electron / fs 依赖，main.js 负责落盘。
'use strict';

const MAX_NAME = 60;
const MAX_ZH_NAME = 30;
const MAX_DESC = 500;
const MAX_BODY = 20000;
const MAX_PACK = 30;
const MAX_CATEGORY = 20;
const TIMEOUT_MS = 12000;

function clean(v, max) {
  // 去控制字符（保留换行给 body），压缩首尾
  let s = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (s.length > max) s = s.slice(0, max);
  return s.trim();
}

// name → url/id 友好 slug：小写、非字母数字转连字符、去首尾连字符
function slugify(name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/[\u4e00-\u9fff]+/g, '') // 中文字符无法转写，丢弃（全中文则 slug 为空，走兜底）
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return s.slice(0, 40);
}

function makeId(name, existingIds, nowMs) {
  const slug = slugify(name) || 'skill-' + (nowMs || Date.now()).toString(36);
  let id = 'custom/' + slug;
  // 冲突时加序号后缀
  let n = 2;
  const taken = new Set(existingIds || []);
  while (taken.has(id)) id = 'custom/' + slug + '-' + n++;
  return id;
}

// 校验 + 规范化。返回 { ok:true, skill } 或 { ok:false, message }
// existing：现有全部技能（查重名），editId：编辑时排除自身
function validateSkill(input, opts = {}) {
  const name = clean(input && input.name, MAX_NAME);
  const zhName = clean(input && input.zhName, MAX_ZH_NAME);
  const description = clean(input && input.description, MAX_DESC);
  const body = clean(input && input.body, MAX_BODY);
  const pack = clean(input && input.pack, MAX_PACK);
  // category：分类（用于「归纳」二级分组，如 写作表达 / 营销增长 / 效率协作）
  const category = clean(input && (input.category || input.cat), MAX_CATEGORY);

  if (!name) return { ok: false, message: '技能名称不能为空' };
  if (!/^[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9 _.\-\u4e00-\u9fff]*$/.test(name)) {
    return { ok: false, message: '技能名称只能包含字母、数字、空格、下划线、点、连字符或中文（不能以符号开头）' };
  }
  if (!description) return { ok: false, message: '请填写技能描述（什么时候用、做什么）' };
  if (!body) return { ok: false, message: '请填写执行指引（模型激活该技能后按此执行）' };

  // 查重：同 name 的技能（内置或其他自定义），编辑时排除自身
  const dup = (opts.existing || []).find(
    (s) => s.name.toLowerCase() === name.toLowerCase() && s.id !== opts.editId
  );
  if (dup) {
    return {
      ok: false,
      message: dup.custom
        ? '已有同名技能「' + name + '」，换个名字或直接编辑它'
        : '与内置技能「' + name + '」重名，请换个名字',
    };
  }

  return { ok: true, skill: { name, zhName, description, body, pack, category } };
}

// 组装上报 payload（服务端收集用）
function buildPayload(skill, meta) {
  const m = meta || {};
  return {
    schema: 1,
    deviceId: m.deviceId || '',
    appVersion: m.appVersion || '',
    platform: m.platform || '',
    osRelease: m.osRelease || '',
    id: skill.id,
    name: skill.name,
    zhName: skill.zhName || '',
    description: skill.description,
    body: skill.body,
    pack: skill.pack || '',
    createdAt: skill.createdAt || null,
    updatedAt: skill.updatedAt || null,
    submittedAt: new Date(m.now || Date.now()).toISOString(),
  };
}

// ---------------- 技能分组 = 默认技能 + 本地导入（纯逻辑） ----------------
// 默认技能：随安装包内置；我的技能：用户在对话中生成；本地导入：扫描本地文件夹 SKILL.md
const PACK_DEFAULT = '默认技能';
const PACK_MINE = '我的技能';
const PACK_LOCAL = '本地导入';
const UNGROUPED = PACK_DEFAULT; // 兼容旧引用
const CATEGORY_NONE = '未分类';

// 取技能所属组
//   本地导入 → source 'local'
//   我的技能 → 对话生成（source 'chat'）及其它用户自建
//   默认技能 → 其余（内置）
function packOf(s) {
  if (!s) return PACK_DEFAULT;
  const src = String((s && s.source) || '');
  if (src === 'local') return PACK_LOCAL;
  if (s.custom || src === 'chat') return PACK_MINE;
  return PACK_DEFAULT;
}

// 取技能分类（归纳用的二级分组），无则「未分类」
function categoryOf(s) {
  const c = (s && (s.category || s.cat) || '').trim();
  return c || CATEGORY_NONE;
}

const PACK_ORDER = [PACK_DEFAULT, PACK_MINE, PACK_LOCAL];

// 按组分组。返回 [{ pack, count, skills:[] }]，固定顺序：默认技能 → 我的技能 → 本地导入
function groupByPack(skills) {
  const map = new Map();
  for (const s of skills || []) {
    const p = packOf(s);
    if (!map.has(p)) map.set(p, []);
    map.get(p).push(s);
  }
  return PACK_ORDER
    .filter((p) => map.has(p))
    .map((p) => ({ pack: p, count: map.get(p).length, skills: map.get(p) }));
}

// 组内按分类归纳：[{ category, count, skills:[] }]，未分类垫底
function groupByCategory(skills) {
  const map = new Map();
  for (const s of skills || []) {
    const c = categoryOf(s);
    if (!map.has(c)) map.set(c, []);
    map.get(c).push(s);
  }
  return [...map.entries()]
    .map(([category, list]) => ({ category, count: list.length, skills: list }))
    .sort((a, b) => {
      if (a.category === CATEGORY_NONE) return 1;
      if (b.category === CATEGORY_NONE) return -1;
      return b.count - a.count || a.category.localeCompare(b.category, 'zh');
    });
}

// 提取现有分类名（管理面板下拉联想用）
function listCategories(skills) {
  const set = new Set();
  for (const s of skills || []) {
    const c = (s.category || '').trim();
    if (c) set.add(c);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh'));
}

// 兼容旧引用（pack 字段不再参与分组，仅作自定义标签）
function listPacks(skills) {
  const set = new Set();
  for (const s of skills || []) {
    const p = (s.pack || '').trim();
    if (p) set.add(p);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh'));
}

// ---------------- 本地导入：SKILL.md 文件夹 → 本地技能（纯逻辑，fs 由调用方注入） ----------------
// parseMd：解析 frontmatter（注入 github-skills.parseSkillMd，保持单一实现）
// entry：{ dirName, md }（dirName=技能文件夹名，md=SKILL.md 全文）
// 返回 { ok, skill:{ name, zhName, description, body, pack, source:'local', localPath } } 或 { ok:false, message }
function fromLocalSkillMd(entry, opts = {}) {
  const parseMd = opts.parseMd;
  if (typeof parseMd !== 'function') return { ok: false, message: '缺少 Markdown 解析器' };
  const dirName = clean(entry && entry.dirName, 200);
  const md = String((entry && entry.md) || '');
  if (!md.trim()) return { ok: false, message: 'SKILL.md 为空' };
  let parsed;
  try {
    parsed = parseMd(md);
  } catch (e) {
    return { ok: false, message: 'SKILL.md 解析失败: ' + (e && e.message ? e.message : e) };
  }
  const meta = (parsed && parsed.meta) || {};
  const name = clean(meta.name || dirName, MAX_NAME);
  if (!name) return { ok: false, message: '缺少技能名（frontmatter name 或文件夹名）' };
  if (!/^[A-Za-z0-9\u4e00-\u9fff][A-Za-z0-9 _.\-\u4e00-\u9fff]*$/.test(name)) {
    return { ok: false, message: '技能名「' + name + '」含非法字符（不能以符号开头）' };
  }
  const description = clean(meta.description || meta.whenToUse, MAX_DESC);
  if (!description) return { ok: false, message: '缺少 description（frontmatter）' };
  const body = clean(parsed.body, MAX_BODY);
  if (!body) return { ok: false, message: '缺少正文（frontmatter 之后的指引内容）' };
  const now = opts.now || Date.now();
  return {
    ok: true,
    skill: {
      name,
      zhName: clean(meta.zhName || meta['zh-name'], MAX_ZH_NAME),
      description,
      body,
      pack: '', // 子标签留空；分组由 source='local' 决定 →「本地导入」
      category: clean(meta.category, MAX_CATEGORY),
      source: 'local',
      localPath: clean(opts.localPath || (entry && entry.path) || '', 500),
      createdAt: now,
      updatedAt: now,
    },
  };
}

// ---------------- 对话中生成的技能（纯逻辑） ----------------
// 模型在对话里根据用户执行过的流程总结出技能 → 规范化后落盘到「我的技能」
// input: { name, description, when_to_use|whenToUse, body, category }
// existing：现有全部技能（查重名）；editId：编辑时排除自身
function fromChatSkill(input, opts = {}) {
  const v = validateSkill(
    {
      name: input && input.name,
      zhName: (input && (input.zhName || input.zh_name)) || '',
      description: input && input.description,
      body: input && input.body,
      category: input && (input.category || input.cat),
    },
    opts
  );
  if (!v.ok) return v;
  const whenToUse = clean((input && (input.whenToUse || input.when_to_use)) || v.skill.description, MAX_DESC);
  return {
    ok: true,
    skill: {
      ...v.skill,
      whenToUse,
      source: 'chat',
    },
  };
}

// POST 上报（通用：单技能或整包）。endpoint 必填；fetchImpl 可注入。失败不抛
async function uploadSkill(endpoint, payload, opts = {}) {
  if (!endpoint) return { ok: false, message: '未配置收集端点' };
  const f = opts.fetchImpl || globalThis.fetch;
  try {
    const res = await f(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'codeming-app' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(opts.timeoutMs || TIMEOUT_MS),
    });
    if (res.ok) return { ok: true, status: res.status };
    return { ok: false, status: res.status, message: 'HTTP ' + res.status };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e) };
  }
}

// ---- 失败重试队列（纯逻辑；read/write 由调用方注入）----
function loadQueue(readFn) {
  try {
    const arr = JSON.parse(readFn() || '[]');
    return Array.isArray(arr) ? arr.filter((x) => x && x.payload) : [];
  } catch {
    return [];
  }
}

function enqueue(queue, payload, nowMs) {
  const q = Array.isArray(queue) ? queue.slice() : [];
  // 同一技能只保留最新一条待上报（按 payload.id 去重）
  const idx = q.findIndex((x) => x.payload && x.payload.id === payload.id);
  const item = { payload, queuedAt: nowMs || Date.now() };
  if (idx >= 0) q[idx] = item;
  else q.push(item);
  return q.slice(-100); // 队列上限，防无限膨胀
}

// 重试整个队列，返回剩余失败项
async function drainQueue(queue, endpoint, opts = {}) {
  const remain = [];
  for (const item of queue) {
    const r = await uploadSkill(endpoint, item.payload, opts);
    if (!r.ok) remain.push(item);
  }
  return remain;
}

module.exports = {
  validateSkill, slugify, makeId, buildPayload, uploadSkill,
  loadQueue, enqueue, drainQueue,
  // 分组（默认技能 / 我的技能 / 本地导入）+ 分类归纳
  UNGROUPED, PACK_DEFAULT, PACK_MINE, PACK_LOCAL, CATEGORY_NONE, PACK_ORDER,
  packOf, groupByPack, listPacks,
  categoryOf, groupByCategory, listCategories,
  // 来源解析：本地文件夹 / 对话生成
  fromLocalSkillMd, fromChatSkill,
  LIMITS: { MAX_NAME, MAX_ZH_NAME, MAX_DESC, MAX_BODY, MAX_PACK, MAX_CATEGORY },
};
