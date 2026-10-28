// CodeMing - 本地软件控制（纯模块，可单测；进程执行由调用方注入或走默认 child_process）
//
// 能力：
//   - 注册表：可被模型控制的本地 AI 编程 CLI（opencode/claude/codex/gemini/qwen 等）+ 常用 GUI 应用
//   - 探测：where 命令 / 常见安装路径，标记 available
//   - run_agent：把 prompt 发给 CLI agent 非交互执行（opencode run / claude -p / codex exec），带超时与输出截断
//   - launch_app：启动 GUI 应用（只允许白名单）
// 安全：
//   - 只允许注册表内的条目，模型不能传任意命令进来
//   - prompt 通过 argv 传递（execFile 不经 shell），避免命令注入
'use strict';

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

// pi 的模型参数：用启动器当前生效配置强制指定 provider/model。
// 原因：pi 默认 provider 可能指向环境变量里失效的 Key（如 DEEPSEEK_API_KEY），
// 显式指定后由启动器配置兜底，run_agent / 多智能体同问 / pi 模式聊天全部受益。
function piModelArgs() {
  try {
    const { loadConfig, effectiveConfig } = require('../core/config.js');
    const eff = effectiveConfig(loadConfig());
    if (!eff.model || !eff.apiKey || !eff.baseURL) return [];
    const fam = require('./model-sync.js').detectFamily(eff.baseURL, eff.model);
    if (!fam || !fam.id) return [];
    return ['--provider', fam.id, '--model', eff.model];
  } catch {
    return [];
  }
}

// CLI agent 注册表：id 是模型用的名字；cmd 是各平台调用形式
const AGENTS = [
  {
    id: 'opencode',
    zh: 'OpenCode（开源 AI 编程 CLI）',
    kind: 'agent',
    // opencode 非交互执行：opencode run "prompt"
    run: (prompt, cwd) => ({ file: 'opencode', args: ['run', prompt], cwd }),
    detectCmds: ['opencode', 'opencode.exe'],
  },
  {
    id: 'claude',
    zh: 'Claude Code（Anthropic CLI）',
    kind: 'agent',
    // claude -p "prompt" 非交互打印模式
    run: (prompt, cwd) => ({ file: 'claude', args: ['-p', prompt], cwd }),
    detectCmds: ['claude', 'claude.cmd', 'claude.exe'],
  },
  {
    id: 'codex',
    zh: 'Codex CLI（OpenAI）',
    kind: 'agent',
    // codex exec "prompt" 非交互执行
    run: (prompt, cwd) => ({ file: 'codex', args: ['exec', prompt], cwd }),
    detectCmds: ['codex', 'codex.cmd', 'codex.exe'],
  },
  {
    id: 'gemini',
    zh: 'Gemini CLI（Google）',
    kind: 'agent',
    run: (prompt, cwd) => ({ file: 'gemini', args: ['-p', prompt], cwd }),
    detectCmds: ['gemini', 'gemini.cmd', 'gemini.exe'],
  },
  {
    id: 'pi',
    zh: 'Pi 编码代理（极简 harness，内核）',
    kind: 'agent',
    run: (prompt, cwd) => ({ file: 'pi', args: [...piModelArgs(), '-p', prompt], cwd }),
    detectCmds: ['pi', 'pi.cmd', 'pi.exe'],
  },
  {
    id: 'dsh',
    zh: 'DeepSeek Harness（一切皆插件）',
    kind: 'agent',
    // dsh 0.2.x 必须带 profile；headless = 单任务执行后退出
    run: (prompt, cwd) => ({ file: 'dsh', args: ['headless', prompt], cwd }),
    detectCmds: ['dsh', 'dsh.cmd', 'dsh.exe'],
  },
  {
    id: 'hermes',
    zh: 'Hermes 自治代理（Nous Research）',
    kind: 'agent',
    // hermes -z "<prompt>" 一次性执行后退出
    run: (prompt, cwd) => ({ file: 'hermes', args: ['-z', prompt], cwd }),
    detectCmds: ['hermes', 'hermes.exe'],
  },
  {
    id: 'openclaw',
    zh: 'OpenClaw（个人助理，无头消息）',
    kind: 'agent',
    run: (prompt, cwd) => ({ file: 'openclaw', args: ['agent', '--agent', 'main', '--message', prompt], cwd }),
    detectCmds: ['openclaw', 'openclaw.cmd', 'openclaw.exe'],
  },
  {
    id: 'qwen',
    zh: 'Qwen Code CLI（阿里）',
    kind: 'agent',
    run: (prompt, cwd) => ({ file: 'qwen', args: ['-p', prompt], cwd }),
    detectCmds: ['qwen', 'qwen.cmd', 'qwen.exe'],
  },
];

