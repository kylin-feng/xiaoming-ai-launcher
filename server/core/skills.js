// Skill酒馆 server/core —— 纯逻辑层（无 HTTP/Electron 依赖，可单测）
'use strict';

const fs = require('fs');
const path = require('path');
const ghSkills = require('../lib/github-skills.js');
const customSkills = require('../lib/custom-skills.js');
const { BUNDLED_SKILLS_DIR, SKILLS_CACHE_FILE, CUSTOM_SKILLS_FILE, PROMPTS_DIR, BUNDLED_PROMPTS_DIR, log } = require('./paths.js');
const { DEFAULT_CONFIG, loadConfig } = require('./config.js');
let notifySkillsUpdated = () => {};

// ---------------- skills（与桌面同一套数据文件） ----------------
let skillsCache = { skills: [], fetchedAt: 0, repos: [], source: 'bundled' };
let skillsLoading = null;

function loadBundledSkills() {
  const dir = BUNDLED_SKILLS_DIR();
  const { skillAllowed } = require('./flavor.js');
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    log('内置技能目录读取失败: ' + dir + ' | ' + e.message);
    return [];
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (!skillAllowed(ent.name)) continue; // 独立版本：裁掉其他运行时的 agent-* 技能
    let md;
    try {
      md = fs.readFileSync(path.join(dir, ent.name, 'SKILL.md'), 'utf8');
    } catch {
      continue;
    }
    try {
      const { meta: fm, body } = ghSkills.parseSkillMd(md);
      const name = fm.name || ent.name;
      const description = fm.description || '';
      if (!name || !description || !body) continue;
      out.push({
        id: 'bundled/' + ent.name,
        name,
        description,
        whenToUse: fm.when_to_use || fm.whenToUse || description,
        body,
        category: fm.category || '',
        repo: '',
        bundled: true,
      });
    } catch {}
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  skillsCache = { skills: out, fetchedAt: Date.now(), repos: [], source: 'bundled' };
  log('内置技能载入: ' + out.length + ' 个');
  return out;
}

