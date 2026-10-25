// skill-i18n.js — GitHub 技能中文名 / 中文描述（纯数据 + 查表，可离线单测）
//
// 背景：技能名同步 GitHub frontmatter（全英文），中国用户「全是英文看不懂」。
// 这里按技能目录名（id 末段）维护一份简洁中文译名 zhName + 中文描述 zh。
// 渲染层以中文为主、英文为辅（保留 GitHub 同步标识），并让搜索同时命中中英文。
// 参考的 3 个 xlsx 仅提供仓库级中文（及 frontend-design/webapp-testing 两行），
// 其余子技能的中文由本文件依据真实 GitHub 描述撰写。
//
// 约束：无 emoji、无文字 logo；只放纯文本中文。
(function () {
  'use strict';

  // key = 技能目录名（github.com/anthropics/skills/tree/main/skills/<key>）
  const MAP = {
    'academy-guide': {
      zhName: '学院指引',
      zh: '在回答「如何使用 Claude / 某项功能」之前，推荐 Claude Academy 上匹配的课程、教程与用例。',
    },
    'algorithmic-art': {
      zhName: '算法艺术',
      zh: '用 p5.js 创作生成式 / 算法艺术，支持可控随机与交互式参数探索；适合代码作画、流场、粒子系统。',
    },
    'brand-guidelines': {
      zhName: '品牌规范',
      zh: '为各类产出套用 Anthropic 官方品牌配色与字体，适用于需要统一视觉风格的场景。',
    },
    'canvas-design': {
      zhName: '平面画布',
      zh: '用设计理念创作 .png / .pdf 静态视觉作品，如海报、艺术设计、封面等。',
    },
    'claude-api': {
      zhName: 'API 参考',
      zh: 'Claude API / Anthropic SDK 参考：模型 ID、定价、参数、流式、工具调用、MCP、缓存、token 计数与模型迁移。',
    },
    'discernment-nudge': {
      zhName: '追问提醒',
      zh: '在给出实质性建议或草稿后，追加 2-3 个针对性追问，帮助用户核对关键事实、检视假设与遗漏。',
    },
    'doc-coauthoring': {
      zhName: '文档共创',
      zh: '以结构化流程协作撰写文档、提案、技术规格或决策文档，帮助传递上下文、迭代打磨并验证可读性。',
    },
    'docx': {
      zhName: 'Word 文档',
      zh: '创建、读取、编辑 Word 文档（.docx / .dotx），支持目录、标题、页码、信头、图片替换、查找替换、修订与批注。',
    },
    'frontend-design': {
      zhName: '前端设计',
      zh: '构建或改版 UI 时的视觉设计指导：美学方向、字体排印，做出有辨识度、不落模板化默认的选择。',
    },
    'internal-comms': {
      zhName: '内部沟通',
      zh: '撰写各类企业内部沟通材料：状态报告、领导层汇报、公司动态、FAQ、事故报告、项目进展等。',
    },
    'mcp-builder': {
      zhName: 'MCP 构建',
      zh: '构建高质量 MCP（Model Context Protocol）服务器的指南，让大模型通过良好设计的工具接入外部服务，支持 Python 与 Node/TS。',
    },
    'pdf': {
      zhName: 'PDF 处理',
      zh: '处理 PDF 的一切任务：读取 / 提取文本表格、合并、拆分、旋转、加水印、填表单、加解密、提取图片与扫描件 OCR。',
    },
    'pptx': {
      zhName: '演示文稿',
      zh: '创建、解析、编辑 .pptx / .potx 演示文稿：幻灯片、路演稿、模板、版式、演讲者备注与批注。',
    },
    'skill-creator': {
      zhName: '技能工坊',
      zh: '创建、修改与优化技能，运行评测、做性能基准与方差分析，并打磨 description 以提升触发准确率。',
    },
    'slack-gif-creator': {
      zhName: '动图制作',
      zh: '创作适配 Slack 的动画 GIF，提供尺寸约束、校验工具与动画概念。',
    },
    'theme-factory': {
      zhName: '主题工厂',
      zh: '为幻灯片、文档、报表、HTML 落地页等产出套用主题；内置 10 套配色 / 字体主题，也可即时生成新主题。',
    },
    'web-artifacts-builder': {
      zhName: '网页构件',
      zh: '用 React、Tailwind、shadcn/ui 构建复杂多组件的 HTML 网页产物，适合需要状态管理、路由或组件库的场景。',
    },
    'webapp-testing': {
      zhName: '网页测试',
      zh: '用 Playwright 交互并测试本地 Web 应用：验证前端功能、调试 UI 行为、截图与查看浏览器日志。',
    },
    'xlsx': {
      zhName: '表格处理',
      zh: '处理以电子表格为主的输入 / 输出：读取、编辑、修复 .xlsx/.xlsm/.csv 等，加列、算公式、格式化、绘图、清洗数据，或从零新建表格。',
    },
  };

  // 解析技能：优先用 id 末段（技能目录名，最稳定），再回退 name
  function lookup(skill) {
    const s = skill || {};
    const seg = String(s.id || '').split('/').pop();
    const name = String(s.name || '');
    return MAP[seg] || MAP[name] || null;
  }

  // 便捷：给一个技能对象，返回 { zhName, zh }（无译则回退英文）
  function zhOf(skill) {
    const s = skill || {};
    const hit = lookup(s);
    return {
      zhName: hit ? hit.zhName : (s.name || ''),
      zh: hit ? hit.zh : (s.description || s.whenToUse || ''),
      has: !!hit,
    };
  }

  const api = { MAP, lookup, zhOf, keys: Object.keys(MAP) };
  if (typeof window !== 'undefined') window.SkillI18n = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
