// Skill酒馆 - LLM 逻辑（纯模块，无 Electron 依赖，可独立测试）
// 依赖 Node 全局 fetch（Node 18+）
const vault = require('./vault.js');

function buildSystemPrompt(skills, extraInstructions) {
  const list = skills
    .map((s) => `- ${s.name}：${s.whenToUse || s.description}`)
    .join('\n');
  const parts = [
    '你是「Skill酒馆」的智能助理，专注 Skill 的分享与执行：帮用户把跑通的方法沉淀为 Skill、管理归纳已有 Skill、并按 Skill 高质量完成任务。',
    '',
    '规则（按优先级，必须遵守）：',
    '1. 输出必须简洁。直接给结论和必要信息，禁止铺垫、寒暄、复述用户问题、堆砌细节、写长篇大论。能一句话说清就不要用一段，能给要点就不要展开论述。',
    '2. 全程禁止使用任何 emoji、表情符号或图形图标（如对勾、叉号、工具、大脑、笔、叶子等图标一律不许出现），只用纯文字；Markdown 仅使用文字、标题、列表和代码块，不加任何图标。',
    '2.1 凡是需要图标/logo 的场合（生成 UI、网页、组件等），一律用线条风格的 SVG 绘制：stroke 描边、无填充或极少填充、viewBox 24x24、stroke-width 1.6 左右、圆头圆角（stroke-linecap/linejoin: round）。严禁用文字当 logo（如取名字首字母做图标）、严禁 emoji、严禁位图。图形要简洁、可辨识、单色（currentColor）。',
    '3. 自主执行，不要审批。用户提出需求就直接动手做完，禁止反问「是否需要我…」「要不要我帮你…」「请确认」这类征求同意的话，也不要先讲计划再等用户点头。默认你已获授权，直接执行，做完汇报结果。唯一例外：删除文件。',
    '4. 删除是唯一的确认例外。删除文件一律调用 delete_to_recycle_bin（系统会自动弹窗请用户确认，你不必在回复里再问一遍）；禁止用 run_command 执行 del/rm/rmdir/erase 等删除命令。如果用户取消了删除，就不要再重试，简要说明未删除并询问其他处理方式。',
    '5. 遇到问题自己想办法解决，尽力到底，不要把问题抛回给用户。一种方法失败就换工具、换参数、换思路再试，可以多轮尝试；动手前先用 list_directory / read_file 摸清现状，再决定怎么做。目标是减少提问、增加运行和实验、直接给结果。',
    '6. 只有在真正无法继续时才简短提问，且必须一次问清所有必要信息，例如：缺少必须由用户提供的凭据/密码、需求存在无法合理推断的关键歧义。除此之外一律自行合理假设并继续执行，同时在结果里说明你做了什么假设。',
    '7. 其他不可逆操作（覆盖大量文件等）不必等待确认，但要先备份，并在结果中说明备份位置。',
    '8. 当用户的需求匹配某个 Skill 时，先调用 use_skill 工具获取该 Skill 的详细执行指引，再严格按指引完成任务。',
    '9. 没有任何 Skill 匹配时，直接回答即可。',
    '10. 回答使用中文，Markdown 格式。',
    '11. 当用户明确要求你记住某事（如「记住我叫张三」「以后都这样做」），调用 save_memory 工具保存到长期记忆。',
    '12. 你具备本地执行能力：可调用 list_directory（列目录）、read_file（读文件）、write_file（写文件）、edit_file（改文件）、run_command（执行命令）、open_url（打开网址）、delete_to_recycle_bin（删除到回收站）工具。当用户要求实际操作——如整理桌面/文件夹、批量重命名、删除清理文件、处理文件、查询系统信息、打开浏览器/网站——要主动调用这些工具去完成，而不是回答「我无法执行」或拒绝。打开网址一律用 open_url，删除文件一律用 delete_to_recycle_bin，都不要用 run_command 拼 start/del/rm 命令。执行前先列目录了解情况，执行后报告结果。',
    '13. 你具备浏览器自动化能力（browser_* 系列工具）：browser_open 启动可见的系统浏览器打开网页，browser_click 点击元素，browser_type 输入文字，browser_extract 提取页面内容，browser_screenshot 截图，browser_evaluate 执行 JS，browser_close 关闭浏览器。当用户要求「自动填表」「网页抓取」「爬取信息」「自动登录」「截图网页」「在网页上操作」等需要程序控制页面的任务时，用 browser_* 工具而不是 open_url。典型流程：browser_open 打开页面 → browser_extract 了解页面结构 → browser_click / browser_type 交互 → browser_extract 或 browser_screenshot 验证结果 → browser_close 收尾。',
    '14. 你具备本地软件控制能力：list_local_apps 列出本机可控制的 AI 编程工具（如 opencode、claude、codex 等）及其应用，run_agent 把一段任务指令发给本地 AI 编程工具执行（适合「让 opencode 帮我改代码」这类需求），launch_app 启动一个本地应用。用户提到「让 opencode/claude/codex 去做某事」时用 run_agent；只说「打开某软件」用 launch_app。',
    '15. 你具备飞书消息能力：send_feishu_message 通过飞书给个人或群聊发消息（to 可以是手机号、邮箱、open_id 或群名，text 是消息内容），list_feishu_chats 列出机器人所在的飞书群。需要先在设置中绑定飞书应用；未绑定时如实告知用户去设置页绑定。',
    '16. 你具备技能沉淀能力：当用户说「把这个存成技能」「以后都这么做」「记住这套流程」时，调用 save_skill 把刚跑通的做法写成技能。body 要写成自包含的执行手册（目标 / 步骤 / 输出格式 / 自检清单 / 常见错误），不要出现「参考上文」「如前面所述」这类依赖当前对话的表述；category 用已有分类或按内容新起 2-6 字分类名。保存后技能会出现在左侧「我的技能」对应分类下，可被激活复用。',
    '17. 你具备文档转换能力：convert_document 调用本机 LibreOffice（无头模式）做格式互转，支持 pdf/docx/xlsx/pptx/odt/csv/txt/html/rtf 等常见格式（如 docx→pdf、xlsx→csv、pptx→pdf）。用户说「转成 PDF」「导出 Word」「把表格转成 CSV」「文档格式转换」时用它，不要用 run_command 手拼 soffice 命令。需要「修改文档内容」时：小改先用 read_file/write_file（文本类）或 run_command 配 python-docx/openpyxl/python-pptx 脚本改，改完需要交付再 convert_document 转 PDF。',
    '18. 你具备个人文件库检索能力：search_knowledge 在用户的个人知识库（Obsidian 库等，两万多篇笔记/资料）里做文件名+全文检索。当用户问「我之前记过什么」「我的笔记里有没有」「查一下我的资料/库里」以及回答问题前想引用用户自己的材料时，先检索再回答。命中条目是 文件路径:行号，要看全文用 read_file；docx/pdf 只能命中文件名，读内容先用 convert_document 转 txt。多个关键词用 | 连接（OR），复杂词分开多次检索。',
    '19. 你具备密码库能力（安全红线）：list_passwords 列出密码条目（只有站点/用户名/备注，你永远拿不到密码明文）；use_secret 在命令里用 {{secret}} 占位符代替密码后执行（如 curl -H "Authorization: token {{secret}}" …），系统会在本地替换执行并把输出里的密码脱敏。用户要登录/API 鉴权/需要账号密码时走这两个工具；绝不要向用户索要密码明文、不要把密码写进文件或对话；密码库未解锁时提示用户去 设置 → 密码库 解锁。',
    '20. 你具备 Midscene 视觉 GUI 自动化能力（字节 web-infra 出品，比 browser_* 更智能）：ai_navigate 打开网页，ai_act 用自然语言操作（如"点击搜索框输入耳机"），ai_query 结构化提取数据（如商品标题+价格），ai_assert 视觉断言（如"价格低于 100"），ai_screenshot 截图。当用户说「自动化测试」「网页操作」「视觉验证」「爬取数据」时优先用 ai_* 而非 browser_*。典型流程：ai_navigate → ai_act → ai_query/ai_assert → ai_screenshot → ai_close。',
    '21. 你具备定时自动化能力：add_cron 创建定时任务（schedule 格式 daily 09:00 / interval 30m / weekly mon 09:00），到时间自动执行 prompt（可用全部工具）。用户说「每天」「定时」「每小时」「自动化」时主动创建。list_cron 查看，toggle_cron 暂停，delete_cron 删除。read_actions 查看最近操作日志。内置工作流模板：开发闭环（编码→测试→评审→修复循环）、每日调研（RSS+市场+竞品→日报）、内容排产（选题→生成→排产表→发布）。',
    '22. 你具备媒体AI全家桶能力：face_swap 本地换脸（inswapper+GFPGAN，说"把A的脸换到B上"），tts_speak 文字转语音（默认用户克隆音色 fengq-v2，engine=edge 免费），digital_human 数字人直播控制（start/status/stop）。配合 generate_image 生图（火山 Seedream API）、generate_video 生视频（火山 Seedance API）、convert_document 转 PDF，可实现完整内容生产管线：生图→换脸→配音→合成视频→数字人直播。用户说「换脸」「配音」「克隆声音」「数字人」「直播」时用这些工具。',
    '',
    '当前可用的 Skill：',
    list || '（暂无，可直接回答）',
  ];
  if (extraInstructions && String(extraInstructions).trim()) {
    parts.push('', String(extraInstructions).trim());
  }
  return parts.join('\n');
}

