// icons.js — 线条风格 SVG 图标库（stroke-based，无填充、无 emoji、无文字 logo）
// 统一规范：viewBox 24x24，stroke=currentColor，stroke-width 1.6，圆头圆角
(function () {
  const S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

  const PATHS = {
    // 文档 / 写作
    document: S + '<path d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z"/><path d="M14 3v4.5h4.5"/><path d="M9 12.5h6M9 16h4"/></svg>',
    pen: S + '<path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l3 3"/></svg>',
    book: S + '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H18v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 1 6.5 21H18v-3"/><path d="M9 7.5h5"/></svg>',
    // 表格 / 数据
    grid: S + '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5V20M14.5 9.5V20"/></svg>',
    chart: S + '<path d="M4 20h16"/><path d="M7 20V12M12 20V6M17 20v-5"/></svg>',
    // 演示 / 视觉
    slides: S + '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8.5 20h7"/></svg>',
    image: S + '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4.5 17l4.2-3.6a1.6 1.6 0 0 1 2.1 0l3 2.5 1.8-1.5a1.6 1.6 0 0 1 2.1 0l1.8 1.5"/></svg>',
    palette: S + '<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-1 2-1.8 0-1.5-1.3-1.7-1.3-2.9 0-.8.7-1.3 1.6-1.3h1.4A4.8 4.8 0 0 0 20.5 10C20.5 6 16.7 3.5 12 3.5z"/><circle cx="8" cy="9.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.8" cy="9.8" r="1"/></svg>',
    brush: S + '<path d="M15.5 3.5l5 5-8.6 8.6-5-5z"/><path d="M6.9 12.1L4 15a3.5 3.5 0 0 0 5 5l2.9-2.9"/></svg>',
    film: S + '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9.5h18M3 14.5h18M7.5 5v14M16.5 5v14"/></svg>',
    droplet: S + '<path d="M12 3.5s5.5 5.4 5.5 9.3a5.5 5.5 0 1 1-11 0C6.5 8.9 12 3.5 12 3.5z"/></svg>',
    // 代码 / 集成
    code: S + '<path d="M8.5 7.5L4 12l4.5 4.5"/><path d="M15.5 7.5L20 12l-4.5 4.5"/><path d="M13.5 4.5l-3 15"/></svg>',
    plug: S + '<path d="M9 3.5v5M15 3.5v5"/><path d="M7 8.5h10v2.5a5 5 0 0 1-10 0z"/><path d="M12 16v4.5"/></svg>',
    blocks: S + '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>',
    terminal: S + '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 9.5l2.5 2.5L7 14.5"/><path d="M12.5 15h4"/></svg>',
    // 网页 / 界面
    globe: S + '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.5c2.2 2.4 3.3 5.3 3.3 8.5S14.2 18.1 12 20.5c-2.2-2.4-3.3-5.3-3.3-8.5S9.8 5.9 12 3.5z"/></svg>',
    layout: S + '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M3 9.5h18M8.5 9.5v10"/></svg>',
    // 沟通 / 协作
    chat: S + '<path d="M20.5 12c0 3.9-3.8 7-8.5 7-1 0-2-.1-2.9-.4L4.5 20l1.2-3.1C4.3 15.6 3.5 13.9 3.5 12c0-3.9 3.8-7 8.5-7s8.5 3.1 8.5 7z"/></svg>',
    megaphone: S + '<path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l7 4V4.5L8 8.5H5.5A1.5 1.5 0 0 0 4 10z"/><path d="M18 9.5a3.5 3.5 0 0 1 0 5"/></svg>',
    users: S + '<circle cx="9.5" cy="8.5" r="3"/><path d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5"/><path d="M16.5 6.2a3 3 0 0 1 0 5.6"/><path d="M18 14.8c1.8.6 3 2.2 3 4.7"/></svg>',
    // 判断 / 测试
    eye: S + '<path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    compass: S + '<circle cx="12" cy="12" r="8.5"/><path d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z"/></svg>',
    flask: S + '<path d="M9.5 3.5v6L4.8 17.4A2 2 0 0 0 6.5 20.5h11a2 2 0 0 0 1.7-3.1L14.5 9.5v-6"/><path d="M8.5 3.5h7"/><path d="M7.5 15.5h9"/></svg>',
    check: S + '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.3l2.6 2.6 5-5.4"/></svg>',
    // 魔法 / 通用
    sparkle: S + '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
    wand: S + '<path d="M4 20l9-9"/><path d="M14.5 4.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/><path d="M19.5 12.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/></svg>',
    gear: S + '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4L6 18M18 18l-1.6-1.6M7.6 7.6L6 6"/></svg>',
    tag: S + '<path d="M4 11.2V4.8A.8.8 0 0 1 4.8 4h6.4a.8.8 0 0 1 .57.24l8.09 8.09a.8.8 0 0 1 0 1.13l-6.4 6.4a.8.8 0 0 1-1.13 0L4.24 11.77A.8.8 0 0 1 4 11.2z"/><circle cx="8" cy="8" r="1.2"/></svg>',
    file: S + '<path d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z"/><path d="M14 3v4.5h4.5"/></svg>',
    star: S + '<path d="M12 4l2.5 5.2 5.5.8-4 4 .9 5.6-4.9-2.7-4.9 2.7.9-5.6-4-4 5.5-.8z"/></svg>',
    refresh: S + '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4.5V10h-5.5"/></svg>',
    github: S + '<path d="M15 20.5v-2.8c0-.8-.3-1.4-.7-1.8 2.6-.3 4.7-1.3 5.7-3.3a6 6 0 0 0-.8-6.1c.3-.8.3-1.8 0-2.7 0 0-.9.1-2 .9a9.6 9.6 0 0 0-5.2 0c-1.1-.8-2-.9-2-.9a5.9 5.9 0 0 0 0 2.7 6 6 0 0 0-.8 6.1c1 2 3.1 3 5.7 3.3-.3.3-.5.7-.6 1.2V20.5"/><path d="M9 19.3c-2.3.8-3.4-1.2-4.3-1.7"/></svg>',
    search: S + '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.5 15.5L20 20"/></svg>',
    // 功能性 UI 图标（按钮）
    send: S + '<path d="M4.5 12L20 4.5l-3 7.5 3 7.5z"/><path d="M4.5 12h9"/></svg>',
    stop: S + '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/></svg>',
    close: S + '<path d="M6 6l12 12M18 6L6 18"/></svg>',
    plus: S + '<path d="M12 5.5v13M5.5 12h13"/></svg>',
  };

  // 关键词 → 图标 映射（按技能名/描述命中，越具体越靠前）
  const RULES = [
    [['xlsx', 'spreadsheet', '表格', 'excel'], 'grid'],
    [['docx', 'document', '文档', 'word'], 'document'],
    [['pptx', 'slide', 'presentation', '幻灯', '演示'], 'slides'],
    [['pdf'], 'file'],
    [['test', 'playwright', 'verify', '测试'], 'flask'],
    [['api', 'sdk', 'mcp', 'server', 'protocol'], 'plug'],
    [['frontend', 'ui', 'layout', '界面', '前端'], 'layout'],
    [['web', 'webapp', 'landing', 'html', '网页'], 'globe'],
    [['code', 'coding', '代码', 'script'], 'code'],
    [['art', 'canvas', 'design', 'visual', '画', '设计'], 'palette'],
    [['gif', 'video', 'animation', 'video-fx', '动画'], 'film'],
    [['brand', 'theme', 'style', '主题', '品牌'], 'droplet'],
    [['chart', 'data', 'analytic', '数据', '图表'], 'chart'],
    [['translat', '翻译'], 'chat'],
    [['comms', 'communicat', 'internal', 'message', '沟通', '通知'], 'megaphone'],
    [['report', '周报', 'summary', '汇报'], 'chart'],
    [['writ', 'copy', 'blog', '写作', '文案', '润色'], 'pen'],
    [['seo', 'market', '营销', '推广'], 'megaphone'],
    [['doc-coauthor', 'coauthor', 'collaborat', '协作'], 'users'],
    [['skill', 'creator', 'create', '创建'], 'wand'],
    [['plan', 'task', '计划', '规划'], 'check'],
    [['guide', 'academy', 'learn', 'tutorial', '指南', '教程'], 'book'],
    [['nudge', 'discern', 'review', 'quality', '审', '检查'], 'eye'],
    [['tag', 'label', '标签'], 'tag'],
    [['build', 'builder', 'component', 'artifact'], 'blocks'],
    [['shell', 'bash', 'command', 'terminal', '命令'], 'terminal'],
    [['config', 'setting', '配置'], 'gear'],
  ];

  // 关键词匹配：ASCII 词要求左词边界（连字符算边界）；prefixMode 允许右侧后缀变体
  // （coauthor→coauthoring、test→testing），避免 'ui' 命中 'guidelines' 这类子串误判。
  function kwHit(kw, text, prefixMode) {
    if (/[\u4e00-\u9fff]/.test(kw)) return text.indexOf(kw) !== -1;
    const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = prefixMode ? new RegExp('\\b' + esc) : new RegExp('\\b' + esc + '\\b');
    return re.test(text);
  }

  function iconFor(skill) {
    const s = skill || {};
    const nameText = String((s.name || '') + ' ' + (s.id || '')).toLowerCase();
    const descText = String((s.description || '') + ' ' + (s.whenToUse || '')).toLowerCase();
    // 第一遍：名字/id 精确匹配（名字是 GitHub 标识，语义最强，防长描述里的杂词抢匹配）
    for (const [keys, icon] of RULES) {
      for (const k of keys) {
        if (kwHit(k, nameText, true)) return PATHS[icon] || PATHS.sparkle;
      }
    }
    // 第二遍：描述兜底（全词边界，更保守）
    for (const [keys, icon] of RULES) {
      for (const k of keys) {
        if (kwHit(k, descText, false)) return PATHS[icon] || PATHS.sparkle;
      }
    }
    return PATHS.sparkle; // 兜底：线条星光，不用文字/emoji
  }

  function icon(name) {
    return PATHS[name] || PATHS.sparkle;
  }

  const api = { iconFor, icon, PATHS };
  if (typeof window !== 'undefined') window.Icons = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
