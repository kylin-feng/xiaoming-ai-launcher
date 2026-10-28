// runtime-info —— 各独立版本的「运行时中心」专属信息通道。
// 返回本版本运行时的状态/档案，供前端 RuntimeHub 渲染（聚合版 all 不调用）。
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const { execFileSync } = require('child_process');

const HOME = os.homedir();

function portUp(port) {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port, timeout: 800 }, () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

async function dshInfo() {
  const profilesDir = path.join(HOME, '.dsh', 'profiles');
  let profiles = [];
  try { profiles = fs.readdirSync(profilesDir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'node_modules').map((d) => d.name); } catch {}
  return {
    kind: 'dsh',
    webUp: await portUp(3080),
    webUrl: 'http://127.0.0.1:3080',
    profiles,
  };
}

async function piInfo() {
  const dir = path.join(HOME, '.pi', 'agent');
  const models = readJson(path.join(dir, 'models.json'));
  const mcp = readJson(path.join(dir, 'mcp.json'));
  return {
    kind: 'pi',
    providers: Object.keys((models && models.providers) || {}),
    mcpServers: Object.keys(mcp || {}),
  };
}

async function hermesInfo() {
  let version = '';
  try { version = String(execFileSync('cmd', ['/c', 'hermes', '--version'], { timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })).trim().split('\n')[0].slice(0, 60); } catch {}
  return { kind: 'hermes', version };
}

async function openclawInfo() {
  const cfg = readJson(path.join(HOME, '.openclaw', 'openclaw.json'));
  const agents = Object.keys((cfg && cfg.agents) || {}).filter((k) => k !== 'defaults');
  return {
    kind: 'openclaw',
    gatewayUp: await portUp(18789),
    controlUrl: 'http://127.0.0.1:18789',
    agents: agents.length ? agents : ['main'],
  };
}

async function runtimeInfo() {
  const { FLAVOR } = require('../core/flavor.js');
  switch (FLAVOR) {
    case 'dsh': return dshInfo();
    case 'pi': return piInfo();
    case 'hermes': return hermesInfo();
    case 'openclaw': return openclawInfo();
    default: return { kind: 'all' };
  }
}

module.exports = { runtimeInfo };