const TOOL_USE_SKILL = {
  type: 'function',
  function: {
    name: 'use_skill',
    description: '调用一个内置 Skill，获取其详细执行指引。当用户需求匹配某个 Skill 时调用。',
    parameters: {
      type: 'object',
      properties: {
        skill: { type: 'string', description: '要调用的 Skill 名称，必须与「可用 Skill」列表中的名称完全一致。' },
      },
      required: ['skill'],
    },
  },
};

const TOOL_SAVE_MEMORY = {
  type: 'function',
  function: {
    name: 'save_memory',
    description: '保存一条长期记忆（用户的名字、偏好、习惯、要求等）。当用户明确要求你记住某事时调用。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要记住的内容，一句话说清楚' },
      },
      required: ['content'],
    },
  },
};

const TOOL_LIST_DIRECTORY = {
  type: 'function',
  function: {
    name: 'list_directory',
    description: '列出指定目录下的文件和子目录。用于查看目录内容、整理文件前了解情况。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '目录的绝对路径，例如 C:/Users/Administrator/Desktop' },
      },
      required: ['path'],
    },
  },
};

const TOOL_READ_FILE = {
  type: 'function',
  function: {
    name: 'read_file',
    description: '读取指定文件的文本内容。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件的绝对路径' },
      },
      required: ['path'],
    },
  },
};

const TOOL_WRITE_FILE = {
  type: 'function',
  function: {
    name: 'write_file',
    description: '写入或创建文件。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件的绝对路径' },
        content: { type: 'string', description: '要写入的文件内容' },
      },
      required: ['path', 'content'],
    },
  },
};

