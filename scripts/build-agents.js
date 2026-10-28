// build-agents —— 分体迷你启动器包：每个 AI 运行时一个独立的一键 exe。
//   Pi启动器.exe / DeepSeek启动器.exe / Hermes启动器.exe / OpenClaw启动器.exe
// 行为：双击 → 未安装则先装 → 新窗口拉起运行时 →（有 Web 界面的）自动开浏览器。
// 用法：npm run dist:agents
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync, execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist', 'agents');
const { version } = require(path.join(ROOT, 'package.json'));
const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

const FLAVORS = [
  { id: 'pi', exe: 'Pi启动器.exe', name: 'Pi Agent（编码代理）', icon: '🥧' },
  { id: 'dsh', exe: 'DeepSeek启动器.exe', name: 'DeepSeek Harness', icon: '🐋' },
  { id: 'hermes', exe: 'Hermes启动器.exe', name: 'Hermes Agent（自治代理）', icon: '☤' },
  { id: 'openclaw', exe: 'OpenClaw启动器.exe', name: 'OpenClaw（个人助理平台）', icon: '🦞' },
];

function die(msg) {
  console.error('构建失败：' + msg);
  process.exit(1);
}

fs.mkdirSync(DIST, { recursive: true });

for (const f of FLAVORS) {
  const out = path.join(DIST, f.exe);
  console.log(`▶ ${f.id} → ${f.exe}`);
  const r = spawnSync(
    'go',
    ['build', '-ldflags', `-s -w -X main.Version=v${version} -X main.BuildFlavor=${f.id}`, '-o', out, '.'],
    { cwd: path.join(ROOT, 'goserver'), stdio: 'inherit' },
  );
  if (r.status !== 0) die(`${f.id} go build 退出码 ${r.status}`);
  const mb = (fs.statSync(out).size / 1024 / 1024).toFixed(1);
  // 配套说明 + 单独 zip（注意：本机 fs.rmSync/中文文件名会崩，bsdtar 直接覆盖）
  const txtName = `${f.exe.replace(/\.exe$/, '')}-使用说明.txt`;
  fs.writeFileSync(
    path.join(DIST, txtName),
    [
      `${f.icon} ${f.exe.replace(/\.exe$/, '')} v${version} —— 一键启动 ${f.name}`,
      '作者 冯麒鸣 · 微信 Aigc1668888 · 欢迎商务合作',
      '',
      '【用法】双击 exe：未安装会先自动安装，随后拉起运行时并打开其界面。',
      '关闭弹出的运行时窗口即退出该运行时。',
      '依赖：Pi / DeepSeek 需要 Node.js（缺失时会提示并打开 nodejs.org）。',
      '更多 AI 运行时与统一技能/工具，请使用聚合版「小鸣AI启动器」。',
    ].join('\n'),
    'utf8',
  );
  const zip = `${f.exe.replace(/\.exe$/, '')}-v${version}-win64.zip`;
  execSync(`"${tarExe}" -a -cf "${zip}" "${f.exe}" "${txtName}"`, { cwd: DIST });
  console.log(`  ✓ ${f.exe}（${mb} MB）+ ${zip}`);
}

console.log(`\n分体包构建完成（dist/agents/，共 ${FLAVORS.length} 个）。聚合包请另跑 npm run dist:win。`);
