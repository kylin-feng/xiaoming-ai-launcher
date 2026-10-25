// verify-tools-x.js — 新能力链路验证：浏览器自动化 / 本地软件控制 / 飞书连接器（全离线，依赖注入 mock）
// 覆盖：模块纯逻辑、mock 执行、TOOLS 注册、tools.js 分发、main/preload/renderer 接线
'use strict';

const fs = require('fs');
const path = require('path');
const browserAuto = require('../server/lib/browser-automation.js');
const localApps = require('../server/lib/local-apps.js');
const feishu = require('../server/lib/feishu.js');
const tools = require('../server/lib/tools.js');
const llm = require('../server/lib/llm.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

// ================= 1. 浏览器自动化 =================
console.log('\n[1] browser-automation.js');

// findBrowserPath：env 覆盖优先、存在性注入、找不到返回 null
const existsStub = (p) => p === '/fake/edge.exe' || p === 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
ok(browserAuto.findBrowserPath(['/fake/edge.exe'], existsStub) === '/fake/edge.exe', 'env 覆盖路径优先');
ok(
  browserAuto.findBrowserPath([], (p) => p === 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'),
  '候选列表命中 Chrome（win 路径）'
);
ok(browserAuto.findBrowserPath(['/nope.exe'], () => false) === null, '找不到浏览器返回 null');

// normalizeUrl：裸域名补协议、已带协议放行（含 file/data 本地页）、host:port 不误判
ok(browserAuto.normalizeUrl('example.com') === 'https://example.com', 'normalizeUrl 裸域名补 https');
ok(browserAuto.normalizeUrl('https://a.cn/x') === 'https://a.cn/x', 'normalizeUrl https 原样');
ok(browserAuto.normalizeUrl('http://a.cn') === 'http://a.cn', 'normalizeUrl http 不升级');
ok(browserAuto.normalizeUrl('file:///C:/t.html') === 'file:///C:/t.html', 'normalizeUrl file: 放行（本地 HTML 自动化）');
ok(browserAuto.normalizeUrl('data:text/html,hi') === 'data:text/html,hi', 'normalizeUrl data: 放行');
ok(browserAuto.normalizeUrl('localhost:8080') === 'https://localhost:8080', 'normalizeUrl host:port 不当作协议');
ok(browserAuto.normalizeUrl('') === '', 'normalizeUrl 空串');

// executeBrowserTool：注入假 page，验证各动作
(async () => {
  const calls = [];
  const fakePage = {
    url: () => 'https://example.com/x',
    title: () => Promise.resolve('示例页'),
    goto: (u, o) => { calls.push(['goto', u]); return Promise.resolve(); },
    click: (s) => { calls.push(['click', s]); return Promise.resolve(); },
    type: (s, t) => { calls.push(['type', s, t]); return Promise.resolve(); },
    waitForSelector: (s) => { calls.push(['wait', s]); return Promise.resolve(); },
    $$eval: (s, fn) => { calls.push(['evalsel', s]); return Promise.resolve(['条目一', '条目二']); },
    evaluate: (js) => { calls.push(['evaluate']); return Promise.resolve('JS结果'); },
    screenshot: (o) => { calls.push(['screenshot', o.path]); fs.mkdirSync(path.dirname(o.path), { recursive: true }); fs.writeFileSync(o.path, 'fakepng'); return Promise.resolve(); },
    keyboard: { press: (k) => { calls.push(['press', k]); return Promise.resolve(); } },
  };
  browserAuto._setEnsurePage(() => Promise.resolve(fakePage));

  let r = await browserAuto.executeBrowserTool('browser_open', { url: 'example.com' });
  ok(/已打开/.test(r) && /example\.com/.test(r), 'browser_open 返回打开成功文本');
  ok(calls.some((c) => c[0] === 'goto' && c[1] === 'https://example.com'), 'browser_open 自动补 https://');

  r = await browserAuto.executeBrowserTool('browser_open', {});
  ok(/^错误：缺少 url/.test(r), 'browser_open 缺 url 报错');

  r = await browserAuto.executeBrowserTool('browser_click', { selector: '#btn' });
  ok(/已点击/.test(r) && calls.some((c) => c[0] === 'click' && c[1] === '#btn'), 'browser_click 点击选择器');

  r = await browserAuto.executeBrowserTool('browser_click', {});
  ok(/^错误：缺少 selector/.test(r), 'browser_click 缺 selector 报错');

  r = await browserAuto.executeBrowserTool('browser_type', { selector: 'input[name=q]', text: '搜索词', pressEnter: true });
  ok(/输入「搜索词」/.test(r) && /并回车/.test(r), 'browser_type 输入 + 回车文案');
  ok(calls.some((c) => c[0] === 'type' && c[2] === '搜索词'), 'browser_type 实际调用 page.type');
  ok(calls.some((c) => c[0] === 'press' && c[1] === 'Enter'), 'pressEnter 触发 Enter');

  r = await browserAuto.executeBrowserTool('browser_type', { selector: 'input', text: '' });
  ok(/^错误：缺少 text/.test(r), 'browser_type 空 text 报错');

  r = await browserAuto.executeBrowserTool('browser_extract', { selector: '.item' });
  ok(/条目一/.test(r) && /条目二/.test(r), 'browser_extract 按 selector 提取多条');

  fakePage.$$eval = () => Promise.reject(new Error('not found'));
  r = await browserAuto.executeBrowserTool('browser_extract', { selector: '.missing' });
  ok(/^错误：页面中未找到/.test(r), 'browser_extract selector 无匹配报错');
  fakePage.$$eval = (s) => Promise.resolve(['a', 'b']);

  fakePage.evaluate = () => Promise.resolve('正文内容');
  r = await browserAuto.executeBrowserTool('browser_extract', {});
  ok(/标题：示例页/.test(r) && /正文内容/.test(r), 'browser_extract 整页模式含标题正文');

  const shotPath = path.join(require('os').tmpdir(), 'codeming-test-shot.png');
  r = await browserAuto.executeBrowserTool('browser_screenshot', { path: shotPath });
  ok(/截图已保存/.test(r) && fs.existsSync(shotPath), 'browser_screenshot 保存到指定路径');
  fs.unlinkSync(shotPath);

  fakePage.evaluate = () => Promise.resolve('JS结果'); // 还原（整页提取测试改过它）
  r = await browserAuto.executeBrowserTool('browser_evaluate', { script: 'return 1+1' });
  ok(/JS结果/.test(r), 'browser_evaluate 返回脚本结果');
  r = await browserAuto.executeBrowserTool('browser_evaluate', {});
  ok(/^错误：缺少 script/.test(r), 'browser_evaluate 缺 script 报错');

  fakePage.evaluate = () => { throw new Error('页面脚本崩了'); };
  r = await browserAuto.executeBrowserTool('browser_evaluate', { script: 'bad((' });
  ok(/^错误：脚本执行失败/.test(r), 'browser_evaluate 页面异常被捕获');

  r = await browserAuto.executeBrowserTool('browser_close', {});
  ok(/没有打开的受控浏览器/.test(r), 'browser_close 无浏览器时提示');

  r = await browserAuto.executeBrowserTool('browser_nothing', {});
  ok(/未知浏览器工具/.test(r), '未知 browser 工具名报错');

  // 假 page.goto 抛错 → executeBrowserTool 兜底捕获
  fakePage.goto = () => Promise.reject(new Error('net::ERR_FAILED'));
  r = await browserAuto.executeBrowserTool('browser_open', { url: 'http://bad' });
  ok(/^错误：/.test(r) && /ERR_FAILED/.test(r), '导航异常被兜底捕获');

  browserAuto._setEnsurePage(null); // 还原

  // ================= 2. 本地软件控制 =================
  console.log('\n[2] local-apps.js');

  ok(localApps.AGENTS.length >= 5, 'agent 注册表含 opencode/claude/codex/gemini/qwen');
  ok(localApps.findEntry('opencode') && localApps.findEntry('CLAUDE'), 'findEntry 大小写不敏感');
  ok(localApps.findEntry('rm-rf') === null, '未注册 id 返回 null（白名单外不可用）');
  ok(localApps.findEntry('vscode').kind === 'app', 'vscode 在应用白名单');

  // detectEntry：注入 execFileSync mock
  const execStub = (cmd, args) => {
    if (args[0] === 'opencode' || args[0] === 'opencode.exe') return 'C:\\bin\\opencode.exe\n';
    throw new Error('not found');
  };
  const det = localApps.detectEntry(localApps.findEntry('opencode'), { execFileSyncImpl: execStub });
  ok(det.available && /opencode/.test(det.path), 'detectEntry 探测到 opencode');
  const det2 = localApps.detectEntry(localApps.findEntry('claude'), { execFileSyncImpl: execStub });
  ok(!det2.available, 'detectEntry 未装 claude 返回不可用');

  // listLocalApps：全部注册条目都有 available 字段
  const list = localApps.listLocalApps({ execFileSyncImpl: execStub });
  ok(list.length === localApps.ALL_ENTRIES.length, 'listLocalApps 返回全部条目');
  ok(list.every((a) => typeof a.available === 'boolean' && a.id && a.zh), '每条含 id/zh/available');

  // runAgent：注入 execFile mock
  let agentSpec = null;
  const execFileStub = (file, args, o) => {
    agentSpec = { file, args, o };
    return Promise.resolve({ stdout: 'agent 完成：修好了 bug', stderr: '' });
  };
  let ra = await localApps.runAgent('opencode', '帮我修复 login bug', { execFileImpl: execFileStub, workingDir: 'C:\\proj' });
  ok(ra.ok && /修好了/.test(ra.output), 'runAgent 成功返回输出');
  ok(agentSpec.file === 'opencode' && agentSpec.args[0] === 'run' && agentSpec.args[1] === '帮我修复 login bug', 'opencode 用 run 子命令 + prompt argv');
  ok(agentSpec.o.cwd === 'C:\\proj', 'working_dir 传入 cwd');
  ok(agentSpec.o.timeout >= 60000, 'agent 执行有超时保护');

  ra = await localApps.runAgent('claude', 'x', { execFileImpl: execFileStub });
  ok(agentSpec.args[0] === '-p', 'claude 用 -p 非交互');
  ra = await localApps.runAgent('codex', 'x', { execFileImpl: execFileStub });
  ok(agentSpec.args[0] === 'exec', 'codex 用 exec 子命令');

  ra = await localApps.runAgent('hackyou', 'x', { execFileImpl: execFileStub });
  ok(!ra.ok && /未注册/.test(ra.output), 'runAgent 白名单外 id 被拒');
  ra = await localApps.runAgent('vscode', 'x', { execFileImpl: execFileStub });
  ok(!ra.ok && /未注册/.test(ra.output), 'runAgent 不能把 GUI 应用当 agent 跑');
  ra = await localApps.runAgent('opencode', '', { execFileImpl: execFileStub });
  ok(!ra.ok && /缺少 prompt/.test(ra.output), 'runAgent 空 prompt 被拒');

  // 执行失败 / 超时不抛错
  ra = await localApps.runAgent('opencode', 'x', { execFileImpl: () => Promise.reject(Object.assign(new Error('spawn ENOENT'), {})) });
  ok(!ra.ok && /ENOENT/.test(ra.output), 'runAgent spawn 失败返回错误文本');
  ra = await localApps.runAgent('opencode', 'x', {
    execFileImpl: () => Promise.reject(Object.assign(new Error('timeout'), { killed: true, stdout: 'partial' })),
    timeoutMs: 1000,
  });
  ok(!ra.ok && /超时/.test(ra.output) && /partial/.test(ra.output), 'runAgent 超时带部分输出');

  // 输出截断
  ra = await localApps.runAgent('opencode', 'x', { execFileImpl: () => Promise.resolve({ stdout: 'y'.repeat(30000), stderr: '' }) });
  ok(ra.ok && ra.output.length < 13000 && /截断/.test(ra.output), 'runAgent 超长输出截断');

  // launchApp：注入 spawn mock
  let spawnSpec = null;
  const spawnStub = (file, args) => {
    spawnSpec = { file, args };
    return { unref: () => {} };
  };
  let la = localApps.launchApp('vscode', { spawnImpl: spawnStub });
  ok(la.ok && spawnSpec.args.includes('code'), 'launchApp vscode 调 code 命令');
  la = localApps.launchApp('malware', { spawnImpl: spawnStub });
  ok(!la.ok && /未注册/.test(la.message), 'launchApp 白名单外被拒');

  // ================= 3. 飞书连接器 =================
  console.log('\n[3] feishu.js');

  // classifyRecipient
  ok(feishu.classifyRecipient('oc_abc123').type === 'chat_id', 'oc_ 识别为群 chat_id');
  ok(feishu.classifyRecipient('ou_xyz789').type === 'open_id', 'ou_ 识别为 open_id');
  ok(feishu.classifyRecipient('a@b.com').type === 'email', '邮箱识别');
  ok(feishu.classifyRecipient('13800138000').type === 'mobile', '手机号识别');
  ok(feishu.classifyRecipient('+8613800138000').value === '13800138000', '+86 前缀剥掉');
  ok(feishu.classifyRecipient('技术群') === null, '群名无法直接解析（返回 null）');
  ok(feishu.classifyRecipient('') === null, '空串返回 null');

  // fetch mock：按路径路由
  function mockFetch(routes) {
    return async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      for (const [match, resp] of routes) {
        if (String(url).includes(match)) return { status: 200, ok: true, json: async () => resp(body, init) };
      }
      return { status: 404, ok: false, json: async () => ({ code: 404, msg: 'no route' }) };
    };
  }
  const TOKEN = { code: 0, tenant_access_token: 't-abc', expire: 7200 };
  feishu._clearTokenCache();

  // getToken：缺凭据 / 成功缓存 / 失败
  let t = await feishu.getToken('', '', {});
  ok(!t.ok && /App ID/.test(t.message), 'getToken 缺凭据提示绑定');

  let tokenCalls = 0;
  const f1 = mockFetch([['tenant_access_token', () => { tokenCalls++; return TOKEN; }]]);
  t = await feishu.getToken('cli_a', 'sec', { fetchImpl: f1 });
  ok(t.ok && t.token === 't-abc', 'getToken 成功返回 token');
  t = await feishu.getToken('cli_a', 'sec', { fetchImpl: f1 });
  ok(t.ok && tokenCalls === 1, 'getToken 第二次命中缓存（不再请求）');

  const fBad = mockFetch([['tenant_access_token', () => ({ code: 10003, msg: 'invalid app_secret' })]]);
  t = await feishu.getToken('cli_bad', 'wrong', { fetchImpl: fBad });
  ok(!t.ok && /invalid app_secret/.test(t.message), 'App Secret 错误返回飞书 msg');

  // resolveUser：邮箱 → open_id
  const f2 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['batch_get_id', (b) => ({ code: 0, data: { user_list: [{ user_id: 'ou_found1' }] } })],
  ]);
  let ru = await feishu.resolveUser('cli_a', 'sec', 'zhang@corp.com', { fetchImpl: f2 });
  ok(ru.ok && ru.openId === 'ou_found1', '邮箱解析出 open_id');

  const f3 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['batch_get_id', () => ({ code: 0, data: { user_list: [{}] } })],
  ]);
  ru = await feishu.resolveUser('cli_a', 'sec', 'nobody@corp.com', { fetchImpl: f3 });
  ok(!ru.ok && /未找到/.test(ru.message), '通讯录查无此人给出权限提示');

  ru = await feishu.resolveUser('cli_a', 'sec', 'ou_direct1', { fetchImpl: f2 });
  ok(ru.ok && ru.openId === 'ou_direct1', 'open_id 直接透传（不查通讯录）');

  ru = await feishu.resolveUser('cli_a', 'sec', '某个群名', { fetchImpl: f2 });
  ok(!ru.ok && /无法识别/.test(ru.message), '群名解析失败提示改用 chat_id');

  // sendText：open_id 直发 / 邮箱解析后发 / 空文本 / API 失败
  let sentBody = null;
  const f4 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['/im/v1/messages', (b, init) => { sentBody = { b, url: init && init.url }; return { code: 0, data: { message_id: 'om_1' } }; }],
  ]);
  let st = await feishu.sendText('cli_a', 'sec', 'ou_u1', '开会了', { fetchImpl: f4 });
  ok(st.ok && st.messageId === 'om_1', 'sendText open_id 发送成功');
  ok(sentBody.b.receive_id === 'ou_u1' && sentBody.b.msg_type === 'text', '发送 body 结构正确');
  ok(JSON.parse(sentBody.b.content).text === '开会了', 'content 是 JSON 化的 text');

  st = await feishu.sendText('cli_a', 'sec', 'ou_u1', '', { fetchImpl: f4 });
  ok(!st.ok && /不能为空/.test(st.message), 'sendText 空文本被拒');

  const f5 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['batch_get_id', () => ({ code: 0, data: { user_list: [{ user_id: 'ou_byemail' }] } })],
    ['/im/v1/messages', () => ({ code: 0, data: { message_id: 'om_2' } })],
  ]);
  st = await feishu.sendText('cli_a', 'sec', 'li@corp.com', '你好', { fetchImpl: f5 });
  ok(st.ok && st.messageId === 'om_2', 'sendText 邮箱自动解析后发送');

  const f6 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['/im/v1/messages', () => ({ code: 230002, msg: 'bot not in chat' })],
  ]);
  st = await feishu.sendText('cli_a', 'sec', 'oc_c1', 'hi', { fetchImpl: f6 });
  ok(!st.ok && /bot not in chat/.test(st.message), '发送失败透传飞书 msg');

  // listChats
  const f7 = mockFetch([
    ['tenant_access_token', () => TOKEN],
    ['/im/v1/chats', () => ({ code: 0, data: { items: [{ chat_id: 'oc_1', name: '技术群', description: '' }] } })],
  ]);
  const lc = await feishu.listChats('cli_a', 'sec', { fetchImpl: f7 });
  ok(lc.ok && lc.chats[0].chatId === 'oc_1' && lc.chats[0].name === '技术群', 'listChats 返回群列表');

  // testConnection：成功 / 失败
  const tc1 = await feishu.testConnection('cli_a', 'sec', { fetchImpl: f1 });
  ok(tc1.ok && /成功/.test(tc1.message), 'testConnection 成功');
  const tc2 = await feishu.testConnection('cli_x', 'bad', { fetchImpl: fBad });
  ok(!tc2.ok, 'testConnection 凭据错误返回失败');
  feishu._clearTokenCache();

  // ================= 4. tools.js 分发 =================
  console.log('\n[4] tools.js executeTool 分发');

  // browser_* 走 executeBrowserTool（用注入假 page 验证贯通）
  browserAuto._setEnsurePage(() => Promise.resolve({
    url: () => 'https://t.cn', title: () => Promise.resolve('T'),
    goto: () => Promise.resolve(),
  }));
  let er = await tools.executeTool('browser_open', { url: 'https://t.cn' }, {});
  ok(/已打开/.test(er), 'executeTool 分发 browser_open');
  browserAuto._setEnsurePage(null);

  // list_local_apps
  er = await tools.executeTool('list_local_apps', {}, {});
  ok(/AI 编程工具/.test(er) && /opencode/.test(er) && /应用：/.test(er), 'list_local_apps 输出分组列表');

  // run_agent 未注册 / 未安装
  er = await tools.executeTool('run_agent', { app: 'nope', prompt: 'x' }, {});
  ok(/^错误：未注册/.test(er), 'run_agent 未注册 id 拒绝');
  // 注入 stub execFile，避免本机真装了 agent 时把交互式 CLI 拉起来卡死
  const stubExecFile = () => Promise.resolve({ stdout: 'stub agent 输出', stderr: '' });
  er = await tools.executeTool('run_agent', { app: 'opencode', prompt: 'x' }, { runAgentOpts: { execFileImpl: stubExecFile } });
  ok(/^错误：本机未检测到/.test(er) || /stub agent 输出/.test(er), 'run_agent 未装则提示安装，已装则走注入 stub 执行（不真拉起进程）');

  // launch_app 未注册
  er = await tools.executeTool('launch_app', { name: 'evil' }, {});
  ok(/未注册的应用/.test(er), 'launch_app 白名单外拒绝');

  // send_feishu_message 未绑定
  er = await tools.executeTool('send_feishu_message', { to: 'ou_1', text: 'hi' }, { feishu: {} });
  ok(/尚未绑定飞书/.test(er), '飞书未绑定时提示去设置页绑定');
  er = await tools.executeTool('list_feishu_chats', {}, { feishu: {} });
  ok(/尚未绑定飞书/.test(er), 'list_feishu_chats 未绑定同样提示');

  // send_feishu_message 已绑定（feishu 凭据注入 + 真实 fetch 不可达时给网络错误——用假凭据走真实网络不合适，这里只验证参数校验）
  er = await tools.executeTool('send_feishu_message', { to: '', text: 'hi' }, { feishu: { appId: 'cli_a', appSecret: 's' } });
  ok(/^错误：缺少 to/.test(er), 'send_feishu_message 缺 to 报错');
  er = await tools.executeTool('send_feishu_message', { to: 'ou_1', text: '' }, { feishu: { appId: 'cli_a', appSecret: 's' } });
  ok(/^错误：缺少 text/.test(er), 'send_feishu_message 缺 text 报错');

  // ================= 5. llm.js TOOLS 注册 =================
  console.log('\n[5] llm.js TOOLS 注册与系统提示');

  const names = llm.TOOLS.map((t) => t.function.name);
  for (const n of ['browser_open', 'browser_click', 'browser_type', 'browser_extract', 'browser_screenshot', 'browser_evaluate', 'browser_close', 'list_local_apps', 'run_agent', 'launch_app', 'send_feishu_message', 'list_feishu_chats']) {
    ok(names.includes(n), 'TOOLS 含 ' + n);
  }
  ok(names.length >= 26, 'TOOLS 只增不减（当前 ' + names.length + '）');
  // schema 合法性
  for (const t of llm.TOOLS) {
    if (t.type !== 'function' || !t.function.name || !t.function.description || !t.function.parameters) { fail++; console.log('  FAIL: TOOLS schema 不合法 ' + JSON.stringify(t).slice(0, 80)); }
  }
  pass++; console.log('  ok: 所有工具 schema 合法');
  const sys = llm.buildSystemPrompt([], '');
  ok(/browser_/.test(sys) && /run_agent/.test(sys) && /send_feishu_message/.test(sys), '系统提示提及三类新能力');

  // ================= 6. 源码接线 =================
  console.log('\n[6] 源码接线（main/preload/web/package）');

  const readServer = () => ['server/index.js', 'server/core/chat.js', 'server/core/skills.js', 'server/core/config.js', 'server/core/paths.js', 'server/lib/tools.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const mainSrc = readServer();
  ok(/feishu\.js/.test(mainSrc), 'server 引入 feishu.js');
  ok(/browser-automation\.js/.test(mainSrc), 'server 引入 browser-automation.js');
  for (const ch of ['feishu:get', 'feishu:save', 'feishu:unbind', 'feishu:test', 'feishu:send', 'feishu:lookup', 'feishu:chats', 'apps:list']) {
    ok(mainSrc.includes("'" + ch + "'"), 'server 注册通道 ' + ch);
  }
  ok(/feishu: \{ appId/.test(mainSrc), 'executeTool 注入飞书凭据');
  ok(/feishu: \{ \.\.\.base\.feishu/.test(mainSrc), 'loadConfig 深合并 feishu');
  ok(/closeBrowser/.test(mainSrc), '退出前关闭受控浏览器');
  ok(/feishu: \{\s*appId: ''/.test(mainSrc), 'DEFAULT_CONFIG 含 feishu 段');

  const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'api.js'), 'utf8');
  for (const fn of ['getFeishu', 'saveFeishu', 'unbindFeishu', 'testFeishu', 'sendFeishu', 'lookupFeishuUser', 'listFeishuChats', 'listLocalApps']) {
    ok(preloadSrc.includes(fn + ':'), 'api.js 暴露 ' + fn);
  }

  const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
  for (const id of ['cfg-feishu-appid', 'cfg-feishu-secret', 'btn-feishu-test', 'btn-feishu-unbind', 'feishu-badge', 'feishu-status']) {
    ok(html.includes(id), 'index.html 含 #' + id);
  }

  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
  ok(/function testFeishu/.test(appSrc) && /function unbindFeishu/.test(appSrc), 'app.js 有 testFeishu/unbindFeishu');
  ok(/btn-feishu-test'\)\.addEventListener/.test(appSrc), 'app.js 接线测试按钮');
  ok(appSrc.includes("startsWith('/feishu ')"), 'app.js 有 /feishu 带参命令');
  ok(/listAppsCommand/.test(appSrc) && appSrc.includes("'/apps'"), 'app.js 有 /apps 命令');
  ok(/saveFeishu/.test(appSrc), 'saveSettings 保存飞书凭据');

  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  ok(pkg.dependencies['puppeteer-core'], 'package.json 依赖 puppeteer-core');
  // 前后端分离后纯模块在 server/ 目录，build.files 以目录通配收录
  for (const f of ['server/**/*', 'web/**/*', 'desktop/**/*']) {
    ok(pkg.build.files.includes(f), 'build.files 含 ' + f);
  }

  const css = fs.readFileSync(path.join(__dirname, '..', 'web', 'style.css'), 'utf8');
  ok(/k-browser/.test(css), 'style.css 有浏览器步骤配色');
  ok(/feishu-status/.test(css) && /cfg-section-title/.test(css), 'style.css 有飞书设置区样式');

  // ================= 汇总 =================
  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  if (fail) process.exit(1);
  console.log('verify-tools-x.js 全部通过');
})().catch((e) => {
  console.error('测试异常退出：', e);
  process.exit(1);
});
