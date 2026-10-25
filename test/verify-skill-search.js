// verify-skill-search.js — GitHub 技能链路验证（离线，无网络依赖）
// 覆盖：frontmatter 解析（含 YAML 折叠块）、star 格式化、搜索过滤谓词、SVG 图标库（无文字/emoji）
'use strict';

const fs = require('fs');
const path = require('path');
const { parseFrontmatter, parseSkillMd, formatStars } = require('../server/lib/github-skills.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

// ---- 1. formatStars ----
ok(formatStars(999) === '999', 'formatStars 999 → "999"');
ok(formatStars(1000) === '1k', 'formatStars 1000 → "1k"');
ok(formatStars(5200) === '5.2k', 'formatStars 5200 → "5.2k"');
ok(formatStars(175331) === '175k', 'formatStars 175331 → "175k"');
ok(formatStars(undefined) === '0', 'formatStars undefined → "0"');

// ---- 2. parseFrontmatter：普通值 / 引号 / 折叠块 ----
const meta1 = parseFrontmatter('name: docx\ndescription: "带引号的描述"\nwhen_to_use: 处理 Word 文档时');
ok(meta1.name === 'docx', '普通键值解析');
ok(meta1.description === '带引号的描述', '引号剥离');

const meta2 = parseFrontmatter('name: academy-guide\ndescription: >\n  Stop and check this skill\n  before finishing any reply.\nlicense: MIT');
ok(meta2.description === 'Stop and check this skill before finishing any reply.', 'YAML 折叠块(>) 合并为单行');
ok(meta2.license === 'MIT', '折叠块之后的键仍解析');

const meta3 = parseFrontmatter('name: claude-api\ndescription: |-\n  Reference for the Claude API.\n  Model ids, pricing.');
ok(meta3.description === 'Reference for the Claude API.\nModel ids, pricing.', 'YAML 字面块(|-) 保留换行');

// ---- 3. parseSkillMd：body 提取 ----
const md = '---\nname: pdf\ndescription: PDF 工具\n---\n# PDF 技能正文\n步骤一二三。';
const parsed = parseSkillMd(md);
ok(parsed.meta.name === 'pdf', 'parseSkillMd meta');
ok(parsed.body === '# PDF 技能正文\n步骤一二三。', 'parseSkillMd body 去 frontmatter');
const noFm = parseSkillMd('# 只有正文');
ok(noFm.body === '# 只有正文' && Object.keys(noFm.meta).length === 0, '无 frontmatter 容错');

// ---- 4. 搜索过滤谓词（与 web/app.js renderSkills 同实现，含中文字段）----
const I18N = require('../web/skill-i18n.js');
function skillZh(s) { return I18N.zhOf(s); }
function filterSkills(skills, query) {
  const q = query.trim().toLowerCase();
  return q
    ? skills.filter((s) => {
        const t = skillZh(s);
        return [s.name, s.id, s.repo, s.description, s.whenToUse, t.zhName, t.zh].some((v) =>
          String(v || '').toLowerCase().includes(q)
        );
      })
    : skills;
}
const mock = [
  { name: 'docx', id: 'anthropics/skills/docx', repo: 'anthropics/skills', description: 'Use this skill whenever the user wants to create, read, edit, or manipulate Word documents (.docx files)', whenToUse: 'Word documents', stars: 175331, starsText: '175k' },
  { name: 'pdf', id: 'anthropics/skills/pdf', repo: 'anthropics/skills', description: 'Use this skill whenever the user wants to do anything with PDF files, including merging, splitting, OCR', whenToUse: 'PDF tasks', stars: 175331, starsText: '175k' },
  { name: 'mcp-builder', id: 'anthropics/skills/mcp-builder', repo: 'anthropics/skills', description: 'Guide for creating high-quality MCP (Model Context Protocol) servers', whenToUse: 'building MCP servers', stars: 175331, starsText: '175k' },
];
ok(filterSkills(mock, '').length === 3, '空查询返回全部');
ok(filterSkills(mock, '  ').length === 3, '纯空格返回全部');
ok(filterSkills(mock, 'word').length === 1 && filterSkills(mock, 'word')[0].name === 'docx', '按英文描述搜「word」命中 docx');
ok(filterSkills(mock, 'MCP').length === 1, '搜「MCP」大小写不敏感');
ok(filterSkills(mock, 'anthropics').length === 3, '按 repo 字段搜索');
ok(filterSkills(mock, 'pdf').length === 1, '按名称搜索');
ok(filterSkills(mock, '不存在xyz').length === 0, '无匹配返回空');

// 中文搜索：英文描述的技能也能被中文关键词命中（走 i18n 译名/译述）
ok(filterSkills(mock, '表格').length === 1 && filterSkills(mock, '表格')[0].name === 'pdf', '中文「表格」命中 pdf（译述含「提取文本表格」）');
ok(filterSkills(mock, '文档').length === 1 && filterSkills(mock, '文档')[0].name === 'docx', '中文「文档」命中 docx（中文译述）');
ok(filterSkills(mock, '服务器').length === 1 && filterSkills(mock, '服务器')[0].name === 'mcp-builder', '中文「服务器」命中 mcp-builder');

// ---- 4b. skill-i18n：19 个真实技能全覆盖、中英查表、未知回退 ----
const REAL_IDS = ['academy-guide', 'algorithmic-art', 'brand-guidelines', 'canvas-design', 'claude-api',
  'discernment-nudge', 'doc-coauthoring', 'docx', 'frontend-design', 'internal-comms', 'mcp-builder',
  'pdf', 'pptx', 'skill-creator', 'slack-gif-creator', 'theme-factory', 'web-artifacts-builder',
  'webapp-testing', 'xlsx'];
ok(I18N.keys.length === REAL_IDS.length, 'i18n 覆盖 ' + REAL_IDS.length + ' 个技能（实际 ' + I18N.keys.length + '）');
const missing = REAL_IDS.filter((id) => !I18N.lookup({ id: 'anthropics/skills/' + id }));
ok(missing.length === 0, '每个真实技能目录名都有中文译名' + (missing.length ? '，缺: ' + missing.join(',') : ''));
// 按 id 末段查表（最稳定路径）
ok(I18N.lookup({ id: 'anthropics/skills/docx' }).zhName === 'Word 文档', 'id 末段查表 → docx=Word 文档');
// 仅有 name 也能查表
ok(I18N.lookup({ name: 'webapp-testing' }).zhName === '网页测试', '按 name 查表 → webapp-testing=网页测试');
// 未知技能回退英文，不抛错
const unknown = I18N.zhOf({ name: 'zzz-unknown', description: 'English fallback' });
ok(unknown.has === false && unknown.zhName === 'zzz-unknown', '未知技能回退英文名');
// 所有中文译名/译述：非空、含中文字符、无 emoji
let i18nBad = [];
for (const [k, v] of Object.entries(I18N.MAP)) {
  if (!v.zhName || !v.zh) i18nBad.push(k + ':empty');
  if (!/[\u4e00-\u9fff]/.test(v.zhName)) i18nBad.push(k + ':zhName无中文');
  if (!/[\u4e00-\u9fff]/.test(v.zh)) i18nBad.push(k + ':zh无中文');
  if (/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u.test(v.zhName + v.zh)) i18nBad.push(k + ':emoji');
}
ok(i18nBad.length === 0, '全部译名/译述含中文且无 emoji' + (i18nBad.length ? '：' + i18nBad.join('; ') : ''));

// ---- 5. SVG 图标库：线条 SVG、无文字、无 emoji ----
const Icons = require('../web/icons.js');
const svgDoc = Icons.iconFor({ name: 'docx', description: 'Word 文档' });
ok(svgDoc.startsWith('<svg') && svgDoc.includes('stroke="currentColor"'), 'docx → 线条 SVG（stroke currentColor）');
ok(svgDoc.includes('fill="none"'), 'SVG 无填充（线条风格）');
ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u.test(svgDoc), 'SVG 无 emoji');

