const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
// 锁定 userData 目录名：品牌改名（Skill酒馆）后配置/对话/技能数据仍落原目录，不丢数据
app.setName('codeming');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const ghSkills = require('./github-skills.js');
const customSkills = require('./custom-skills.js');
const feishu = require('./feishu.js');
const browserAutomation = require('./browser-automation.js');

const BUNDLED_PROMPTS = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'prompts') : path.join(__dirname, 'prompts');
// 内置技能目录：随安装包一起分发（extraResources），不依赖联网下载
const BUNDLED_SKILLS_DIR = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'skills') : path.join(__dirname, 'skills');
const PROMPTS_DIR = () => path.join(app.getPath('userData'), 'prompts');
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const MEMORY_FILE = () => path.join(app.getPath('userData'), 'memory.md');
const LOG_FILE = () => path.join(app.getPath('userData'), 'log.txt');

function log(line) {
  try {
    fs.appendFileSync(LOG_FILE(), '[' + new Date().toISOString() + '] ' + line + '\n');
  } catch {}
}

const DEFAULT_CONFIG = {
  provider: 'deepseek',
  baseURL: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  temperature: 0.6,
  customInstructions: '', // 用户自定义指令（注入系统提示，类似 AGENTS.md/SYSTEM.md）
  // 技能源：默认技能内置在安装包里（skills/ 目录），离线可用
  skills: {
    // 是否额外从 GitHub 仓库同步技能（默认关闭，改成 true 才联网拉取）
    fetchFromGithub: false,
    repos: [{ repo: 'anthropics/skills', subDir: 'skills' }],
    cacheTtlMs: 10 * 60 * 1000, // 开启联网同步时，10 分钟内重复打开用缓存
  },
  // 官方算力（积分结算）：默认开启，用户无需自备 Key；不想付费可切「自备 Key」
  relay: {
    enabled: true, // 默认用官方算力
    baseURL: '', // 中转 API 地址（OpenAI 兼容），由 relay.default.json 预填
    apiKey: '', // 中转 Key（运营方内置，用户不可见）
    model: '', // 中转模型
    tokensPerPoint: 5000, // 1 积分 ≈ 多少 token
    balance: 200, // 展示用积分余额（真实余额以后端为准）
    rechargeUrl: 'https://aigcbox.com.cn/smarterai', // 充值入口
  },
  // 飞书连接器：用户自建应用的凭据（设置页绑定）
  feishu: {
    appId: '',
    appSecret: '',
  },
};

const PROVIDERS = {
  deepseek: { label: 'DeepSeek', baseURL: 'https://api.deepseek.com', model: 'deepseek-flash' },
  qwen: { label: '通义千问', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  openai: { label: 'OpenAI', baseURL: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { label: '自定义', baseURL: '', model: '' },
};

let win = null;
let busy = false;
let abortCtrl = null;

// ---------------- config ----------------
// 运营方把中转地址/Key 写在 relay.default.json 里随应用分发，用户首次启动即默认走官方算力
function loadRelayDefaults() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'relay.default.json'), 'utf8'));
  } catch {
    return {};
  }
}

function loadConfig() {
  const base = {
    ...DEFAULT_CONFIG,
    relay: { ...DEFAULT_CONFIG.relay, ...loadRelayDefaults() },
  };
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    return {
      ...base,
      ...saved,
      relay: { ...base.relay, ...(saved.relay || {}) },
      skills: { ...base.skills, ...(saved.skills || {}) },
      feishu: { ...base.feishu, ...(saved.feishu || {}) },
    };
  } catch {
    return base;
  }
}

function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(cfg, null, 2));
}

// 官方中转开启时，优先用中转配置；否则用自备 Key
function effectiveConfig(cfg) {
  const r = cfg.relay || {};
  if (r.enabled && r.baseURL && r.apiKey) {
    return {
      baseURL: r.baseURL,
      apiKey: r.apiKey,
      model: r.model,
      temperature: cfg.temperature,
    };
  }
  return { baseURL: cfg.baseURL, apiKey: cfg.apiKey, model: cfg.model, temperature: cfg.temperature };
}

// 邀请码是否已激活（无邀请码配置 = 不设门槛）
function relayActivated(cfg) {
  const r = cfg.relay || {};
  const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes : [];
  if (!codes.length) return true;
  return !!r.activated;
}

// ---------------- skills（内置优先，GitHub 可选） ----------------
// 默认技能来自安装包内置的 skills/ 目录（离线可用，不联网）。
// config.skills.fetchFromGithub = true 时才额外从 GitHub 仓库同步（默认关闭）。
const SKILLS_CACHE_FILE = () => path.join(app.getPath('userData'), 'github-skills-cache.json');

let skillsCache = { skills: [], fetchedAt: 0, repos: [], source: 'bundled' };
let skillsLoading = null; // 进行中的 Promise，防并发重复拉取

