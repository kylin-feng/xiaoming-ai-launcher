// Skill酒馆 · Web 模式服务器 —— npm run serve → http://127.0.0.1:5188
//
// 目标：与 Electron 桌面形态共享同一份 userData（config/skills/memory/custom-skills），
// renderer/ 目录零改动，经 web-shim 在浏览器里跑（preload 的 window.api 由 shim 等价实现）。
// 跨平台：Win 上默认复用 %APPDATA%/codeming，其他平台用 ~/.codeming（可用 CODEMING_HOME 覆盖）。
//
// 与桌面形态的差异（能力对齐表）：
//   - 删除确认：桌面是 Electron 弹窗；Web 通过 SSE confirm-request → 浏览器 confirm() → POST /api/confirm/:id
//   - open_url / export：下沉到浏览器端（新标签打开 / 下载文件），不走服务器
//   - skills:local-import：Web 无目录选择框，由 shim prompt 路径后走 local-import-path
//   - 服务器默认只绑 127.0.0.1；要让局域网访问设 HOST=0.0.0.0（自担风险）
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5188);
const HOST = process.env.HOST || '127.0.0.1';
const USER_DATA =
  process.env.CODEMING_HOME ||
  (process.platform === 'win32'
    ? path.join(os.homedir(), 'AppData', 'Roaming', 'codeming')
    : path.join(os.homedir(), '.codeming'));

const CONFIG_FILE = () => path.join(USER_DATA, 'config.json');
const MEMORY_FILE = () => path.join(USER_DATA, 'memory.md');
const LOG_FILE = () => path.join(USER_DATA, 'log.txt');
const CUSTOM_SKILLS_FILE = () => path.join(USER_DATA, 'custom-skills.json');
const SKILLS_CACHE_FILE = () => path.join(USER_DATA, 'github-skills-cache.json');
const PROMPTS_DIR = () => path.join(USER_DATA, 'prompts');
const BUNDLED_SKILLS_DIR = () => path.join(ROOT, 'skills');
const BUNDLED_PROMPTS_DIR = () => path.join(ROOT, 'prompts');

// 复用桌面形态的纯模块（tools.js 无 Electron 依赖）
const { requestLLM, runChat } = require('../llm.js');
const tools = require('../tools.js');
const ghSkills = require('../github-skills.js');
const customSkills = require('../custom-skills.js');
const feishu = require('../feishu.js');
const kb = require('../kb.js');
const vaultMod = require('../vault.js');

function wrapVault(fn) {
  try {
    return fn();
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

function log(line) {
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.appendFileSync(LOG_FILE(), '[' + new Date().toISOString() + '] [web] ' + line + '\n');
  } catch {}
}

// ---------------- config（与 main.js 保持一致，共享 config.json） ----------------
const DEFAULT_CONFIG = {
  provider: 'deepseek',
  baseURL: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  temperature: 0.6,
  customInstructions: '',
  skills: {
    fetchFromGithub: false,
    repos: [{ repo: 'anthropics/skills', subDir: 'skills' }],
    cacheTtlMs: 10 * 60 * 1000,
  },
  relay: {
    enabled: true,
    baseURL: '',
    apiKey: '',
    model: '',
    tokensPerPoint: 5000,
    balance: 200,
    rechargeUrl: 'https://aigcbox.com.cn/smarterai',
  },
  feishu: { appId: '', appSecret: '' },
};

const PROVIDERS = {
  deepseek: { label: 'DeepSeek', baseURL: 'https://api.deepseek.com', model: 'deepseek-flash' },
  qwen: { label: '通义千问', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  openai: { label: 'OpenAI', baseURL: 'https://www.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { label: '自定义', baseURL: '', model: '' },
};

function loadRelayDefaults() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'relay.default.json'), 'utf8'));
  } catch {
    return {};
  }
}

