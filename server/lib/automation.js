// 小鸣AI启动器 - 定时任务 + 行为日志（纯模块）
// 从用户的 automation-system 体系提取的核心模式：
//   1. cron 定时任务（每天早上9点调研 → 日报写入 research/）
//   2. actions_log 行为追踪（跨会话持久，记录 agent 干了什么）
//   3. 工作流模板（dev-loop 开发闭环等）
'use strict';

const fs = require('fs');
const path = require('path');

const { USER_DATA } = require('../core/paths.js');

const CRON_FILE = () => path.join(USER_DATA, 'cron-tasks.json');
const LOG_FILE = () => path.join(USER_DATA, 'actions-log.jsonl');

// ---------------- 定时任务 ----------------
// 任务格式：{ id, name, schedule: 'daily 09:00' | 'interval 30m', prompt, enabled, lastRun, nextRun }
let cronTasks = [];
let cronTimer = null;

function loadCron() {
  try {
    cronTasks = JSON.parse(fs.readFileSync(CRON_FILE(), 'utf8'));
  } catch {
    cronTasks = [];
  }
}
function saveCron() {
  fs.writeFileSync(CRON_FILE(), JSON.stringify(cronTasks, null, 2));
}

function parseSchedule(schedule) {
  // 支持的格式：'daily 09:00' | 'interval 30m' | 'interval 2h' | 'weekly mon 09:00'
  const parts = schedule.trim().split(/\s+/);
  if (parts[0] === 'daily' && parts[1]) {
    const [h, m] = parts[1].split(':').map(Number);
    return { type: 'daily', hour: h || 0, minute: m || 0 };
  }
  if (parts[0] === 'interval') {
    const v = parseInt(parts[1]) || 30;
    const unit = parts[1].slice(-1);
    const ms = unit === 'h' ? v * 3600000 : v * 60000;
    return { type: 'interval', ms };
  }
  if (parts[0] === 'weekly' && parts[1] && parts[2]) {
    const days = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    const [h, m] = parts[2].split(':').map(Number);
    return { type: 'weekly', day: days[parts[1].toLowerCase()] ?? 1, hour: h || 0, minute: m || 0 };
  }
  return null;
}

function shouldRun(task, now) {
  const sched = parseSchedule(task.schedule);
  if (!sched || task.enabled === false) return false;
  const last = task.lastRun ? new Date(task.lastRun) : null;

  if (sched.type === 'daily') {
    const target = new Date(now);
    target.setHours(sched.hour, sched.minute, 0, 0);
    return now >= target && (!last || last < target);
  }
  if (sched.type === 'interval') {
    return !last || now - last.getTime() >= sched.ms;
  }
  if (sched.type === 'weekly') {
    if (now.getDay() !== sched.day) return false;
    const target = new Date(now);
    target.setHours(sched.hour, sched.minute, 0, 0);
    return now >= target && (!last || last < target);
  }
  return false;
}

function startCron(runTask) {
  stopCron();
  loadCron();
  cronTimer = setInterval(() => {
    const now = new Date();
    for (const task of cronTasks) {
      if (shouldRun(task, now)) {
        task.lastRun = now.toISOString();
        saveCron();
        runTask(task).catch(() => {});
      }
    }
  }, 60000); // 每分钟检查一次
  console.log('[cron] 定时任务引擎已启动，' + cronTasks.filter((t) => t.enabled !== false).length + ' 个活跃任务');
}

function stopCron() {
  if (cronTimer) {
    clearInterval(cronTimer);
    cronTimer = null;
  }
}

function listCron() {
  loadCron();
  return cronTasks;
}

function addCron({ name, schedule, prompt }) {
  loadCron();
  const task = {
    id: 'cron_' + Date.now().toString(36),
    name: name || schedule,
    schedule,
    prompt: prompt || '',
    enabled: true,
    createdAt: new Date().toISOString(),
    lastRun: null,
  };
  cronTasks.push(task);
  saveCron();
  return task;
}

function deleteCron(id) {
  loadCron();
  cronTasks = cronTasks.filter((t) => t.id !== id);
  saveCron();
}

function toggleCron(id) {
  loadCron();
  const t = cronTasks.find((x) => x.id === id);
  if (t) {
    t.enabled = !t.enabled;
    saveCron();
  }
  return t;
}

// ---------------- 行为日志 ----------------
function logAction({ action, target, detail, ok }) {
  const entry = {
    time: new Date().toISOString(),
    action: String(action || ''),
    target: String(target || ''),
    detail: String(detail || '').slice(0, 200),
    ok: ok !== false,
  };
  try {
    fs.appendFileSync(LOG_FILE(), JSON.stringify(entry) + '\n');
  } catch {}
  return entry;
}

function readActions(limit = 50) {
  try {
    const lines = fs.readFileSync(LOG_FILE(), 'utf8').trim().split('\n');
    return lines.slice(-limit).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

// ---------------- 工作流模板 ----------------
const WORKFLOW_TEMPLATES = [
  {
    id: 'dev-loop',
    name: '开发闭环',
    desc: 'AI 编码 → AI 测试 → AI 评审 → 修复循环（源自 automation-system）',
    steps: [
      '用 run_agent(pi) 编码实现任务',
      '用 run_command 跑测试',
      '用 run_agent(pi) 以 code-reviewer 角色评审改动',
      '如有 high 问题则修复并重复',
    ],
  },
  {
    id: 'daily-research',
    name: '每日调研',
    desc: 'RSS + 市场信号 + 竞品增量 → 方向日报（每天早上 9 点）',
    steps: [
      '用 run_command 拉取 RSS 源最新条目',
      '用 search_knowledge 检索昨日调研基线',
      '用 run_command 检索本行市场新信号',
      '用 make_table 汇总为日报表格',
      '用 write_file 写入 research/日报-YYYY-MM-DD.md',
    ],
  },
  {
    id: 'content-queue',
    name: '内容排产',
    desc: '选题 → 生成（图/文/视频）→ 人工过审 → 发布',
    steps: [
      '用 search_knowledge 从知识库中找选题灵感',
      '用 generate_image 生成配图',
      '用 make_table 生成排产表（标题/平台/状态）',
      '人工过审后用 write_file 写入发布队列',
    ],
  },
];

module.exports = {
  // cron
  startCron, stopCron, listCron, addCron, deleteCron, toggleCron, parseSchedule,
  // actions log
  logAction, readActions,
  // templates
  WORKFLOW_TEMPLATES,
};
