// multi-chat —— 多智能体同问：一个 prompt 同时发给多个本地 AI 运行时，流式回收答案
//
// 与 local-apps.runAgent 的区别：runAgent 是单 agent 一次性缓冲执行（给工具用）；
// 这里是并行 + stdout 流式逐块回调（给「一问多答」面板用）。
//
// 事件流（由调用方包装成 SSE）：
//   { type:'start',  agent }                 开始执行
//   { type:'chunk',  agent, text }           流式输出块
//   { type:'done',   agent, ok, ms }         单个完成
//   { type:'all-done', results }             全部完成
'use strict';

const { spawn } = require('child_process');
const { findEntry } = require('./local-apps.js');

// CLI 输出里常见的 ANSI 转义（颜色/光标/标题），界面展示前剥掉。
// 用 fromCharCode 构造 ESC，避免源码里出现控制字符。
const ESC = String.fromCharCode(27);
const OSC_RE = new RegExp(ESC + '\\][^' + ESC + '\\x07]*(?:' + ESC + '\\\\|\\x07)?', 'g');
const CSI_RE = new RegExp(ESC + '\\[[0-9;?]*[ -/]*[@-~]', 'g');
const ESC_ANY_RE = new RegExp(ESC + '.', 'g');

function cleanChunk(s) {
  return String(s || '')
    .replace(OSC_RE, '')
    .replace(CSI_RE, '')
    .replace(ESC_ANY_RE, '')
    .replace(/\r\n?/g, '\n');
}

// Windows shell 执行时的参数拼装：args 数组直接传会被空格拆散，统一拼引号命令串
function buildShellCommand(file, args) {
  const q = (s) => '"' + String(s).replace(/"/g, '\\"') + '"';
  return q(file) + ' ' + args.map(q).join(' ');
}

// 单 agent 流式执行。返回 { promise, kill }
function streamAgent(entry, prompt, opts = {}) {
  const timeoutMs = Number(opts.timeoutMs) > 0 ? opts.timeoutMs : 300000;
  const cwd = opts.cwd || process.cwd();
  const spec = entry.run(String(prompt || '').trim(), cwd);
  const isWin = process.platform === 'win32';

  let child;
  let settled = false;
  let killReason = '';
  const startedAt = Date.now();

  const promise = new Promise((resolve) => {
    try {
      child = isWin
        ? spawn(buildShellCommand(spec.file, spec.args), { cwd: spec.cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        : spawn(spec.file, spec.args, { cwd: spec.cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      resolve({ ok: false, error: String((e && e.message) || e) });
      return;
    }

    const timer = setTimeout(() => {
      killReason = 'timeout';
      try { child.kill(); } catch {}
    }, timeoutMs);

    child.stdout.on('data', (d) => opts.onChunk && opts.onChunk(cleanChunk(d)));
    child.stderr.on('data', (d) => opts.onChunk && opts.onChunk(cleanChunk(d)));
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: String((e && e.message) || e) });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: killReason !== 'timeout' && code === 0, ms: Date.now() - startedAt, error: killReason === 'timeout' ? '执行超时' : null });
    });
  });

  return {
    promise,
    kill() {
      killReason = 'aborted';
      try { child && child.kill(); } catch {}
    },
  };
}

// 并行发问。send(evt) 同步回调。返回 { abort } 供客户端断连时全量终止。
function runMultiChat(agentIds, prompt, send, opts = {}) {
  const ids = [...new Set((agentIds || []).map(String))];
  const handles = [];

  const all = Promise.all(
    ids.map((id) => {
      const entry = findEntry(id);
      if (!entry || entry.kind !== 'agent') {
        send({ type: 'done', agent: id, ok: false, ms: 0, error: '未注册的 agent' });
        return Promise.resolve({ agent: id, ok: false, error: '未注册的 agent' });
      }
      send({ type: 'start', agent: id });
      const h = streamAgent(entry, prompt, {
        timeoutMs: opts.timeoutMs,
        cwd: opts.cwd,
        onChunk: (text) => text && send({ type: 'chunk', agent: id, text }),
      });
      handles.push(h);
      return h.promise.then((r) => {
        const evt = { type: 'done', agent: id, ok: !!r.ok, ms: r.ms || 0 };
        if (r.error) evt.error = r.error;
        send(evt);
        return { agent: id, ok: !!r.ok, ms: r.ms || 0, error: r.error || null };
      });
    }),
  );

  all.then((results) => send({ type: 'all-done', results }));

  return {
    abort() {
      for (const h of handles) h.kill();
    },
  };
}

module.exports = { runMultiChat, streamAgent, cleanChunk };
