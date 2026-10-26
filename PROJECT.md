# 小鸣AI启动器 · 项目文档

> 一句话：一键装好你的 AI 军团（pi / DeepSeek Harness / Hermes / OpenClaw），42 个工具一句话调度，纯 Web 架构。

## 目录总览

```
codeming-electron/
├── server/           Node.js 后端（全功能参考实现）
│   ├── core/         纯逻辑层（无 HTTP 依赖，可单测）
│   └── lib/          工具模块与外部集成
├── goserver/         Go 后端（单文件编译，性能取向）
├── webapp/           React 前端源码（Vite + TS + shadcn/ui）
├── web-react/        前端构建产物（自动生成，勿手改）
├── web/              旧版零构建前端（兜底保留）
├── skills/           19 个内置技能（SKILL.md 开放标准）
├── prompts/          提示词模板（周报/会议纪要等）
├── pi-extension/     Pi 自定义 Provider 扩展
├── test/             回归测试（15 个文件，500+ 断言）
├── dist/             打包产物（Go exe + 源码包）
└── outputs/          运行时产出（图片/视频/表格/截图）
```

---

## 后端模块详解

### server/core/ — 纯逻辑层

| 文件 | 职责 |
|---|---|
| `paths.js` | 项目路径与用户数据目录（`%APPDATA%/codeming`），日志写入 |
| `config.js` | 配置读写（config.json），模型/中转/飞书/技能源配置，环境变量合并 |
| `memory.js` | 长期记忆（memory.md），跨会话持久 |
| `skills.js` | 技能扫描（内置 skills/ + 自定义 custom-skills.json）、本地导入、GitHub 同步、对话生成技能落盘 |
| `chat.js` | 聊天编排：LLM 调用循环（工具调用→流式输出）、Pi RPC 模式、删除确认跨进程 |

### server/lib/ — 工具模块（42 个工具的执行层）

| 文件 | 职责 | 工具数 |
|---|---|---|
| `tools.js` | **工具执行器入口**，所有工具的 switch-case 分发 | 全部 42 |
| `llm.js` | LLM 逻辑：系统提示组装、工具 schema（TOOLS 数组）、请求/流式/重试 | - |
| `agents.js` | AI 启动器：4 家运行时注册表/版本探测/一键安装/启动 | 3 个通道 |
| `kb.js` | 个人文件库：索引构建（3万+文件）、ripgrep 全文检索 | 1 |
| `vault.js` | 密码库：AES-256-GCM 加密、主密码 scrypt、占位符注入、中央脱敏 | 2 |
| `midscene.js` | Midscene 视觉 GUI Agent（字节出品）：ai_navigate/ai_act/ai_query/ai_assert/ai_screenshot/ai_close | 6 |
| `media-ai.js` | 媒体 AI：换脸（inswapper_128）、声音克隆（MiniMax TTS）、数字人（LiveTalking） | 3 |
| `comfy.js` | 生图/生视频（火山引擎 Seedream API，云端） | 2 |
| `automation.js` | 定时任务引擎（cron）+ 行为日志 + 工作流模板 | 5 |
| `browser-automation.js` | 浏览器自动化（puppeteer-core，CSS 选择器定位） | 7 |
| `custom-skills.js` | 自定义技能校验/落盘/分类管理 | 1 |
| `github-skills.js` | GitHub 技能同步（frontmatter 解析、星标排序） | - |
| `feishu.js` | 飞书消息（发消息/群列表/用户查询，token 缓存） | 2 |
| `local-apps.js` | 本地 AI 工具探测与调用（pi/dsh/openclaw/claude/codex 等） | 3 |
| `pi-client.js` | Pi RPC 客户端（JSONL stdio 协议，spawn pi --mode rpc） | - |
| `logger.js` | 日志工具 | - |

### goserver/ — Go 后端（可互换的替代后端）

| 文件 | 对应 Node 模块 |
|---|---|
| `main.go` | HTTP 服务器 + SSE + 静态托管（对应 server/index.js） |
| `invoke.go` | REST 通道注册表（30+ channel） |
| `chat.go` | 聊天编排 + 工具执行 |
| `config.go` | 配置/记忆/提示词 |
| `skills.go` | 技能扫描 + frontmatter 解析 |
| `kb.go` | 文件库索引 + ripgrep 检索 |
| `vault.go` | 密码库（AES-GCM，与 Node 版密文互通） |
| `agents.go` | AI 启动器（整合包 runtimes/ 本地安装） |
| `pi.go` | Pi RPC 客户端 |
| `tools.go` | 工具 schema + HTTP 帮手 |
| `confirm.go` | 删除确认跨进程 |
| `util.go` | 杂项 |

---

## 前端模块详解

### webapp/src/

| 文件 | 职责 |
|---|---|
| `App.tsx` | 主组件：对话状态管理、消息流、SSE 流式接收 |
| `components/Chat.tsx` | 聊天界面：消息流 + 过程块 + Composer（@技能选择器 + /命令菜单 + 工具栏） |
| `components/Sidebar.tsx` | 侧边栏：对话历史（文件夹分组）+ 技能浏览（分类折叠） |
| `components/SettingsDialog.tsx` | 设置弹窗：模型配置 + 密码库 + AI 启动器（安装/启动/Web） |
| `lib/api.ts` | **前后端唯一契约**：REST invoke + SSE 聊天流 + 全局事件 + Markdown 渲染 |
| `lib/utils.ts` | cn() 样式合并 + 相对时间格式化 |
| `components/ui/` | shadcn/ui 组件（Button/Badge/Dialog/Input/Tooltip 等，Radix 底座） |

---

## 内置技能（skills/）