// 扫描内置技能目录：一层子目录里的 SKILL.md，走同一套 frontmatter 解析
function loadBundledSkills() {
  const dir = BUNDLED_SKILLS_DIR();
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    log('内置技能目录读取失败: ' + dir + ' | ' + e.message);
    skillsCache = { skills: [], fetchedAt: Date.now(), repos: [], source: 'bundled' };
    return [];
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mdPath = path.join(dir, ent.name, 'SKILL.md');
    let md;
    try {
      md = fs.readFileSync(mdPath, 'utf8');
    } catch {
      continue; // 无 SKILL.md 的目录跳过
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
        repo: '', // 内置技能不属于任何 GitHub 仓库
        bundled: true,
        stars: undefined,
        starsText: '',
      });
    } catch (e) {
      log('内置技能解析失败: ' + ent.name + ' | ' + e.message);
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  skillsCache = { skills: out, fetchedAt: Date.now(), repos: [], source: 'bundled' };
  log('内置技能载入: ' + out.length + ' 个（' + dir + '）');
  return out;
}

function loadSkillsDiskCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(SKILLS_CACHE_FILE(), 'utf8'));
    if (raw && Array.isArray(raw.skills)) {
      skillsCache = { skills: raw.skills, fetchedAt: raw.fetchedAt || 0, repos: raw.repos || [] };
      log('技能磁盘缓存载入: ' + skillsCache.skills.length + ' 个');
    }
  } catch {
    /* 无缓存或损坏，忽略 */
  }
}

function saveSkillsDiskCache() {
  try {
    fs.writeFileSync(SKILLS_CACHE_FILE(), JSON.stringify(skillsCache), 'utf8');
  } catch (e) {
    log('技能缓存写入失败: ' + e.message);
  }
}

// 同步获取当前技能列表（chat 流程用）：默认技能（内置）+ 本地导入技能
function scanSkills() {
  return mergeCustomSkills(skillsCache.skills);
}

// ---------------- 本地导入技能 ----------------
const CUSTOM_SKILLS_FILE = () => path.join(app.getPath('userData'), 'custom-skills.json');

function loadCustomSkills() {
  try {
    const raw = JSON.parse(fs.readFileSync(CUSTOM_SKILLS_FILE(), 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveCustomSkills(list) {
  try {
    fs.writeFileSync(CUSTOM_SKILLS_FILE(), JSON.stringify(list, null, 1), 'utf8');
  } catch (e) {
    log('自定义技能写入失败: ' + e.message);
  }
}

// 落盘技能 → 与内置技能同构（use_skill/激活气泡/渲染全兼容），custom:true 标记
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
    starsText: '',
    createdAt: c.createdAt,
    updatedAt: c.updatedAt || c.createdAt,
  };
}

function mergeCustomSkills(ghList) {
  const customs = loadCustomSkills().map(toSkillRecord);
  // 自定义在前（用户刚建的应该显眼），GitHub 在后
  return [...customs, ...(ghList || [])];
}

function notifySkillsUpdated() {
  if (win && !win.isDestroyed()) win.webContents.send('skills:updated', scanSkills().length);
}

// ---------------- 本地文件夹导入技能 ----------------
// 扫描目录：一层子目录内的 SKILL.md（标准 Agent Skills 结构），也认根目录直接的 SKILL.md
// 解析走 github-skills.parseSkillMd（frontmatter name/description + 正文），source:'local'
function scanLocalSkillDir(dirPath) {
  const found = []; // { dirName, md, path }
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (e) {
    return { ok: false, message: '无法读取目录: ' + (e.message || e), entries: found };
  }
  // 根目录本身就是单个技能（有 SKILL.md）
  const rootMd = path.join(dirPath, 'SKILL.md');
  if (fs.existsSync(rootMd)) {
    try {
      found.push({ dirName: path.basename(dirPath), md: fs.readFileSync(rootMd, 'utf8'), path: rootMd });
    } catch { /* 读取失败跳过 */ }
  }
  // 一层子目录：每个含 SKILL.md 的目录是一个技能
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const mdPath = path.join(dirPath, ent.name, 'SKILL.md');
    try {
      if (fs.existsSync(mdPath)) {
        found.push({ dirName: ent.name, md: fs.readFileSync(mdPath, 'utf8'), path: mdPath });
      }
    } catch { /* 单个失败不影响其余 */ }
  }
  return { ok: true, entries: found };
}

// 导入一个本地文件夹：扫描 → 解析 → 去重（同名跳过）→ 落盘 → 实时刷新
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
    const rec = { id, ...v.skill };
    imported.push(rec);
    existingNames.add(v.skill.name.toLowerCase());
  }
  if (imported.length) {
    list.push(...imported);
    saveCustomSkills(list);
    log('本地导入技能 ' + imported.length + ' 个: ' + imported.map((s) => s.name).join(', ') + ' ← ' + dirPath);
    notifySkillsUpdated();
  }
  return {
    ok: imported.length > 0 || (!failed.length && skipped.length > 0),
    imported: imported.map((s) => s.name),
    skipped,
    failed,
    count: imported.length,
    message: '导入 ' + imported.length + ' 个技能' +
      (skipped.length ? '，跳过同名 ' + skipped.length + ' 个（' + skipped.join('、') + '）' : '') +
      (failed.length ? '，失败 ' + failed.length + ' 个（' + failed.join('；') + '）' : ''),
  };
}

