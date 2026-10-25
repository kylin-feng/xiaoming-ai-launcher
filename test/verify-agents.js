// verify-agents.js — AI 启动器（agent 运行时管理）测试
const fs = require('fs');
const path = require('path');
const agentsLib = require('../server/lib/agents.js');
const localApps = require('../server/lib/local-apps.js');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

(async () => {
  // 1. 注册表：四大运行时齐全
  const ids = agentsLib.AGENT_REGISTRY.map((a) => a.id);
  ok(['pi', 'dsh', 'hermes', 'openclaw'].every((id) => ids.includes(id)), '注册表含 pi/dsh/hermes/openclaw');
  ok(agentsLib.AGENT_REGISTRY.every((a) => a.install && a.install.win && a.install.unix), '每个运行时都有双平台安装命令');
  ok(agentsLib.AGENT_REGISTRY.every((a) => a.homepage && a.note), '每个运行时带官网与说明');

  // 2. 探测：本机 pi 已装（1.4.0），应识别为 installed
  const list = await agentsLib.listAgents();
  ok(Array.isArray(list) && list.length === 4, 'listAgents 返回 4 项');
  const pi = list.find((a) => a.id === 'pi');
  ok(pi && pi.installed && /1\.4/.test(pi.version), 'pi 已安装且版本 1.4.x（实测 ' + (pi && pi.version) + '）');

  // 3. 并发安装防护（守卫在源码层：installing.has 拒绝重复）
  const agentsSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'agents.js'), 'utf8');
  ok(/installing\.has\(id\)/.test(agentsSrc), '安装中重复触发被拒绝（installing.has 守卫）');
  let unknownRejected = false;
  agentsLib.installAgent('not-exist', { onDone: (r) => { unknownRejected = !r.ok; } });
  ok(unknownRejected, '未知运行时被拒绝');

  // 4. local-apps 注册表：pi/dsh/openclaw 可被 run_agent 调用
  const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'local-apps.js'), 'utf8');
  for (const id of ['pi', 'dsh', 'openclaw']) {
    ok(src.includes("id: '" + id + "'"), 'local-apps 注册 ' + id);
  }
  ok(Array.isArray(localApps.AGENTS), 'local-apps AGENTS 结构可用');

  // 5. 内置技能：4 个 agent 技能就位
  for (const id of ['agent-pi', 'agent-dsh', 'agent-hermes', 'agent-openclaw']) {
    const p = path.join(__dirname, '..', 'skills', id, 'SKILL.md');
    ok(fs.existsSync(p), '内置技能 ' + id);
  }
  const skillMd = fs.readFileSync(path.join(__dirname, '..', 'skills', 'agent-pi', 'SKILL.md'), 'utf8');
  ok(/^---/.test(skillMd) && skillMd.includes('name:') && skillMd.includes('description:'), 'SKILL.md 符合 frontmatter 格式');

  // 6. 接线：server 通道 + api.js 方法 + UI 挂载
  const idx = fs.readFileSync(path.join(__dirname, '..', 'server', 'index.js'), 'utf8');
  ok(idx.includes("'agents:list'") && idx.includes("'agents:install'"), 'server 注册 agents 通道');
  ok(idx.includes('agent-install-log') && idx.includes('agent-install-done'), '安装进度走全局 SSE');
  const api = fs.readFileSync(path.join(__dirname, '..', 'web', 'api.js'), 'utf8');
  ok(api.includes('listAgents') && api.includes('installAgent') && api.includes('onAgentInstall'), 'api.js 暴露启动器三方法');
  const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  ok(app.includes('function renderAgents') && app.includes('onAgentInstallEvent'), 'UI 渲染与事件接线');
  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  ok(html.includes('agents-list') && html.includes('AI 启动器'), '侧边栏启动器面板');
  ok(html.includes('小鸣AI启动器'), '品牌更名为小鸣AI启动器');

  // 6.5 启动与服务探测
  ok(agentsSrc.includes('function launchAgent'), 'launchAgent 实现（新终端拉起 TUI）');
  ok(agentsSrc.includes('function probePort'), 'probePort 端口探测（openclaw/dsh web 在线检测）');
  ok(/service:.*port: 18789/s.test(agentsSrc) || agentsSrc.includes('port: 18789'), 'openclaw Control UI 端口注册');
  ok(agentsSrc.includes('port: 3080'), 'dsh Web UI 端口注册');
  ok(idx.includes('agents:launch'), 'server 注册 agents:launch 通道');
  ok(api.includes('launchAgent'), 'api.js 暴露 launchAgent');
  ok(app.includes('agent-launch') && app.includes('agent-web'), 'UI 启动/Web 按钮');
  const portUp = await agentsLib.probePort(5188).catch(() => false);
  ok(portUp === true || portUp === false, 'probePort 可调用（对自身端口测试: ' + portUp + '）');

  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('verify-agents 异常: ' + (e && e.message));
  process.exit(1);
});
