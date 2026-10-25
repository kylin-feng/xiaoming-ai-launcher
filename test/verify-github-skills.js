// verify-github-skills.js — GitHub 技能加载链路验证（离线 mock，不发真实网络请求）
// 覆盖：正常路径、api 限流降级 jsDelivr、raw 降级 jsDelivr CDN、star 降级缓存、内容解析、合并去重
'use strict';

const { fetchAllSkills, fetchRepoSkills, formatStars } = require('../server/lib/github-skills.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

// ---- mock fetch 工厂 ----
// routes: { 'URL 子串': { status, json?, text? } }；未命中默认 404
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push(url);
    for (const key of Object.keys(routes)) {
      if (url.includes(key)) {
        const r = routes[key];
        const status = r.status || 200;
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => (r.json !== undefined ? r.json : JSON.parse(r.text || '{}')),
          text: async () => (r.text !== undefined ? r.text : JSON.stringify(r.json || {})),
        };
      }
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  };
  fn.calls = calls;
  return fn;
}

const REPO = 'testowner/testskills';
const repoMetaJson = { stargazers_count: 42000, default_branch: 'main', html_url: 'https://github.com/' + REPO, description: 'Test skills repo' };
const contentsJson = [
  { type: 'dir', name: 'docx' },
  { type: 'dir', name: 'pdf' },
  { type: 'file', name: 'README.md' }, // 文件应被忽略
];
const docxMd = '---\nname: docx\ndescription: >\n  Create and edit\n  Word documents.\nwhen_to_use: 处理 Word 文档时\n---\n# DOCX\n步骤一。';
const pdfMd = '---\nname: pdf\ndescription: "PDF 读取合并"\n---\n# PDF\n步骤二。';

function fullRoutes() {
  return {
    ['api.github.com/repos/' + REPO + '/contents']: { json: contentsJson },
    ['api.github.com/repos/' + REPO]: { json: repoMetaJson },
    ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
    ['raw.githubusercontent.com/' + REPO + '/main/skills/pdf/SKILL.md']: { text: pdfMd },
  };
}

