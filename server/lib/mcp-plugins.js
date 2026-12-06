// mcp-plugins —— 插件体系：外部 MCP server 即插件。
// 配置存 USER_DATA/plugins.json；按需 spawn（stdio + 换行分隔 JSON-RPC，与本项目
// mcp-server.js 同一框架）；工具以 p_<插件>__<工具> 前缀并入聊天工具表，
// 由 tools.js 的 default 分支兜底分发。即装即用：写一次，聊天和四个运行时都能调。
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { USER_DATA } = require('../core/paths.js');

const PLUGINS_FILE = path.join(USER_DATA, 'plugins.json');
const CALL_TIMEOUT_MS = 120000;
const LIST_TIMEOUT_MS = 20000;

// 推荐插件目录：主流开源 MCP server（npx 即用）。装的是开源生态的包，不是本项目的。
// 注意：@modelcontextprotocol/server-fetch / server-sequentialthinking 等旧参考包已归档下架（404），
// 目录只用实测 npm 上现存且维护中的包。
const PRESETS = [
  {
    id: 'fetch', name: '网页抓取', icon: 'globe', desc: '抓取任意网页转 Markdown（@kazuph/mcp-fetch）',
    command: 'npx', args: ['-y', '@kazuph/mcp-fetch'],
  },
  {
    id: 'memory', name: '知识图谱记忆', icon: 'brain', desc: '跨会话实体关系记忆（官方 memory 2.0）',
    command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'],
  },
  {
    id: 'filesystem', name: '文件系统', icon: 'folder', desc: '受限目录读写（官方 filesystem 2.0，默认 D:/）',
    command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', 'D:/'],
  },
  {
    id: 'playwright', name: '浏览器自动化', icon: 'monitor', desc: 'Playwright 驱动页面操作/截图/抓取（@executeautomation）',
    command: 'npx', args: ['-y', '@executeautomation/playwright-mcp-server'],
  },
  {
    id: 'hotnews', name: '热点资讯', icon: 'news', desc: '获取知乎/微博/B站等中文热榜（@wopal）',
    command: 'npx', args: ['-y', '@wopal/mcp-server-hotnews'],
  },
  {
    id: 'excel', name: 'Excel 处理', icon: 'sheet', desc: '读写与公式计算 xlsx 工作簿（@negokaz）',
    command: 'npx', args: ['-y', '@negokaz/excel-mcp-server'],
  },
  {
    id: 'context7', name: '技术文档查询', icon: 'book', desc: '查询任意库/框架的最新官方文档（Context7）',
    command: 'npx', args: ['-y', '@upstash/context7-mcp'],
  },
];

// ---------------- 配置 ----------------
function loadConfig() {
  try {
    const list = JSON.parse(fs.readFileSync(PLUGINS_FILE, 'utf8'));
    if (Array.isArray(list)) return list;
  } catch { /* 首次/损坏都当空 */ }
  return [];
}

function saveConfig(list) {
  fs.mkdirSync(USER_DATA, { recursive: true });
  fs.writeFileSync(PLUGINS_FILE, JSON.stringify(list, null, 2));
}

// ---------------- stdio MCP 客户端 ----------------
class PluginClient {
  constructor(plugin) {
    this.plugin = plugin; // {id, name, command, args}
    this.proc = null;
    this.seq = 0;
    this.pending = new Map();
    this.tools = null; // [{name, description, inputSchema}]（原始名）
    this.buf = '';
  }

  ensureProc() {
    if (this.proc && !this.proc.killed && this.exitCode == null) return Promise.resolve();
    if (this.starting) return this.starting;
    this.starting = new Promise((resolve, reject) => {
      let settled = false;
      try {
        this.proc = spawn(this.plugin.command, this.plugin.args || [], {
          shell: process.platform === 'win32', // npm 全局 .cmd 需要
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (e) { return reject(e); }
      this.exitCode = null;
      // 插件是常驻助手：不阻止宿主退出（测试进程、CLI 场景会被管道拖死）。
      // 活跃请求自带超时定时器（ref'd），不会因 unref 提前夭折。
      try {
        this.proc.unref();
        this.proc.stdout.unref();
        this.proc.stderr.unref();
        this.proc.stdin.unref();
      } catch { /* 旧 Node 兼容 */ }
      this.proc.stdout.on('data', (d) => this._onData(d));
      this.proc.stderr.on('data', (d) => process.stderr.write(`[plugin:${this.plugin.id}] ${d}`));
      this.proc.on('error', (e) => { if (!settled) { settled = true; reject(e); } this._failAll(e); });
      this.proc.on('close', (code) => { this.exitCode = code; this._failAll(new Error('插件进程退出(' + code + ')')); });
      this.buf = '';
      this.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'codeming-launcher', version: '0.1.0' },
      }, LIST_TIMEOUT_MS).then(() => {
        this.notify('notifications/initialized');
        settled = true;
        resolve();
      }).catch((e) => { if (!settled) { settled = true; reject(e); } });
    });
    return this.starting;
  }

