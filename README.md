# Skill酒馆 (Skill Tavern)

> 小鸣帮你 · 内置 Skill 系统的个人 AI 工作站。前后端分离架构：`server/`（Node 后端，零依赖）+ `web/`（原生 JS 前端）+ `desktop/`（Electron 薄壳，可选）。

[![CI](https://img.shields.io/badge/CI-github--actions-blue)](.github/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE) [![Node](https://img.shields.io/badge/node-%3E%3D18-orange)](package.json)

## 快速开始

```bash
npm install
npm run serve     # Web 形态（跨平台）→ http://127.0.0.1:5188
npm start         # 桌面形态（Electron，可选，需 npm i 后）
npm test          # 全量回归（14 个测试脚本，500+ 断言，无需真实 Key）
```

首次使用：设置里填自备 API Key（MiniMax/DeepSeek/通义/OpenAI 兼容端点均可），或用 `relay.default.json` 配置官方中转 + 邀请码。

## 架构

```
┌─────────────────────────────────────────────┐
│  web/          前端 SPA（原生 JS，零构建）      │
│    api.js      统一 API 客户端（唯一耦合点）     │
└──────────────────┬──────────────────────────┘
                   │  HTTP REST(/api/invoke) + SSE(聊天/事件/确认)
┌──────────────────▼──────────────────────────┐
│  server/       Node 后端（零 npm 依赖）        │
│    index.js    HTTP/SSE 路由 + 静态托管        │
│    core/       纯逻辑：config/skills/memory/   │
│                chat(编排+多智能体确认)/paths    │
│    lib/        llm(26工具)/tools/kb/vault/     │
│                feishu/browser/local-apps/pi    │
└──────────────────┬──────────────────────────┘
                   │  进程内 require（同一份代码）
┌──────────────────▼──────────────────────────┐
│  desktop/      Electron 薄壳（~50 行）         │
│                起 server + 窗口指向 localhost  │
└─────────────────────────────────────────────┘
```

**关键设计**：前端从不直接依赖 Electron；桌面版 = 同一个 Web 前端 + 本地后端进程。删除确认等交互经 SSE 跨进程往返（代码层硬拦，不靠提示词自觉）。

## 功能

- **Skill 系统**：SKILL.md 开放标准（与 Claude Code/OpenClaw/Pi 通用）；内置 12 技能、本地导入、GitHub 同步、对话沉淀新技能（save_skill）
- **26 个工具**：文件/命令/浏览器自动化（puppeteer-core）/飞书消息/LibreOffice 文档转换/个人文件库检索（ripgrep 全文）/密码库（AES-256-GCM + 占位符注入）/Pi 内核调用（pi --mode rpc）
- **执行过程可视化**：消息内嵌过程块（dsh 风格灰阶、计时、点击展开）
- **对话管理**：文件夹分组、@技能 选择器、/命令、长期记忆、对话压缩
- **双 LLM 通道**：直连 OpenAI 兼容 API 或 Pi RPC 后端，运行时可切换

## 目录导览

| 位置 | 说明 |
|---|---|
| `server/core/` | 业务纯逻辑（可单测，无 HTTP/Electron 依赖） |
| `server/lib/` | 工具与外部集成模块（tools.js 是工具执行器标杆） |
| `server/index.js` | 后端入口与全部路由 |
| `web/` | 前端；`api.js` 是前后端唯一契约 |
| `desktop/main.js` | Electron 壳 |
| `test/` | verify-* 回归测试 + mock LLM（`npm run mock`） |
| `skills/` `prompts/` | 内置技能与提示词模板 |
| `DESIGN.md` | 演进蓝图（P0 同核 → P3 发布） |

## 参与贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)。测试风格：每个新模块配 `test/verify-*.js`，安全红线（删除确认、密码脱敏）必须代码层实现并附测试。

## License

[MIT](LICENSE)
