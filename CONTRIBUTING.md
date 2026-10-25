# 贡献指南

感谢关注 Skill酒馆！

## 开发环境

```bash
git clone <repo> && cd codeming
npm install
npm run serve        # 起后端+前端 → http://127.0.0.1:5188
npm run mock         #（另开终端）本地 mock LLM，调试聊天链路不花 token
npm test             # 全量回归，提交前必须全绿
```

无需真实 API Key 即可跑通全部测试（mock LLM 覆盖工具调用链路）。

## 架构约定

1. **前后端唯一契约是 `web/api.js` ↔ `/api/invoke` 通道表**。加能力 = server/lib 加模块 + HANDLERS 加通道 + api.js 加方法，三处成对出现。
2. **纯模块优先**：业务逻辑放 `server/core/`（无 HTTP/Electron 依赖）或 `server/lib/`（工具/集成）；`server/index.js` 只做路由。
3. **零依赖倾向**：新增 npm 包需说明不可替代性（现有运行时依赖仅 electron/marked/highlight.js/puppeteer-core）。
4. **安全红线在代码层**：删除必须确认回调（未注入即拒绝）；密码明文永不进入模型上下文（占位符注入 + 中央脱敏）。改动这些区域必须带测试。

## 测试风格

沿用 `test/verify-*.js` 模式：`ok(cond, msg)` + 末尾计数总结，加入 `package.json` 的 test 链。工具数量断言用基线式（`>= N`），加新工具无需改旧测试。

## 提交

- Conventional Commits（`feat:` / `fix:` / `refactor:` / `test:` / `docs:`）
- 每个提交保持 `npm test` 全绿