// ---------------- 对话中生成的技能（保存 / 更新 / 归纳） ----------------
// 模型在对话里总结出可复用流程 → 落盘到「我的技能」，按 category 归纳
// input: { name, zhName, description, whenToUse, body, category }；editId 有值则为更新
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
    log('更新技能: ' + rec.name + '（分类 ' + (rec.category || '未分类') + '）');
    notifySkillsUpdated();
    return { ok: true, skill: toSkillRecord(rec), updated: true };
  }
  const id = customSkills.makeId(v.skill.name, existing.map((s) => s.id), now);
  const rec = { id, ...v.skill, createdAt: now, updatedAt: now };
  list.push(rec);
  saveCustomSkills(list);
  log('对话生成技能: ' + rec.name + '（分类 ' + (rec.category || '未分类') + '）');
  notifySkillsUpdated();
  return { ok: true, skill: toSkillRecord(rec) };
}

function skillReposFromConfig(cfg) {
  const list = cfg && cfg.skills && Array.isArray(cfg.skills.repos) ? cfg.skills.repos : null;
  return list && list.length ? list : DEFAULT_CONFIG.skills.repos;
}

// 异步从 GitHub 刷新技能（force=true 跳过 TTL）
async function refreshGithubSkills(force) {
  const cfg = loadConfig();
  const repos = skillReposFromConfig(cfg);
  const ttl = (cfg.skills && cfg.skills.cacheTtlMs) || DEFAULT_CONFIG.skills.cacheTtlMs;
  if (!force && skillsCache.skills.length && Date.now() - skillsCache.fetchedAt < ttl) {
    return skillsCache.skills;
  }
  if (skillsLoading) return skillsLoading;

  skillsLoading = (async () => {
    try {
      // 磁盘缓存里每个仓库的 star，作为 API 限流时的降级兜底
      const starFallback = {};
      for (const s of skillsCache.skills) {
        if (s.repo && s.stars != null && starFallback[s.repo] == null) starFallback[s.repo] = s.stars;
      }
      log('开始从 GitHub 拉取技能: ' + repos.map((r) => r.repo).join(', '));
      const skills = await ghSkills.fetchAllSkills(repos, {
        starFallback,
        onError: (repo, e) => log('仓库拉取失败 ' + repo + ': ' + e.message),
      });
      // 以现有缓存为底按 id 合并：降级源（jsDelivr）可能不全，不能覆盖丢失已有技能
      const byId = new Map();
      for (const s of skillsCache.skills) byId.set(s.id, s);
      for (const s of skills) byId.set(s.id, s); // 新数据覆盖同 id
      // 同名跨仓库去重：保留 star 更高的来源
      const byName = new Map();
      for (const s of byId.values()) {
        const prev = byName.get(s.name);
        if (!prev || (s.stars || 0) > (prev.stars || 0)) byName.set(s.name, s);
      }
      const merged = [...byName.values()].sort(
        (a, b) => (b.stars || 0) - (a.stars || 0) || a.name.localeCompare(b.name)
      );
      if (skills.length || merged.length) {
        skillsCache = { skills: merged, fetchedAt: Date.now(), repos: repos.map((r) => r.repo) };
        saveSkillsDiskCache();
        const top = merged[0];
        log('GitHub 技能刷新完成: 拉到 ' + skills.length + ' 个，合并后 ' + merged.length + ' 个' +
          (top && top.stars ? '，最高 star=' + ghSkills.formatStars(top.stars) : '') +
          (skills.length && skills.length < merged.length ? '（含缓存补全）' : ''));
        if (win && !win.isDestroyed()) win.webContents.send('skills:updated', scanSkills().length);
      } else {
        log('GitHub 返回 0 个技能，保留现有缓存');
      }
      return skillsCache.skills;
    } catch (e) {
      log('GitHub 技能刷新失败: ' + e.message);
      return skillsCache.skills; // 失败保留旧缓存
    } finally {
      skillsLoading = null;
    }
  })();
  return skillsLoading;
}

// 启动时：载入安装包内置技能（离线可用，不联网）；仅当显式开启时才后台同步 GitHub
function seedSkills() {
  loadBundledSkills();
  const cfg = loadConfig();
  if (cfg.skills && cfg.skills.fetchFromGithub) {
    refreshGithubSkills(false).catch((e) => log('seedSkills 异常: ' + e.message));
  }
}