| 技能 | 分类 | 说明 |
|---|---|---|
| 周报生成 | 写作表达 | 零散记录→结构化周报 |
| 金字塔原理写作 | 写作表达 | MECE 分组、结论先行 |
| 写作提升 | 写作表达 | 按读者与目的润色 |
| 中英互译 | 写作表达 | 高质量互译，术语标注 |
| 简洁输出 | 写作表达 | 结论先行、删套话 |
| 代码评审可视化 | 效率协作 | Mermaid 架构图+数据流 |
| 任务计划 | 效率协作 | Markdown 计划文件跟踪 |
| 深度拆解 | 效率协作 | 带验收标准的深度树 |
| 提示词优化 | 效率协作 | 模糊需求→可执行提示词 |
| pi 编码代理 | 效率协作 | 用 pi 完成多文件编码 |
| DeepSeek Harness | 效率协作 | dsh 任务执行 + Web UI |
| Hermes 自治代理 | 效率协作 | 交互式 TUI、长期自治 |
| OpenClaw 助理 | 效率协作 | 多智能体/多通道消息 |
| Midscene 视觉测试 | 效率协作 | 自然语言浏览器自动化 |
| 媒体AI全家桶 | 营销增长 | 换脸/配音/数字人/生图/生视频 |
| 自动化工作流 | 营销增长 | 定时任务+行为日志+模板 |
| 营销文案 | 营销增长 | 广告语/卖点/活动文案 |
| 截图营销图 | 营销增长 | 商店截图排版方案 |
| SEO 落地页 | 营销增长 | SEO 友好文案结构 |

---

## 42 个工具速查

| 类别 | 工具 | 说明 |
|---|---|---|
| 文件 | read_file / write_file / edit_file / list_directory | 文件操作 |
| 执行 | run_command | Git Bash 命令 |
| 文档 | convert_document | LibreOffice 格式互转 |
| 搜索 | search_knowledge | 文件库全文检索（ripgrep） |
| 密码 | list_passwords / use_secret | AES 加密密码库 |
| 浏览器 | browser_open/click/type/extract/screenshot/evaluate/close | CSS 选择器自动化 |
| 视觉 AI | ai_navigate/act/query/assert/screenshot/close | Midscene 自然语言自动化 |
| 媒体 | generate_image / generate_video | 火山 Seedream/Seedance API |
| 媒体 | face_swap / tts_speak / digital_human | 换脸/声音克隆/数字人 |
| 技能 | use_skill / save_skill | 技能加载与沉淀 |
| 记忆 | save_memory / read_actions | 长期记忆/操作日志 |
| 定时 | add_cron / toggle_cron / delete_cron / list_cron | 定时任务 |
| 外部 | run_agent / launch_app / send_feishu_message / list_feishu_chats / list_local_apps / open_url / delete_to_recycle_bin | 本地 AI 调用/应用启动/飞书消息 |

---

## API 契约（前后端唯一接口）

### REST（POST /api/invoke）

```json
{ "ch": "skills:list", "args": [] }
```

通道列表：`config:get/set/test` `skills:list/refresh/source/custom-list/skill-save/categories/custom-delete/local-import` `memory:get/append/set` `mode:get/set` `relay:activate` `kb:status/reindex` `vault:status/create/unlock/lock/add/get/delete` `agents:list/install/launch` `apps:list` `feishu:get/save/unbind/test/send/lookup/chats` `prompts:list` `chat:compact`

### SSE（POST /api/chat）

事件流格式（每行 `data: {...}\n\n`）：

```json
{"type":"chunk","text":"你"}           ← 流式文本
{"type":"step","step":{...}}           ← 工具执行步骤
{"type":"skill","name":"周报生成"}      ← 技能注入
{"type":"memory","content":"..."}       ← 记忆保存
{"type":"usage","usage":{...}}         ← token 用量
{"type":"done"}                        ← 完成
{"type":"error","message":"..."}       ← 错误
```

### 全局事件（GET /api/events）

```json
{"type":"skills-updated","count":19}         ← 技能列表变更
{"type":"agent-install-log","id":"dsh",...}   ← 安装进度
{"type":"confirm-request","id":"...",...}     ← 删除确认
{"type":"open-url","url":"..."}              ← 打开网页
```

---

## 快速启动

```bash
npm install --ignore-scripts
npm run serve       # Node 后端 → http://127.0.0.1:5188
npm run serve-go    # Go 后端   → http://127.0.0.1:5288
npm run web:dev     # Vite 热更新（开发用）
npm run web:build   # 构建前端到 web-react/
npm test            # 15 个测试文件全量回归
```

## 数据目录

```
%APPDATA%/codeming/
├── config.json           模型/中转/飞书配置
├── memory.md             长期记忆
├── custom-skills.json    自定义技能
├── kb-index.json         文件库索引缓存
├── cron-tasks.json       定时任务
├── actions-log.jsonl     行为日志
└── prompts/              提示词模板

~/.skill-tavern-vault.json    密码库（AES-256-GCM 密文）
~/.codeming/skills/            用户技能库
runtimes/pi/                   整合包 pi 本地安装
runtimes/dsh/                  整合包 dsh 本地安装
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `MINIMAX_CN_API_KEY` | MiniMax API（对话/声音克隆） |
| `VOLCANO_ARK_API_KEY` | 火山引擎 API（Seedream 生图/Seedance 生视频） |
| `DEEPSEEK_API_KEY` | DeepSeek API |
| `BAILIAN_API_KEY` | 阿里百炼 API |
| `PORT` / `HOST` | 后端端口（默认 5188/5288） |
| `SEEDREAM_MODEL` | 生图模型（默认 doubao-seedream-5-0-flash-260915） |
| `CODEMING_HOME` | 数据目录覆盖 |