function loadCustomSkills() {
  try {
    const raw = JSON.parse(fs.readFileSync(CUSTOM_SKILLS_FILE(), 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}
function saveCustomSkills(list) {
  fs.mkdirSync(path.dirname(CUSTOM_SKILLS_FILE()), { recursive: true });
  fs.writeFileSync(CUSTOM_SKILLS_FILE(), JSON.stringify(list, null, 1), 'utf8');
}
function toSkillRecord(c) {
  return {
    id: c.id,
    name: c.name,
    zhName: c.zhName || '',
    description: c.description,
    whenToUse: c.whenToUse || c.description,
    body: c.body,
    pack: c.pack || '',
    category: c.category || '',
    source: c.source || 'custom',
    localPath: c.localPath || '',
    repo: 'custom',
    custom: true,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt || c.createdAt,
  };
}
// 自定义技能在前（用户刚建的显眼），GitHub/内置在后
function mergeCustomSkills(ghList) {
  const customs = loadCustomSkills().map(toSkillRecord);
  return [...customs, ...(ghList || [])];
}
function scanSkills() {
  return mergeCustomSkills(skillsCache.skills);
}

function scanLocalSkillDir(dirPath) {
  const found = [];
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (e) {
    return { ok: false, message: '无法读取目录: ' + (e.message || e), entries: found };
  }
  const rootMd = path.join(dirPath, 'SKILL.md');
  if (fs.existsSync(rootMd)) {
    try {
      found.push({ dirName: path.basename(dirPath), md: fs.readFileSync(rootMd, 'utf8'), path: rootMd });
    } catch {}
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mdPath = path.join(dirPath, ent.name, 'SKILL.md');
    try {
      if (fs.existsSync(mdPath)) {
        found.push({ dirName: ent.name, md: fs.readFileSync(mdPath, 'utf8'), path: mdPath });
      }
    } catch {}
  }
  return { ok: true, entries: found };
}

function importLocalSkillFolder(dirPath) {
  const scan = scanLocalSkillDir(dirPath);
  if (!scan.ok) return scan;
  if (!scan.entries.length) {
    return { ok: false, message: '该文件夹里没有找到 SKILL.md（支持根目录单技能或一层子目录多技能）' };
  }
  const existing = scanSkills();
  const existingNames = new Set(existing.map((s) => String(s.name || '').toLowerCase()));
  const existingIds = existing.map((s) => s.id);
  const list = loadCustomSkills();
  const imported = [];
  const skipped = [];
  const failed = [];
  for (const ent of scan.entries) {
    const v = customSkills.fromLocalSkillMd(ent, {
      parseMd: ghSkills.parseSkillMd,
      localPath: ent.path,
      now: Date.now(),
    });
    if (!v.ok) { failed.push(ent.dirName + ': ' + v.message); continue; }
    if (existingNames.has(v.skill.name.toLowerCase())) { skipped.push(v.skill.name); continue; }
    const id = customSkills.makeId(v.skill.name, [...existingIds, ...imported.map((s) => s.id)], Date.now());
    imported.push({ id, ...v.skill });
    existingNames.add(v.skill.name.toLowerCase());
  }
  if (imported.length) {
    list.push(...imported);
    saveCustomSkills(list);
    notifySkillsUpdated();
  }
  return {
    ok: imported.length > 0 || (!failed.length && skipped.length > 0),
    imported: imported.map((s) => s.name),
    skipped,
    failed,
    count: imported.length,
    message: '导入 ' + imported.length + ' 个技能' +
      (skipped.length ? '，跳过同名 ' + skipped.length + ' 个' : '') +
      (failed.length ? '，失败 ' + failed.length + ' 个（' + failed.join('；') + '）' : ''),
  };
}

function persistChatSkill(input, editId) {
  const existing = scanSkills();
  const v = customSkills.fromChatSkill(input, { existing, editId });
  if (!v.ok) return v;
  const list = loadCustomSkills();
  const now = Date.now();
  if (editId) {
    const idx = list.findIndex((c) => c.id === editId);
    if (idx < 0) return { ok: false, message: '未找到该技能' };
    const rec = { ...list[idx], ...v.skill, updatedAt: now };
    list[idx] = rec;
    saveCustomSkills(list);
    notifySkillsUpdated();
    return { ok: true, skill: toSkillRecord(rec), updated: true };
  }
  const id = customSkills.makeId(v.skill.name, existing.map((s) => s.id), now);
  const rec = { id, ...v.skill, createdAt: now, updatedAt: now };
  list.push(rec);
  saveCustomSkills(list);
  notifySkillsUpdated();
  return { ok: true, skill: toSkillRecord(rec) };
}

async function refreshGithubSkills(force) {
  const cfg = loadConfig();
  const repos = (cfg.skills && Array.isArray(cfg.skills.repos) && cfg.skills.repos.length)
    ? cfg.skills.repos
    : DEFAULT_CONFIG.skills.repos;
  const ttl = (cfg.skills && cfg.skills.cacheTtlMs) || DEFAULT_CONFIG.skills.cacheTtlMs;
  if (!force && skillsCache.skills.length && Date.now() - skillsCache.fetchedAt < ttl) return skillsCache.skills;
  if (skillsLoading) return skillsLoading;
  skillsLoading = (async () => {
    try {
      const skills = await ghSkills.fetchAllSkills(repos, {
        onError: (repo, e) => log('仓库拉取失败 ' + repo + ': ' + e.message),
      });
      const byId = new Map();
      for (const s of skillsCache.skills) byId.set(s.id, s);
      for (const s of skills) byId.set(s.id, s);
      const merged = [...byId.values()].sort((a, b) => (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name));
      if (skills.length || merged.length) {
        skillsCache = { skills: merged, fetchedAt: Date.now(), repos: repos.map((r) => r.repo) };
        try { fs.writeFileSync(SKILLS_CACHE_FILE(), JSON.stringify(skillsCache)); } catch {}
        notifySkillsUpdated();
      }
      return skillsCache.skills;
    } catch (e) {
      log('GitHub 技能刷新失败: ' + e.message);
      return skillsCache.skills;
    } finally {
      skillsLoading = null;
    }
  })();
  return skillsLoading;
}

function scanPrompts() {
  const dir = PROMPTS_DIR();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => {
      try {
        return { name: d.name.replace(/\.md$/, ''), content: fs.readFileSync(path.join(dir, d.name), 'utf8').trim() };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function seedPrompts() {
  const src = BUNDLED_PROMPTS_DIR();
  const target = PROMPTS_DIR();
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(target, { recursive: true });
  for (const d of fs.readdirSync(src, { withFileTypes: true })) {
    if (!d.isFile() || !d.name.endsWith('.md')) continue;
    const to = path.join(target, d.name);
    if (!fs.existsSync(to)) fs.copyFileSync(path.join(src, d.name), to);
  }
}


function setSkillsNotifier(fn) { notifySkillsUpdated = fn || (() => {}); }
module.exports = {
  skillsCache: () => skillsCache,
  loadBundledSkills, scanSkills, loadCustomSkills, saveCustomSkills,
  importLocalSkillFolder, persistChatSkill, refreshGithubSkills,
  scanPrompts, seedPrompts, setSkillsNotifier, toSkillRecord,
};