// 反查：SVG 字符串 → 图标名，用于断言映射语义
const nameOfIcon = {};
for (const [k, v] of Object.entries(Icons.PATHS)) nameOfIcon[v] = k;
function iconKey(skill) { return nameOfIcon[Icons.iconFor(skill)] || '(none)'; }

// 真实技能名 → 期望图标（语义映射，词边界匹配，名字优先于描述）
const cases = [
  [{ name: 'xlsx' }, 'grid'], [{ name: 'pptx' }, 'slides'], [{ name: 'pdf' }, 'file'],
  [{ name: 'mcp-builder' }, 'plug'], [{ name: 'webapp-testing' }, 'flask'], [{ name: 'canvas-design' }, 'palette'],
  [{ name: 'frontend-design' }, 'layout'], [{ name: 'brand-guidelines' }, 'droplet'],
  [{ name: 'doc-coauthoring' }, 'users'], [{ name: 'skill-creator' }, 'wand'],
  [{ name: 'internal-comms' }, 'megaphone'], [{ name: 'web-artifacts-builder' }, 'globe'],
  [{ name: 'slack-gif-creator' }, 'film'], [{ name: 'algorithmic-art' }, 'palette'],
  [{ name: 'theme-factory' }, 'droplet'], [{ name: 'academy-guide' }, 'book'],
  [{ name: 'claude-api' }, 'plug'], [{ name: 'discernment-nudge' }, 'eye'],
];
let mapBad = [];
for (const [skill, expect] of cases) {
  const got = iconKey(skill);
  if (got !== expect) mapBad.push(skill.name + '→' + got + '(期望' + expect + ')');
}
ok(mapBad.length === 0, cases.length + ' 个真实技能名映射语义正确' + (mapBad.length ? '：' + mapBad.join('; ') : ''));