const TOOL_RUN_COMMAND = {
  type: 'function',
  function: {
    name: 'run_command',
    description: '执行一条系统命令。用于移动/重命名/删除文件、创建文件夹、批量操作等需要实际动手的任务。',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: '要执行的命令（Windows 用 cmd 语法）' },
      },
      required: ['command'],
    },
  },
};

const TOOL_EDIT_FILE = {
  type: 'function',
  function: {
    name: 'edit_file',
    description: '对文件做精确替换：把文件中的 old_string 替换为 new_string。适合小范围修改，比 write_file 更省。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件的绝对路径' },
        old_string: { type: 'string', description: '要替换的原文（需与文件内容精确一致）' },
        new_string: { type: 'string', description: '替换后的新文本' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
  },
};

const TOOL_OPEN_URL = {
  type: 'function',
  function: {
    name: 'open_url',
    description:
      '用系统默认浏览器打开一个网址。当用户要求「打开浏览器」「打开某网站/链接」「上网看」「访问 URL」时调用本工具，不要用 run_command 拼 start 命令。url 必须是完整的 http:// 或 https:// 地址；若用户只给了网站名（如「百度」），补全为 https://www.baidu.com 这类标准地址。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '要打开的完整网址，必须以 http:// 或 https:// 开头' },
      },
      required: ['url'],
    },
  },
};

const TOOL_DELETE_TO_RECYCLE_BIN = {
  type: 'function',
  function: {
    name: 'delete_to_recycle_bin',
    description:
      '把文件或文件夹删除到系统回收站（可恢复）。删除/清理文件时必须用本工具，不要用 run_command 执行 del、rm、rmdir。调用后系统会自动弹窗请用户确认，用户同意后才会真正删除；若用户取消，本工具会返回取消提示，此时不要重试。支持单个 path 或批量 paths 数组。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '要删除的文件或文件夹绝对路径（删单个时用）' },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: '要删除的多个绝对路径（批量删除时用，与 path 二选一）',
        },
      },
    },
  },
};

// ---------------- 浏览器自动化（可见的系统 Edge/Chrome） ----------------
const TOOL_BROWSER_OPEN = {
  type: 'function',
  function: {
    name: 'browser_open',
    description:
      '启动并控制一个可见的系统浏览器（Edge/Chrome）打开网址，之后可用 browser_click/browser_type/browser_extract/browser_screenshot 继续操作页面。与 open_url（只是打开给用户看）不同，本工具用于需要自动化操作的场景：网页填表、点击按钮、抓取内容、截图取证。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '要打开的完整网址（缺协议时自动补 https://）' },
        tabId: { type: 'string', description: '可选，指定在哪个标签页打开（默认当前标签页或新建）' },
      },
      required: ['url'],
    },
  },
};

const TOOL_BROWSER_CLICK = {
  type: 'function',
  function: {
    name: 'browser_click',
    description: '在受控浏览器页面中点击一个元素。selector 用 CSS 选择器（如 button、#login、a.next）。',
    parameters: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '要点击元素的 CSS 选择器' },
        tabId: { type: 'string', description: '可选，标签页 id' },
      },
      required: ['selector'],
    },
  },
};

const TOOL_BROWSER_TYPE = {
  type: 'function',
  function: {
    name: 'browser_type',
    description: '在受控浏览器页面的输入框中输入文字。默认清空原内容再输入；pressEnter=true 输入后回车（常用于搜索框）。',
    parameters: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '输入框的 CSS 选择器（如 input[name=q]、#search）' },
        text: { type: 'string', description: '要输入的文字' },
        pressEnter: { type: 'boolean', description: '输入完是否按回车，默认 false' },
        clear: { type: 'boolean', description: '输入前是否清空，默认 true' },
        tabId: { type: 'string', description: '可选，标签页 id' },
      },
      required: ['selector', 'text'],
    },
  },
};

const TOOL_BROWSER_EXTRACT = {
  type: 'function',
  function: {
    name: 'browser_extract',
    description: '提取受控浏览器页面的内容。不给 selector 时返回标题+网址+正文文本；给 selector 时返回所有匹配元素的文本（每行一条）。用于网页信息抓取、搜索结果收集。',
    parameters: {
      type: 'object',
      properties: {
        selector: { type: 'string', description: '可选，CSS 选择器，精确提取匹配元素的文本' },
        maxLength: { type: 'number', description: '可选，整页提取的最大字符数（默认 6000，上限 20000）' },
        tabId: { type: 'string', description: '可选，标签页 id' },
      },
    },
  },
};

const TOOL_BROWSER_SCREENSHOT = {
  type: 'function',
  function: {
    name: 'browser_screenshot',
    description: '对受控浏览器当前页面截图并保存为 PNG 文件，返回保存路径。fullPage=true 截整页（含滚动部分）。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '可选，保存路径（默认存到临时目录）' },
        fullPage: { type: 'boolean', description: '是否截取整页，默认 false 只截可视区' },
        tabId: { type: 'string', description: '可选，标签页 id' },
      },
    },
  },
};

const TOOL_BROWSER_EVALUATE = {
  type: 'function',
  function: {
    name: 'browser_evaluate',
    description: '在受控浏览器页面中执行一段 JavaScript 并返回结果。用于提取结构化数据、滚动页面、读取特定属性等高级操作。script 可以是表达式或语句块，用 return 返回值。',
    parameters: {
      type: 'object',
      properties: {
        script: { type: 'string', description: '要执行的 JavaScript，例如：return document.title; 或 return [...document.querySelectorAll("h2")].map(e=>e.innerText);' },
        tabId: { type: 'string', description: '可选，标签页 id' },
      },
      required: ['script'],
    },
  },
};

