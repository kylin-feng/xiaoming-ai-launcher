// CodeMing - pi agent RPC 客户端
// 启动 pi 子进程并通过 stdin/stdout JSONL 与之通信
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');
const { log } = require('./logger.js');
const fs = require('fs');
const path = require('path');

function attachJsonlReader(stream, onLine) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += typeof chunk === 'string' ? chunk : decoder.write(chunk);
    let i;
    while ((i = buffer.indexOf('\n')) !== -1) {
      let line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      onLine(line);
    }
  });
  stream.on('end', () => {
    buffer += decoder.end();
    if (buffer.length > 0) onLine(buffer);
  });
}

// 定位 pi 入口（开发环境 / 打包后两套）
// 打包后布局：resources/pi-runtime/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js
function resolvePiEntry() {
  // 1. 环境变量覆盖
  if (process.env.PI_BIN && fs.existsSync(process.env.PI_BIN)) {
    return { bin: process.env.PI_BIN, useShell: /\.(cmd|bat)$/i.test(process.env.PI_BIN) };
  }
  // 2. 打包后（resources/pi-runtime/）
  if (process.resourcesPath) {
    const resPath = path.join(process.resourcesPath, 'pi-runtime');
    if (fs.existsSync(resPath)) {
      // 找包内的 node（用 process.execPath 就是 Electron 的 Node）
      const node = process.execPath;
      const cli = path.join(resPath, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
      if (fs.existsSync(cli)) return { bin: node, cli: cli, useShell: false };
    }
  }
  // 3. 开发环境：项目内的 pi-runtime
  const devPath = path.join(__dirname, '..', '..', 'pi-runtime');
  if (fs.existsSync(devPath)) {
    const node = process.execPath;
    const cli = path.join(devPath, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
    if (fs.existsSync(cli)) return { bin: node, cli: cli, useShell: false };
  }
  // 4. 全局 pi.cmd
  if (process.platform === 'win32') {
    const candidates = [
      'C:/Users/Administrator/.workbuddy/binaries/node/versions/22.22.2-2/pi.cmd',
      'C:/Users/Administrator/AppData/Roaming/npm/pi.cmd',
      'C:/Users/Administrator/AppData/Local/npm/pi.cmd',
    ];
    for (const c of candidates) {
      try { if (fs.existsSync(c)) return { bin: c, useShell: true }; } catch {}
    }
    return { bin: 'pi.cmd', useShell: true };
  }
  return { bin: 'pi', useShell: false };
}

class PiRpcClient {
  constructor(opts = {}) {
    this.resolved = resolvePiEntry();
    this.bin = opts.bin || this.resolved.bin;
    this.cli = opts.cli || this.resolved.cli;
    this.useShell = this.useShell || this.resolved.useShell;
    const cfg = opts.cfg || {};
    const args = [];
    if (this.cli) {
      // 包内 node 跑包内 cli.js
      args.push(this.cli);
    }
    args.push('--mode', 'rpc', '--no-session', '--provider', 'codeming');
    // extension 路径：包内或开发环境
    let extPath = opts.extensionPath || path.join(__dirname, '..', '..', 'pi-extension', 'codeming-provider.js');
    if (!fs.existsSync(extPath)) {
      extPath = path.join(process.cwd(), 'pi-extension', 'codeming-provider.js');
    }
    args.push('-e', extPath);
    if (cfg.apiKey) args.push('--api-key', cfg.apiKey);
    if (cfg.model) args.push('--model', 'codeming/' + cfg.model);
    else if (opts.model) args.push('--model', opts.model);
    this.args = args;
    this.cwd = opts.cwd;
    const envFromCfg = {
      ...(cfg.baseURL ? { OPENAI_BASE_URL: cfg.baseURL } : {}),
      ...(cfg.apiKey ? { OPENAI_API_KEY: cfg.apiKey } : {}),
      ...(cfg.model ? { OPENAI_MODEL: cfg.model } : {}),
    };
    this.env = { ...process.env, ...envFromCfg, ...(opts.env || {}) };
    this.proc = null;
    this.idCounter = 0;
    this.pending = new Map();
    this.handlers = new Set();
    this.streamingText = '';
  }

  start() {
    log('启动 pi: ' + this.bin + ' ' + this.args.join(' '));
    log('  OPENAI_BASE_URL=' + (this.env.OPENAI_BASE_URL || '(未设)') + ' OPENAI_MODEL=' + (this.env.OPENAI_MODEL || '(未设)'));
    this.proc = spawn(this.bin, this.args, {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: this.useShell,
    });
    this.proc.on('exit', (code) => this.handlers.forEach((h) => h({ type: 'agent_end', code })));
    this.proc.on('error', (e) => {
      log('pi 启动失败: ' + e.message);
      this.handlers.forEach((h) => h({ type: 'agent_end', error: String(e) }));
    });
    attachJsonlReader(this.proc.stdout, (line) => this._onLine(line));
    attachJsonlReader(this.proc.stderr, (line) => {
      log('pi stderr: ' + line);
      this.handlers.forEach((h) => h({ type: 'stderr', line }));
    });
  }

  _onLine(line) {
    if (!line) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.type === 'response' && msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.success === false) reject(new Error(msg.error || 'pi error'));
      else resolve(msg.data || msg);
    } else {
      this.handlers.forEach((h) => h(msg));
    }
  }

  on(handler) { this.handlers.add(handler); return () => this.handlers.delete(handler); }

  send(cmd, opts = {}) {
    return new Promise((resolve, reject) => {
      if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed) {
        return reject(new Error('pi 进程未启动或已退出'));
      }
      const id = opts.id || ('r' + (++this.idCounter));
      if (opts.wait !== false) this.pending.set(id, { resolve, reject });
      try {
        this.proc.stdin.write(JSON.stringify({ ...cmd, id }) + '\n');
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  stop() {
    if (this.proc) try { this.proc.kill(); } catch {}
  }
}

module.exports = { PiRpcClient };
