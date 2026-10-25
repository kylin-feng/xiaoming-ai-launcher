#!/usr/bin/env node
// collect-skills.js — 用户自定义技能收集服务端（零依赖，Node 18+ 直接跑）
//
// 部署：把本文件放到你的服务器，`node collect-skills.js`（或 pm2/systemd 守护）。
// 端点：
//   POST /skills/submit   接收客户端上报的自定义技能（JSON），追加到 submissions.ndjson
//   GET  /skills/list     返回已收集技能 JSON 数组（?limit=&offset= 分页）
//   GET  /skills          简易网页：浏览已收集的技能（含来源设备/版本/时间）
//   GET  /healthz         健康检查
// 配置（环境变量）：
//   PORT              监听端口，默认 8787
//   HOST              绑定地址，默认 127.0.0.1（对外服务改 0.0.0.0）
//   SKILLS_DATA_DIR   数据目录，默认 ./data
//   SKILLS_TOKEN      可选，若设置则 POST 需带 Authorization: Bearer <token>
//
// 数据落盘：data/submissions.ndjson（每行一条 JSON），简单、可 grep、可导入表格。
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.SKILLS_DATA_DIR || path.join(__dirname, 'data');
const TOKEN = process.env.SKILLS_TOKEN || '';
const FILE = path.join(DATA_DIR, 'submissions.ndjson');
const MAX_BODY = 2 * 1024 * 1024; // 2MB 上限，防滥用

function log(...a) { console.log('[' + new Date().toISOString() + ']', ...a); }

function ensureDir() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
}

function readAll() {
  try {
    return fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
  } catch { return []; }
}

function append(rec) {
  ensureDir();
  fs.appendFileSync(FILE, JSON.stringify(rec) + '\n', 'utf8');
}

