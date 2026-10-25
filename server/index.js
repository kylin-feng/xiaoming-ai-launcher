// Skill酒馆 · 后端入口 —— 前后端分离架构
// 职责仅限：HTTP 服务器、静态托管 web/、REST/SSE 路由分发；全部业务逻辑在 core/ 与 lib/
// 启动：npm run serve → http://127.0.0.1:5188（HOST/PORT 环境变量可覆盖）
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const { ROOT, USER_DATA } = require('./core/paths.js');

// 前端目录：React 版（web-react/，若已构建）优先，CODEMING_WEB_DIR 可覆盖
const WEB_DIR = process.env.CODEMING_WEB_DIR
  || (fs.existsSync(path.join(ROOT, 'web-react', 'index.html')) ? path.join(ROOT, 'web-react') : path.join(ROOT, 'web'));
const configApi = require('./core/config.js');
const skillsApi = require('./core/skills.js');
const memoryApi = require('./core/memory.js');
const chatApi = require('./core/chat.js');
const { requestLLM } = require('./lib/llm.js');
const kb = require('./lib/kb.js');
const vaultMod = require('./lib/vault.js');
const agentsLib = require('./lib/agents.js');
const feishu = require('./lib/feishu.js');

const PORT = Number(process.env.PORT || 5188);
const HOST = process.env.HOST || '127.0.0.1';

// ---------------- 全局事件通道（浏览器 EventSource） ----------------
const globalStreams = new Set();
function broadcastGlobal(evt) {
  for (const s of globalStreams) {
    try {
      s.write('data: ' + JSON.stringify(evt) + '\n\n');
    } catch {}
  }
}

chatApi.init({ broadcast: broadcastGlobal });
skillsApi.setSkillsNotifier((count) => broadcastGlobal({ type: 'skills-updated', count }));

function wrapVault(fn) {
  try {
    return fn();
  } catch (e) {
    return { error: String(e && e.message ? e.message : e) };
  }
}

