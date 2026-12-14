# 小鸣AI启动器

**把你的本地 AI 军团装进一个浏览器标签页。** 一键安装、启动、管理 4 大开源 Agent 运行时（Pi / DeepSeek Harness / Hermes / OpenClaw），再用一个聊天窗口调度 42 个内置工具、MCP 插件和技能——生图、剪视频、搜知识库、跑定时任务，说一句话就行。

![小鸣AI启动器](docs/cover.jpg)

React + Go/Node 前后端分离，全中文界面，纯本地运行，模型走你自己的 API Key。

![对话主界面](docs/screenshot-chat.png)

---

## 这是什么

开源 Agent 运行时（pi、DeepSeek Harness、Hermes、OpenClaw）各有各的安装方式、配置格式和启动命令，装完还各占一个终端窗口。这个项目把它们统一成一个"启动器 + 工作台"：

- **启动器**：每个运行时一键安装（npm 集成包模式）、一键启动、状态巡检（端口探测 + 版本识别）、模型 Key 一处配置同步到所有运行时。
- **工作台**：智谱风格的聊天界面直连模型，42 个内置工具 + MCP 插件工具全部走函数调用；技能（SKILL.md 标准）在输入框 `@` 激活；多智能体面板一句话同时问 9 个 agent，并排看答案。

## 核心能力

| 模块 | 说明 |
|---|---|
| 42 个内置工具 | 文件读写、知识库检索、生图（火山引擎 Seedream）、生视频、TTS 配音、换脸、浏览器自动化（Midscene 视觉 GUI Agent）、定时任务、截图、剪贴板……全部函数调用直达 |
| MCP 插件体系 | 任意 MCP 服务器即插件。npx 一条命令装好，工具自动并入聊天。内置 7 个推荐预设（网页抓取 / 知识图谱记忆 / 文件系统 / 技术文档 / 浏览器自动化 / 热点资讯 / Excel） |
| 技能系统 | 兼容 Claude Code / OpenClaw / Pi 的 SKILL.md 开放标准；GitHub 技能仓库一键同步；输入框 `@` 激活，`/` 命令直达 |
| 多智能体同问 | Pi / DeepSeek Harness / Hermes / OpenClaw / Claude Code / Codex / Gemini / Qwen / OpenCode，勾选后一个 prompt 并排流式回答 |
| 数字员工 | 给 agent 配人设、专属技能组和运行时，从侧栏"员工"tab 直接派活 |
| 密码保险库 | AES-256-GCM 加密存 Key；对话中用 `{{secret}}` 占位符引用，密码永不进入模型上下文 |
| 知识库 | ripgrep 全文检索个人文件库（自动识别 Obsidian 库），聊天里一句话搜 |
| 定时自动化 | `daily 09:00` / `interval 30m` / `weekly mon` 三种格式，到点自动执行工作流 |

![插件面板](docs/screenshot-plugins.png)

![多智能体同问](docs/screenshot-multi.png)

## 架构

```
webapp/（React + Vite + TS + shadcn/ui）──build──> web-react/（纯静态产物）
        │  REST /api/invoke + SSE /api/chat（前后端唯一契约）
        ▼
server/（Node 参考实现，功能最全）  ⇄  goserver/（Go 单文件 exe，零依赖便携版）
        │
        ├─ 42 工具执行层（server/lib/tools.js）
        ├─ MCP 插件宿主（mcp-plugins.js，stdio JSON-RPC）
        ├─ 技能缓存（skills/，SKILL.md 标准）
        ├─ AES-256-GCM 保险库（vault.js）
        └─ Agent 启动器（agents.js：pi / dsh / hermes / openclaw）
```

两个后端实现同一套 API 契约，可任意互换：开发用 Node，发布用 Go（编译成单 exe，双击即用）。

## 快速开始

```bash
git clone https://github.com/kylin-feng/xiaoming-ai-launcher.git
cd xiaoming-ai-launcher
npm install
npm run serve        # → http://127.0.0.1:5188
```

打开浏览器，在「设置」里填任意 OpenAI 兼容 API（baseURL / Key / 模型名），就能开始对话。

可选：

```bash
npm run web:dev      # 前端开发热更（Vite）
npm run build-go     # 编译 Go 便携版 → goserver/xiaoming-server.exe
npm run dist:win     # Windows 一键发布包（exe + 双击启动脚本）
npm test             # 15 个测试文件全量回归
```

## 环境

| 项 | 要求 |
|---|---|
| 系统 | Windows 10/11（Linux/macOS 理论可用，未做适配） |
| Node | 18+（npm install + npm run serve） |
| Go | 1.22+（仅便携版需要） |
| 模型 | 任意 OpenAI 兼容 API（DeepSeek / MiniMax / 通义 / 中转站均可） |
| 可选 | npx（MCP 插件）、ripgrep（知识库增强检索） |

## 数据与隐私

- 全部数据存本地：对话在浏览器 localStorage，配置和保险库在用户数据目录（`%APPDATA%/codeming`）
- 密码用 AES-256-GCM 加密，对话引用走占位符注入，明文不落模型上下文
- 生图/生视频走火山引擎 Seedream 云 API（本地算力不够用），其余工具纯本地

## License

MIT
