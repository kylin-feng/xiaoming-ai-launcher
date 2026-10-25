// live-browser-e2e.js — 真实 Edge/Chrome 端到端：open → extract → evaluate → screenshot → close
// 仅在装有系统浏览器的机器上跑（非 npm test 套件成员）
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const ba = require('../server/lib/browser-automation.js');

(async () => {
  const exe = ba.findBrowserPath([process.env.PUPPETEER_EXECUTABLE_PATH]);
  console.log('探测到浏览器：', exe);
  if (!exe) { console.log('跳过：本机无 Edge/Chrome'); process.exit(0); }

  // 用本地 data: 页避免依赖外网；必须声明 charset=utf-8，否则中文按系统 GBK 解码成乱码
  const html = 'data:text/html;charset=utf-8,' + encodeURIComponent(
    '<html><head><meta charset="utf-8"><title>E2E测试页</title></head><body>' +
    '<h1 id="title">你好自动化</h1>' +
    '<input id="box" value="">' +
    '<button id="btn" onclick="document.getElementById(\'out\').textContent=\'clicked\'">点我</button>' +
    '<div id="out"></div><ul><li class="it">甲</li><li class="it">乙</li></ul>' +
    '</body></html>'
  );

  let r = await ba.executeBrowserTool('browser_open', { url: html });
  console.log('[open]', r.split('\n')[0]);

  r = await ba.executeBrowserTool('browser_extract', { selector: '.it' });
  console.log('[extract .it]', JSON.stringify(r));
  if (!/甲/.test(r) || !/乙/.test(r)) { console.log('FAIL extract'); process.exit(1); }

  r = await ba.executeBrowserTool('browser_type', { selector: '#box', text: 'E2E输入' });
  console.log('[type]', r);

  r = await ba.executeBrowserTool('browser_evaluate', { script: 'return document.getElementById("box").value' });
  console.log('[evaluate box.value]', JSON.stringify(r));
  if (!/E2E输入/.test(r)) { console.log('FAIL type/evaluate'); process.exit(1); }

  r = await ba.executeBrowserTool('browser_click', { selector: '#btn' });
  console.log('[click]', r);
  r = await ba.executeBrowserTool('browser_evaluate', { script: 'return document.getElementById("out").textContent' });
  console.log('[evaluate out]', JSON.stringify(r));
  if (!/clicked/.test(r)) { console.log('FAIL click'); process.exit(1); }

  const shot = path.join(os.tmpdir(), 'codeming-e2e-' + Date.now() + '.png');
  r = await ba.executeBrowserTool('browser_screenshot', { path: shot });
  console.log('[screenshot]', r);
  const sz = fs.existsSync(shot) ? fs.statSync(shot).size : 0;
  console.log('截图字节数：', sz);
  if (sz < 1000) { console.log('FAIL screenshot too small'); process.exit(1); }
  fs.unlinkSync(shot);

  r = await ba.executeBrowserTool('browser_close', {});
  console.log('[close]', r);
  console.log('\nLIVE E2E 全部通过');
  process.exit(0);
})().catch((e) => { console.error('E2E 异常：', e); process.exit(1); });
