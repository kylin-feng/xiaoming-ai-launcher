---
name: DeepSeek Harness
description: 用 dsh（DeepSeek 官方 harness，一切皆插件）跑任务或起 Web UI；沙箱子代理/会话回放是特色
when_to_use: 用户提到 dsh、deepseek harness，或需要沙箱执行、会话回放、插件化 harness 时
category: 效率协作
---

# DeepSeek Harness (dsh)

DeepSeek 官方开源 agent harness（MIT），"一切皆插件"架构：53 内置工具、沙箱、子代理、MCP、LSP、会话回放。

## 安装与启动
- 未安装：左侧「AI 启动器」一键安装，或 `npm install -g @deepseek-ai/dsh`
- TUI：`dsh`；Web UI：`dsh web`（默认 http://127.0.0.1:3080，启动时日志打印 token 链接）
- 接本地模型：dsh 兼容任意 OpenAI 端点（底层用 pi 的 pi-ai 层）

## 什么时候选它
- 需要沙箱执行不可信代码
- 需要会话回放/深度 trace 排查 agent 行为
- 想实验"换 harness 影响大于换模型"的插件化运行时

## 调用方式
简单任务可 `run_command` 跑 `dsh -p "提示词"`；复杂任务建议用户在启动器打开 TUI/Web UI 交互。