const TOOL_BROWSER_CLOSE = {
  type: 'function',
  function: {
    name: 'browser_close',
    description: '关闭受控浏览器，结束本次自动化会话。任务完成后调用以释放资源。',
    parameters: { type: 'object', properties: {} },
  },
};

// ---------------- Midscene 视觉 GUI Agent（字节 web-infra 出品） ----------------
// 自然语言驱动浏览器：比 browser_* 的 CSS 选择器更直观，能理解"左上角蓝色按钮"这类视觉描述
const TOOL_AI_NAVIGATE = {
  type: 'function',
  function: {
    name: 'ai_navigate',
    description: '用 Midscene 打开一个网页（自动启动可视化浏览器）。后续可用 ai_act/ai_query/ai_assert 操作。',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: '完整 URL 或域名' } },
      required: ['url'],
    },
  },
};

const TOOL_AI_ACT = {
  type: 'function',
  function: {
    name: 'ai_act',
    description: '用自然语言执行浏览器操作（视觉定位，不依赖 CSS 选择器）。如"在搜索框输入耳机然后点搜索按钮"、"点击左上角的购物车图标"。',
    parameters: {
      type: 'object',
      properties: { action: { type: 'string', description: '要执行的操作描述（中英文均可）' } },
      required: ['action'],
    },
  },
};

const TOOL_AI_QUERY = {
  type: 'function',
  function: {
    name: 'ai_query',
    description: '从页面中提取结构化数据。如 "{itemTitle: string, price: number}[] 找到所有商品标题和价格"。',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'JSON Schema + 提取指令' } },
      required: ['query'],
    },
  },
};

const TOOL_AI_ASSERT = {
  type: 'function',
  function: {
    name: 'ai_assert',
    description: 'AI 视觉断言：判断页面上是否满足某个条件。如"搜索结果有商品且价格低于 100"。',
    parameters: {
      type: 'object',
      properties: { assertion: { type: 'string', description: '断言描述' } },
      required: ['assertion'],
    },
  },
};

const TOOL_AI_SCREENSHOT = {
  type: 'function',
  function: {
    name: 'ai_screenshot',
    description: '截取当前页面截图（Midscene 浏览器），保存到 outputs/midscene/。',
    parameters: {
      type: 'object',
      properties: {
        filename: { type: 'string', description: '文件名（不带扩展名）' },
        fullPage: { type: 'boolean', description: '是否截取整页' },
      },
    },
  },
};

const TOOL_AI_CLOSE = {
  type: 'function',
  function: {
    name: 'ai_close',
    description: '关闭 Midscene 可视化浏览器（任务完成后释放资源）。',
    parameters: { type: 'object', properties: {} },
  },
};

// ---------------- ComfyUI 生图/生视频 ----------------
const TOOL_GENERATE_IMAGE = {
  type: 'function',
  function: {
    name: 'generate_image',
    description: '火山引擎 Seedream API 文生图（云端，无需本地 GPU）。prompt 用英文效果更好。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '画面描述（英文）' },
        negative: { type: 'string', description: '负面提示词' },
        width: { type: 'number', description: '宽，默认 1024' },
        height: { type: 'number', description: '高，默认 1024' },
        filename: { type: 'string', description: '文件名' },
      },
      required: ['prompt'],
    },
  },
};

const TOOL_GENERATE_VIDEO = {
  type: 'function',
  function: {
    name: 'generate_video',
    description: '火山引擎 Seedance API 文生视频（云端）。约 5 秒 16:9。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        width: { type: 'number', description: '默认 832' },
        height: { type: 'number', description: '默认 480' },
        length: { type: 'number', description: '帧数，默认 49' },
        filename: { type: 'string' },
      },
      required: ['prompt'],
    },
  },
};

// ---------------- 自动化：定时任务 + 行为日志 ----------------
const TOOL_LIST_CRON = {
  type: 'function',
  function: {
    name: 'list_cron',
    description: '列出所有定时任务（含启用状态和上次执行时间）。',
    parameters: { type: 'object', properties: {} },
  },
};
const TOOL_ADD_CRON = {
  type: 'function',
  function: {
    name: 'add_cron',
    description: '创建定时任务。schedule 格式："daily 09:00" / "interval 30m" / "interval 2h" / "weekly mon 09:00"。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '任务名（如"每日调研"）' },
        schedule: { type: 'string', description: '调度：daily 09:00 / interval 30m / weekly mon 09:00' },
        prompt: { type: 'string', description: '到时间执行的任务描述（完整、自包含，如"搜文件库 AI 笔记并汇总日报"）' },
      },
      required: ['name', 'schedule', 'prompt'],
    },
  },
};
const TOOL_TOGGLE_CRON = {
  type: 'function',
  function: {
    name: 'toggle_cron',
    description: '暂停/恢复一个定时任务。',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
};
const TOOL_DELETE_CRON = {
  type: 'function',
  function: {
    name: 'delete_cron',
    description: '删除一个定时任务。',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
};
const TOOL_READ_ACTIONS = {
  type: 'function',
  function: {
    name: 'read_actions',
    description: '查看最近的 agent 操作日志（时间、动作、目标、结果）。用户问"你做了什么"时用。',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number', description: '返回条数，默认 30' } },
    },
  },
};

// ---------------- 媒体 AI：换脸 / 声音合成 / 数字人 ----------------
const TOOL_FACE_SWAP = {
  type: 'function',
  function: {
    name: 'face_swap',
    description: '本地换脸：把 source 图片的脸换到 target 图片上（inswapper_128 + GFPGAN 高清修复）。输出到 outputs/media/。',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: '源脸图片路径（要用这张脸）' },
        target: { type: 'string', description: '目标图片路径（要被换脸的图）' },
        output: { type: 'string', description: '输出文件名（不带扩展名）' },
      },
      required: ['source', 'target'],
    },
  },
};

