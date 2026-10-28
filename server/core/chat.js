// Skill酒馆 server/core/chat —— 聊天编排（SSE 流、工具注入、删除确认、pi 模式）
// 无 Electron 依赖；全局事件经 bus.broadcast 由宿主转发
'use strict';

const { loadConfig, effectiveConfig, relayActivated } = require('./config.js');
const skillsApi = require('./skills.js');
const { loadBundledSkills, scanSkills, persistChatSkill } = skillsApi;
const { loadMemory, appendMemory } = require('./memory.js');
const { log } = require('./paths.js');
const { runChat } = require('../lib/llm.js');
const tools = require('../lib/tools.js');

// ---------------- 全局事件通道：宿主注入 broadcast ----------------
const bus = { broadcast: () => {} };
function init(opts = {}) {
  if (typeof opts.broadcast === 'function') bus.broadcast = opts.broadcast;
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
    bus.broadcast({ type: 'confirm-request', id, message, items: list });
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
      if (typeof url === 'string' && /^https?:\/\//.test(url)) bus.broadcast({ type: 'open-url', url });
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

async function handleChatStream(req, res, { pi = false } = {}) {
  const body = await readBody(req);
  const messages = body.messages || [];
  const employeeId = body.employeeId ? String(body.employeeId) : '';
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
    // 数字员工模式：人设注入 + 技能白名单 + 专属记忆（pi/local 双模式生效）
    let empContext = null;
    if (employeeId) {
      empContext = require('../lib/employees.js').buildEmployeeContext(employeeId);
      if (!empContext) throw new Error('未找到数字员工：' + employeeId);
    }
    if (pi) {
      const outMessages = empContext
        ? [{ role: 'system', content: empContext.contextText }, ...messages]
        : messages;
      await runPiChat(outMessages, currentChat.send);
      currentChat.send({ type: 'done' });
      done();
      return;
    }
    const cfg = loadConfig();
    if (!skillsApi.skillsCache().skills.length) skillsApi.loadBundledSkills();
    let skills = skillsApi.scanSkills();
    if (empContext && Array.isArray(empContext.employee.skills) && empContext.employee.skills.length) {
      const allow = new Set(empContext.employee.skills);
      skills = skills.filter((s) => allow.has(s.name));
    }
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
    if (empContext) extraParts.unshift(empContext.contextText);
    // 员工模式下记忆沉淀到员工专属文件（employee-<id>.md），不污染全局记忆
    const memorySink = empContext
      ? (line) => require('../lib/employees.js').appendEmployeeMemory(employeeId, line)
      : appendMemory;

    await runChat(messages, eff, skills, send, extraParts.join('\n\n'), memorySink, executeTool);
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
const PI_OUTPUT_RULES = '【输出要求，最高优先级】回答务必简洁，直接给结论和必要信息，不要铺垫、寒暄、复述问题或长篇大论；全程禁止使用任何 emoji 或表情/图形图标，只用纯文字。凡需要图标/logo 的场合一律用线条风格 SVG 绘制（stroke 描边、viewBox 24x24、stroke-width 1.6、圆头圆角、单色 currentColor），严禁文字 logo（名字首字母图标）、严禁 emoji、严禁位图。' +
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
  const { piModelArgs } = require('../lib/local-apps.js');
  rpcClient = new PiRpcClient({ args: ['--mode', 'rpc', '--no-session', ...piModelArgs()] });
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


module.exports = {
  init, handleChatStream, executeTool,
  currentChatState: () => ({ busy }),
  abortCurrent: () => { if (abortCtrl) abortCtrl.abort(); },
  resolveConfirm: (id, ok) => {
    const resolve = pendingConfirms.get(id);
    if (resolve) resolve(ok);
  },
};