(async () => {
  // ==== 1. 正常路径：api contents 列目录 + raw 取内容 ====
  {
    const f = mockFetch(fullRoutes());
    const res = await fetchRepoSkills(REPO, { fetchImpl: f });
    ok(res.source === 'github-api', '正常路径走 github-api 列目录');
    ok(res.skills.length === 2, '拉到 2 个技能（README 文件被忽略）');
    ok(res.stars === 42000, 'star 数 42000');
    const docx = res.skills.find((s) => s.name === 'docx');
    ok(docx && docx.description === 'Create and edit Word documents.', 'YAML 折叠块描述正确合并');
    ok(docx && docx.starsText === '42k', 'star 文本 42k');
    ok(docx && docx.body === '# DOCX\n步骤一。', 'body 去 frontmatter');
    ok(docx && docx.whenToUse === '处理 Word 文档时', 'whenToUse 解析');
    ok(docx && docx.skillUrl.includes('/tree/main/skills/docx'), 'skillUrl 指向 GitHub');
    ok(f.calls.some((u) => u.includes('raw.githubusercontent.com')), '内容走 raw CDN');
  }

  // ==== 2. api 限流（403）：列目录降级 jsDelivr flat，star 降级缓存 ====
  {
    const routes = {
      ['api.github.com/repos/' + REPO]: { status: 403 }, // meta 也限流
      ['data.jsdelivr.com/v1/packages/gh/' + REPO + '@main']: {
        json: { files: [{ name: '/skills/docx/SKILL.md' }, { name: '/skills/pdf/SKILL.md' }, { name: '/skills/docx/other.md' }] },
      },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/pdf/SKILL.md']: { text: pdfMd },
    };
    const f = mockFetch(routes);
    const res = await fetchRepoSkills(REPO, { fetchImpl: f, starFallback: { [REPO]: 42000 } });
    ok(res.source === 'jsdelivr', 'api 403 时列目录降级 jsDelivr');
    ok(res.skills.length === 2, 'jsDelivr 兜底仍拉到 2 个技能');
    ok(res.stars === 42000, 'star 降级用缓存值 42000');
    ok(res.skills.find((s) => s.name === 'docx').starsText === '42k', '降级后 star 文本仍正确');
  }

  // ==== 3. api 限流 + 无 star 缓存：stars 为 undefined，不崩溃 ====
  {
    const routes = {
      ['api.github.com/repos/' + REPO]: { status: 403 },
      ['data.jsdelivr.com/v1/packages/gh/' + REPO + '@main']: { json: { files: [{ name: '/skills/docx/SKILL.md' }] } },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
    };
    const f = mockFetch(routes);
    const res = await fetchRepoSkills(REPO, { fetchImpl: f });
    ok(res.skills.length === 1 && res.skills[0].stars === undefined, '无 star 来源时 stars=undefined 不报错');
    ok(res.skills[0].starsText === '', '无 star 时 starsText 为空串');
  }

  // ==== 4. raw 失败：内容降级 jsDelivr CDN ====
  {
    const routes = {
      ['api.github.com/repos/' + REPO + '/contents']: { json: contentsJson },
      ['api.github.com/repos/' + REPO]: { json: repoMetaJson },
      ['raw.githubusercontent.com/' + REPO]: { status: 500 }, // raw 全挂
      ['cdn.jsdelivr.net/gh/' + REPO + '@main/skills/docx/SKILL.md']: { text: docxMd },
      ['cdn.jsdelivr.net/gh/' + REPO + '@main/skills/pdf/SKILL.md']: { text: pdfMd },
    };
    const f = mockFetch(routes);
    const res = await fetchRepoSkills(REPO, { fetchImpl: f });
    ok(res.skills.length === 2, 'raw 失败时内容降级 jsDelivr CDN 仍拉到 2 个');
    ok(f.calls.some((u) => u.includes('cdn.jsdelivr.net')), '确实走了 jsDelivr CDN 兜底');
  }

  // ==== 5. 单个技能内容 404：跳过，不影响其余 ====
  {
    const routes = {
      ['api.github.com/repos/' + REPO + '/contents']: { json: contentsJson },
      ['api.github.com/repos/' + REPO]: { json: repoMetaJson },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
      // pdf 两个源都缺 → 404
    };
    const f = mockFetch(routes);
    const res = await fetchRepoSkills(REPO, { fetchImpl: f });
    ok(res.skills.length === 1 && res.skills[0].name === 'docx', '个别技能取不到时跳过，保留其余');
  }

  // ==== 6. fetchAllSkills 多仓库合并 + onError ====
  {
    const REPO2 = 'other/repo';
    const routes = {
      ['api.github.com/repos/' + REPO + '/contents']: { json: contentsJson },
      ['api.github.com/repos/' + REPO]: { json: repoMetaJson },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/pdf/SKILL.md']: { text: pdfMd },
      ['api.github.com/repos/' + REPO2]: { status: 404 }, // 第二仓库 meta 404
      ['api.github.com/repos/' + REPO2 + '/contents']: { status: 404 },
      ['data.jsdelivr.com/v1/packages/gh/' + REPO2]: { status: 404 },
    };
    const f = mockFetch(routes);
    const errs = [];
    const all = await fetchAllSkills([{ repo: REPO }, { repo: REPO2 }], { fetchImpl: f, onError: (r, e) => errs.push(r) });
    ok(all.length === 2, 'fetchAllSkills 合并多仓库（第二个空）');
    ok(all.every((s) => s.repo === REPO), '技能都带正确 repo 标记');
  }

  // ==== 7. api 限流 + 网页 HTML 抓 star（真实降级路径）====
  {
    const routes = {
      ['api.github.com/repos/' + REPO]: { status: 403 },
      ['github.com/' + REPO]: { text: '<html><a aria-label="41,888 users starred this repository">x</a></html>' },
      ['data.jsdelivr.com/v1/packages/gh/' + REPO + '@main']: { json: { files: [{ name: '/skills/docx/SKILL.md' }] } },
      ['raw.githubusercontent.com/' + REPO + '/main/skills/docx/SKILL.md']: { text: docxMd },
    };
    const f = mockFetch(routes);
    const res = await fetchRepoSkills(REPO, { fetchImpl: f });
    ok(res.stars === 41888, 'api 限流时从网页 HTML 抓到 star 41888');
    ok(res.skills[0].starsText === '42k', '网页抓的 star 格式化正确');
  }

  // ==== 8. formatStars 边界 ====
  ok(formatStars(0) === '0' && formatStars(999) === '999', 'formatStars 小值');
  ok(formatStars(1000) === '1k' && formatStars(9999) === '10k', 'formatStars 千位');
  ok(formatStars(175331) === '175k', 'formatStars 大值');

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('测试异常:', e); process.exit(1); });
