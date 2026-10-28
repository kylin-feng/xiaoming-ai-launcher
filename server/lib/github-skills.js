// github-skills.js — 从 GitHub 仓库加载 Agent Skills（纯模块，可单测）
//
// 数据源分层（关键：绕开 api.github.com 的 60次/小时未认证限流）：
//   - 列目录：api.github.com/repos/{repo}/contents/{subDir}（权威完整）
//             ↓ 失败/限流降级
//             jsDelivr flat API（data.jsdelivr.com，不走 GitHub 限流）
//   - SKILL.md 内容：raw.githubusercontent.com（不走 API 限流）
//             ↓ 失败降级 cdn.jsdelivr.net
//   - star 数：api.github.com/repos/{repo}（1 次/仓库）
//             ↓ 限流时用 opts.starFallback[repo]（调用方传入的磁盘缓存）
// 所有 base URL 与 fetch 均可注入，便于离线 mock 端到端测试。
'use strict';

const DEFAULTS = {
  apiBase: 'https://api.github.com',
  rawBase: 'https://raw.githubusercontent.com',
  jsdFlatBase: 'https://data.jsdelivr.com/v1/packages/gh',
  jsdCdnBase: 'https://cdn.jsdelivr.net/gh',
};
const UA = { 'User-Agent': 'codeming-app', Accept: 'application/vnd.github+json' };
const TIMEOUT_MS = 15000;

async function http(url, opts) {
  const f = (opts && opts.fetchImpl) || globalThis.fetch;
  const headers = (opts && opts.acceptHtml) ? { 'User-Agent': UA['User-Agent'] } : UA;
  const res = await f(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  return res; // 调用方判断 ok / status
}

// 解析 frontmatter（支持 YAML 折叠块 > | |- >-，值可能跨多行缩进）
function parseFrontmatter(fmText) {
  const lines = fmText.split('\n');
  const meta = {};
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s/.test(line)) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if (/^[>|][-+]?$/.test(v)) {
      const folded = v[0] === '>';
      const buf = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || !lines[i + 1].trim())) {
        i++;
        buf.push(lines[i].trim());
      }
      v = (folded ? buf.join(' ') : buf.join('\n')).replace(/\s+$/, '');
    } else {
      v = v.replace(/^["']|["']$/g, '');
    }
    meta[k] = v;
  }
  return meta;
}

function parseSkillMd(md) {
  const m = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(md);
  if (!m) return { meta: {}, body: md.trim() };
  return { meta: parseFrontmatter(m[1]), body: md.slice(m[0].length).trim() };
}

function formatStars(n) {
  const num = Number(n) || 0;
  if (num < 1000) return String(num);
  if (num < 10000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.round(num / 1000) + 'k';
}

// 列目录：api contents 主，jsDelivr flat 兜底。返回 { ids, branch, source }
async function listSkillDirs(repo, branch, subDir, o) {
  const apiBase = o.apiBase || DEFAULTS.apiBase;
  // 1) api.github.com contents（权威、完整）
  try {
    const res = await http(`${apiBase}/repos/${repo}/contents/${subDir}?ref=${branch}`, o);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        const ids = data.filter((c) => c.type === 'dir').map((c) => c.name);
        if (ids.length) return { ids, branch, source: 'github-api' };
      }
    }
  } catch { /* 降级 */ }

  // 2) jsDelivr flat（不走 GitHub 限流；可能因 CDN 缓存略旧而不全）
  try {
    const flatBase = o.jsdFlatBase || DEFAULTS.jsdFlatBase;
    const res = await http(`${flatBase}/${repo}@${branch}?structure=flat`, o);
    if (res.ok) {
      const data = await res.json();
      const files = (data.files || []).map((f) => f.name);
      const re = new RegExp('^/' + subDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/([^/]+)/SKILL\\.md$', 'i');
      const ids = [...new Set(files.map((n) => (re.exec(n) || [])[1]).filter(Boolean))];
      if (ids.length) return { ids, branch, source: 'jsdelivr' };
    }
  } catch { /* 继续 */ }

  return { ids: [], branch, source: 'none' };
}