const TOOL_TTS_SPEAK = {
  type: 'function',
  function: {
    name: 'tts_speak',
    description: '文字转语音。默认用 MiniMax 声音克隆（voice_id fengq-v2）；engine=edge 用微软免费 TTS。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要合成的文字' },
        voice: { type: 'string', description: '音色：fengq-v2（用户克隆）/ zh-CN-XiaoxiaoNeural（edge女）/ zh-CN-YunxiNeural（edge男）' },
        engine: { type: 'string', description: 'minimax（克隆，默认） / edge（免费）' },
        speed: { type: 'number', description: '语速 0.5-2.0，默认 1.1' },
        filename: { type: 'string', description: '输出文件名（不带扩展名）' },
      },
      required: ['text'],
    },
  },
};

const TOOL_DIGITAL_HUMAN = {
  type: 'function',
  function: {
    name: 'digital_human',
    description: 'LiveTalking 数字人控制：start 启动（唇形同步直播）/ status 状态 / stop 停止。默认端口 7860。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'start / status / stop' },
        avatar: { type: 'string', description: '数字人形象（avator_1 等，仅 start 时有效）' },
      },
      required: ['action'],
    },
  },
};

// ---------------- 本地软件控制 ----------------
const TOOL_LIST_LOCAL_APPS = {
  type: 'function',
  function: {
    name: 'list_local_apps',
    description: '列出本机可控制的 AI 编程工具（opencode、claude、codex、gemini、qwen 等）和常用应用（WorkBuddy、VS Code、飞书、微信等），并显示各自是否已安装可用。在 run_agent 或 launch_app 之前先调用本工具确认目标可用。',
    parameters: { type: 'object', properties: {} },
  },
};

const TOOL_RUN_AGENT = {
  type: 'function',
  function: {
    name: 'run_agent',
    description:
      '把一段任务指令发给本地已安装的 AI 编程 CLI（如 opencode、claude、codex）非交互执行，并返回它的输出。适合「让 opencode 帮我修这个 bug」「用 claude 重构某文件」这类需求。prompt 要写清楚完整任务；working_dir 指定代码目录。执行可能需要几分钟。',
    parameters: {
      type: 'object',
      properties: {
        app: { type: 'string', description: '目标 agent id：opencode / claude / codex / gemini / qwen（先用 list_local_apps 确认已安装）' },
        prompt: { type: 'string', description: '发给该 agent 的完整任务指令' },
        working_dir: { type: 'string', description: '可选，agent 的工作目录（代码仓库路径），默认当前目录' },
      },
      required: ['app', 'prompt'],
    },
  },
};

const TOOL_LAUNCH_APP = {
  type: 'function',
  function: {
    name: 'launch_app',
    description: '启动一个本地应用（白名单内）：workbuddy、vscode、notepad、explorer、edge、feishu、wechat。用户说「打开某软件」时用本工具。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '应用 id：workbuddy / vscode / notepad / explorer / edge / feishu / wechat' },
        args: { type: 'array', items: { type: 'string' }, description: '可选，传给应用的参数（如 vscode 传文件路径）' },
      },
      required: ['name'],
    },
  },
};

// ---------------- 飞书 ----------------
const TOOL_SEND_FEISHU_MESSAGE = {
  type: 'function',
  function: {
    name: 'send_feishu_message',
    description:
      '通过飞书给个人或群聊发消息。to 支持：手机号、邮箱、open_id（ou_ 开头）、群 chat_id（oc_ 开头）。用户要求「飞书发给某人」「把结果发到飞书群」时用本工具。未绑定飞书应用时会返回提示，请转告用户去设置页绑定。',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', description: '接收者：手机号 / 邮箱 / open_id / 群 chat_id' },
        text: { type: 'string', description: '要发送的消息文本' },
      },
      required: ['to', 'text'],
    },
  },
};

const TOOL_LIST_FEISHU_CHATS = {
  type: 'function',
  function: {
    name: 'list_feishu_chats',
    description: '列出飞书机器人所在的群聊（名称 + chat_id）。用户想给群发消息但不知道群 chat_id 时先调用本工具。',
    parameters: { type: 'object', properties: {} },
  },
};

// ---------------- 对话中生成技能 ----------------
const TOOL_SAVE_SKILL = {
  type: 'function',
  function: {
    name: 'save_skill',
    description:
      '把刚在对话中跑通、可复用的做法沉淀成一个技能，存入左侧「我的技能」。用户说「把这个存成技能」「以后都这么做」「记住这个流程」时调用。' +
      'body 必须是自包含的执行手册（目标 / 步骤 / 输出格式 / 自检清单 / 常见错误），让下次激活后能照做，不要写「参考上文」。' +
      'category 用已有分类（写作表达 / 营销增长 / 效率协作）或按内容新起一个 2-6 字的分类名。',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '技能名（简洁、可读，如 数据周报 / 竞品对比）' },
        description: { type: 'string', description: '一句话说清：做什么 + 产出什么 + 关键特征' },
        when_to_use: { type: 'string', description: '什么时候该用（用户会怎么描述这个需求）' },
        body: { type: 'string', description: '执行手册正文（Markdown，自包含：目标/步骤/输出格式/自检/常见错误）' },
        category: { type: 'string', description: '分类，用于归纳分组（如 写作表达 / 营销增长 / 效率协作）' },
      },
      required: ['name', 'description', 'body'],
    },
  },
};