// GUI 应用白名单：只允许启动这些，防止模型随意拉起任意程序
const APPS = [
  { id: 'workbuddy', zh: 'WorkBuddy', kind: 'app', launch: { win: 'workbuddy', exe: ['WorkBuddy.exe'], mac: 'WorkBuddy' } },
  { id: 'vscode', zh: 'Visual Studio Code', kind: 'app', launch: { win: 'code', exe: ['Code.exe'], mac: 'Visual Studio Code' } },
  { id: 'notepad', zh: '记事本', kind: 'app', launch: { win: 'notepad.exe', mac: 'TextEdit' } },
  { id: 'explorer', zh: '文件资源管理器', kind: 'app', launch: { win: 'explorer.exe', mac: 'Finder' } },
  { id: 'edge', zh: 'Microsoft Edge', kind: 'app', launch: { win: 'msedge.exe', mac: 'Microsoft Edge' } },
  { id: 'feishu', zh: '飞书', kind: 'app', launch: { win: 'Feishu.exe', mac: 'Lark' } },
  { id: 'wechat', zh: '微信', kind: 'app', launch: { win: 'WeChat.exe', mac: 'WeChat' } },
];

const ALL_ENTRIES = [...AGENTS, ...APPS];

function findEntry(id) {
  const key = String(id || '').trim().toLowerCase();
  const hit = ALL_ENTRIES.find((a) => a.id === key || a.id === key.replace(/\s+/g, '')) || null;
  // 独立版本隔离：CLI agent 只允许本版本运行时（GUI 应用白名单不受影响）
  if (hit && hit.kind === 'agent') {
    const { runtimeAllowed } = require('../core/flavor.js');
    if (!runtimeAllowed(hit.id)) return null;
  }
  return hit;
}