// ---------------- prompts ----------------
function scanPrompts() {
  const dir = PROMPTS_DIR();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
    .map((d) => {
      try {
        return {
          name: d.name.replace(/\.md$/, ''),
          content: fs.readFileSync(path.join(dir, d.name), 'utf8').trim(),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function seedPrompts() {
  const src = BUNDLED_PROMPTS();
  const target = PROMPTS_DIR();
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(target, { recursive: true });
  for (const d of fs.readdirSync(src, { withFileTypes: true })) {
    if (!d.isFile() || !d.name.endsWith('.md')) continue;
    const to = path.join(target, d.name);
    if (!fs.existsSync(to)) {
      fs.copyFileSync(path.join(src, d.name), to);
    }
  }
}

// ---------------- memory ----------------
function loadMemory() {
  try {
    return fs.readFileSync(MEMORY_FILE(), 'utf8').trim();
  } catch {
    return '';
  }
}

function saveMemory(content) {
  fs.mkdirSync(path.dirname(MEMORY_FILE()), { recursive: true });
  fs.writeFileSync(MEMORY_FILE(), String(content || '').trim() + '\n', 'utf8');
}

function appendMemory(line) {
  const cur = loadMemory();
  const entry = String(line || '').trim();
  if (!entry) return;
  saveMemory(cur ? cur + '\n' + entry : entry);
}

// ---------------- 本地工具执行 ----------------
// 实际工具逻辑在 tools.js（纯模块、可单测）；这里只注入 Electron 能力：
// 打开网址用 shell.openExternal，删除确认用真实弹窗。
const tools = require('./tools.js');

// 向渲染层步骤面板发一条提示（弹窗等待期间让用户知道发生了什么）
function sendStep(step) {
  try {
    if (win && !win.isDestroyed()) win.webContents.send('chat:step', step);
  } catch {}
}

// 删除类操作的统一确认弹窗。返回 true 表示用户同意。
// 无窗口（无头/测试）时一律返回 false，安全优先。
async function confirmDeletion(message, items) {
  const list = items.length ? items.slice(0, 30) : [];
  const more = items.length > 30 ? '\n…等共 ' + items.length + ' 项' : '';
  const detail = (list.length ? list.join('\n') + more : '(见上)') + '\n\n将从原位置移除，可在回收站还原。';
  const parent = win && !win.isDestroyed() ? win : BrowserWindow.getAllWindows()[0] || null;
  if (!parent) return false;
  sendStep({
    stepId: 'confirm-delete',
    kind: 'tool',
    title: '等待确认删除',
    detail: list.join('\n') || message,
    running: true,
  });
  const r = await dialog.showMessageBox(parent, {
    type: 'warning',
    title: '确认删除',
    message: message,
    detail: detail,
    buttons: ['移到回收站', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  const ok = r.response === 0;
  sendStep({
    stepId: 'confirm-delete',
    kind: ok ? 'tool' : 'error',
    title: ok ? '已确认删除' : '已取消删除',
    detail: ok ? '用户同意移到回收站' : '用户取消，不执行删除',
    ok,
    running: false,
  });
  return ok;
}

// 确认删除命令执行（run_command 命中删除动词时用）
async function confirmDeleteCommand(cmd) {
  const parent = win && !win.isDestroyed() ? win : BrowserWindow.getAllWindows()[0] || null;
  if (!parent) return false;
  sendStep({
    stepId: 'confirm-cmd',
    kind: 'bash',
    title: '等待确认删除命令',
    detail: cmd,
    running: true,
  });
  const r = await dialog.showMessageBox(parent, {
    type: 'warning',
    title: '确认删除',
    message: '模型想执行一条含删除语义的命令，是否允许？',
    detail: cmd + '\n\n建议改用「删除到回收站」，该命令可能不可恢复。',
    buttons: ['允许执行', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  const ok = r.response === 0;
  sendStep({
    stepId: 'confirm-cmd',
    kind: ok ? 'bash' : 'error',
    title: ok ? '已确认删除命令' : '已取消删除命令',
    detail: cmd,
    ok,
    running: false,
  });
  return ok;
}

// 委托 tools.js 执行；这里只注入 Electron 侧能力与真实确认弹窗。
// 删除必须经确认：confirmDelete / confirmDeleteCommand 未提供时 tools.js 一律按「不确认」处理。
async function executeTool(name, args, opts = {}) {
  const cfg = loadConfig();
  const fsCfg = cfg.feishu || {};
  return tools.executeTool(name, args, {
    ...opts,
    confirmDelete: opts.confirmDelete || confirmDeletion,
    confirmDeleteCommand: opts.confirmDeleteCommand || confirmDeleteCommand,
    openExternal: (url) => shell.openExternal(url),
    feishu: { appId: fsCfg.appId || '', appSecret: fsCfg.appSecret || '' },
    // 个人文件库：把当前配置传给 kb 模块（目录解析 + 索引）
    kbCfg: cfg,
    // 对话中生成技能：真实落盘到「我的技能」+ 左侧实时刷新
    persistSkill: (input) => persistChatSkill(input, null),
    log,
  });
}

// ---------------- pi 工具事件摘要 ----------------
// pi 模式输出约束（pi 无系统提示注入点，随每条 prompt 前置）
const PI_OUTPUT_RULES = '【输出要求，最高优先级】回答务必简洁，直接给结论和必要信息，不要铺垫、寒暄、复述问题或长篇大论；全程禁止使用任何 emoji 或表情/图形图标，只用纯文字。凡需要图标/logo 的场合一律用线条风格 SVG 绘制（stroke 描边、viewBox 24x24、stroke-width 1.6、圆头圆角、单色 currentColor），严禁文字 logo（名字首字母图标）、严禁 emoji、严禁位图。' +
  '【执行准则】自主执行不要审批：直接动手做完，不要反问「是否需要我…」或等用户确认，默认已获授权。遇到问题自己换工具、换参数、换思路多轮尝试，尽力解决，不要把问题抛回用户；减少提问，增加运行和实验，直接给结果。只在缺凭据或关键歧义无法推断时才简短提问，一次问清全部。' +
  '【唯一例外：删除必须确认】删除文件或目录前必须先向用户确认，得到明确同意后才执行；不要先斩后奏。其他不可逆操作（如覆盖文件）先备份再执行并说明备份位置。';

// pi 的工具名（read/write/bash/edit/...）映射成中文标签
const PI_TOOL_LABELS = {
  read: '读文件',
  write: '写文件',
  edit: '改文件',
  bash: '执行命令',
  shell: '执行命令',
  glob: '匹配文件',
  grep: '搜索内容',
  ls: '列目录',
  list_directory: '列目录',
  todo: '更新待办',
  task: '子任务',
};

function piToolLabel(name) {
  if (!name) return '工具';
  return PI_TOOL_LABELS[name] || PI_TOOL_LABELS[String(name).toLowerCase()] || String(name);
}

// pi 工具入参 -> 一行摘要
function summarizePiArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  const parts = [];
  if (args.path) parts.push(String(args.path));
  if (args.file_path) parts.push(String(args.file_path));
  if (args.command) parts.push('$ ' + String(args.command));
  if (args.cmd) parts.push('$ ' + String(args.cmd));
  if (args.pattern) parts.push('模式：' + String(args.pattern));
  if (args.content !== undefined) parts.push('内容 ' + String(args.content).length + ' 字');
  if (!parts.length) {
    for (const k of Object.keys(args)) {
      if (k === 'path' || k === 'file_path' || k === 'command') continue;
      parts.push(k + '=' + String(args[k]).slice(0, 40));
    }
  }
  return parts.join('  ·  ').slice(0, 160);
}

// pi 工具结果 -> 一行摘要
function summarizePiResult(result, max = 160) {
  let s = '';
  if (result == null) s = '';
  else if (typeof result === 'string') s = result;
  else if (result.content && typeof result.content === 'string') s = result.content;
  else { try { s = JSON.stringify(result); } catch { s = String(result); } }
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '(无输出)';
  return s.length > max ? s.slice(0, max) + ' …' : s;
}

// ---------------- llm ----------------
const { requestLLM, runChat } = require('./llm.js');
const kb = require('./kb.js');
const vaultMod = require('./vault.js');

// vault IPC 统一错误包装（未解锁/密码错 → {error} 而不是抛异常）
function wrapVault(fn) {
  try {
    return fn();
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

// RPC 客户端（懒启动）
let rpcClient = null;
function getRpcClient() {
  if (rpcClient && !rpcClient.proc?.killed) return rpcClient;
  const { PiRpcClient } = require('./pi-client.js');
  // 优先 PI_BIN 环境变量，再找默认路径
  rpcClient = new PiRpcClient({ args: ['--mode', 'rpc', '--no-session'] });
  rpcClient.start();
  return rpcClient;
}

// ---------------- ipc ----------------
function registerIpc() {
  ipcMain.handle('config:get', () => ({ config: loadConfig(), providers: PROVIDERS }));
  ipcMain.handle('config:set', (_e, cfg) => {
    const existing = loadConfig();
    const merged = {
      ...existing,
      ...cfg,
      relay: { ...(existing.relay || {}), ...(cfg.relay || {}) },
      feishu: { ...(existing.feishu || {}), ...(cfg.feishu || {}) },
    };
    saveConfig(merged);
    return true;
  });
  ipcMain.handle('skills:list', () => scanSkills());
  // 手动刷新：重扫安装包内置技能目录；开启联网同步时同时拉 GitHub
  ipcMain.handle('skills:refresh', async () => {
    loadBundledSkills();
    const cfg = loadConfig();
    if (cfg.skills && cfg.skills.fetchFromGithub) await refreshGithubSkills(true);
    return scanSkills();
  });
  // 技能源信息（内置/联网、条数、更新时间），渲染层展示用
  ipcMain.handle('skills:source', () => ({
    source: skillsCache.source || 'bundled',
    repos: skillsCache.repos,
    fetchedAt: skillsCache.fetchedAt,
    count: skillsCache.skills.length,
    customCount: loadCustomSkills().length,
  }));

  // ---- 技能：列表 / 保存 / 删除 / 导入 ----
  ipcMain.handle('skills:custom-list', () => loadCustomSkills());

  // 保存技能（管理面板新建/编辑；对话生成的技能也走这里）
  ipcMain.handle('skills:skill-save', (_e, input, editId) => persistChatSkill(input, editId || null));

  // 现有分类名（管理面板下拉联想）
  ipcMain.handle('skills:categories', () => customSkills.listCategories(scanSkills()));

  // 删除技能（本地导入 / 对话生成的）
  ipcMain.handle('skills:custom-delete', (_e, id) => {
    const list = loadCustomSkills();
    const next = list.filter((c) => c.id !== id);
    if (next.length === list.length) return { ok: false, message: '未找到该技能' };
    saveCustomSkills(next);
    log('删除技能: ' + id);
    notifySkillsUpdated();
    return { ok: true };
  });

  // 本地导入：弹目录选择框 → 扫描 SKILL.md → 落盘 source:'local'
  ipcMain.handle('skills:local-import', async () => {
    if (!win) return { ok: false, message: '窗口未就绪' };
    const r = await dialog.showOpenDialog(win, {
      title: '选择包含技能的本地文件夹（SKILL.md）',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
    return importLocalSkillFolder(r.filePaths[0]);
  });

  // 本地导入：指定路径直接导入（测试/命令行场景）
  ipcMain.handle('skills:local-import-path', (_e, dirPath) => {
    const p = String(dirPath || '').trim();
    if (!p) return { ok: false, message: '缺少目录路径' };
    return importLocalSkillFolder(p);
  });

  ipcMain.handle('prompts:list', () => scanPrompts());
  ipcMain.handle('memory:get', () => loadMemory());
  ipcMain.handle('memory:append', (_e, line) => {
    appendMemory(line);
    return loadMemory();
  });
  ipcMain.handle('memory:set', (_e, content) => {
    saveMemory(content);
    return true;
  });

  // 邀请码激活
  ipcMain.handle('relay:activate', (_e, code) => {
    const cfg = loadConfig();
    const r = cfg.relay || {};
    const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes.map((c) => String(c).trim()) : [];
    if (!codes.length) return { ok: true, message: '无需邀请码，官方算力已开放' };
    const input = String(code || '').trim();
    if (!input) return { ok: false, message: '请输入邀请码' };
    if (codes.includes(input)) {
      cfg.relay = { ...r, activated: true, inviteCode: input };
      saveConfig(cfg);
      return { ok: true, message: '激活成功' };
    }
    return { ok: false, message: '邀请码无效' };
  });

  // 对话压缩（Compaction）
  ipcMain.handle('chat:compact', async (_e, messages) => {
    const cfg = loadConfig();
    const eff = effectiveConfig(cfg);
    if (!eff.apiKey) return { ok: false, message: '未配置模型' };
    const msgs = [
      {
        role: 'system',
        content: '你是对话压缩助手。把下面的对话压缩成一份简洁摘要，保留关键人物、决策、待办事项和重要数字。输出纯文本，不超过 300 字，不要用标题。',
      },
      ...(Array.isArray(messages) ? messages : []),
    ];
    try {
      const res = await requestLLM(msgs, { ...eff, temperature: 0.2 }, false);
      const data = await res.json();
      const content = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      return { ok: true, summary: content };
    } catch (e) {
      return { ok: false, message: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('shell:open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
    return true;
  });

  // 导出对话为 Markdown / HTML
  ipcMain.handle('export:save', async (_e, content) => {
    const fmt = content && content.format === 'html' ? 'html' : 'md';
    const text = String(content && content.text || '');
    const ext = fmt === 'html' ? 'html' : 'md';
    const res = await dialog.showSaveDialog(win, {
      title: '导出对话',
      defaultPath: path.join(
        app.getPath('documents'),
        'SkillTavern-' + new Date().toISOString().slice(0, 10) + '.' + ext
      ),
      filters: [{ name: fmt.toUpperCase(), extensions: [ext] }],
    });
    if (res.canceled || !res.filePath) return false;
    fs.writeFileSync(res.filePath, text, 'utf8');
    return true;
  });

  // 测试连接：用当前配置发一条最小请求，验证地址/Key/模型是否可用
  ipcMain.handle('config:test', async () => {
    const cfg = loadConfig();
    const eff = effectiveConfig(cfg);
    if (!eff.apiKey) return { ok: false, message: '请先填写 API Key（或开启官方中转并填中转 Key）' };
    try {
      const res = await requestLLM(
        [{ role: 'user', content: '你好' }],
        { ...eff, temperature: 0 },
        false
      );
      const data = await res.json();
      if (data.choices && data.choices[0]) {
        return { ok: true, message: '连接成功，模型正常响应' };
      }
      return { ok: false, message: '返回格式异常：' + JSON.stringify(data).slice(0, 200) };
    } catch (err) {
      return { ok: false, message: String(err && err.message ? err.message : err) };
    }
  });

  // ---- 飞书连接器 ----
  // 读取绑定状态（Secret 打码返回，前端只展示是否已绑定）
  ipcMain.handle('feishu:get', () => {
    const f = loadConfig().feishu || {};
    return { bound: !!(f.appId && f.appSecret), appId: f.appId || '' };
  });

  // 保存绑定（App ID + App Secret 写入 config.json；Secret 留空 = 保持已存值）
  ipcMain.handle('feishu:save', (_e, creds) => {
    const cfg = loadConfig();
    const old = cfg.feishu || {};
    const appId = String((creds && creds.appId) || '').trim();
    const secret = String((creds && creds.appSecret) || '').trim();
    cfg.feishu = {
      appId: appId || old.appId || '',
      appSecret: secret || old.appSecret || '',
    };
    saveConfig(cfg);
    feishu._clearTokenCache();
    log('飞书绑定已保存: appId=' + (cfg.feishu.appId || '(空)'));
    return { ok: !!(cfg.feishu.appId && cfg.feishu.appSecret) };
  });

  // 解绑
  ipcMain.handle('feishu:unbind', () => {
    const cfg = loadConfig();
    cfg.feishu = { appId: '', appSecret: '' };
    saveConfig(cfg);
    feishu._clearTokenCache();
    log('飞书已解绑');
    return { ok: true };
  });

  // 测试连接（真实调飞书 API 拿 token）
  ipcMain.handle('feishu:test', async (_e, creds) => {
    const cfg = loadConfig();
    const f = cfg.feishu || {};
    const appId = String((creds && creds.appId) || f.appId || '').trim();
    const appSecret = String((creds && creds.appSecret) || f.appSecret || '').trim();
    const r = await feishu.testConnection(appId, appSecret);
    log('飞书连接测试: ' + (r.ok ? '成功' : r.message));
    return r;
  });

  // 手动发一条飞书消息（设置页/斜杠指令用）
  ipcMain.handle('feishu:send', async (_e, msg) => {
    const f = loadConfig().feishu || {};
    const r = await feishu.sendText(f.appId, f.appSecret, (msg && msg.to) || '', (msg && msg.text) || '');
    log('飞书手动发送: to=' + ((msg && msg.to) || '') + ' -> ' + (r.ok ? '成功' : r.message));
    return r;
  });

  // 手机号/邮箱 → open_id 查询
  ipcMain.handle('feishu:lookup', async (_e, to) => {
    const f = loadConfig().feishu || {};
    return await feishu.resolveUser(f.appId, f.appSecret, String(to || ''));
  });

  // 群列表
  ipcMain.handle('feishu:chats', async () => {
    const f = loadConfig().feishu || {};
    return await feishu.listChats(f.appId, f.appSecret);
  });

  // 本地应用列表（设置页展示可用的 agent/应用）
  ipcMain.handle('apps:list', () => {
    const localApps = require('./local-apps.js');
    return localApps.listLocalApps();
  });

  // ---- 个人文件库 ----
  ipcMain.handle('kb:status', () => kb.status(loadConfig()));
  ipcMain.handle('kb:reindex', () => {
    const idx = kb.getIndex(loadConfig(), { force: true });
    return { ok: true, count: idx.count, dirs: idx.dirs };
  });

  // ---- 个人密码库 ----
  ipcMain.handle('vault:status', () => ({ ...vaultMod.status(), entries: vaultMod.isUnlocked() ? vaultMod.listEntries() : undefined }));
  ipcMain.handle('vault:create', (_e, master) => wrapVault(() => ({ ok: vaultMod.createVault(String(master || '')) })));
  ipcMain.handle('vault:unlock', (_e, master) => wrapVault(() => ({ ok: vaultMod.unlock(String(master || '')) })));
  ipcMain.handle('vault:lock', () => {
    vaultMod.lock();
    return { ok: true };
  });
  ipcMain.handle('vault:add', (_e, entry) => wrapVault(() => ({ ok: true, ...vaultMod.addEntry(entry || {}) })));
  ipcMain.handle('vault:get', (_e, id) => wrapVault(() => ({ password: vaultMod.getSecret(String(id || '')) })));
  ipcMain.handle('vault:delete', (_e, id) => wrapVault(() => ({ ok: vaultMod.deleteEntry(String(id || '')) })));

  // 模式切换：本地 LLM（直连） vs pi 后端
  ipcMain.handle('mode:get', () => {
    const cfg = loadConfig();
    return cfg.mode || 'local';
  });
  ipcMain.handle('mode:set', (_e, mode) => {
    const cfg = loadConfig();
    cfg.mode = mode === 'pi' ? 'pi' : 'local';
    saveConfig(cfg);
    if (mode !== 'pi' && rpcClient) { try { rpcClient.stop(); } catch {} rpcClient = null; }
    return cfg.mode;
  });

  // pi RPC 发送消息
  ipcMain.on('pi:chat', async (e, messages) => {
    let cli;
    try {
      cli = getRpcClient();
    } catch (err) {
      e.sender.send('chat:error', '启动 pi 失败：' + String(err && err.message ? err.message : err));
      return;
    }
    // 记录每个 toolCallId 的开始时间，结束时算耗时
    const toolStart = new Map();
    let piStepSeq = 0;
    const off = cli.on((ev) => {
      if (!ev || !ev.type) return;
      if (ev.type === 'message_update') {
        const ame = ev.assistantMessageEvent;
        if (ame && ame.type === 'text_delta' && ame.delta) e.sender.send('chat:chunk', ame.delta);
        else if (ame && ame.type === 'thinking_delta' && ame.delta) e.sender.send('chat:step', { kind: 'thinking', title: '思考中', detail: summarizePiResult(ame.delta, 80) });
        else if (ame && ame.type === 'toolcall_start' && ame.toolName) {
          // 模型决定调用工具（声明阶段，真正执行在 tool_execution_*）
        }
        if (ev.usage && ev.usage.totalTokens) e.sender.send('chat:usage', { tokens: ev.usage.totalTokens });
      } else if (ev.type === 'tool_execution_start') {
        const id = ev.toolCallId || ('pi' + (++piStepSeq));
        toolStart.set(id, Date.now());
        e.sender.send('chat:skill', ev.toolName);
        e.sender.send('chat:step', {
          stepId: id,
          kind: ev.toolName === 'bash' || ev.toolName === 'shell' ? 'bash' : 'tool',
          title: piToolLabel(ev.toolName),
          detail: summarizePiArgs(ev.toolName, ev.args),
          running: true,
        });
      } else if (ev.type === 'tool_execution_end') {
        const id = ev.toolCallId || ('pi' + (++piStepSeq));
        const t0 = toolStart.get(id);
        if (t0) toolStart.delete(id);
        e.sender.send('chat:step', {
          stepId: id,
          kind: ev.toolName === 'bash' || ev.toolName === 'shell' ? 'bash' : 'tool',
          title: piToolLabel(ev.toolName),
          detail: summarizePiResult(ev.result),
          ms: t0 ? Date.now() - t0 : undefined,
          ok: !ev.isError,
          running: false,
        });
      } else if (ev.type === 'bash_execution_update') {
        // bash 实时输出片段
        if (ev.output) e.sender.send('chat:step', { kind: 'bash', title: '命令输出', detail: summarizePiResult(ev.output, 120) });
      } else if (ev.type === 'stderr') {
        e.sender.send('chat:step', { kind: 'stderr', title: 'pi 进程', detail: String(ev.line || '').slice(0, 160) });
      } else if (ev.type === 'agent_end' || ev.type === 'agent_settled') {
        e.sender.send('chat:done');
      }
    });
    try {
      const last = messages[messages.length - 1];
      const raw = last && last.role === 'user' ? String(last.content || '') : '';
      const cmd = { type: 'prompt', message: raw ? PI_OUTPUT_RULES + '\n\n' + raw : raw };
      cli.send(cmd).catch((err) => {
        e.sender.send('chat:error', 'pi 调用失败：' + String(err && err.message ? err.message : err));
      });
    } catch (err) {
      e.sender.send('chat:error', String(err && err.message ? err.message : err));
    }
  });

  ipcMain.on('chat', async (e, messages) => {
    if (busy) return;
    busy = true;
    abortCtrl = new AbortController();
    const cfg = loadConfig();
    if (!skillsCache.skills.length) loadBundledSkills(); // 首聊前确保内置技能已载入
    const skills = scanSkills();
    const eff = { ...effectiveConfig(cfg), signal: abortCtrl.signal };
    const relay = cfg.relay || {};
    const lastMsg = (messages && messages.length && messages[messages.length - 1].content) || '';
    log('收到消息: ' + String(lastMsg).slice(0, 40) + ' | 模型=' + (eff.model || '(空)') + ' | base=' + (eff.baseURL || '(空)'));
    const send = (type, payload) => {
      if (type === 'chunk') e.sender.send('chat:chunk', payload);
      else if (type === 'skill') e.sender.send('chat:skill', payload);
      else if (type === 'memory') e.sender.send('chat:memory', payload);
      else if (type === 'step') e.sender.send('chat:step', payload);
      else if (type === 'usage') {
        const tokensPerPoint = relay.tokensPerPoint || 5000;
        const points = Number((payload.tokens / tokensPerPoint).toFixed(2));
        e.sender.send('chat:usage', {
          tokens: payload.tokens,
          points,
          relayEnabled: !!relay.enabled,
        });
      }
    };
    try {
      if (relay.enabled && !relayActivated(cfg)) {
        throw new Error('请先输入邀请码激活官方算力，或切换到「自备 Key」');
      }
      if (!eff.apiKey) {
        throw new Error(relay.enabled ? '请先在设置中配置官方中转（地址 + Key）' : '请先在设置中填写 API Key');
      }
      // 组装系统提示：自定义指令 + 长期记忆
      const memory = loadMemory();
      const extraParts = [];
      if (cfg.customInstructions && cfg.customInstructions.trim()) {
        extraParts.push('【用户自定义指令】\n' + cfg.customInstructions.trim());
      }
      if (memory) {
        extraParts.push('【长期记忆（跨会话）】\n' + memory);
      }
      const extraInstructions = extraParts.join('\n\n');
      await runChat(messages, eff, skills, send, extraInstructions, appendMemory, executeTool);
      log('回复完成');
      e.sender.send('chat:done');
    } catch (err) {
      const aborted = err && (err.name === 'AbortError' || /abort/i.test(String(err && err.message)));
      if (aborted) e.sender.send('chat:stopped');
      else {
        const msg = String(err && err.message ? err.message : err);
        log('CHAT ERROR: ' + msg);
        e.sender.send('chat:error', msg);
      }
    } finally {
      busy = false;
      abortCtrl = null;
    }
  });

  ipcMain.on('chat:stop', () => {
    if (abortCtrl) abortCtrl.abort();
  });
}

// ---------------- window ----------------
function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    title: 'Skill酒馆',
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => (win = null));
  win.webContents.on('console-message', (_e, ...args) => {
    try {
      let msg = '';
      if (args[0] && typeof args[0] === 'object' && 'message' in args[0]) msg = args[0].message;
      else if (typeof args[1] === 'string') msg = args[1];
      else if (typeof args[0] === 'string') msg = args[0];
      if (msg && /error|fail|undefined|null|not a function|cannot/i.test(msg)) log('[renderer] ' + msg);
    } catch {}
  });
  win.webContents.on('did-fail-load', (_e, code, desc) => log('[renderer] 加载失败 ' + code + ' ' + desc));
  if (process.argv.includes('--dev')) {
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

app.whenReady().then(() => {
  kb.configure({ dataDir: app.getPath('userData') });
  seedSkills();
  seedPrompts();
  registerIpc();
  createWindow();
  const _cfg = loadConfig();
  log('启动: relay.enabled=' + !!(_cfg.relay && _cfg.relay.enabled) + ' baseURL=' + ((_cfg.relay && _cfg.relay.baseURL) || '(空)') + ' model=' + ((_cfg.relay && _cfg.relay.model) || '(空)') + ' activated=' + relayActivated(_cfg) + ' 技能数=' + scanSkills().length);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 退出前关闭受控浏览器，避免残留 Edge/Chrome 进程
app.on('before-quit', (e) => {
  const st = browserAutomation._state();
  if (st.hasBrowser) {
    e.preventDefault();
    browserAutomation.closeBrowser().catch(() => {}).then(() => app.exit(0));
  }
});
