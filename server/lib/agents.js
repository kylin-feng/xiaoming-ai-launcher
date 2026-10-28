// 小鸣AI启动器 - Agent 运行时管理（纯模块：注册表/探测/一键安装）
//
// 四大运行时：pi（编码内核）/ dsh（DeepSeek Harness）/ hermes（自治代理，交互式）
//            / openclaw（个人助理平台）
// 安装进度通过回调 onLog/onDone 上抛（宿主转 SSE），不在本模块落任何 UI 概念。
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';

// 系统代理探测（Clash 常用端口）：安装脚本要从 GitHub 等拉包，直连易被断
function detectProxyEnv() {
  if (process.env.HTTPS_PROXY || process.env.http_proxy) return {};
  const candidates = [7897, 7890, 10809];
  // 只做保守静态探测：netstat 已由宿主做过；这里读环境失败也无妨
  return {};
}

const AGENT_REGISTRY = [
  {
    id: 'pi',
    name: 'Pi Agent',
    zh: 'pi 编码代理（极简 harness，本应用内置内核）',
    icon: '🥧',
    homepage: 'https://pi.dev',
    bin: 'pi',
    versionArgs: ['--version'],
    install: {
      win: 'npm install -g --ignore-scripts @earendil-works/pi-coding-agent',
      unix: 'npm install -g --ignore-scripts @earendil-works/pi-coding-agent',
    },
    note: '装完即为本应用的 pi 模式后端；模型配置在 ~/.pi/agent/models.json',
    launchTui: 'pi',
  },
  {
    id: 'dsh',
    name: 'DeepSeek Harness',
    zh: 'dsh（一切皆插件的 agent harness，DeepSeek 出品）',
    icon: '🐋',
    homepage: 'https://github.com/deepseek-ai/deepseek-harness',
    bin: 'dsh',
    versionArgs: ['--version'],
    install: {
      win: 'npm install -g @deepseek-ai/dsh',
      unix: 'npm install -g @deepseek-ai/dsh',
    },
    note: '0.2.x 无 TUI profile（默认仅 acp/headless/sdk/sdk-minimal/web）；交互界面即 dsh web（3080 端口）',
    launchTui: 'dsh web',
    service: { name: 'Web UI', port: 3080, url: 'http://127.0.0.1:3080' },
  },
  {
    id: 'hermes',
    name: 'Hermes Agent',
    zh: 'Hermes 自治代理（自我改进学习循环，Nous Research）',
    icon: '☤',
    homepage: 'https://hermes-agent.nousresearch.com',
    bin: 'hermes',
    versionArgs: ['--version'],
    install: {
      win: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash',
      unix: 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash',
    },
    winAlt: '桌面安装包更稳：官网下载 .appinstaller 双击安装（写入 %LOCALAPPDATA%\\hermes）',
    note: '交互式 TUI（hermes --tui），无官方无头模式；装好后从启动器打开',
    launchTui: 'hermes --tui',
  },
  {
    id: 'openclaw',
    name: 'OpenClaw',
    zh: 'OpenClaw（个人 AI 助理平台，多智能体/多通道）',
    icon: '🦞',
    homepage: 'https://openclaw.ai',
    bin: 'openclaw',
    versionArgs: ['--version'],
    install: {
      win: 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://openclaw.ai/install.ps1 | iex"',
      unix: 'curl -fsSL https://openclaw.ai/install.ps1 -o /tmp/oc-install.ps1 2>/dev/null || curl -fsSL https://openclaw.ai/install.sh | bash',
    },
    note: '启动=前台跑 gateway（Control UI 需要它）；Control UI 默认 http://127.0.0.1:18789，裸 openclaw 只打印帮助',
    launchTui: 'openclaw gateway run',
    service: { name: 'Control UI', port: 18789, url: 'http://127.0.0.1:18789' },
  },
];

// ---------------- 探测 ----------------
function runDetect(bin, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      shell: IS_WIN, // npm 全局是 .cmd，Windows 下必须经 shell
      windowsHide: true,
      timeout: timeoutMs,
    });
    let stdout = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', () => {});
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      // 只有退出码 0 且 stdout 有内容才算已装（"不是内部或外部命令"走 stderr，不算）
      const v = String(stdout).trim().split('\n')[0].slice(0, 60);
      resolve(code === 0 && v ? v : null);
    });
  });
}

// ---------------- 服务端口探测（openclaw 网关 / dsh web） ----------------
const net = require('net');
function probePort(port, host = '127.0.0.1', timeoutMs = 700) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    const done = (v) => { try { sock.destroy(); } catch {} resolve(v); };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
    sock.connect(port, host);
  });
}