// 取单个 SKILL.md 内容：多级兜底。raw/cdn.jsdelivr 在部分网络（如国内直连）会被墙，
// 镜像域名（testingcf/gcore）通常可达；api.github.com contents（base64）是终极保底，
// 但消耗其未认证限流配额（60 次/小时），放在最后。
const SKILL_MD_CDN_HOSTS = ['testingcf.jsdelivr.net', 'cdn.jsdelivr.net', 'gcore.jsdelivr.net'];
async function fetchSkillMd(repo, branch, subDir, id, o) {
  const rawBase = o.rawBase || DEFAULTS.rawBase;
  try {
    const res = await http(`${rawBase}/${repo}/${branch}/${subDir}/${id}/SKILL.md`, o);
    if (res.ok) return await res.text();
  } catch { /* 降级 */ }
  for (const host of SKILL_MD_CDN_HOSTS) {
    try {
      const res = await http(`https://${host}/gh/${repo}@${branch}/${subDir}/${id}/SKILL.md`, o);
      if (res.ok) return await res.text();
    } catch { /* 下一镜像 */ }
  }
  try {
    const apiBase = o.apiBase || DEFAULTS.apiBase;
    const res = await http(`${apiBase}/repos/${repo}/contents/${subDir}/${id}/SKILL.md?ref=${branch}`, o);
    if (res.ok) {
      const data = await res.json();
      if (data && data.content && data.encoding === 'base64') {
        return Buffer.from(data.content, 'base64').toString('utf8');
      }
    }
  } catch { /* 放弃 */ }
  return null;
}

// 取仓库元信息（star、默认分支）：api.github.com → github.com 网页 HTML 抓 star（均限流则降级）
async function fetchRepoMeta(repo, o) {
  const apiBase = o.apiBase || DEFAULTS.apiBase;
  // 1) api.github.com（权威）
  try {
    const res = await http(`${apiBase}/repos/${repo}`, o);
    if (res.ok) {
      const info = await res.json();
      return {
        stars: info.stargazers_count || 0,
        branch: info.default_branch || null,
        repoUrl: info.html_url || 'https://github.com/' + repo,
        repoDesc: info.description || '',
        ok: true,
      };
    }
  } catch { /* 降级 */ }

  // 2) github.com 网页 HTML（不走 API 限流）：抓 aria-label="N users starred"
  try {
    const webBase = o.webBase || 'https://github.com';
    const res = await http(`${webBase}/${repo}`, { ...o, acceptHtml: true });
    if (res.ok) {
      const html = await res.text();
      const m = /aria-label="([\d,]+)\s+users?\s+starred/i.exec(html);
      const branchM = /"defaultBranch"\s*:\s*"([^"]+)"/.exec(html);
      if (m) {
        const stars = parseInt(m[1].replace(/,/g, ''), 10);
        return {
          stars: isNaN(stars) ? null : stars,
          branch: branchM ? branchM[1] : null,
          repoUrl: `${webBase}/${repo}`,
          repoDesc: '',
          ok: true,
        };
      }
    }
  } catch { /* 降级 */ }

  return { stars: null, branch: null, repoUrl: 'https://github.com/' + repo, repoDesc: '', ok: false };
}

async function fetchRepoSkills(repo, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const subDir = opts.subDir || 'skills';

  const meta = await fetchRepoMeta(repo, o);
  const branch = meta.branch || opts.branch || 'main';
  // star：api 拿到优先；限流时用调用方传入的磁盘缓存兜底
  let stars = meta.stars;
  if (stars == null && opts.starFallback && opts.starFallback[repo] != null) {
    stars = opts.starFallback[repo];
  }

  const { ids, source } = await listSkillDirs(repo, branch, subDir, o);

  // 并发拉取内容（raw CDN 不走 API 限流）
  const results = await Promise.all(
    ids.map(async (id) => {
      const md = await fetchSkillMd(repo, branch, subDir, id, o);
      if (!md) return null;
      const { meta: fm, body } = parseSkillMd(md);
      const name = fm.name || id; // 名字同步 GitHub frontmatter
      const description = fm.description || meta.repoDesc || '';
      return {
        id: repo + '/' + id,
        name,
        description,
        whenToUse: fm.when_to_use || fm.whenToUse || description,
        body,
        repo,
        stars: stars == null ? undefined : stars,
        starsText: stars == null ? '' : formatStars(stars),
        repoUrl: meta.repoUrl,
        skillUrl: `${meta.repoUrl}/tree/${branch}/${subDir}/${id}`,
      };
    })
  );

  return { repo, stars, branch, source, skills: results.filter(Boolean) };
}

async function fetchAllSkills(repos, opts = {}) {
  const out = [];
  for (const r of repos) {
    const spec = typeof r === 'string' ? { repo: r } : r;
    try {
      const res = await fetchRepoSkills(spec.repo, { ...opts, subDir: spec.subDir, branch: spec.branch });
      out.push(...res.skills);
    } catch (e) {
      if (opts.onError) opts.onError(spec.repo, e);
    }
  }
  return out;
}

module.exports = {
  parseFrontmatter, parseSkillMd, formatStars,
  listSkillDirs, fetchSkillMd, fetchRepoMeta, fetchRepoSkills, fetchAllSkills,
  DEFAULTS,
};
