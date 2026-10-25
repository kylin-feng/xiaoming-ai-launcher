# Changelog

本项目的显著变更记录。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [0.2.0] - 2026-10-25

### 重构
- **前后端分离架构**：`server/`（core 纯逻辑 + lib 模块 + index 路由）/ `web/`（SPA + api.js 统一客户端）/ `desktop/`（Electron 薄壳）
- 退役 preload.js 双轨制：桌面与浏览器跑同一份前端，唯一契约是 HTTP 通道
- 消灭 main.js 与 web-server.js 约 400 行胶水重复（DESIGN.md P0 完成）

### 新增
- LibreOffice 文档转换（convert_document，pdf/docx/xlsx/pptx 互转）
- 个人文件库检索（search_knowledge：文件名索引 + ripgrep 全文，实测 3 万文件）
- 个人密码库（AES-256-GCM + use_secret 占位符注入 + 中央脱敏，13 项安全测试）
- 对话文件夹管理、输入框 @技能 选择器
- dsh 风格执行过程块（消息内嵌、计时、折叠、灰阶）
- Web 形态（npm run serve），与桌面共享全部数据

## [0.1.0] - 2026-09-18

- 首个版本：Skill 系统、26 工具雏形、飞书连接器、浏览器自动化、官方算力中转、Electron 打包
