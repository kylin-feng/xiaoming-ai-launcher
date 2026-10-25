// CodeMing - 浏览器自动化（puppeteer-core + 系统已装的 Edge/Chrome，有头可见）
//
// 设计：
//   - 不下载 Chromium（puppeteer-core 零浏览器体积），自动探测系统 Edge/Chrome
//   - 单例会话：一个受控浏览器实例，多标签页复用；空闲超时自动关闭防僵尸进程
//   - 所有动作返回给模型看的中文文本；出错不抛，返回「错误：…」字符串
//   - 路径探测逻辑为纯函数（findBrowserPath），可单测
'use strict';

const fs = require('fs');
const path = require('path');

// Windows 常见浏览器安装路径（按优先级：Edge 国内最稳，Chrome 次之）
const BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  // 用户级安装
  path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].filter(Boolean);

// 纯函数：从候选列表 + 环境变量里挑第一个存在的浏览器
// envOverrides：如 PUPPETEER_EXECUTABLE_PATH / CODEMING_BROWSER
// existsFn：文件存在判断（可注入测试）
function findBrowserPath(envOverrides = [], existsFn = fs.existsSync) {
  const all = [...envOverrides.filter(Boolean), ...BROWSER_CANDIDATES];
  for (const p of all) {
    try {
      if (existsFn(p)) return p;
    } catch {}
  }
  return null;
}

// 会话状态（单例）
let browser = null;
let idleTimer = null;
const pages = new Map(); // tabId -> Page
let tabSeq = 0;
let activeTab = null;

const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // 10 分钟无操作自动关浏览器
const NAV_TIMEOUT_MS = 30000;
const ACTION_TIMEOUT_MS = 10000;

function resetIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { closeBrowser().catch(() => {}); }, IDLE_TIMEOUT_MS);
}

async function closeBrowser() {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  pages.clear();
  activeTab = null;
  if (browser) {
    const b = browser;
    browser = null;
    try { await b.close(); } catch {}
  }
}

function loadPuppeteer() {
  try {
    return require('puppeteer-core');
  } catch (e) {
    throw new Error('未安装 puppeteer-core 依赖（npm install puppeteer-core）');
  }
}

// 确保浏览器已启动并返回当前活动页；tabId 指定则切换
// 测试缝：_setEnsurePage 注入假 page，跳过真实浏览器启动
let ensurePageOverride = null;
function _setEnsurePage(fn) { ensurePageOverride = fn; }

async function ensurePage(tabId) {
  if (ensurePageOverride) return ensurePageOverride(tabId);
  if (!browser || !browser.connected) {
    const exe = findBrowserPath([process.env.PUPPETEER_EXECUTABLE_PATH, process.env.CODEMING_BROWSER]);
    if (!exe) throw new Error('未找到系统浏览器（Edge/Chrome）。请安装 Microsoft Edge 或 Google Chrome，或设置环境变量 CODEMING_BROWSER 指定可执行文件路径');
    const puppeteer = loadPuppeteer();
    browser = await puppeteer.launch({
      executablePath: exe,
      headless: false, // 用户能看到浏览器动作
      defaultViewport: null,
      args: ['--start-maximized', '--no-first-run', '--no-default-browser-check'],
    });
    browser.on('disconnected', () => { browser = null; pages.clear(); activeTab = null; });
  }
  resetIdle();

  const id = tabId != null && tabId !== '' ? String(tabId) : null;
  if (id && pages.has(id)) { activeTab = id; }
  else if (!id && activeTab && pages.has(activeTab)) {
    // 复用活动页
  } else {
    const page = await browser.newPage();
    const newId = 'tab' + (++tabSeq);
    pages.set(newId, page);
    activeTab = newId;
    page.on('close', () => {
      pages.delete(newId);
      if (activeTab === newId) activeTab = pages.size ? [...pages.keys()].pop() : null;
    });
  }
  const page = pages.get(activeTab);
  if (!page) throw new Error('没有可用标签页，请先用 browser_open 打开网址');
  return page;
}

function tabList() {
  return [...pages.keys()].map((id) => (id === activeTab ? '*' : ' ') + ' ' + id).join('\n');
}

// 已带这些协议的地址直接用（本地 HTML / data 页 / about 页都是合法自动化目标）
const PASSTHROUGH_SCHEMES = /^(https?|file|data|about|blob|ftp|wss?|chrome|edge):/i;

// 纯函数：规范化地址。裸域名/路径补 https://；带协议的（含 file: data:）原样放行。
// 注意 localhost:8080 这类 host:port 不能被当成「scheme=localhost」，故用协议白名单而非通用 scheme 正则。
function normalizeUrl(url) {
  const s = String(url == null ? '' : url).trim();
  if (!s) return '';
  if (PASSTHROUGH_SCHEMES.test(s)) return s;
  return 'https://' + s;
}

// ---------------- 对外动作（全部返回给模型的中文文本） ----------------

async function browserOpen(args = {}) {
  const url = String(args.url || '').trim();
  if (!url) return '错误：缺少 url 参数';
  const full = normalizeUrl(url);
  const page = await ensurePage(args.tabId);
  await page.goto(full, { timeout: NAV_TIMEOUT_MS, waitUntil: 'domcontentloaded' });
  const title = await page.title().catch(() => '');
  return '已打开 ' + page.url() + (title ? '（' + title + '）' : '') + '，当前标签页 ' + (activeTab || '(默认)') +
    (pages.size > 1 ? '\n所有标签页：\n' + tabList() : '');
}