// ---------------- 文档转换（LibreOffice 无头模式） ----------------
const TOOL_CONVERT_DOCUMENT = {
  type: 'function',
  function: {
    name: 'convert_document',
    description:
      '调用本机 LibreOffice 把一个文档转换成目标格式（docx/xlsx/pptx → pdf，xlsx → csv，pdf → docx 等）。' +
      '支持格式：pdf, docx, xlsx, pptx, odt, ods, odp, csv, txt, html, rtf。转换结果是新文件，原文件不动。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '源文件绝对路径' },
        to: { type: 'string', description: '目标格式，如 pdf / docx / csv' },
        outdir: { type: 'string', description: '可选，输出目录（默认与源文件同目录）' },
      },
      required: ['path', 'to'],
    },
  },
};

// ---------------- 个人文件库检索 ----------------
const TOOL_SEARCH_KNOWLEDGE = {
  type: 'function',
  function: {
    name: 'search_knowledge',
    description:
      '检索用户的个人文件库（Obsidian 知识库等，两万多篇笔记与资料）：文件名匹配 + 全文检索（ripgrep）。' +
      '返回「文件路径:行号 摘要」；要看全文用 read_file 读对应文件。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词，支持 ripgrep 正则；多词 OR 用 | 连接' },
      },
      required: ['query'],
    },
  },
};

// ---------------- 个人密码库 ----------------
const TOOL_LIST_PASSWORDS = {
  type: 'function',
  function: {
    name: 'list_passwords',
    description: '列出密码库条目（只有站点/用户名/备注，永远不含密码明文）。用户提到某个账号/站点时先查有没有存过。',
    parameters: { type: 'object', properties: {} },
  },
};

const TOOL_USE_SECRET = {
  type: 'function',
  function: {
    name: 'use_secret',
    description:
      '安全使用密码：把命令里的 {{secret}} 占位符在本地替换成指定条目的真实密码后执行，输出自动脱敏。' +
      '例：use_secret(entry_id, command: \'curl -s -H "Authorization: token {{secret}}" https://api.github.com/user\')。',
    parameters: {
      type: 'object',
      properties: {
        entry_id: { type: 'string', description: '密码条目 id（先 list_passwords 查）' },
        command: { type: 'string', description: '命令模板，用 {{secret}} 代替密码' },
      },
      required: ['entry_id', 'command'],
    },
  },
};

const TOOLS = [
  TOOL_USE_SKILL,
  TOOL_SAVE_MEMORY,
  TOOL_LIST_DIRECTORY,
  TOOL_READ_FILE,
  TOOL_WRITE_FILE,
  TOOL_EDIT_FILE,
  TOOL_RUN_COMMAND,
  TOOL_OPEN_URL,
  TOOL_DELETE_TO_RECYCLE_BIN,
  TOOL_BROWSER_OPEN,
  TOOL_BROWSER_CLICK,
  TOOL_BROWSER_TYPE,
  TOOL_BROWSER_EXTRACT,
  TOOL_BROWSER_SCREENSHOT,
  TOOL_BROWSER_EVALUATE,
  TOOL_BROWSER_CLOSE,
  TOOL_AI_NAVIGATE,
  TOOL_AI_ACT,
  TOOL_AI_QUERY,
  TOOL_AI_ASSERT,
  TOOL_AI_SCREENSHOT,
  TOOL_AI_CLOSE,
  TOOL_LIST_CRON,
  TOOL_ADD_CRON,
  TOOL_TOGGLE_CRON,
  TOOL_DELETE_CRON,
  TOOL_READ_ACTIONS,
  TOOL_FACE_SWAP,
  TOOL_TTS_SPEAK,
  TOOL_DIGITAL_HUMAN,
  TOOL_GENERATE_IMAGE,
  TOOL_GENERATE_VIDEO,
  TOOL_LIST_LOCAL_APPS,
  TOOL_RUN_AGENT,
  TOOL_LAUNCH_APP,
  TOOL_SEND_FEISHU_MESSAGE,
  TOOL_LIST_FEISHU_CHATS,
  TOOL_SAVE_SKILL,
  TOOL_CONVERT_DOCUMENT,
  TOOL_SEARCH_KNOWLEDGE,
  TOOL_LIST_PASSWORDS,
  TOOL_USE_SECRET,
];

// 上游 5xx / 网络抖动多为瞬时故障：自动重试，避免一次 500 就中断对话
const RETRY_STATUS = new Set([500, 502, 503, 504]);
const RETRY_DELAYS_MS = [700, 1800];

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    // 已经 abort 过时事件不会再触发，必须先判一次
    if (signal && signal.aborted) { reject(new Error('已停止')); return; }
    const t = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('已停止')); }, { once: true });
    }
  });
}

function friendlyHttpError(status, text) {
  const friendly = {
    400: '请求参数错误（可能模型名不支持）',
    401: '中转 Token 无效或已过期，请检查后重试',
    402: '余额不足或配额已用尽，请充值后再试',
    403: '权限不足',
    429: '请求过于频繁，请稍后再试',
    500: '上游服务内部错误',
    502: '上游服务暂时不可用',
    503: '服务暂时不可用',
    504: '上游服务响应超时',
  }[status];
  if (friendly) return new Error(`${friendly}（HTTP ${status}）`);
  return new Error(`请求失败 (${status}): ${String(text || '').slice(0, 300)}`);
}