// ---------------- invoke 处理器表（REST 通道，前端 api.js 统一调用） ----------------
const HANDLERS = {
  'config:get': () => ({ config: configApi.loadConfig(), providers: configApi.PROVIDERS }),
  'config:set': (cfg) => {
    const existing = configApi.loadConfig();
    configApi.saveConfig({
      ...existing,
      ...cfg,
      relay: { ...(existing.relay || {}), ...(cfg.relay || {}) },
      feishu: { ...(existing.feishu || {}), ...(cfg.feishu || {}) },
    });
    return true;
  },
  'config:test': async () => {
    const cfg = configApi.loadConfig();
    const eff = configApi.effectiveConfig(cfg);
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
  'skills:list': () => skillsApi.scanSkills(),
  'skills:refresh': async () => {
    skillsApi.loadBundledSkills();
    const cfg = configApi.loadConfig();
    if (cfg.skills && cfg.skills.fetchFromGithub) await skillsApi.refreshGithubSkills(true);
    return skillsApi.scanSkills();
  },
  'skills:source': () => {
    const cache = skillsApi.skillsCache();
    return {
      source: cache.source || 'bundled',
      repos: cache.repos,
      fetchedAt: cache.fetchedAt,
      count: cache.skills.length,
      customCount: skillsApi.loadCustomSkills().length,
    };
  },
  'skills:custom-list': () => skillsApi.loadCustomSkills(),
  'skills:skill-save': (input, editId) => skillsApi.persistChatSkill(input, editId || null),
  'skills:categories': () => require('./lib/custom-skills.js').listCategories(skillsApi.scanSkills()),
  'skills:custom-delete': (id) => {
    const list = skillsApi.loadCustomSkills();
    const next = list.filter((c) => c.id !== id);
    if (next.length === list.length) return { ok: false, message: '未找到该技能' };
    skillsApi.saveCustomSkills(next);
    broadcastGlobal({ type: 'skills-updated', count: skillsApi.scanSkills().length });
    return { ok: true };
  },
  'skills:local-import': () => ({ ok: false, message: '请在弹出的输入框里填写技能文件夹路径' }),
  'skills:local-import-path': (dirPath) => {
    const p = String(dirPath || '').trim();
    if (!p) return { ok: false, message: '缺少目录路径' };
    return skillsApi.importLocalSkillFolder(p);
  },
  'prompts:list': () => skillsApi.scanPrompts(),
  'memory:get': () => memoryApi.loadMemory(),
  'memory:append': (line) => {
    memoryApi.appendMemory(line);
    return memoryApi.loadMemory();
  },
  'memory:set': (content) => {
    memoryApi.saveMemory(content);
    return true;
  },
  'relay:activate': (code) => {
    const cfg = configApi.loadConfig();
    const r = cfg.relay || {};
    const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes.map((c) => String(c).trim()) : [];
    if (!codes.length) return { ok: true, message: '无需邀请码，官方算力已开放' };
    const input = String(code || '').trim();
    if (!input) return { ok: false, message: '请输入邀请码' };
    if (codes.includes(input)) {
      cfg.relay = { ...r, activated: true, inviteCode: input };
      configApi.saveConfig(cfg);
      return { ok: true, message: '激活成功' };
    }
    return { ok: false, message: '邀请码无效' };
  },
  'chat:compact': async (messages) => {
    const cfg = configApi.loadConfig();
    const eff = configApi.effectiveConfig(cfg);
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
  'mode:get': () => configApi.loadConfig().mode || 'local',
  'mode:set': (mode) => {
    const cfg = configApi.loadConfig();
    cfg.mode = mode === 'pi' ? 'pi' : 'local';
    configApi.saveConfig(cfg);
    return cfg.mode;
  },
  'feishu:get': () => {
    const f = configApi.loadConfig().feishu || {};
    return { bound: !!(f.appId && f.appSecret), appId: f.appId || '' };
  },
  'feishu:save': (creds) => {
    const cfg = configApi.loadConfig();
    const old = cfg.feishu || {};
    cfg.feishu = {
      appId: String((creds && creds.appId) || '').trim() || old.appId || '',
      appSecret: String((creds && creds.appSecret) || '').trim() || old.appSecret || '',
    };
    configApi.saveConfig(cfg);
    feishu._clearTokenCache();
    return { ok: !!(cfg.feishu.appId && cfg.feishu.appSecret) };
  },
  'feishu:unbind': () => {
    const cfg = configApi.loadConfig();
    cfg.feishu = { appId: '', appSecret: '' };
    configApi.saveConfig(cfg);
    feishu._clearTokenCache();
    return { ok: true };
  },
  'feishu:test': async (creds) => {
    const f = configApi.loadConfig().feishu || {};
    const appId = String((creds && creds.appId) || f.appId || '').trim();
    const appSecret = String((creds && creds.appSecret) || f.appSecret || '').trim();
    return await feishu.testConnection(appId, appSecret);
  },
  'feishu:send': async (msg) => {
    const f = configApi.loadConfig().feishu || {};
    return await feishu.sendText(f.appId, f.appSecret, (msg && msg.to) || '', (msg && msg.text) || '');
  },
  'feishu:lookup': async (to) => {
    const f = configApi.loadConfig().feishu || {};
    return await feishu.resolveUser(f.appId, f.appSecret, String(to || ''));
  },
  'feishu:chats': async () => {
    const f = configApi.loadConfig().feishu || {};
    return await feishu.listChats(f.appId, f.appSecret);
  },
  'apps:list': () => require('./lib/local-apps.js').listLocalApps(),
  'kb:status': () => kb.status(configApi.loadConfig()),
  'kb:reindex': () => {
    const idx = kb.getIndex(configApi.loadConfig(), { force: true });
    return { ok: true, count: idx.count, dirs: idx.dirs };
  },
  // ---- AI 启动器：运行时管理 ----
  'agents:list': () => agentsLib.listAgents(),
  'agents:install': (id, proxy) => {
    // 异步安装：进度经全局 SSE（agent-install-log / agent-install-done）
    agentsLib.installAgent(String(id || ''), {
      proxy: proxy || '',
      onLog: (line) => broadcastGlobal({ type: 'agent-install-log', id, line: String(line).slice(0, 400) }),
      onDone: (r) => broadcastGlobal({ type: 'agent-install-done', id, ok: !!r.ok, error: r.error || '' }),
    });
    return { ok: true, started: true };
  },
  'agents:launch': (id) => agentsLib.launchAgent(String(id || '')),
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
  '.webp': 'image/webp',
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

// ---------------- 服务器 ----------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const p = url.pathname;

  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return serveStatic(res, path.join(WEB_DIR, 'index.html'));
    }

    // 前端静态资源（web/ 下任意相对路径，防穿越；/api 与 /desktop 保留给路由）
    if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/desktop') && /^\/[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(p) && !p.includes('..')) {
      const abs = path.resolve(WEB_DIR, p.slice(1));
      const webRoot = WEB_DIR;
      if (abs === webRoot || abs.startsWith(webRoot + path.sep)) {
        return serveStatic(res, abs);
      }
    }

    if (p === '/api/health') return sendJson(res, 200, { ok: true, arch: 'server-web split' });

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

    if (p === '/api/chat' && req.method === 'POST') return chatApi.handleChatStream(req, res);
    if (p === '/api/pi-chat' && req.method === 'POST') return chatApi.handleChatStream(req, res, { pi: true });

    if (p === '/api/chat/stop' && req.method === 'POST') {
      // 中止信号：通过 chat 模块暴露的 abort
      const { abortCurrent } = chatApi;
      abortCurrent();
      return sendJson(res, 200, { ok: true });
    }

    if (p.startsWith('/api/confirm/') && req.method === 'POST') {
      const id = p.replace('/api/confirm/', '');
      const { resolveConfirm } = chatApi;
      const { ok } = await readBody(req);
      resolveConfirm(id, !!ok);
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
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

function start(opts = {}) {
  fs.mkdirSync(USER_DATA, { recursive: true });
  kb.configure({ dataDir: USER_DATA });
  vaultMod.configure({});
  skillsApi.seedPrompts();
  const n = skillsApi.loadBundledSkills().length;
  const port = opts.port || PORT;
  const host = opts.host || HOST;
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const target = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
      console.log('Skill酒馆 · 后端已启动 ' + target + '  （内置技能 ' + n + ' 个，数据目录 ' + USER_DATA + '）');
      resolve({ server, url: target });
    });
  });
}

// 退出前关闭受控浏览器（对齐旧桌面形态行为）
function cleanup() {
  try { require('./lib/browser-automation.js').closeBrowser(); } catch {}
}
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });

module.exports = { start, server, broadcastGlobal };

// 直接 node server/index.js 运行时自动启动
if (require.main === module) start();
