---
name: pi 编码代理
description: 用 pi（极简编码 agent 内核）完成多文件编码任务；本应用的 pi 模式后端
when_to_use: 用户要"让 pi 改代码""用编码代理重构""交给更强的编码 agent"时
category: 效率协作
---

# 用 Pi 编码代理完成任务

pi 是极简编码 agent 内核（当前 1.4.0，全局 `pi` 命令），擅长多文件读取-编辑-验证的完整闭环。

## 什么时候用
- 多文件重构、写新功能、跑通测试这类"重活"——比直接逐个 read_file/write_file 更稳
- 用户明确点名 pi

## 怎么用
1. 调 `run_agent` 工具，prompt 写清楚：目标、涉及路径、验收标准（pi 会自己读文件、改代码、跑命令验证）
2. 简单问题可直接 `run_command`：`pi -p "提示词"`（无头打印模式）
3. 需要指定模型时先确认 `~/.pi/agent/models.json` 里已配置（MiniMax/DeepSeek 等，key 走环境变量插值）

## 注意
- pi 无头模式默认无系统提示注入，prompt 要自包含
- 大改动让 pi 报告改动文件清单，你再用 read_file 抽查验收