// where/which 探测命令是否在 PATH（execFileSync 注入可测）
// stdio 屏蔽 stderr：where.exe 找不到时会往 stderr 打印「信息: 用提供的模式无法找到文件」，噪音无用
function whichCmd(cmd, opts = {}) {
  const exec = opts.execFileSyncImpl || require('child_process').execFileSync;
  const finder = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const out = exec(finder, [cmd], { timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const line = String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    return line || null;
  } catch {
    return null;
  }
}

// 探测一个注册条目是否可用。返回 { available, path }
function detectEntry(entry, opts = {}) {
  if (entry.kind === 'agent') {
    for (const cmd of entry.detectCmds) {
      const p = whichCmd(cmd, opts);
      if (p) return { available: true, path: p };
    }
    return { available: false, path: null };
  }
  // GUI 应用：Windows 上多数在 PATH 或有注册的应用执行别名；探测主命令
  const cmd = process.platform === 'win32' ? entry.launch.win : entry.launch.mac;
  if (!cmd) return { available: false, path: null };
  const p = whichCmd(cmd, opts);
  if (p) return { available: true, path: p };
  // Windows 常见安装目录兜底
  if (process.platform === 'win32' && entry.launch.exe) {
    const roots = [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA,
      path.join(process.env.LOCALAPPDATA || '', 'Programs'),
    ].filter(Boolean);
    for (const root of roots) {
      try {
        for (const exe of entry.launch.exe) {
          // 一层子目录内找
          const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
          for (const d of dirs) {
            const cand = path.join(root, d.name, exe);
            if (fs.existsSync(cand)) return { available: true, path: cand };
          }
          const direct = path.join(root, exe);
          if (fs.existsSync(direct)) return { available: true, path: direct };
        }
      } catch {}
    }
  }
  return { available: false, path: null };
}

// 列出全部注册条目 + 可用性（独立版本只列本运行时的 CLI agent）
function listLocalApps(opts = {}) {
  const { runtimeAllowed } = require('../core/flavor.js');
  return ALL_ENTRIES
    .filter((e) => e.kind !== 'agent' || runtimeAllowed(e.id))
    .map((e) => {
      const d = detectEntry(e, opts);
      return { id: e.id, zh: e.zh, kind: e.kind, available: d.available, path: d.path };
    });
}

// Windows shell 执行时的参数拼装：args 数组直接传会被空格拆散（prompt 含空格即碎），
// 统一拼成带引号的命令串经 shell 执行。
function buildShellCommand(file, args) {
  const q = (s) => '"' + String(s).replace(/"/g, '\\"') + '"';
  return q(file) + ' ' + args.map(q).join(' ');
}

// 执行 CLI agent（非交互）。execFileImpl 可注入测试。
// 返回 { ok, output } —— 永不抛错
function runAgent(agentId, prompt, opts = {}) {
  const entry = findEntry(agentId);
  if (!entry || entry.kind !== 'agent') {
    return Promise.resolve({ ok: false, output: '错误：未注册的 agent「' + agentId + '」，可用：' + AGENTS.map((a) => a.id).join('、') });
  }
  const p = String(prompt || '').trim();
  if (!p) return Promise.resolve({ ok: false, output: '错误：缺少 prompt 参数' });
  if (p.length > 20000) return Promise.resolve({ ok: false, output: '错误：prompt 过长（上限 2 万字）' });

  const cwd = String(opts.workingDir || opts.cwd || process.cwd());
  const spec = entry.run(p, cwd);
  const exec = opts.execFileImpl || ((file, args, o) => new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    if (isWin) {
      // Windows：.cmd shim 需经 shell；execFile/exec 的包壳与 stdin 行为均会卡 CLI，
      // 用与 multi-chat 相同的 spawn 命令串方案（stdio ignore 关 stdin，防等待 EOF 挂起）。
      const { spawn } = require('child_process');
      const child = spawn(buildShellCommand(file, args), { cwd: o.cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let so = '', se = '', done = false;
      const timer = setTimeout(() => { try { child.kill(); } catch {} }, o.timeout || 300000);
      child.stdout.on('data', (d) => (so += d));
      child.stderr.on('data', (d) => (se += d));
      child.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
      child.on('close', (code) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (code === 0) resolve({ stdout: so, stderr: se });
        else reject(Object.assign(new Error('退出码 ' + code), { stdout: so, stderr: se }));
      });
    } else {
      execFile(file, args, { cwd: o.cwd, timeout: o.timeout, maxBuffer: o.maxBuffer, windowsHide: true }, (err, stdout, stderr) => {
        if (err) reject(Object.assign(err, { stdout, stderr }));
        else resolve({ stdout, stderr });
      });
    }
  }));
  const timeout = Number(opts.timeoutMs) > 0 ? opts.timeoutMs : 5 * 60 * 1000; // agent 任务可能较久，默认 5 分钟
  return exec(spec.file, spec.args, { cwd: spec.cwd, timeout, maxBuffer: 10 * 1024 * 1024 })
    .then(({ stdout, stderr }) => {
      let out = String(stdout || '').trim();
      if (stderr && String(stderr).trim()) out += (out ? '\n' : '') + '[stderr] ' + String(stderr).trim();
      if (!out) out = '(执行成功，无输出)';
      return { ok: true, output: truncate(out, 12000) };
    })
    .catch((e) => {
      const partial = String((e && e.stdout) || '').trim();
      const killed = e && (e.killed || e.signal === 'SIGTERM');
      const head = killed ? '执行超时（' + Math.round(timeout / 1000) + ' 秒），已终止。' : '错误：' + String((e && e.message) || e).slice(0, 300);
      return { ok: false, output: truncate(head + (partial ? '\n部分输出：\n' + partial : ''), 12000) };
    });
}

// 启动 GUI 应用。spawnImpl 可注入。只允许白名单。
function launchApp(appId, opts = {}) {
  const entry = findEntry(appId);
  if (!entry) {
    return { ok: false, message: '错误：未注册的应用「' + appId + '」，可启动：' + APPS.map((a) => a.id).join('、') };
  }
  const isWin = process.platform === 'win32';
  const target = isWin ? entry.launch.win : entry.launch.mac;
  if (!target) return { ok: false, message: '错误：' + entry.id + ' 在当前平台不支持启动' };
  const spawn = opts.spawnImpl || require('child_process').spawn;
  try {
    const args = Array.isArray(opts.args) ? opts.args.map(String).slice(0, 5) : [];
    if (isWin) {
      // Windows：用 cmd start 分离启动，不阻塞、不继承 stdio
      spawn('cmd.exe', ['/c', 'start', '', target, ...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else {
      spawn('open', ['-a', target, ...args], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true, message: '已启动 ' + entry.zh };
  } catch (e) {
    return { ok: false, message: '错误：启动失败 ' + String((e && e.message) || e).slice(0, 200) };
  }
}

function truncate(s, max) {
  const str = String(s == null ? '' : s);
  return str.length > max ? str.slice(0, max) + '\n…(输出已截断)' : str;
}

module.exports = {
  AGENTS,
  APPS,
  ALL_ENTRIES,
  findEntry,
  whichCmd,
  detectEntry,
  listLocalApps,
  runAgent,
  launchApp,
  truncate,
  piModelArgs,
};
