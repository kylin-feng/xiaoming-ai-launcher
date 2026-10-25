# CodeMing

小鸣帮你 · 内置 Skill 的办公助手套壳应用（Electron 桌面端 + Web 跨平台双形态）。UI 参照 WorkBuddy，核心是一套可热加载的 Skill 系统 + 对话式 LLM 工具调用。Logo 使用「小鸣」宠物形象。

## 快速开始

```bash
npm install
npm start        # 桌面形态（Electron，Windows）
npm run serve    # Web 形态（跨平台）→ http://127.0.0.1:5188
npm run dev      # 桌面开发模式（自动打开 DevTools 便于调试）
```

### Web 形态（npm run serve）

- **零新增依赖**：`server/web-server.js` 纯 Node 内置模块实现（HTTP + SSE）
- **renderer 零改动**：浏览器端由 `web-shim/api-shim.js` 等价实现 preload 的 `window.api`，由服务器自动注入 index.html
- **数据共享**：与桌面形态共用同一份 userData（config / skills / memory / custom-skills），两边随时切换
- **差异适配**：删除确认走 SSE → 浏览器 confirm → 回传；open_url 新标签打开；导出对话浏览器下载；本地导入技能改为输入路径
- **局域网访问**：`HOST=0.0.0.0 npm run serve`（注意：聊天与工具执行都发生在服务器机器上）
- **环境变量**：`PORT`（默认 5188）、`HOST`（默认 127.0.0.1）、`CODEMING_HOME`（数据目录）

首次启动**不会弹窗**，直接进入聊天。默认两种模式（点右上角模式字样可切换）：

1. **官方算力（默认，邀请码）**：输入邀请码激活即可使用。运营方在 `relay.default.json` 里配置中转地址 + Key + 邀请码列表。
2. **自备 Key**：没有邀请码的用户，切到「自备 Key」，填自己的 API Key + Base URL + 模型。

## 本地调试（无需真实 Key）

```bash
npm run mock    # 起一个本地 OpenAI 兼容 mock 服务（127.0.0.1:8799）
npm test        # 端到端测试：use_skill 工具调用 → 注入 → 流式 → token 统计
```

测试会验证完整链路。也可在应用设置里把「API Base URL」填 `http://127.0.0.1:8799/v1`、任意 Key、任意模型，点「测试连接」验证连通性。

## 官方算力 · 邀请码

- 默认开启。运营方把中转信息 + 邀请码写进项目根目录的 **`relay.default.json`**（随应用分发，用户侧不可见中转 Key）：

```json
{
  "enabled": true,
  "baseURL": "https://aigcbox.com.cn/relay/v1",
  "apiKey": "sk-xm-...",
  "model": "qwen-plus",
  "inviteCodes": ["XIAOMING2026", "BETA100"],
  "rechargeUrl": "https://aigcbox.com.cn/relay"
}
```

- **邀请码**：用户选择「官方算力」→ 输入邀请码激活才能用；`inviteCodes` 为空数组 `[]` 表示不设门槛。
- **前期不设充值**：邀请码即门槛，付费/积分后续再接入。

> 注意：中转 Key 内置在客户端里可被提取，适合前期/小范围分发；正式商用建议改为「用户登录后由后端下发每人独立 Key」。

## 打包成 exe

```bash
npm run pack
```

产物在 `dist/` 下，生成 NSIS 安装包 `CodeMing-<版本>-setup.exe`。应用图标用 `build/icon.png`（256×256，已生成），electron-builder 会自动转成 ico；换图标直接替换该文件再打包即可。

## Skill 怎么加

应用会扫描技能目录（点击侧边栏「打开技能目录」直达）。每个 Skill 是一个文件夹，里面放一个 `SKILL.md`：

```
skills/
  <skill-id>/
    SKILL.md
```

`SKILL.md` 格式（YAML 头 + Markdown 正文）：

```markdown
---
name: 我的技能
description: 一句话说明这个技能做什么
when_to_use: 用户……时使用
icon: 🛠
---
这里是技能的详细执行指引，会作为上下文注入给大模型。
```

- `name`：显示名，也是大模型调用时匹配的名称（需唯一）。
- `description`：展示在侧边栏。
- `when_to_use`：触发条件，会写进系统提示里，让模型判断何时调用。
- `icon`：侧边栏图标（emoji）。
- 正文：模型调用该 Skill 后注入的完整指引。

放入或修改后，重启应用即可加载（也可直接调用 `skills:refresh`）。

## 斜杠指令

在输入框输入 `/` 会弹出命令菜单（可用 ↑↓ 选择、回车执行），支持：

| 命令 | 说明 |
|---|---|
| `/help` | 显示所有命令 |
| `/clear` · `/new` | 清空 / 开始新对话 |
| `/skills` | 列出所有内置技能 |
| `/prompts` | 列出所有提示词模板 |
| `/memory` | 查看长期记忆 |
| `/remember 内容` | 记住一条内容 |
| `/clearmemory` | 清空记忆 |
| `/model` | 切换模型 / 结算方式（打开设置） |
| `/reload` | 重新加载技能和模板 |
| `/export` | 导出当前对话为 Markdown 文件 |
| `/version` | 版本信息 |

## 提示词模板（Prompt Templates）

`prompts/` 目录下每个 `.md` 就是一个模板（文件名即模板名）。输入 `/模板名` 会把它展开到输入框，编辑后发送。内置示例：`/周报`、`/会议纪要`。

## 自定义指令 & 快捷键

- **自定义指令**：设置里的「自定义指令」会注入到系统提示（类似 pi 的 AGENTS.md / SYSTEM.md）。
- **快捷键**：`Ctrl+N` 新对话 · `Ctrl+L` 打开设置/切模型 · `Ctrl+/` 输入命令 · `Ctrl+Enter` 发送 · `Esc` 关闭弹窗。

## 对话管理 & 记忆

- **多会话**：侧边栏「对话」区，＋ 新建、点击切换、悬停 ✕ 删除，自动用首条消息做标题，全部持久化到本地。
- **记忆**：跨会话长期记忆。直接对 AI 说「记住我叫张三」会自动存（`save_memory` 工具），或用 `/remember` 手动加、`/memory` 查看、`/clearmemory` 清空。记忆会注入系统提示，重启后依然记得。存储位置 `%APPDATA%/codeming/memory.md`。

## 工作原理

1. 用户发消息 → 主进程带上系统提示（含可用 Skill 列表 + `use_skill` 工具定义）请求 LLM（走自备 Key 或官方中转）。
2. LLM 若判断命中某 Skill，会调用 `use_skill(skill_name)`。
3. 主进程读取对应 `SKILL.md` 正文，作为工具结果注入对话。
4. LLM 依据注入的指引流式生成最终回答，并估算本次 token / 积分消耗。

## 项目结构

```
xiaoming-tv/
  main.js            主进程：窗口、IPC、Skill 扫描、中转/积分
  llm.js             纯模块：系统提示、use_skill 工具、LLM 客户端、流式
  preload.js         上下文桥接（marked 渲染、IPC 暴露）
  renderer/          界面（index.html / style.css / app.js / assets/logo.webp）
  skills/            内置示例 Skill（首次运行会复制到用户数据目录）
  test/              本地 mock LLM + 端到端测试
```

## 说明

- 技能数据默认存放在 `%APPDATA%/codeming/skills/`，配置在 `%APPDATA%/codeming/config.json`。
- 仅 Windows 打包配置；如需其他平台改 `package.json` 的 `build` 段即可。
