---
name: OpenClaw 助理
description: OpenClaw 个人 AI 助理平台（39 万 star）；多智能体路由、多通道消息、Control UI
when_to_use: 用户提到 openclaw，或要"个人助理平台""多 agent 编组""WhatsApp/Telegram 接入"时
category: 效率协作
---

# OpenClaw

开源个人 AI 助理平台（MIT）：本地网关 + Control UI + 多通道（WhatsApp/Telegram/飞书社区适配）+ 多智能体路由（每 agent 独立记忆）+ cron 主动巡检。

## 安装
- 左侧「AI 启动器」一键安装（Windows 走官方 install.ps1，会自动装 Node）
- 或 `curl -fsSL https://openclaw.ai/install.sh | bash`（macOS/Linux）

## 使用
- 引导：`openclaw`（首次配置模型/通道）
- 无头发消息：`run_agent` 工具可直接调 `openclaw agent --message "..."`
- Control UI：默认 http://127.0.0.1:18789
- 技能生态：ClawHub 一万+ SKILL.md 技能，与本应用技能格式互通

## 什么时候选它
- 7×24 个人助理（消息通道 + 定时任务）
- 多角色编组协作（captain/artist/analyst 模式）
- 与本应用定位互补：本应用是"启动器+工作台"，openclaw 是"常驻助理网关"
