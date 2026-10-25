// Skill酒馆 - 个人文件库（纯模块，无 Electron 依赖，可独立测试）
//
// 设计：面向万级文件量（用户 Obsidian 库 2 万+ 篇笔记）分两层检索：
//   1. 文件名层：启动/首次检索时建索引（路径+大小+mtime），缓存到 userData，TTL 增量重建 —— 秒出
//   2. 内容层：ripgrep 全文检索（-n 行号命中，限时限条数），rg 不可用时降级为仅文件名
// 库目录发现：config.kb.dirs 优先；为空则自动探测常见个人库位置（Desktop/麒鸣知识库 等）
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SKIP_DIRS = new Set(['.obsidian', '.cache', '.git', '.trash', 'node_modules', '.baiducloud', '$RECYCLE.BIN']);
// 索引收录这些扩展名（docx/pdf 只索引文件名供检索，读内容需先 convert_document 转 txt）
const INDEX_EXTS = new Set(['.md', '.txt', '.csv', '.json', '.log', '.yml', '.yaml', '.docx', '.pdf', '.canvas', '.html']);
const RG_EXTS = ['*.md', '*.txt', '*.csv']; // 全文检索只扫纯文本
const MAX_FILES = 50000;
const INDEX_TTL_MS = 10 * 60 * 1000;

let dataDir = path.join(os.homedir(), '.skill-tavern');
const INDEX_FILE = () => path.join(dataDir, 'kb-index.json');

// 宿主调用：kb.configure({ dataDir }) 指定缓存目录（Electron/Web 都传 userData）
function configure(opts = {}) {
  if (opts.dataDir) {
    dataDir = opts.dataDir;
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

// 自动探测常见个人库位置：按优先级取第一个存在的（避免父子目录重复收录）
function autoDirs() {
  const desktop = path.join(os.homedir(), 'Desktop');
  const candidates = [
    path.join(desktop, '麒鸣知识库', 'BaiduSyncdisk'),
    path.join(desktop, '麒鸣知识库'),
  ];
  for (const p of candidates) {
    try {
      if (fs.statSync(p).isDirectory()) return [p];
    } catch {}
  }
  return [];
}

function resolveDirs(cfg) {
  const kbCfg = (cfg && cfg.kb) || {};
  const dirs = Array.isArray(kbCfg.dirs) && kbCfg.dirs.length ? kbCfg.dirs : autoDirs();
  return dirs.filter((d) => {
    try {
      return fs.statSync(String(d)).isDirectory();
    } catch {
      return false;
    }
  });
}

// ---------------- 索引 ----------------
function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return;
    if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, out);
    } else if (e.isFile() && INDEX_EXTS.has(path.extname(e.name).toLowerCase())) {
      try {
        const st = fs.statSync(full);
        out.push({ p: full, s: st.size, m: Math.floor(st.mtimeMs / 1000) });
      } catch {}
    }
  }
}

function buildIndex(dirs) {
  const files = [];
  for (const d of dirs) walk(d, files);
  const index = { builtAt: Date.now(), dirs, count: files.length, files };
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(INDEX_FILE(), JSON.stringify(index));
  } catch {}
  return index;
}

function getIndex(cfg, { force = false } = {}) {
  const dirs = resolveDirs(cfg);
  if (!dirs.length) return { builtAt: 0, dirs: [], count: 0, files: [] };
  let cached = null;
  if (!force) {
    try {
      cached = JSON.parse(fs.readFileSync(INDEX_FILE(), 'utf8'));
      const sameDirs =
        cached.dirs &&
        cached.dirs.length === dirs.length &&
        dirs.every((d, i) => cached.dirs[i] === d);
      if (sameDirs && Date.now() - cached.builtAt < INDEX_TTL_MS && cached.count > 0) return cached;
    } catch {}
  }
  return buildIndex(dirs);
}

// ---------------- 检索 ----------------
function searchNames(index, query, limit = 20) {
  const q = String(query || '').toLowerCase();
  if (!q) return [];
  const hits = [];
  for (const f of index.files || []) {
    const base = path.basename(f.p).toLowerCase();
    const full = f.p.toLowerCase();
    if (base.includes(q)) hits.push({ score: 2, f });
    else if (full.includes(q)) hits.push({ score: 1, f });
    if (hits.length > limit * 3) break;
  }
  hits.sort((a, b) => b.score - a.score || (b.f.m || 0) - (a.f.m || 0));
  return hits.slice(0, limit).map((h) => h.f);
}

function rgSearch(dirs, query, limit = 20) {
  return new Promise((resolve) => {
    const args = [
      '-n', '-m', '2', '-M', '200',
      '--max-filesize', '2M',
      '--no-messages', '--no-heading',
      ...RG_EXTS.flatMap((g) => ['-g', g]),
      '-e', String(query || ''),
      ...dirs,
    ];
    execFile('rg', args, { windowsHide: true, timeout: 8000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err && !stdout) {
        // rg 不存在（ENOENT）或无命中（exit 1）都返回空；调用方靠 contents 为空区分
        return resolve([]);
      }
      const lines = String(stdout).split(/\r?\n/).filter(Boolean).slice(0, limit);
      resolve(
        lines.map((l) => {
          const m = l.match(/^(.*?):(\d+):(.*)$/);
          return m ? { f: m[1], l: Number(m[2]), t: m[3].trim().slice(0, 180) } : null;
        }).filter(Boolean)
      );
    });
  });
}

// ---------------- 对外主入口 ----------------
// 返回给模型的文本（tools.js 直接回传）
async function search(query, cfg) {
  const q = String(query || '').trim();
  if (!q) return '错误：缺少 query 参数';
  const index = getIndex(cfg);
  if (!index.count) {
    return '个人文件库为空或未配置。可在 config.kb.dirs 里添加目录（当前自动探测：桌面/麒鸣知识库）。';
  }
  const [names, contents] = await Promise.all([
    Promise.resolve(searchNames(index, q.split(/\s+/)[0])), // 文件名层用第一个词，避免过严
    rgSearch(index.dirs, q),
  ]);

  const parts = [`【文件库检索：${q}】（共索引 ${index.count} 个文件，库：${index.dirs.join('、')}）`];
  if (names.length) {
    parts.push('■ 文件名命中：\n' + names.map((f) => `- ${f.p}（${Math.round(f.s / 1024)}K）`).join('\n'));
  }
  if (contents.length) {
    parts.push('■ 内容命中：\n' + contents.map((c) => `- ${c.f}:${c.l} ${c.t}`).join('\n'));
  }
  if (!names.length && !contents.length) {
    parts.push('（无命中。可换关键词；多词用 | 连接做 OR，如 "周报|汇报"）');
  }
  parts.push('提示：docx/pdf 只能搜文件名，读内容先用 convert_document 转成 txt/md。');
  return parts.join('\n\n');
}

function status(cfg) {
  const dirs = resolveDirs(cfg);
  let count = 0;
  let builtAt = 0;
  if (dirs.length) {
    try {
      const idx = JSON.parse(fs.readFileSync(INDEX_FILE(), 'utf8'));
      if (idx.dirs && idx.dirs.join('|') === dirs.join('|')) {
        count = idx.count;
        builtAt = idx.builtAt;
      }
    } catch {}
  }
  return { dirs, count, builtAt, stale: dirs.length && (!builtAt || Date.now() - builtAt > INDEX_TTL_MS) };
}

module.exports = { configure, resolveDirs, getIndex, search, searchNames, rgSearch, status, buildIndex, autoDirs };