function loadConfig() {
  const base = { ...DEFAULT_CONFIG, relay: { ...DEFAULT_CONFIG.relay, ...loadRelayDefaults() } };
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

function effectiveConfig(cfg) {
  const r = cfg.relay || {};
  if (r.enabled && r.baseURL && r.apiKey) {
    return { baseURL: r.baseURL, apiKey: r.apiKey, model: r.model, temperature: cfg.temperature };
  }
  return { baseURL: cfg.baseURL, apiKey: cfg.apiKey, model: cfg.model, temperature: cfg.temperature };
}

function relayActivated(cfg) {
  const r = cfg.relay || {};
  const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes : [];
  if (!codes.length) return true;
  return !!r.activated;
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

// ---------------- skills（与桌面同一套数据文件） ----------------
let skillsCache = { skills: [], fetchedAt: 0, repos: [], source: 'bundled' };
let skillsLoading = null;

function loadBundledSkills() {
  const dir = BUNDLED_SKILLS_DIR();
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
function scanSkills() {
  return [...loadCustomSkills().map(toSkillRecord), ...skillsCache.skills];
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

// ---------------- 全局事件通道（skills 更新等，EventSource） ----------------
const globalStreams = new Set();
function broadcastGlobal(evt) {
  for (const s of globalStreams) {
    try {
      s.write('data: ' + JSON.stringify(evt) + '\n\n');
    } catch {}
  }
}
function notifySkillsUpdated() {
  broadcastGlobal({ type: 'skills-updated', count: scanSkills().length });
}

// ---------------- 删除确认（跨进程：SSE 询问 → 浏览器 confirm → 回传） ----------------
const pendingConfirms = new Map();
let confirmSeq = 0;

function confirmViaClient(message, items) {
  const id = 'cf_' + Date.now() + '_' + ++confirmSeq;
  const list = (items || []).slice(0, 30);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingConfirms.delete(id);
      resolve(false);
    }, 120000);
    pendingConfirms.set(id, (ok) => {
      clearTimeout(timer);
      pendingConfirms.delete(id);
      resolve(!!ok);
    });
    broadcastGlobal({ type: 'confirm-request', id, message, items: list });
  });
}