async function browserClick(args = {}) {
  const sel = String(args.selector || '').trim();
  if (!sel) return '错误：缺少 selector 参数';
  const page = await ensurePage(args.tabId);
  try {
    await page.waitForSelector(sel, { timeout: ACTION_TIMEOUT_MS });
  } catch {
    return '错误：页面中未找到元素 ' + sel;
  }
  await page.click(sel);
  await new Promise((r) => setTimeout(r, 800)); // 给页面反应时间
  return '已点击 ' + sel + '，页面现在：' + page.url();
}

async function browserType(args = {}) {
  const sel = String(args.selector || '').trim();
  const text = String(args.text == null ? '' : args.text);
  if (!sel) return '错误：缺少 selector 参数';
  if (!text) return '错误：缺少 text 参数';
  const page = await ensurePage(args.tabId);
  try {
    await page.waitForSelector(sel, { timeout: ACTION_TIMEOUT_MS });
  } catch {
    return '错误：页面中未找到输入框 ' + sel;
  }
  if (args.clear !== false) await page.click(sel, { clickCount: 3 }); // 全选旧内容
  await page.type(sel, text, { delay: 20 });
  if (args.pressEnter) await page.keyboard.press('Enter');
  return '已在 ' + sel + ' 输入「' + text.slice(0, 50) + (text.length > 50 ? '…' : '') + '」' +
    (args.pressEnter ? ' 并回车' : '');
}

async function browserExtract(args = {}) {
  const page = await ensurePage(args.tabId);
  const sel = String(args.selector || '').trim();
  if (sel) {
    const texts = await page.$$eval(sel, (els) => els.map((e) => (e.innerText || e.textContent || '').trim()).filter(Boolean))
      .catch(() => null);
    if (texts == null) return '错误：页面中未找到元素 ' + sel;
    if (!texts.length) return '选择器 ' + sel + ' 匹配到元素但内容为空';
    const out = texts.slice(0, 100).join('\n');
    return out.length > 6000 ? out.slice(0, 6000) + '\n…(已截断)' : out +
      (texts.length > 100 ? '\n…(共 ' + texts.length + ' 条，仅显示前 100)' : '');
  }
  // 整页：标题 + URL + 正文文本
  const title = await page.title().catch(() => '');
  const body = await page.evaluate(() => {
    // 去掉脚本/样式/导航噪音后取正文
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('script,style,noscript,nav,header,footer').forEach((n) => n.remove());
    return (clone.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
  }).catch(() => '');
  const text = '标题：' + title + '\n网址：' + page.url() + '\n\n' + body;
  const limit = Number(args.maxLength) > 0 ? Math.min(Number(args.maxLength), 20000) : 6000;
  return text.length > limit ? text.slice(0, limit) + '\n…(已截断，可用 selector 参数精确提取)' : text;
}

async function browserScreenshot(args = {}) {
  const page = await ensurePage(args.tabId);
  const out = String(args.path || '').trim() ||
    path.join(require('os').tmpdir(), 'codeming-screenshot-' + Date.now() + '.png');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out, fullPage: !!args.fullPage });
  return '截图已保存：' + out;
}

async function browserEvaluate(args = {}) {
  const js = String(args.script || '').trim();
  if (!js) return '错误：缺少 script 参数';
  const page = await ensurePage(args.tabId);
  // 在页面上下文执行；表达式或函数体均可
  const wrapped = /^\s*(function|async|\()/.test(js) ? '(' + js + ')()' : '(function(){ ' + js + ' })()';
  let result;
  try {
    result = await page.evaluate(wrapped);
  } catch (e) {
    return '错误：脚本执行失败：' + String((e && e.message) || e).slice(0, 300);
  }
  if (result === undefined) return '(执行成功，无返回值)';
  let s;
  try { s = typeof result === 'string' ? result : JSON.stringify(result, null, 1); } catch { s = String(result); }
  return s.length > 4000 ? s.slice(0, 4000) + '\n…(已截断)' : s;
}

async function browserClose() {
  const had = !!browser;
  await closeBrowser();
  return had ? '已关闭受控浏览器' : '当前没有打开的受控浏览器';
}

// 统一入口：工具名 -> 执行。返回文本（含「错误：」前缀表示失败）
async function executeBrowserTool(name, args = {}) {
  try {
    switch (name) {
      case 'browser_open': return await browserOpen(args);
      case 'browser_click': return await browserClick(args);
      case 'browser_type': return await browserType(args);
      case 'browser_extract': return await browserExtract(args);
      case 'browser_screenshot': return await browserScreenshot(args);
      case 'browser_evaluate': return await browserEvaluate(args);
      case 'browser_close': return await browserClose();
      default: return '未知浏览器工具：' + name;
    }
  } catch (e) {
    return '错误：' + String((e && e.message) || e).slice(0, 300);
  }
}

module.exports = {
  BROWSER_CANDIDATES,
  findBrowserPath,
  normalizeUrl,
  executeBrowserTool,
  closeBrowser,
  // 测试/诊断用
  _state: () => ({ hasBrowser: !!browser, tabs: pages.size, activeTab }),
  _setEnsurePage,
};