// 词边界回归：杜绝子串误判
ok(iconKey({ name: 'brand-guidelines', description: 'apply ui style' }) !== 'layout', 'ui 不再子串命中 guidelines');
ok(iconKey({ name: 'x', description: 'use the latest version' }) === 'sparkle', 'test 不再子串命中 latest');
ok(iconKey({ name: 'zzz', description: 'write a weekly report' }) === 'chart', '描述兜底匹配仍工作');

// 未知技能兜底为线条星光，绝不是文字
const fallback = Icons.iconFor({ name: 'zzz-unknown' });
ok(fallback.startsWith('<svg') && !/[A-Za-z\u4e00-\u9fff]/.test(fallback.replace(/<[^>]+>/g, '')), '未知技能兜底为纯线条 SVG（无文字内容）');
// 图标库自身无 emoji
const iconsSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'icons.js'), 'utf8');
ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u.test(iconsSrc), 'icons.js 源码无 emoji');

// ---- 6. 渲染层不再用文字徽章，且双语（中文为主 + 英文 GitHub 标识为辅）----
const appJs = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');
ok(!appJs.includes("charAt(0).toUpperCase()"), 'app.js 无「首字母文字 logo」逻辑');
ok(appJs.includes('Icons.iconFor'), 'app.js 使用 SVG 图标库');
ok(appJs.includes('skill-star') && appJs.includes('starsText'), 'app.js 渲染 star 数徽标');
ok(!/[\u{1F300}-\u{1FAFF}\u{FE0F}]/u.test(appJs), 'app.js 无 emoji');
ok(appJs.includes('SkillI18n') && appJs.includes('skillZh'), 'app.js 接入中文译表');
ok(appJs.includes('skill-name-zh') && appJs.includes('skill-name-en'), 'app.js 双语名称（中文主 + 英文辅）');
const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
ok(indexHtml.includes('skill-i18n.js'), 'index.html 引入 skill-i18n.js');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'web', 'style.css'), 'utf8');
ok(cssSrc.includes('.skill-name-zh') && cssSrc.includes('.skill-name-en'), 'style.css 有双语名称样式');

// ---- 7. 系统提示词含 SVG 图标规范 ----
const llmSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'lib', 'llm.js'), 'utf8');
ok(llmSrc.includes('线条风格的 SVG') && llmSrc.includes('严禁用文字当 logo'), 'llm.js 系统提示词含 SVG 图标规范');
const readServer = () => ['server/index.js', 'server/core/chat.js', 'server/core/skills.js', 'server/core/config.js', 'server/core/paths.js', 'server/lib/tools.js'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const mainSrc = readServer();
ok(mainSrc.includes('严禁文字 logo'), 'server PI_OUTPUT_RULES 含 SVG 图标规范');

// ---- 8. main.js 技能源接线（内置优先，GitHub 可选） ----
ok(mainSrc.includes('github-skills.js'), 'server 引入 github-skills');
ok(mainSrc.includes('anthropics/skills'), 'server 默认仓库 anthropics/skills');
ok(mainSrc.includes('refreshGithubSkills'), 'server 保留 GitHub 刷新逻辑');
ok(mainSrc.includes('BUNDLED_SKILLS_DIR') && mainSrc.includes('loadBundledSkills'), 'server 载入安装包内置技能目录');
ok(mainSrc.includes('fetchFromGithub: false'), 'GitHub 同步默认关闭（不每次联网下载）');

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
