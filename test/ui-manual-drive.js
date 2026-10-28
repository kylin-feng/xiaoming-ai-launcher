// 手动全链路（需后端+模型+Chrome 在线，不入 npm test） UI 驱动测试（浏览器实测）：一次进程内完成 开→验→点→聊→证→截→关
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { executeTool } = require('../server/lib/tools.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t = (n, a) => executeTool(n, a, {});
const ev = async (js) => {
  const r = await t('browser_evaluate', { script: js });
  try { return JSON.parse(r); } catch { return r; }
};

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log(`PASS ${name}${extra ? ' — ' + extra : ''}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`); }
}

(async () => {
  // 1. 打开
  console.log((await t('browser_open', { url: 'http://127.0.0.1:5188/' })).slice(0, 40));
  await sleep(3500);

  // 2. 基础 DOM
  const dom = await ev(`return (function(){
    const tabs = [...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(x=>['对话','技能','插件'].includes(x));
    return JSON.stringify({
      title: document.title,
      tabs: tabs.join(','),
      hasAuthor: document.body.innerText.includes('冯麒鸣'),
      hasPill: !![...document.querySelectorAll('button')].find(b=>b.textContent.includes('多智能体')),
      hasTextarea: !!document.querySelector('textarea')
    });
  })()`);
  check('页面标题', dom.title && dom.title.length > 0, dom.title);
  check('三页签(对话/技能/插件)', dom.tabs === '对话,技能,插件', dom.tabs);
  check('署名可见', dom.hasAuthor === true);
  check('多智能体入口(能力探测生效)', dom.hasPill === true);
  check('输入框存在', dom.hasTextarea === true);

  // 3. 插件页
  await t('browser_click', { selector: 'button:nth-of-type(1)' }); // 无害点击探测
  const plugClick = await ev(`return (function(){
    const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='插件'); if(b){b.click();return 'clicked'} return 'notfound';
  })()`);
  await sleep(1200);
  const plug = await ev(`return (function(){
    const txt=document.querySelector('aside').innerText;
    return JSON.stringify({ hasEcho: txt.includes('回声测试'), hasFetch: txt.includes('网页抓取'), hasPresets: txt.includes('推荐插件') });
  })()`);
  check('插件页-已装插件可见', plugClick === 'clicked' && plug.hasEcho === true && plug.hasFetch === true, JSON.stringify(plug));

  // 4. 技能页
  await ev(`return ([...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='技能')||{}).click(), 'ok'`);
  await sleep(800);
  const skill = await ev(`return JSON.stringify({ count: document.querySelectorAll('aside .group, aside [class*=group]').length, text: document.querySelector('aside').innerText.slice(0,80) })`);
  check('技能页有内容', (skill.text || '').length > 10, (skill.text || '').slice(0, 30).replace(/\n/g, ' '));

  // 5. 回对话页 + 发起带工具调用的聊天
  await ev(`return ([...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='对话')||{}).click(), 'ok'`);
  await sleep(500);
  const target = path.join(os.tmpdir(), 'xm-ui-tool-test.txt');
  const prompt = `请依次完成：1) 用 write_file 工具在 ${target.replace(/\\/g, '/')} 写入内容"UI全链路验收通过"; 2) 用 read_file 读取它并原样告诉我内容。`;
  await t('browser_type', { selector: 'textarea', text: prompt });
  const sent = await ev(`return (async function(){
    const ta = document.querySelector('textarea'); if(!ta) return 'no-ta';
    // 值兜底：browser_type 失效时用原生 setter 触发 React 受控更新
    if (!ta.value.trim()) {
      const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      set.call(ta, ${JSON.stringify(prompt)});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 400));
    }
    let root = ta; for (let i=0;i<5&&root;i++) root = root.parentElement;
    for (let i=0;i<5;i++) {
      const btns = [...(root||document).querySelectorAll('button')];
      const send = btns.find(b=>{const s=b.querySelector('svg');const c=(s&&s.getAttribute('class'))||'';return !b.disabled && /arrow-up|send/.test(c)});
      if (send) { send.click(); await new Promise(r=>setTimeout(r,600)); if(!ta.value.trim()) return 'send-btn'; }
      await new Promise(r=>setTimeout(r,500));
    }
    return 'not-sent(value=' + ta.value.length + ')';
  })()`);
  check('消息已发送', sent === 'send-btn' || sent === 'enter-only', sent);

  // 6. 等待回复完成（过程块出现 已完成 + 助手消息含文件内容）
  let chatOk = null;
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    chatOk = await ev(`return (function(){
      const txt=document.body.innerText;
      return JSON.stringify({
        hasSteps: txt.includes('步') && (txt.includes('已完成')||txt.includes('正在工作')),
        toolNames: /write_file|read_file|写入|读取/.test(txt),
        hasAnswer: txt.includes('UI全链路验收通过'),
        streaming: txt.includes('正在工作')
      });
    })()`);
    if (chatOk.hasAnswer && !chatOk.streaming) break;
  }
  check('聊天-过程块出现', chatOk && chatOk.hasSteps === true, JSON.stringify(chatOk));
  check('聊天-工具调用执行', chatOk && chatOk.toolNames === true);
  check('聊天-模型给出文件内容', chatOk && chatOk.hasAnswer === true);
  const fileOnDisk = fs.existsSync(target) && fs.readFileSync(target, 'utf8').includes('UI全链路验收通过');
  check('工具真实落盘', fileOnDisk === true, target);

  // 7. 截图留证
  const shot = await t('browser_screenshot', { filename: 'ui-accept-' + Date.now() });
  check('截图成功', shot.includes('已截图') || shot.includes('.png'), shot.slice(0, 60));

  // 8. 多智能体面板
  const multi = await ev(`return (function(){
    const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('多智能体')); if(!b) return 'nopill';
    b.click(); return 'opened';
  })()`);
  await sleep(1000);
  const mdom = await ev(`return JSON.stringify({ title: document.body.innerText.includes('多智能体同问'), back: !![...document.querySelectorAll('button')].find(b=>b.textContent.includes('返回对话')), agents: (document.body.innerText.match(/未装/g)||[]).length, chips: document.body.innerText.includes('Pi')&&document.body.innerText.includes('Hermes') })`);
  check('多智能体面板打开', multi === 'opened' && mdom.title === true && mdom.back === true, JSON.stringify(mdom));
  const shot2 = await t('browser_screenshot', { filename: 'ui-multi-' + Date.now() });
  check('多智能体截图', shot2.includes('已截图') || shot2.includes('.png'));

  // 9. 收尾
  await t('browser_close', {});
  if (fileOnDisk) { try { fs.unlinkSync(target); console.log('已清理测试文件'); } catch {} }
  console.log(`\n结果: 通过 ${pass} / 失败 ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('EXCEPTION', e.message); process.exit(1); });
