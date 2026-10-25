// 小鸣AI启动器 - Midscene 视觉 GUI Agent（纯模块）
//
// 封装 @midscene/web 的 PuppeteerAgent，提供自然语言驱动的浏览器操作：
//   ai_navigate  打开页面
//   ai_act       自然语言执行操作（"点击搜索框输入耳机"）
//   ai_query     结构化数据提取（"{title: string, price: number}[]"）
//   ai_assert    AI 断言（"页面左侧有筛选面板"）
//   ai_wait_for  等待视觉条件（"搜索结果已加载"）
//   ai_screenshot  截图保存到 outputs/
//
// 模型配置：复用环境变量 MIDSCENE_MODEL_*（与 Midscene CLI 一致），
// 或从应用 config.json 读取 baseURL/apiKey/model 自动注入。
'use strict';

const path = require('path');
const fs = require('fs');

// 延迟加载（Midscene 是可选依赖，缺失时优雅降级）
let PuppeteerAgent = null;
let puppeteer = null;
let loaded = false;

function tryLoad() {
  if (loaded) return true;
  try {
    // @midscene/web/puppeteer 导出 PuppeteerAgent
    PuppeteerAgent = require('@midscene/web/puppeteer').PuppeteerAgent;
    // 复用项目已有的 puppeteer-core（Midscene 也依赖它）
    puppeteer = require('puppeteer-core');
    loaded = true;
    return true;
  } catch (e) {
    return false;
  }
}

// 全局浏览器实例（复用，避免每次操作都冷启动）
let browserInstance = null;
let activeAgent = null;
let currentPage = null;

async function getBrowser() {
  if (browserInstance && browserInstance.connected) return browserInstance;

  // 用项目现有的浏览器探测逻辑
  const ba = require('./browser-automation.js');
  const bPath = ba.findBrowserPath ? ba.findBrowserPath() : null;
  if (!bPath) {
    throw new Error('未找到可用的 Chromium 系浏览器（Chrome/Edge）');
  }

  browserInstance = await puppeteer.launch({
    executablePath: bPath,
    headless: false, // headed 模式：Midscene 视觉模型需要截图
    args: ['--no-first-run', '--no-default-browser-check', '--window-size=1280,800'],
  });
  return browserInstance;
}

async function getAgent() {
  if (activeAgent) return activeAgent;
  const browser = await getBrowser();
  if (!currentPage || currentPage.isClosed()) {
    currentPage = await browser.newPage();
    await currentPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  }
  activeAgent = new PuppeteerAgent(currentPage, {
    // 测试模式关闭报告生成（减少磁盘写入）
    generateReport: false,
  });
  return activeAgent;
}

// 注入模型配置（从应用 config 或环境变量）
function injectModelEnv(cfg) {
  if (!cfg) return;
  const { baseURL, apiKey, model } = cfg;
  if (baseURL && !process.env.MIDSCENE_MODEL_BASE_URL) {
    process.env.MIDSCENE_MODEL_BASE_URL = baseURL;
  }
  if (apiKey && !process.env.MIDSCENE_MODEL_API_KEY) {
    process.env.MIDSCENE_MODEL_API_KEY = apiKey;
  }
  if (model && !process.env.MIDSCENE_MODEL_NAME) {
    process.env.MIDSCENE_MODEL_NAME = model;
  }
  // 默认用 doubao-seed 系列（视觉能力强）；用户可覆盖
  if (!process.env.MIDSCENE_MODEL_FAMILY) {
    process.env.MIDSCENE_MODEL_FAMILY = 'doubao-seed';
  }
}

// ---------- 工具实现（与 tools.js executeTool 对接） ----------

async function aiNavigate(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装或加载失败';
  const url = String(args.url || '').trim();
  if (!url) return '错误：缺少 url 参数';
  const page = (await getAgent()).page;
  await page.goto(url.startsWith('http') ? url : 'https://' + url, { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 2000));
  return '已打开：' + url + '\n页面标题：' + (await page.title());
}

async function aiAct(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装';
  const action = String(args.action || '').trim();
  if (!action) return '错误：缺少 action 参数';
  const agent = await getAgent();
  await agent.aiAct(action);
  return '已执行：' + action;
}

async function aiQuery(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装';
  const query = String(args.query || '').trim();
  if (!query) return '错误：缺少 query 参数';
  const agent = await getAgent();
  const result = await agent.aiQuery(query);
  return JSON.stringify(result, null, 1).slice(0, 6000);
}

async function aiAssert(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装';
  const assertion = String(args.assertion || '').trim();
  if (!assertion) return '错误：缺少 assertion 参数';
  const agent = await getAgent();
  try {
    await agent.aiAssert(assertion);
    return '断言通过：' + assertion;
  } catch (e) {
    return '断言失败：' + assertion + '\n' + String(e.message || e).slice(0, 300);
  }
}

async function aiWaitFor(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装';
  const condition = String(args.condition || '').trim();
  if (!condition) return '错误：缺少 condition 参数';
  const agent = await getAgent();
  await agent.aiWaitFor(condition);
  return '条件满足：' + condition;
}

async function aiScreenshot(args) {
  if (!tryLoad()) return '错误：@midscene/web 未安装';
  const agent = await getAgent();
  const page = agent.page;
  const name = String(args.filename || 'midscene_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_');
  const outDir = path.join(__dirname, '..', 'outputs', 'midscene');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, name + '.png');
  await page.screenshot({ path: outPath, fullPage: !!args.fullPage });
  return '截图已保存：' + outPath;
}

async function aiClose() {
  if (browserInstance) {
    try { await browserInstance.close(); } catch {}
    browserInstance = null;
    activeAgent = null;
    currentPage = null;
  }
  return '浏览器已关闭';
}

module.exports = {
  tryLoad, injectModelEnv,
  aiNavigate, aiAct, aiQuery, aiAssert, aiWaitFor, aiScreenshot, aiClose,
};
