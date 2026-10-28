# 小鸣AI启动器 · 功能清单（v0.1.0）

> 作者 冯麒鸣 · 微信 Aigc1668888 · 欢迎商务合作
> 一句话：一键装好你的 AI 军团，一个界面调度所有工具、技能、插件与知识。

图例：✅ 已上线 · 🔜 规划中

---

## 一、启动器（第一层：拉起 AI 军团）

### 1.1 四大运行时管理
- ✅ **注册表**：pi（编码内核）/ DeepSeek Harness（插件栈）/ Hermes（自治代理）/ OpenClaw（助理平台），版本探测 + 安装状态
- ✅ **一键安装**：pi/dsh 走 npm，openclaw 走 PowerShell 官方脚本，hermes 引导官网安装包；实时安装日志（全局 SSE）
- ✅ **一键启动**：正确命令拉起各运行时（pi TUI / dsh web / hermes --tui / openclaw gateway），窗口独立于启动器存活
- ✅ **服务探测**：dsh Web UI（3080）/ OpenClaw Control UI（18789）在线状态实时显示，Web 按钮直达
- ✅ **多开互不干扰**：Claude Code / Codex / Gemini / Qwen / OpenCode 同样可探测调用

### 1.2 聊天后端模式
- ✅ **local 模式**：内置 LLM 编排（流式 + 工具调用循环），支持 DeepSeek / 通义 / OpenAI / 自定义 / MiniMax / 中转站
- ✅ **pi 模式**：聊天走 Pi RPC（spawn `pi --mode rpc`，自动附带启动器的 provider/model 参数），复用 pi 的完整能力
- ✅ **官方中转**：内置中转站激活码机制（aigcbox relay），点数计费模型
- ✅ **模型配置一键下发**（设置 →「同步到各运行时」）：启动器的 Key/模型自动写入 pi / Hermes / dsh / OpenClaw 的配置（写前自动备份）；pi 的所有调用点（聊天/run_agent/多智能体同问）强制使用启动器模型，绕开环境变量里的失效 Key

## 二、统一工具包（第二层：能力中枢，42+ 工具）

### 2.1 内置 42 工具（全部可供聊天与四个运行时调用）
| 类别 | 工具 |
|---|---|
| 文件(4) | read_file / write_file / edit_file / list_directory |
| 执行(1) | run_command（Git Bash，删除动词强制确认） |
| 文档(1) | convert_document（LibreOffice 格式互转） |
| 搜索(1) | search_knowledge（3 万+ 文件 ripgrep 全文检索） |
| 密码(2) | list_passwords / use_secret（AES-256-GCM 库 + 占位符注入 + 输出脱敏） |
| 浏览器(7) | browser_open/click/type/extract/screenshot/evaluate/close（puppeteer） |
| 视觉AI(6) | ai_navigate/act/query/assert/screenshot/close（Midscene 自然语言操控） |
| 媒体(5) | generate_image / generate_video（火山 Seedream/Seedance）+ face_swap / tts_speak / digital_human |
| 技能(2) | use_skill / save_skill（加载与沉淀） |
| 记忆(2) | save_memory / read_actions（长期记忆 + 行为日志） |
| 定时(4) | add_cron / toggle_cron / delete_cron / list_cron |
| 外部(7) | run_agent / launch_app / send_feishu_message / list_feishu_chats / list_local_apps / open_url / delete_to_recycle_bin（回收站 + 二次确认） |

### 2.2 MCP 统一能力层（写一次，全家受益）
- ✅ **codeming-mcp server**：把上述全部能力以标准 MCP 协议暴露，任何 MCP 客户端可接
- ✅ **pi / Hermes 已接入**（42 工具全量可见可用）；openclaw 待其版本支持；dsh 暂无入口
- ✅ **安全底线**：删除类操作经 MCP 调用一律拒绝（无确认回调不放行）

### 2.3 技能体系（SKILL.md 开放标准）
- ✅ **19 个内置技能**：写作表达 5 / 效率协作 7 / 营销增长 5 + 四运行时专属技能
- ✅ **技能浏览**：分类折叠、搜索、@技能 注入对话
- ✅ **自定义技能**：对话中直接沉淀（save_skill）、编辑、分类管理
- ✅ **GitHub 技能市场**：anthropics/skills 等仓库浏览安装；多级 CDN 兜底适配墙内网络
- ✅ **本地导入**：任意技能文件夹一键导入
- ✅ **统一分发**（npm run skills:sync）：41 个技能（内置+用户库）同步到 ~/.agents、pi、hermes、openclaw 四处；尊重各运行时扫描规则（openclaw 拒链接只收实体文件）