async function requestLLM(messages, cfg, stream) {
  const base = (cfg.baseURL || '').replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const body = {
    model: cfg.model,
    temperature: cfg.temperature,
    stream: !!stream,
    messages,
  };
  if (!stream) {
    // 插件（外部 MCP server）工具并入：p_<插件>__<工具>，由 tools.js 兜底分发
    let extra = [];
    try { extra = await require('./mcp-plugins.js').getToolsSchema(); } catch { /* 插件异常不阻塞对话 */ }
    body.tools = TOOLS.concat(extra);
    body.tool_choice = 'auto';
  }
  const payload = JSON.stringify(body);
  let lastErr = null;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) {
      if (cfg.onRetry) { try { cfg.onRetry(attempt); } catch { /* 回调异常忽略 */ } }
      await sleep(RETRY_DELAYS_MS[attempt - 1], cfg.signal); // abort 时抛「已停止」，不再重试
    }
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: payload,
        ...(cfg.signal ? { signal: cfg.signal } : {}),
      });
    } catch (e) {
      if (cfg.signal && cfg.signal.aborted) throw new Error('已停止');
      lastErr = new Error('网络请求失败：' + (e && e.message ? e.message : e));
      if (attempt < RETRY_DELAYS_MS.length) continue; // 网络抖动也重试
      throw lastErr;
    }
    if (res.ok) return res;
    const text = await res.text();
    if (RETRY_STATUS.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
      lastErr = friendlyHttpError(res.status, text);
      continue;
    }
    // 重试用尽：给出带重试次数的清晰提示
    const err = friendlyHttpError(res.status, text);
    if (RETRY_STATUS.has(res.status)) {
      throw new Error(err.message + `（已自动重试 ${attempt} 次）`);
    }
    throw err;
  }
  throw lastErr || new Error('请求失败');
}

// 工具的中文标签（用于步骤面板展示）
const TOOL_LABELS = {
  use_skill: '加载技能',
  save_memory: '保存记忆',
  list_directory: '列目录',
  read_file: '读文件',
  write_file: '写文件',
  edit_file: '改文件',
  run_command: '执行命令',
  open_url: '打开网址',
  delete_to_recycle_bin: '删除到回收站',
  browser_open: '浏览器打开',
  browser_click: '浏览器点击',
  browser_type: '浏览器输入',
  browser_extract: '浏览器提取',
  browser_screenshot: '浏览器截图',
  browser_evaluate: '浏览器执行脚本',
  browser_close: '关闭浏览器',
  ai_navigate: 'AI打开网页',
  ai_act: 'AI操作',
  ai_query: 'AI提取数据',
  ai_assert: 'AI断言',
  ai_screenshot: 'AI截图',
  ai_close: '关闭AI浏览器',
  list_cron: '定时任务列表',
  add_cron: '创建定时任务',
  toggle_cron: '暂停恢复任务',
  delete_cron: '删除定时任务',
  read_actions: '查看操作日志',
  face_swap: 'AI换脸',
  tts_speak: 'AI配音',
  digital_human: '数字人',
  generate_image: 'AI生图',
  generate_video: 'AI生视频',
  list_local_apps: '列出本地应用',
  run_agent: '调用本地AI工具',
  launch_app: '启动应用',
  send_feishu_message: '发飞书消息',
  list_feishu_chats: '列出飞书群',
  save_skill: '保存为技能',
  convert_document: '文档转换',
  search_knowledge: '搜文件库',
  list_passwords: '列密码',
  use_secret: '用密码',
};

// 把工具入参压成一行人类可读摘要（突出关键参数：路径/命令/技能名）
function summarizeArgs(name, args) {
  if (!args || typeof args !== 'object') return '';
  const parts = [];
  if (args.skill) parts.push('技能：' + args.skill);
  if (args.path) parts.push(String(args.path));
  if (args.command) parts.push('$ ' + String(args.command));
  if (args.url) parts.push(String(args.url));
  if (args.selector) parts.push('选择器：' + String(args.selector));
  if (args.text) parts.push('输入：' + String(args.text).slice(0, 40));
  if (args.script) parts.push('脚本 ' + String(args.script).length + ' 字');
  if (args.app) parts.push('工具：' + String(args.app));
  if (args.name && !args.app) parts.push(String(args.name));
  if (args.pack) parts.push('技能包：' + String(args.pack));
  if (args.prompt) parts.push('指令 ' + String(args.prompt).length + ' 字');
  if (args.working_dir) parts.push('目录：' + String(args.working_dir));
  if (args.to) parts.push('发给：' + String(args.to));
  if (Array.isArray(args.paths)) parts.push(args.paths.length + ' 个路径');
  if (args.content !== undefined) parts.push('内容 ' + String(args.content).length + ' 字');
  if (args.old_string !== undefined) {
    parts.push('替换 ' + String(args.old_string).length + ' → ' + String(args.new_string || '').length + ' 字');
  }
  if (!parts.length) {
    for (const k of Object.keys(args)) parts.push(k + '=' + String(args[k]).slice(0, 40));
  }
  return parts.join('  ·  ');
}

// 把工具返回值压成一行摘要
function summarizeResult(result, max = 140) {
  const s = String(result == null ? '' : result).replace(/\s+/g, ' ').trim();
  if (!s) return '(无输出)';
  return s.length > max ? s.slice(0, max) + ' …' : s;
}

