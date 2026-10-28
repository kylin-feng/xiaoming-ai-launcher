// build-win —— Windows 一键启动发布包构建：
//   1. 前端产物 + 内置技能 + 提示词 → goserver/embedded/（go:embed 打进二进制）
//   2. go build 出单文件 exe（便携模式：无仓库目录也能跑，前端/技能走内嵌）
//   3. dist/ 下产出 exe + 使用说明 + zip 安装包
// 用法：npm run dist:win   （会先自动 npm run web:build）
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EMBED = path.join(ROOT, 'goserver', 'embedded');
const DIST = path.join(ROOT, 'dist');
const { version } = require(path.join(ROOT, 'package.json'));

// 版本风味：webapp/.env 的 VITE_FLAVOR 决定品牌与产物命名（all=聚合版）
const FLAVOR_NAMES = {
  all: '小鸣AI启动器',
  dsh: '小鸣AI启动器-DeepSeek版',
  pi: '小鸣AI启动器-Pi版',
  hermes: '小鸣AI启动器-Hermes版',
  openclaw: '小鸣AI启动器-OpenClaw版',
};
let flavor = 'all';
try {
  const envTxt = fs.readFileSync(path.join(ROOT, 'webapp', '.env'), 'utf8');
  const m = /VITE_FLAVOR\s*=\s*(\w+)/.exec(envTxt);
  if (m && FLAVOR_NAMES[m[1]]) flavor = m[1];
} catch { /* 无 .env = 聚合版 */ }
const BASE_NAME = FLAVOR_NAMES[flavor];
const EXE_NAME = BASE_NAME + '.exe';

function die(msg) {
  console.error('构建失败：' + msg);
  process.exit(1);
}

function copyInto(srcDir, name) {
  const src = path.join(ROOT, srcDir);
  if (!fs.existsSync(src)) die(`缺少 ${srcDir}/（请先 npm run web:build 或检查目录）`);
  fs.cpSync(src, path.join(EMBED, name), { recursive: true });
  console.log(`  内嵌 ${name}/ ← ${srcDir}/`);
}

// 1. 填充内嵌资源
console.log('[1/3] 填充 goserver/embedded/ …');
fs.rmSync(EMBED, { recursive: true, force: true });
fs.mkdirSync(EMBED, { recursive: true });
copyInto('web-react', 'web-react');
copyInto('skills', 'skills');
copyInto('prompts', 'prompts');

// 2. 编译单文件 exe
console.log('[2/3] go build …');
fs.mkdirSync(DIST, { recursive: true });
const exeOut = path.join(DIST, EXE_NAME);
const build = spawnSync('go', ['build', '-ldflags', `-s -w -X main.Version=v${version} -X main.FlavorFilter=${flavor}`, '-o', exeOut, '.'], {
  cwd: path.join(ROOT, 'goserver'),
  stdio: 'inherit',
});
if (build.status !== 0) die('go build 退出码 ' + build.status);
console.log('  产出 ' + exeOut);

// 3. 使用说明 + zip
console.log('[3/3] 打包 zip …');
try {
const readme = path.join(DIST, '使用说明.txt');
fs.writeFileSync(
  readme,
  [
    `${BASE_NAME} v${version}（Windows 便携版）`,
    '作者 冯麒鸣 · 微信 Aigc1668888 · 欢迎商务合作',
    '',
    '【安装】无需安装：解压到任意目录，双击「' + EXE_NAME + '」即可。',
    '双击后会自动启动本地服务并打开浏览器（默认 http://127.0.0.1:5288）。',
    '',
    '【首次使用】',
    '1. 页面右上角「设置」→ 填写模型 API Key（或使用官方中转激活码）。',
    '2. 设置 → AI 启动器：可一键安装/启动 pi、DeepSeek Harness、Hermes、OpenClaw。',
    '3. 关闭黑色控制台窗口即退出应用；数据保存在 %APPDATA%\\codeming。',
    '',
    '【常见问题】',
    '- 浏览器没自动打开：手动访问 http://127.0.0.1:5288',
    '- SmartScreen 拦截：点「更多信息」→「仍要运行」（未签名 exe 的正常提示）。',
    '- 不想自动开浏览器：设置环境变量 CODEMING_NO_BROWSER=1 再启动。',
    '- 端口冲突：设置环境变量 PORT=其他端口（默认 5288）。',
    '',
    '本程序纯本地运行，不出网收集任何数据。',
  ].join('\n'),
  'utf8',
);
console.log('  说明已写');

const zipPath = path.join(DIST, `${BASE_NAME}-v${version}-win64.zip`);
console.log('  开始 tar …', zipPath);
// 注意：本机（cp936/Node24/libuv）fs.rmSync 删中文文件名会静默崩溃（exit 127），勿用；
// bsdtar -c 会直接覆盖旧 zip，无需预删除。
const { execSync } = require('child_process');
const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
execSync(`"${tarExe}" -a -cf "${`${BASE_NAME}-v${version}-win64.zip`}" "${EXE_NAME}" "使用说明.txt"`, { cwd: DIST, stdio: 'pipe' });

// 4. 还原 embedded/ 为占位，避免开发构建打进过期资源
fs.rmSync(EMBED, { recursive: true, force: true });
fs.mkdirSync(EMBED, { recursive: true });
fs.writeFileSync(path.join(EMBED, 'README.md'), '占位文件：开发模式下保持 go:embed 可编译；发布构建时此目录会被完整替换。\n');

const mb = (fs.statSync(exeOut).size / 1024 / 1024).toFixed(1);
console.log(`\n构建完成：`);
console.log(`  ${exeOut}（${mb} MB，双击即用）`);
console.log(`  ${zipPath}`);
console.log(`  ${readme}`);
} catch (e) {
  die(e.message);
}