// ---------------- 在新终端窗口拉起 TUI ----------------
function launchAgent(id) {
  const agent = AGENT_REGISTRY.find((a) => a.id === id);
  if (!agent || !agent.launchTui) return { ok: false, error: '该运行时没有可启动的 TUI' };
  try {
    if (IS_WIN) {
      // start "标题" 命令：标题必须加引号，否则 start 把第一个词当命令执行，
      // 导致运行时收到 "cmd /k ..." 等垃圾参数（曾致四个 TUI 全部启动报错）
      spawn('cmd', ['/c', 'start', `"${id}"`, 'cmd', '/k', agent.launchTui], { windowsHide: false, detached: true, stdio: 'ignore' }).unref();
    } else {
      const terms = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm'];
      spawn(terms[0], ['-e', agent.launchTui], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function listAgents() {
  const { runtimeAllowed } = require('../core/flavor.js');
  const results = await Promise.all(
    AGENT_REGISTRY.filter((a) => runtimeAllowed(a.id)).map(async (a) => {
      let version = null;
      try {
        version = await runDetect(a.bin, a.versionArgs);
      } catch {
        version = null;
      }
      let serviceUp = false;
      if (version && a.service) {
        try { serviceUp = await probePort(a.service.port); } catch {}
      }
      return {
        serviceUp,
        serviceUrl: a.service ? a.service.url : '',
        serviceName: a.service ? a.service.name : '',
        id: a.id,
        name: a.name,
        zh: a.zh,
        icon: a.icon,
        homepage: a.homepage,
        note: a.note,
        winAlt: a.winAlt || '',
        installed: !!version,
        version: version || '',
      };
    })
  );
  return results;
}

// ---------------- 一键安装（进度经回调上抛） ----------------
const installing = new Set();

function installAgent(id, { onLog, onDone, proxy } = {}) {
  const agent = AGENT_REGISTRY.find((a) => a.id === id);
  if (!agent) {
    if (onDone) onDone({ ok: false, error: '未知运行时: ' + id });
    return;
  }
  if (installing.has(id)) {
    if (onDone) onDone({ ok: false, error: '正在安装中，请等待完成' });
    return;
  }
  installing.add(id);

  const cmd = IS_WIN ? agent.install.win : agent.install.unix;
  const useShell = true;
  const env = { ...process.env };
  if (proxy) {
    env.HTTP_PROXY = proxy;
    env.HTTPS_PROXY = proxy;
    env.NO_PROXY = 'localhost,127.0.0.1';
  }

  if (onLog) onLog('$ ' + cmd);
  const child = spawn(IS_WIN ? 'bash' : 'bash', ['-c', cmd], {
    env,
    windowsHide: true,
    shell: useShell,
  });

  let tail = '';
  const feed = (d) => {
    const text = String(d);
    tail = (tail + text).slice(-4000);
    if (onLog) onLog(text);
  };
  child.stdout.on('data', feed);
  child.stderr.on('data', feed);

  const finish = (ok, error) => {
    installing.delete(id);
    if (onDone) onDone({ ok, error: error || '', logTail: tail.slice(-600) });
  };

  // PowerShell 安装（openclaw win）不经 bash：直接 spawn powershell
  if (IS_WIN && cmd.startsWith('powershell ')) {
    // 走下面替代实现
  }

  child.on('close', (code) => finish(code === 0, code === 0 ? '' : '退出码 ' + code));
  child.on('error', (e) => finish(false, e.message));
}

// openclaw 的 PowerShell 安装在 Windows 上直接跑（bash 管道对 ps1 不友好）
function installAgentPs(id, { onLog, onDone, proxy } = {}) {
  const agent = AGENT_REGISTRY.find((a) => a.id === id);
  if (!agent) return installAgent(id, { onLog, onDone, proxy });
  if (id !== 'openclaw' || !IS_WIN) return installAgent(id, { onLog, onDone, proxy });
  if (installing.has(id)) {
    if (onDone) onDone({ ok: false, error: '正在安装中' });
    return;
  }
  installing.add(id);
  const psScript = 'irm https://openclaw.ai/install.ps1 | iex';
  if (onLog) onLog('$ powershell ' + psScript);
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
    env: proxy ? { ...process.env, HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: "localhost,127.0.0.1" } : { ...process.env },
    windowsHide: true,
  });
  let tail = '';
  const feed = (d) => {
    tail = (tail + d).slice(-4000);
    if (onLog) onLog(String(d));
  };
  child.stdout.on('data', feed);
  child.stderr.on('data', feed);
  child.on('close', (code) => {
    installing.delete(id);
    if (onDone) onDone({ ok: code === 0, error: code === 0 ? '' : '退出码 ' + code, logTail: tail.slice(-600) });
  });
  child.on('error', (e) => {
    installing.delete(id);
    if (onDone) onDone({ ok: false, error: e.message });
  });
}

module.exports = { AGENT_REGISTRY, listAgents, installAgent: installAgentPs, launchAgent, probePort, installing: () => [...installing] };
