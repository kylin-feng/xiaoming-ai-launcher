---
name: 自动化工作流
description: 定时任务引擎 + 行为日志 + 工作流模板（开发闭环/每日调研/内容排产），从用户的 automation-system 体系继承
when_to_use: 用户说"定时""每天""自动化""循环""工作流""开发闭环""日报""排产"时
category: 效率协作
---

# 自动化工作流

本应用内置了定时任务引擎和行为日志，继承自用户的 automation-system 体系。

## 定时任务（cron）

用自然语言创建，AI 自动转成 schedule 格式：

| 用户说的 | schedule 格式 |
|---|---|
| "每天早上9点" | `daily 09:00` |
| "每30分钟" | `interval 30m` |
| "每2小时" | `interval 2h` |
| "每周一早上9点" | `weekly mon 09:00` |

**创建定时任务**：对话里说"每天早上9点帮我调研写日报"，agent 会：
1. 调 `add_cron` 工具创建任务
2. 到时间自动执行 prompt（复用全部 32 个工具）

**管理**：`list_cron`（列表）/ `toggle_cron`（暂停/恢复）/ `delete_cron`（删除）

## 行为日志

每次 agent 执行工具都会自动记录到 `actions-log.jsonl`：
- 时间、动作、目标、结果
- 用 `read_actions` 查看最近操作（对话里说"你最近做了什么"）

## 工作流模板

| 模板 | 源自 | 流程 |
|---|---|---|
| 开发闭环 | dev-loop.workflow.ts | 编码(pi) → 测试 → 评审(pi) → 修复循环 |
| 每日调研 | daily research loop | RSS + 市场信号 + 竞品 → 日报 |
| 内容排产 | content-queue | 选题 → 生图/文 → 排产表 → 人工过审 |

## 典型用法

> "每天早上9点，搜一下我的文件库里关于 AI 的新笔记，然后汇总成日报表格"

> "帮我创建一个定时任务：每周一早上10点检查 GitHub trending 并截图"

> "你最近做了哪些操作？"

> "暂停每日调研任务"