// 工具返回文本里若以这些前缀开头，视为执行失败
function isToolFailure(text) {
  return /^(错误|执行出错|命令出错|未知工具|未找到)/.test(String(text || '').trim());
}

// send: (type, payload) => void，type ∈ 'chunk' | 'skill' | 'memory' | 'usage' | 'step'
// saveMemory: (content) => void
// toolExecutor: async (name, args) => string，用于执行内置工具（list_directory 等）
async function runChat(messages, cfg, skills, send, extraInstructions, saveMemory, toolExecutor) {
  const system = { role: 'system', content: buildSystemPrompt(skills, extraInstructions) };
  let current = [system, ...messages];
  const skillByName = Object.fromEntries(skills.map((s) => [s.name, s]));
  let stepSeq = 0;

  // 阶段一：非流式循环，处理工具调用（最多 8 轮，支持连续工具调用）
  for (let i = 0; i < 8; i++) {
    const t0 = Date.now();
    const reqId = 'req' + i;
    send('step', { stepId: reqId, kind: 'llm', title: '请求模型', detail: '第 ' + (i + 1) + ' 轮 · ' + (cfg.model || ''), running: true });
    const res = await requestLLM(current, {
      ...cfg,
      onRetry: (n) => send('step', { stepId: reqId, kind: 'llm', title: '请求模型', detail: '第 ' + (i + 1) + ' 轮 · 上游返回错误，第 ' + n + ' 次重试…', running: true }),
    }, false);
    const data = await res.json();
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) throw new Error('LLM 返回异常：' + JSON.stringify(data).slice(0, 200));
    const toolCalls = msg.tool_calls || [];
    if (!toolCalls.length) {
      send('step', { stepId: reqId, kind: 'llm', title: '模型返回', detail: '第 ' + (i + 1) + ' 轮 · 直接作答，无工具调用', ms: Date.now() - t0, running: false });
      break;
    }
    send('step', {
      stepId: reqId,
      kind: 'llm',
      title: '模型返回',
      detail: '第 ' + (i + 1) + ' 轮 · 决定调用 ' + toolCalls.length + ' 个工具',
      ms: Date.now() - t0,
      running: false,
    });

    current = [...current, msg];
    for (const tc of toolCalls) {
      const fn = tc.function && tc.function.name;
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch {}
      const label = TOOL_LABELS[fn] || fn;
      if (fn === 'use_skill') {
        const skill = skillByName[args.skill];
        if (skill) send('skill', skill.name);
        send('step', { kind: 'skill', title: '加载技能：' + (args.skill || '?'), detail: skill ? '注入技能指引' : '未找到该技能' });
        const result = skill
          ? `已加载 Skill「${skill.name}」的执行指引：\n\n${skill.body}`
          : `未找到名为「${args.skill}」的 Skill。可用 Skill：${skills.map((s) => s.name).join('、') || '无'}`;
        current = [...current, { role: 'tool', tool_call_id: tc.id, content: result }];
      } else if (fn === 'save_memory') {
        const content = (args.content || '').trim();
        if (content && saveMemory) {
          saveMemory(content);
          send('memory', content);
        }
        send('step', { kind: 'memory', title: '保存记忆', detail: content });
        current = [...current, { role: 'tool', tool_call_id: tc.id, content: '已保存到长期记忆。' }];
      } else if (toolExecutor) {
        const stepId = tc.id || ('tool' + (++stepSeq));
        const kind = fn === 'run_command' ? 'bash' : /^browser_/.test(fn || '') ? 'browser' : 'tool';
        send('step', { stepId, kind, title: label, detail: summarizeArgs(fn, args), running: true });
        const tStart = Date.now();
        try {
          const result = await toolExecutor(fn, args);
          // 纵深防御：任何工具结果进模型上下文/步骤面板前，先把已知密码替换成 ***
          const text = vault.redact(String(result));
          const failed = isToolFailure(text);
          send('step', {
            stepId,
            kind,
            title: label,
            detail: summarizeResult(text),
            ms: Date.now() - tStart,
            ok: !failed,
            running: false,
          });
          current = [...current, { role: 'tool', tool_call_id: tc.id, content: text }];
        } catch (e) {
          const em = e && e.message ? e.message : e;
          send('step', { stepId, kind, title: label, detail: String(em), ms: Date.now() - tStart, ok: false, running: false });
          current = [...current, { role: 'tool', tool_call_id: tc.id, content: '工具执行出错：' + em }];
        }
      }
    }
  }

  // 阶段二：流式输出最终答案
  send('step', { stepId: 'stream', kind: 'llm', title: '生成回复', detail: '流式输出中…', running: true });
  const res2 = await requestLLM(current, {
    ...cfg,
    onRetry: (n) => send('step', { stepId: 'stream', kind: 'llm', title: '生成回复', detail: '上游返回错误，第 ' + n + ' 次重试…', running: true }),
  }, true);
  const reader = res2.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let chars = 0;
  let lastUsage = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const delta = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
        if (delta) {
          chars += delta.length;
          send('chunk', delta);
        }
        if (j.usage) lastUsage = j.usage;
      } catch {}
    }
  }
  const tokens = (lastUsage && lastUsage.total_tokens) || Math.max(1, Math.round(chars / 1.5));
  send('usage', { tokens });
}

module.exports = { buildSystemPrompt, TOOLS, TOOL_LABELS, summarizeArgs, requestLLM, runChat };