  _onData(d) {
    this.buf += d.toString();
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    }
  }

  _failAll(e) {
    for (const [, { reject, timer }] of this.pending) { clearTimeout(timer); reject(e); }
    this.pending.clear();
    this.tools = null;
    this.starting = null;
  }

  request(method, params, timeoutMs) {
    return new Promise(async (resolve, reject) => {
      try { await this.ensureProc(); } catch (e) { return reject(e); }
      const id = ++this.seq;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('插件响应超时（' + method + '）'));
      }, timeoutMs || CALL_TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }

  notify(method) {
    try { this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); } catch { /* */ }
  }

  async listTools(force) {
    if (this.tools && !force) return this.tools;
    const res = await this.request('tools/list', {}, LIST_TIMEOUT_MS);
    this.tools = (res && res.tools) || [];
    return this.tools;
  }

  async callTool(name, args) {
    const res = await this.request('tools/call', { name, arguments: args || {} }, CALL_TIMEOUT_MS);
    const text = (res && res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    return res && res.isError ? '插件工具报错：' + text : text || '(无输出)';
  }

  kill() {
    try { this.proc && this.proc.kill(); } catch { /* */ }
  }
}

// ---------------- 客户端池 ----------------
const clients = new Map(); // id -> PluginClient

function getClient(plugin) {
  let c = clients.get(plugin.id);
  if (!c) {
    c = new PluginClient(plugin);
    clients.set(plugin.id, c);
  }
  return c;
}

// ---------------- 对外 API ----------------
async function listPlugins() {
  const cfg = loadConfig();
  const out = [];
  for (const p of cfg) {
    let status = 'off';
    let toolCount = 0;
    if (p.enabled) {
      try {
        const tools = await getClient(p).listTools();
        status = 'ok';
        toolCount = tools.length;
      } catch (e) {
        status = 'error: ' + String(e.message || e).slice(0, 120);
      }
    }
    out.push({ ...p, status, toolCount });
  }
  return out;
}

function addPlugin({ id, name, command, args }) {
  const list = loadConfig();
  const pid = String(id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'p' + Date.now();
  if (list.some((p) => p.id === pid)) return { ok: false, error: '插件 ID 已存在：' + pid };
  if (!String(command || '').trim()) return { ok: false, error: '缺少 command' };
  list.push({ id: pid, name: String(name || pid), command: String(command), args: Array.isArray(args) ? args.map(String) : [], enabled: true });
  saveConfig(list);
  return { ok: true, id: pid };
}

function removePlugin(id) {
  const list = loadConfig();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return { ok: false, error: '未找到插件' };
  saveConfig(next);
  const c = clients.get(id);
  if (c) { c.kill(); clients.delete(id); }
  return { ok: true };
}

function togglePlugin(id) {
  const list = loadConfig();
  const p = list.find((x) => x.id === id);
  if (!p) return { ok: false, error: '未找到插件' };
  p.enabled = !p.enabled;
  saveConfig(list);
  if (!p.enabled) { const c = clients.get(id); if (c) { c.kill(); clients.delete(id); } }
  return { ok: true, enabled: p.enabled };
}

// OpenAI function 格式（前缀 p_<id>__<tool>），供 llm.js 合并进 TOOLS。
// 只读缓存、不冷启动：插件握手（尤其 npx 类）可能耗时数十秒甚至联网失败，
// 绝不能阻塞 LLM 请求。未连接的插件在后台预热，下一轮请求自然并入。
async function getToolsSchema() {
  const cfg = loadConfig().filter((p) => p.enabled);
  const out = [];
  for (const p of cfg) {
    const c = getClient(p);
    if (Array.isArray(c.tools)) {
      for (const t of c.tools) {
        out.push({
          type: 'function',
          function: {
            name: `p_${p.id}__${t.name}`,
            description: `[插件 ${p.name}] ${t.description || t.name}`,
            parameters: t.inputSchema || { type: 'object', properties: {} },
          },
        });
      }
    } else {
      c.listTools().catch(() => {}); // 后台预热
    }
  }
  return out;
}

// tools.js default 分支兜底：p_xxx__yyy → 插件调用
async function callTool(prefixedName, args) {
  const m = /^p_([a-zA-Z0-9_-]+)__(.+)$/.exec(String(prefixedName || ''));
  if (!m) return null; // 不是插件工具
  const p = loadConfig().find((x) => x.id === m[1] && x.enabled);
  if (!p) return '插件未启用或不存在：' + m[1];
  try {
    return await getClient(p).callTool(m[2], args);
  } catch (e) {
    return '插件调用失败：' + (e && e.message ? e.message : e);
  }
}

function shutdownAll() {
  for (const c of clients.values()) c.kill();
  clients.clear();
}

module.exports = { PRESETS, listPlugins, addPlugin, removePlugin, togglePlugin, getToolsSchema, callTool, shutdownAll };