// ---------------- 工具执行注入（等价 main.js 的 executeTool 包装） ----------------
async function executeTool(name, args, opts = {}) {
  const cfg = loadConfig();
  const fsCfg = cfg.feishu || {};
  const sendStep = (step) => currentChat && currentChat.send({ type: 'step', step });
  const confirmDelete = async (message, items) => {
    sendStep({ stepId: 'confirm-delete', kind: 'tool', title: '等待确认删除', detail: (items || []).join('\n') || message, running: true });
    const ok = await confirmViaClient(message, items || []);
    sendStep({ stepId: 'confirm-delete', kind: ok ? 'tool' : 'error', title: ok ? '已确认删除' : '已取消删除', ok, running: false });
    return ok;
  };
  const confirmDeleteCommand = async (cmd) => {
    sendStep({ stepId: 'confirm-cmd', kind: 'bash', title: '等待确认删除命令', detail: cmd, running: true });
    const ok = await confirmViaClient('模型想执行一条含删除语义的命令，是否允许？\n' + cmd, [cmd]);
    sendStep({ stepId: 'confirm-cmd', kind: ok ? 'bash' : 'error', title: ok ? '已确认删除命令' : '已取消删除命令', ok, running: false });
    return ok;
  };
  return tools.executeTool(name, args, {
    ...opts,
    confirmDelete,
    confirmDeleteCommand,
    openExternal: (url) => {
      if (typeof url === 'string' && /^https?:\/\//.test(url)) broadcastGlobal({ type: 'open-url', url });
    },
    feishu: { appId: fsCfg.appId || '', appSecret: fsCfg.appSecret || '' },
    kbCfg: cfg,
    persistSkill: (input) => persistChatSkill(input, null),
    log,
  });
}

// ---------------- 聊天（SSE，事件形态与 preload.onChat 完全一致） ----------------
let busy = false;
let abortCtrl = null;
let currentChat = null; // {send}

async function handleChatStream(req, res, { pi = false } = {}) {
  const messages = await readBody(req).then((b) => b.messages || []);
  if (busy) {
    sseInit(res);
    res.write('data: ' + JSON.stringify({ type: 'error', message: '上一个任务还在执行中' }) + '\n\n');
    res.write('data: ' + JSON.stringify({ type: 'done' }) + '\n\n');
    return res.end();
  }
  busy = true;
  abortCtrl = new AbortController();
  sseInit(res);
  currentChat = { send: (evt) => safeSse(res, evt) };

  const done = () => {
    busy = false;
    abortCtrl = null;
    currentChat = null;
    res.end();
  };

  try {
    if (pi) {
      await runPiChat(messages, currentChat.send);
      currentChat.send({ type: 'done' });
      done();
      return;
    }
    const cfg = loadConfig();
    if (!skillsCache.skills.length) loadBundledSkills();
    const skills = scanSkills();
    const eff = { ...effectiveConfig(cfg), signal: abortCtrl.signal };
    const relay = cfg.relay || {};
    const send = (type, payload) => {
      if (type === 'chunk') currentChat.send({ type: 'chunk', text: payload });
      else if (type === 'skill') currentChat.send({ type: 'skill', name: payload });
      else if (type === 'memory') currentChat.send({ type: 'memory', content: payload });
      else if (type === 'step') currentChat.send({ type: 'step', step: payload });
      else if (type === 'usage') {
        const tokensPerPoint = relay.tokensPerPoint || 5000;
        currentChat.send({
          type: 'usage',
          usage: { tokens: payload.tokens, points: Number((payload.tokens / tokensPerPoint).toFixed(2)), relayEnabled: !!relay.enabled },
        });
      }
    };
    if (relay.enabled && !relayActivated(cfg)) throw new Error('请先输入邀请码激活官方算力，或切换到「自备 Key」');
    if (!eff.apiKey) throw new Error(relay.enabled ? '请先在设置中配置官方中转（地址 + Key）' : '请先在设置中填写 API Key');

    const memory = loadMemory();
    const extraParts = [];
    if (cfg.customInstructions && cfg.customInstructions.trim()) extraParts.push('【用户自定义指令】\n' + cfg.customInstructions.trim());
    if (memory) extraParts.push('【长期记忆（跨会话）】\n' + memory);

    await runChat(messages, eff, skills, send, extraParts.join('\n\n'), appendMemory, executeTool);
    currentChat.send({ type: 'done' });
    done();
  } catch (err) {
    const aborted = err && (err.name === 'AbortError' || /abort/i.test(String(err && err.message)));
    if (aborted) currentChat.send({ type: 'stopped' });
    else currentChat.send({ type: 'error', message: String(err && err.message ? err.message : err) });
    done();
  }
}

// ---------------- pi 模式（PiRpcClient 事件 → SSE） ----------------
const PI_OUTPUT_RULES = '【输出要求，最高优先级】回答务必简洁，直接给结论和必要信息，不要铺垫、寒暄、复述问题或长篇大论；全程禁止使用任何 emoji 或表情/图形图标，只用纯文字。' +
  '【执行准则】自主执行不要审批：直接动手做完，不要反问「是否需要我…」或等用户确认，默认已获授权。遇到问题自己换工具、换参数、换思路多轮尝试，尽力解决。' +
  '【唯一例外：删除必须确认】删除文件或目录前必须先向用户确认，得到明确同意后才执行。';

const PI_TOOL_LABELS = {
  read: '读文件', write: '写文件', edit: '改文件', bash: '执行命令', shell: '执行命令',
  glob: '匹配文件', grep: '搜索内容', ls: '列目录', todo: '更新待办', task: '子任务',
};
const piToolLabel = (n) => PI_TOOL_LABELS[n] || PI_TOOL_LABELS[String(n || '').toLowerCase()] || String(n || '工具');

function summarizePiResult(result, max = 160) {
  let s = '';
  if (result == null) s = '';
  else if (typeof result === 'string') s = result;
  else if (result && typeof result.content === 'string') s = result.content;
  else { try { s = JSON.stringify(result); } catch { s = String(result); } }
  s = String(s).replace(/\s+/g, ' ').trim();
  if (!s) return '(无输出)';
  return s.length > max ? s.slice(0, max) + ' …' : s;
}

let rpcClient = null;
function getRpcClient() {
  if (rpcClient && !rpcClient.proc?.killed) return rpcClient;
  const { PiRpcClient } = require('../pi-client.js');
  rpcClient = new PiRpcClient({ args: ['--mode', 'rpc', '--no-session'] });
  rpcClient.start();
  return rpcClient;
}

function runPiChat(messages, send, done) {
  return new Promise((resolve) => {
    let cli;
    try {
      cli = getRpcClient();
    } catch (err) {
      send({ type: 'error', message: '启动 pi 失败：' + String(err && err.message ? err.message : err) });
      resolve();
      return;
    }
    const toolStart = new Map();
    let piStepSeq = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const off = cli.on((ev) => {
      if (!ev || !ev.type) return;
      if (ev.type === 'message_update') {
        const ame = ev.assistantMessageEvent;
        if (ame && ame.type === 'text_delta' && ame.delta) send({ type: 'chunk', text: ame.delta });
        else if (ame && ame.type === 'thinking_delta' && ame.delta)
          send({ type: 'step', step: { kind: 'thinking', title: '思考中', detail: summarizePiResult(ame.delta, 80) } });
        if (ev.usage && ev.usage.totalTokens) send({ type: 'usage', usage: { tokens: ev.usage.totalTokens } });
      } else if (ev.type === 'tool_execution_start') {
        const id = ev.toolCallId || 'pi' + ++piStepSeq;
        toolStart.set(id, Date.now());
        send({ type: 'skill', name: ev.toolName });
        send({
          type: 'step',
          step: { stepId: id, kind: ev.toolName === 'bash' || ev.toolName === 'shell' ? 'bash' : 'tool', title: piToolLabel(ev.toolName), detail: summarizePiResult(ev.args), running: true },
        });
      } else if (ev.type === 'tool_execution_end') {
        const id = ev.toolCallId || 'pi' + piStepSeq;
        const t0 = toolStart.get(id);
        if (t0) toolStart.delete(id);
        send({
          type: 'step',
          step: { stepId: id, kind: ev.toolName === 'bash' || ev.toolName === 'shell' ? 'bash' : 'tool', title: piToolLabel(ev.toolName), detail: summarizePiResult(ev.result), ms: t0 ? Date.now() - t0 : undefined, ok: !ev.isError, running: false },
        });
      } else if (ev.type === 'bash_execution_update') {
        if (ev.output) send({ type: 'step', step: { kind: 'bash', title: '命令输出', detail: summarizePiResult(ev.output, 120) } });
      } else if (ev.type === 'agent_end' || ev.type === 'agent_settled') {
        finish();
      }
    });
    const last = messages[messages.length - 1];
    const raw = last && last.role === 'user' ? String(last.content || '') : '';
    cli.send({ type: 'prompt', message: raw ? PI_OUTPUT_RULES + '\n\n' + raw : raw }).catch((err) => {
      send({ type: 'error', message: 'pi 调用失败：' + String(err && err.message ? err.message : err) });
      finish();
    });
    // 10 分钟兜底，防止 pi 挂起占住 busy
    setTimeout(finish, 10 * 60 * 1000).unref();
  });
}

// ---------------- invoke 处理器表（与 ipcMain.handle 一一对应） ----------------
const HANDLERS = {
  'config:get': () => ({ config: loadConfig(), providers: PROVIDERS }),
  'config:set': (cfg) => {
    const existing = loadConfig();
    saveConfig({
      ...existing,
      ...cfg,
      relay: { ...(existing.relay || {}), ...(cfg.relay || {}) },
      feishu: { ...(existing.feishu || {}), ...(cfg.feishu || {}) },
    });
    return true;
  },
  'config:test': async () => {
    const cfg = loadConfig();
    const eff = effectiveConfig(cfg);
    if (!eff.apiKey) return { ok: false, message: '请先填写 API Key（或开启官方中转并填中转 Key）' };
    try {
      const res = await requestLLM([{ role: 'user', content: '你好' }], { ...eff, temperature: 0 }, false);
      const data = await res.json();
      if (data.choices && data.choices[0]) return { ok: true, message: '连接成功，模型正常响应' };
      return { ok: false, message: '返回格式异常：' + JSON.stringify(data).slice(0, 200) };
    } catch (err) {
      return { ok: false, message: String(err && err.message ? err.message : err) };
    }
  },
  'skills:list': () => scanSkills(),
  'skills:refresh': async () => {
    loadBundledSkills();
    const cfg = loadConfig();
    if (cfg.skills && cfg.skills.fetchFromGithub) await refreshGithubSkills(true);
    return scanSkills();
  },
  'skills:source': () => ({
    source: skillsCache.source || 'bundled',
    repos: skillsCache.repos,
    fetchedAt: skillsCache.fetchedAt,
    count: skillsCache.skills.length,
    customCount: loadCustomSkills().length,
  }),
  'skills:custom-list': () => loadCustomSkills(),
  'skills:skill-save': (input, editId) => persistChatSkill(input, editId || null),
  'skills:categories': () => customSkills.listCategories(scanSkills()),
  'skills:custom-delete': (id) => {
    const list = loadCustomSkills();
    const next = list.filter((c) => c.id !== id);
    if (next.length === list.length) return { ok: false, message: '未找到该技能' };
    saveCustomSkills(next);
    notifySkillsUpdated();
    return { ok: true };
  },
  // Web 模式没有目录选择框；shim 会 prompt 路径后调 local-import-path
  'skills:local-import': () => ({ ok: false, message: 'Web 模式请在弹出的输入框里填写技能文件夹路径' }),
  'skills:local-import-path': (dirPath) => {
    const p = String(dirPath || '').trim();
    if (!p) return { ok: false, message: '缺少目录路径' };
    return importLocalSkillFolder(p);
  },
  'prompts:list': () => scanPrompts(),
  'memory:get': () => loadMemory(),
  'memory:append': (line) => {
    appendMemory(line);
    return loadMemory();
  },
  'memory:set': (content) => {
    saveMemory(content);
    return true;
  },
  'relay:activate': (code) => {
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
  },
  'chat:compact': async (messages) => {
    const cfg = loadConfig();
    const eff = effectiveConfig(cfg);
    if (!eff.apiKey) return { ok: false, message: '未配置模型' };
    const msgs = [
      { role: 'system', content: '你是对话压缩助手。把下面的对话压缩成一份简洁摘要，保留关键人物、决策、待办事项和重要数字。输出纯文本，不超过 300 字，不要用标题。' },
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
  },
  'mode:get': () => loadConfig().mode || 'local',
  'mode:set': (mode) => {
    const cfg = loadConfig();
    cfg.mode = mode === 'pi' ? 'pi' : 'local';
    saveConfig(cfg);
    if (mode !== 'pi' && rpcClient) { try { rpcClient.stop(); } catch {} rpcClient = null; }
    return cfg.mode;
  },
  'feishu:get': () => {
    const f = loadConfig().feishu || {};
    return { bound: !!(f.appId && f.appSecret), appId: f.appId || '' };
  },
  'feishu:save': (creds) => {
    const cfg = loadConfig();
    const old = cfg.feishu || {};
    cfg.feishu = {
      appId: String((creds && creds.appId) || '').trim() || old.appId || '',
      appSecret: String((creds && creds.appSecret) || '').trim() || old.appSecret || '',
    };
    saveConfig(cfg);
    feishu._clearTokenCache();
    return { ok: !!(cfg.feishu.appId && cfg.feishu.appSecret) };
  },
  'feishu:unbind': () => {
    const cfg = loadConfig();
    cfg.feishu = { appId: '', appSecret: '' };
    saveConfig(cfg);
    feishu._clearTokenCache();
    return { ok: true };
  },
  'feishu:test': async (creds) => {
    const f = loadConfig().feishu || {};
    const appId = String((creds && creds.appId) || f.appId || '').trim();
    const appSecret = String((creds && creds.appSecret) || f.appSecret || '').trim();
    return await feishu.testConnection(appId, appSecret);
  },
  'feishu:send': async (msg) => {
    const f = loadConfig().feishu || {};
    return await feishu.sendText(f.appId, f.appSecret, (msg && msg.to) || '', (msg && msg.text) || '');
  },
  'feishu:lookup': async (to) => {
    const f = loadConfig().feishu || {};
    return await feishu.resolveUser(f.appId, f.appSecret, String(to || ''));
  },
  'feishu:chats': async () => {
    const f = loadConfig().feishu || {};
    return await feishu.listChats(f.appId, f.appSecret);
  },
  'apps:list': () => {
    const localApps = require('../local-apps.js');
    return localApps.listLocalApps();
  },
  // ---- 个人文件库 ----
  'kb:status': () => kb.status(loadConfig()),
  'kb:reindex': () => {
    const idx = kb.getIndex(loadConfig(), { force: true });
    return { ok: true, count: idx.count, dirs: idx.dirs };
  },
  // ---- 个人密码库 ----
  'vault:status': () => ({ ...vaultMod.status(), entries: vaultMod.isUnlocked() ? vaultMod.listEntries() : undefined }),
  'vault:create': (master) => wrapVault(() => ({ ok: vaultMod.createVault(String(master || '')) })),
  'vault:unlock': (master) => wrapVault(() => ({ ok: vaultMod.unlock(String(master || '')) })),
  'vault:lock': () => {
    vaultMod.lock();
    return { ok: true };
  },
  'vault:add': (entry) => wrapVault(() => ({ ok: true, ...vaultMod.addEntry(entry || {}) })),
  'vault:get': (id) => wrapVault(() => ({ password: vaultMod.getSecret(String(id || '')) })),
  'vault:delete': (id) => wrapVault(() => ({ ok: vaultMod.deleteEntry(String(id || '')) })),
};

// ---------------- HTTP 基础设施 ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function sendJson(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sseInit(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
}
function safeSse(res, evt) {
  try {
    res.write('data: ' + JSON.stringify(evt) + '\n\n');
  } catch {}
}

function serveStatic(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  try {
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
    return true;
  } catch {
    sendJson(res, 404, { error: 'not found' });
    return false;
  }
}

// index.html 注入 web shim（桌面版不受影响：只有 web 服务器走这条路径）
const SHIM_TAGS =
  '\n  <script src="/__vendor/marked.min.js"></script>\n' +
  '  <script src="/__shim.js"></script>\n';

function serveIndex(res) {
  let html;
  try {
    html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  } catch (e) {
    sendJson(res, 500, { error: 'renderer/index.html 读取失败: ' + e.message });
    return;
  }
  html = html.replace('</head>', SHIM_TAGS + '</head>');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(html);
}

// ---------------- 启动 ----------------
fs.mkdirSync(USER_DATA, { recursive: true });
kb.configure({ dataDir: USER_DATA });
seedPrompts();
loadBundledSkills();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const p = url.pathname;

  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return serveIndex(res);

    if (req.method === 'GET' && p === '/__shim.js') return serveStatic(res, path.join(ROOT, 'web-shim', 'api-shim.js'));
    if (req.method === 'GET' && p.startsWith('/__vendor/')) {
      const name = p.replace('/__vendor/', '').replace(/\.\./g, '');
      return serveStatic(res, path.join(ROOT, 'node_modules', 'marked', name));
    }

    // renderer 静态资源（支持 assets/ 等子目录；防路径穿越）
    if (req.method === 'GET' && /^\/[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(p) && !p.includes('..')) {
      const rel = p.slice(1);
      const abs = path.resolve(ROOT, 'renderer', rel);
      const rendererRoot = path.join(ROOT, 'renderer');
      if (abs === rendererRoot || abs.startsWith(rendererRoot + path.sep)) {
        return serveStatic(res, abs);
      }
    }

    if (p === '/api/health') return sendJson(res, 200, { ok: true, mode: 'web', pi: '1.4.0' });

    if (p === '/api/invoke' && req.method === 'POST') {
      const { ch, args } = await readBody(req);
      const fn = HANDLERS[ch];
      if (!fn) return sendJson(res, 404, { error: '未知 channel: ' + ch });
      try {
        const result = await fn(...(Array.isArray(args) ? args : []));
        return sendJson(res, 200, result === undefined ? true : result);
      } catch (e) {
        return sendJson(res, 500, { error: String(e && e.message ? e.message : e) });
      }
    }

    if (p === '/api/chat' && req.method === 'POST') return handleChatStream(req, res);
    if (p === '/api/pi-chat' && req.method === 'POST') return handleChatStream(req, res, { pi: true });

    if (p === '/api/chat/stop' && req.method === 'POST') {
      if (abortCtrl) abortCtrl.abort();
      return sendJson(res, 200, { ok: true });
    }

    if (p.startsWith('/api/confirm/') && req.method === 'POST') {
      const id = p.replace('/api/confirm/', '');
      const { ok } = await readBody(req);
      const resolve = pendingConfirms.get(id);
      if (resolve) resolve(!!ok);
      return sendJson(res, 200, { ok: true });
    }

    // 全局事件流（skills 更新 / 确认请求 / 打开网址）
    if (p === '/api/events' && req.method === 'GET') {
      sseInit(res);
      res.write('data: ' + JSON.stringify({ type: 'hello' }) + '\n\n');
      globalStreams.add(res);
      req.on('close', () => globalStreams.delete(res));
      return;
    }

    sendJson(res, 404, { error: 'no route' });
  } catch (e) {
    sendJson(res, 500, { error: String(e && e.message ? e.message : e) });
  }
});

server.listen(PORT, HOST, () => {
  console.log('Skill酒馆 · Web 模式');
  console.log('  地址    http://' + (HOST === '0.0.0.0' ? '127.0.0.1' : HOST) + ':' + PORT + '  （局域网访问设 HOST=0.0.0.0）');
  console.log('  数据目录 ' + USER_DATA + '（与桌面版共享配置/技能/记忆）');
  console.log('  内置技能 ' + skillsCache.skills.length + ' 个 | Pi 内核 pi --mode rpc 可用');
});