### 2.4 插件体系（外部 MCP server = 插件，即装即用）
- ✅ **插件管理页**：状态灯 / 工具计数 / 启停 / 删除
- ✅ **推荐插件一键安装**：网页抓取、知识图谱记忆、文件系统、顺序思考（官方开源 server）
- ✅ **自定义插件**：命令 + 参数任意添加（npx/pipx/node 均可）
- ✅ **聊天自动并入**：插件工具以 `p_<插件>__<工具>` 进入对话工具表，模型直接调用
- ✅ **进程自愈**：插件崩溃自动重启、超时保护、日志走 stderr 不污染

### 2.5 知识库 / 飞书 / 定时
- ✅ 个人文件库：索引 3 万+ 文件，ripgrep 秒级全文检索，状态与重建入口
- ✅ 飞书：发消息 / 群列表 / 用户查询，token 自动缓存，设置面板绑定
- ✅ 定时任务：cron 引擎 + 行为日志 + 工作流模板
- ✅ 密码库：主密码 scrypt，跨会话锁定/解锁

## 三、多智能体协同

- ✅ **一问多答面板**：勾选任意 agent（默认四家），一句话同时发问，并排流式卡片
- ✅ **过程管理**：每家独立耗时秒表 / 状态 / 一键复制 / 全局停止；断连自动杀进程
- ✅ **无头调用**：pi -p / hermes -z / dsh headless / openclaw agent，ANSI 输出自动清洗

## 四、数字员工（第三层）

- ✅ **员工档案**：人设卡 + 技能包（白名单勾选）+ 专属记忆（employee-<id>.md 自动注入与自动沉淀，与全局记忆互不污染）+ 运行时偏好（local/pi/dsh/hermes/openclaw），内置示例「营销专员小鸣」
- ✅ **以员工对话**：聊天注入人设与专属记忆、技能表过滤为该员工技能包，头部显示员工徽章可随时退出（pi/local 双模式生效）
- ✅ **以员工启动运行时**：一键拉起其偏好运行时
- ✅ 员工管理页：新建/编辑/删除，技能包点选，人设即时生效
- ✅ **推荐员工模板库**：周报专员/代码评审官/翻译官/SEO 专家/客服小妹/深度研究员，一键创建
- ✅ **会话员工标记**：员工对话的会话带员工徽章（侧边栏 emoji 前缀 + 标题），一眼区分归属

## 五、对话体验

- ✅ **深色玻璃拟态主题**（AI工作站设计参考包规范）：#0d1117 深底 + 磨砂玻璃面板（blur 20px + 1px 白 8% 高光边）+ 青紫极光点缀（logo/主按钮/AI 气泡边缘光），Bento 卡片式布局，70/25/5 配比克制不疲劳
- ✅ 流式输出 + 过程块（工具步骤实时可见，可折叠）
- ✅ @技能选择器、/命令菜单、Composer 工具栏
- ✅ 对话历史：文件夹分组、重命名、本地持久化
- ✅ 图片/视频内联：生成结果自动展示（不再只给文件路径）
- ✅ 长期记忆跨会话、对话压缩（chat:compact）
- ✅ 全局事件：技能更新 / 安装进度 / 删除确认 / 打开网页

## 六、发布与分发（Windows）

- ✅ **聚合一键包**：单文件 exe（前端+技能+提示词全内嵌）3 MB zip，解压双击即用，自动开浏览器
- ✅ **分体迷你包 ×4**：Pi / DeepSeek / Hermes / OpenClaw 各自独立启动器（检测→安装→拉起→开界面）
- ✅ 一条命令全家构建：npm run dist:win / dist:agents
- ✅ 全部产物带作者署名与商务联系方式（界面侧栏、exe 横幅、说明文件、发布说明）

## 七、平台基础

- ✅ **双后端互换**：Node（server/，全功能参考实现）与 Go（goserver/，单文件编译），REST/SSE 契约一致
- ✅ **数据目录**：%APPDATA%\codeming（config / memory / skills / plugins / cron / 日志），便携版与开发版互通
- ✅ **安全设计**：删除硬拦（代码层，不靠提示词）、密码永不落明文、路径穿越防护、插件进程隔离
- ✅ **回归测试**：16 个测试文件（MCP 握手、插件、删除确认、技能、密码库、多智能体等）
- 🔜 Go 后端对齐插件体系与多智能体接口
- 🔜 应用图标与签名（SmartScreen 免拦截）

---

*v0.1.0 · 2026-10*
