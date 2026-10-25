---
name: Hermes 自治代理
description: Nous Research 的自我改进代理（学习循环 + MEMORY/SOUL 长期记忆）；交互式 TUI，适合长周期自治任务
when_to_use: 用户提到 hermes、要"自我改进""长期自治""第 10 周比第 1 周更聪明"的代理时
category: 效率协作
---

# Hermes Agent（Nous Research）

自我改进的个人代理：从经验自动生成技能（学习循环），USER/MEMORY/SOUL 分层记忆，crons 定时任务。

## 安装
- 左侧「AI 启动器」一键安装（Windows 若脚本失败，用官网 .appinstaller 桌面包更稳）
- 装到 %LOCALAPPDATA%\hermes（原生）或 ~/.hermes（WSL2）

## 使用方式
- **交互式 TUI**：`hermes --tui`（无官方无头模式——这是它和 pi/dsh 的关键区别）
- 桌面版：官网下载 Hermes Desktop

## 什么时候选它
- 长周期个人助理（记忆跨会话累积、自我沉淀技能）
- 需要 cron 定时自治任务
- 不适合：一次性无头批处理（那用 pi/dsh）

## 提示用户
hermes 首次启动有引导（模型配置/沙箱）；从启动器面板点开即用。