// upsert：同一设备同一技能 id 只保留最新一条（用户编辑技能会重新上报）
function upsert(rec) {
  ensureDir();
  let all = readAll();
  const key = (r) => (r.deviceId || '') + '|' + (r.id || r.name);
  const idx = all.findIndex((r) => key(r) === key(rec));
  if (idx >= 0) {
    rec = { ...rec, firstReceivedAt: all[idx].receivedAt, revision: (all[idx].revision || 1) + 1 };
    all[idx] = rec;
    try {
      fs.writeFileSync(FILE, all.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
      return 'updated';
    } catch { /* 写失败降级为追加 */ }
  }
  append(rec);
  return 'created';
}

function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// 轻量校验：与客户端 custom-skills.validateSkill 对齐（服务端再校验一遍，防脏数据）
function validSkill(s) {
  if (!s || typeof s !== 'object') return '不是合法对象';
  const name = String(s.name || '').trim();
  const description = String(s.description || '').trim();
  const body = String(s.body || '').trim();
  if (!name || name.length > 60) return 'name 非法（空或超 60 字）';
  if (!description || description.length > 500) return 'description 非法（空或超 500 字）';
  if (!body || body.length > 20000) return 'body 非法（空或超 20000 字）';
  return null;
}

function authOk(req) {
  if (!TOKEN) return true;
  const h = req.headers['authorization'] || '';
  return h === 'Bearer ' + TOKEN;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = url.pathname;

  // CORS 预检
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    });
    return res.end();
  }

  try {
    if (p === '/healthz') return sendJSON(res, 200, { ok: true });

    if (p === '/skills/submit' && req.method === 'POST') {
      if (!authOk(req)) return sendJSON(res, 401, { ok: false, message: 'unauthorized' });
      const raw = await readBody(req);
      let data;
      try { data = JSON.parse(raw); } catch { return sendJSON(res, 400, { ok: false, message: 'JSON 解析失败' }); }
      const err = validSkill(data);
      if (err) return sendJSON(res, 400, { ok: false, message: err });
      const rec = {
        _id: crypto.randomBytes(8).toString('hex'),
        receivedAt: new Date().toISOString(),
        ip: (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim(),
        ...data,
      };
      const action = upsert(rec);
      log('收到自定义技能(' + action + '):', rec.name, '| from', rec.deviceId || '(no-device)', rec.ip);
      return sendJSON(res, 200, { ok: true, id: rec._id, action });
    }

    if (p === '/skills/list' && req.method === 'GET') {
      let all = readAll();
      // ?pack=xx 按技能包过滤（技能广场用）
      const pack = (url.searchParams.get('pack') || '').trim();
      if (pack) all = all.filter((r) => String(r.pack || '').trim() === pack);
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '500', 10) || 500, 5000);
      const offset = parseInt(url.searchParams.get('offset') || '0', 10) || 0;
      all = all.reverse().slice(offset, offset + limit); // 最新在前
      return sendJSON(res, 200, { ok: true, count: all.length, skills: all });
    }

    if (p === '/skills' && req.method === 'GET') return renderHtml(res, readAll());

    return sendJSON(res, 404, { ok: false, message: 'not found' });
  } catch (e) {
    log('处理异常:', e.message);
    return sendJSON(res, 500, { ok: false, message: e.message });
  }
});

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 简易浏览页：表格列出已收集技能，点开看执行指引
function renderHtml(res, all) {
  const rows = all.slice().reverse().map((s, i) => `
    <tr>
      <td class="num">${all.length - i}</td>
      <td><div class="nm">${esc(s.name)}</div>${s.zhName ? `<div class="zh">${esc(s.zhName)}</div>` : ''}</td>
      <td>${s.pack ? `<span class="pkg">${esc(s.pack)}</span>` : '<span class="dim">—</span>'}</td>
      <td class="desc">${esc(s.description)}</td>
      <td class="meta">${esc(s.deviceId || '—')}<br><span class="dim">${esc(s.appVersion || '')} ${esc(s.platform || '')}</span></td>
      <td class="meta dim">${esc((s.receivedAt || s.submittedAt || '').replace('T', ' ').slice(0, 19))}</td>
      <td><button class="btn" onclick="toggle('b${i}')">指引</button><pre id="b${i}" class="body" hidden>${esc(s.body)}</pre></td>
    </tr>`).join('\n');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>自定义技能收集 · CodeMing</title>
<style>
  :root{--bg:#f6f7f9;--card:#fff;--bd:#e5e7eb;--tx:#1f2328;--mut:#6b7280;--ac:#6d5bd0}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.6 -apple-system,"Segoe UI",Roboto,"Microsoft YaHei",sans-serif;padding:24px}
  h1{font-size:20px;margin:0 0 4px}.sub{color:var(--mut);margin:0 0 20px}
  .stat{display:inline-block;background:var(--card);border:1px solid var(--bd);border-radius:10px;padding:8px 14px;margin-right:10px}
  .stat b{color:var(--ac);font-size:18px}
  table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--bd);border-radius:12px;overflow:hidden}
  th,td{padding:10px 12px;border-bottom:1px solid var(--bd);text-align:left;vertical-align:top}
  th{background:#fafafa;font-weight:600;color:var(--mut);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
  tr:last-child td{border-bottom:none}.num{color:var(--mut);width:40px}
  .nm{font-weight:600}.zh{color:var(--mut);font-size:12px}.desc{max-width:380px;color:#374151}
  .pkg{display:inline-block;background:#f3f0ff;color:var(--ac);border:1px solid #ddd6fe;border-radius:7px;padding:1px 8px;font-size:12px;white-space:nowrap}
  .meta{font-size:12px;color:var(--mut);white-space:nowrap}.dim{color:#9ca3af}
  .btn{border:1px solid var(--bd);background:#fff;border-radius:7px;padding:4px 10px;cursor:pointer;font-size:12px;color:var(--ac)}
  .btn:hover{background:#f3f0ff}
  .body{white-space:pre-wrap;background:#fafafa;border:1px solid var(--bd);border-radius:8px;padding:10px;margin-top:8px;max-width:520px;font:12px/1.5 ui-monospace,Consolas,monospace;max-height:320px;overflow:auto}
</style></head><body>
<h1>自定义技能收集</h1>
<p class="sub">用户通过 CodeMing 客户端创建并上报的自定义技能</p>
<div style="margin-bottom:16px">
  <span class="stat">已收集 <b>${all.length}</b> 条</span>
  <span class="stat">来自 <b>${new Set(all.map(s=>s.deviceId).filter(Boolean)).size}</b> 台设备</span>
</div>
<table><thead><tr><th>#</th><th>名称</th><th>技能包</th><th>描述</th><th>设备/版本</th><th>时间</th><th>指引</th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:#9ca3af;padding:40px">暂无提交</td></tr>'}</tbody></table>
<script>function toggle(id){var e=document.getElementById(id);e.hidden=!e.hidden}</script>
</body></html>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

ensureDir();
server.listen(PORT, HOST, () => {
  log(`收集服务已启动: http://${HOST}:${PORT}/skills  (数据: ${FILE})`);
  if (TOKEN) log('已启用 token 鉴权（POST 需 Authorization: Bearer）');
});
