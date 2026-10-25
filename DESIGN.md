# Skill酒馆 v0.2 设计蓝图

> 双形态同核：Electron 桌面 + Web 跨平台共用一套 core；在此之上并入密码库、知识库、
> 多智能体、本地生成（生图/生视频）四大能力；最终发布为 npm 包。
> 本文档是实施蓝图，按里程碑顺序执行，每步保持 `npm test` 全绿。

---

## 0. 设计原则（延续现有代码哲学）

1. **安全硬拦在代码层**，不靠提示词自觉（删除确认如此，密码脱敏也如此）
2. **纯模块优先**：能进独立 `.js` 模块的逻辑绝不写在 main.js / web-server.js 里（tools.js 是标杆）
3. **零依赖倾向**：核心链路只用 Node 内置模块；新增第三方包必须过"不可替代"评审
4. **测试先行**：每个新模块配 `verify-*.js`，风格沿用现有（ok()/FAIL + 计数总结）
5. **数据兼容**：userData 目录结构只增不改，升级不清空用户数据

---

## 1. 现状资产盘点（v0.1.1）

| 层 | 文件 | 状态 |
|---|---|---|
| 引擎 | llm.js（runChat/requestLLM/重试） | ✅ 稳定 |
| 工具 | tools.js（23 个，含 convert_document） | ✅ 稳定 |
| 技能 | skills/ 内置 + custom-skills.js + github-skills.js | ✅ 稳定 |
| 桌面宿主 | main.js（IPC + Electron 弹窗注入） | ✅ 但胶水逻辑与 web-server 重复 |
| Web 宿主 | server/web-server.js（HTTP/SSE + shim 注入） | ✅ 新增，复制了 main.js 约 400 行胶水 |
| 前端 | renderer/（桌面/Web 双形态共用，零改动） | ✅ |
| 测试 | test/ 12 个脚本 250+ 断言 | ✅ 全绿 |

**最大技术债：main.js 与 web-server.js 的胶水重复**（config/skills/memory/relay/飞书/聊天编排各写了一遍）。
P0 就是还这笔债——这是所有后续功能的前置条件，否则每个新功能都要写两遍。

---

## 2. P0 · 双形态同核重构（核心层抽取）

### 2.1 目标结构

```
codeming-electron/
├─ core/                    ← 新：纯逻辑，无 Electron/HTTP 依赖，可单测
│  ├─ config.js             DEFAULT_CONFIG/PROVIDERS/loadConfig/saveConfig/effectiveConfig/relayActivated
│  ├─ paths.js              USER_DATA 及全部数据文件路径（CODEMING_HOME 可覆盖）
│  ├─ skills.js             skillsCache/loadBundledSkills/scanSkills/importLocal/persistChatSkill/refreshGithub
│  ├─ memory.js             loadMemory/saveMemory/appendMemory
│  ├─ chat.js               聊天编排（busy/abort/runChat 调用/extraInstructions 组装）
│  ├─ pi.js                 PiRpcClient 接线 + PI_OUTPUT_RULES/标签/摘要
│  ├─ prompts.js            scanPrompts/seedPrompts
│  └─ feishu-glue.js        飞书 IPC 对应的薄封装（调 feishu.js + config）
├─ host/
│  ├─ electron-host.js      HostAdapter 的 Electron 实现（dialog 确认/openExternal/webContents.send）
│  └─ web-host.js           HostAdapter 的 Web 实现（SSE confirm/新标签/EventSource 广播）
├─ main.js                  ← 瘦身：只做 app 生命周期 + BrowserWindow + ipcMain→core 转发
├─ server/web-server.js     ← 瘦身：只做 HTTP/SSE/静态 + invoke→core 转发
├─ web-shim/api-shim.js     不变
└─ tools.js / llm.js / …    不变（本来就是纯模块）
```

### 2.2 HostAdapter 接口契约（唯一需要双实现的窄面）

```js
// core 对宿主只依赖这 5 个能力，Electron/Web 各实现一份：
{
  confirm(message, items) -> Promise<boolean>   // 删除确认（Electron: dialog；Web: SSE+confirm()）
  openExternal(url)                             // 打开网址（Electron: shell；Web: 新标签事件）
  notifySkillsUpdated(count)                    // 技能列表变更推送
  broadcast(evt)                                // 全局事件（Web: /api/events；Electron: webContents.send）
  log(line)                                     // 日志落盘
}
```

### 2.3 迁移步骤（每步可独立提交、测试全绿）

1. 建 `core/paths.js + core/config.js`，main.js/web-server.js 改 require，跑 `npm test`
2. 抽 `core/memory.js + core/prompts.js`（最简单，验证抽取模式）
3. 抽 `core/skills.js`（最大块；github-skills/custom-skills 原样被 core 引用）
4. 抽 `core/chat.js + core/pi.js`；确认/广播走 HostAdapter 注入
5. main.js 与 web-server.js 各自瘦身为"宿主壳"（预计各 < 200 行）
6. 新增 `test/verify-core.js`：core 各模块不依赖 electron 可直接 require（用桩 HostAdapter）

---

## 3. P1 · 安全与知识（从 codeming web 移植，适配本项目风格）

### 3.1 密码库（vault）

移植 `vault.js`（AES-256-GCM + scrypt，已验证），落位 `core/vault.js`，数据文件 `~/.codeming-vault.json`
（**放用户目录而非 userData**——密码库不应随应用数据目录被误打包/误同步）。

**IPC 通道**（沿用现有命名风格）：
```
vault:status / vault:create / vault:unlock / vault:lock / vault:add / vault:get / vault:delete
```

**工具面（进 llm.js TOOLS，tools.js 执行）**：
```
list_passwords   → 元数据（id/站点/用户名/备注），永不含密码
use_secret       → command 里写 {{secret}} 占位符，服务端注入执行，输出强制脱敏
```

**红线（写进 core/chat.js，双形态同等生效）**：
- 所有工具结果进入模型上下文前过 `vault.redact()`（纵深防御，与确认删除同级别的代码层硬拦）
- `use_secret` 无占位符 → 直接拒绝；vault 锁定 → 工具报错提示去解锁
- 10 分钟无操作自动上锁；主密码不落盘不进日志

**UI**：设置页新增「密码库」分区（创建/解锁/条目列表/复制）；系统提示词加第 18 条规则（措辞参照第 4 条删除确认的写法）。

**测试**：`test/verify-vault.js` —— 9 项安全断言（元数据不含密码 / 注入脱敏 / 无占位符拦截 / 锁定拒绝 / 错误主密码 / 密文落盘 / 自动上锁 / 删除 / 复制）。

### 3.2 知识库（kb）

移植 `kb.js` → `core/kb.js`。目录策略：
```
<userData>/knowledge/          用户主知识库（新建）
~/qiming_kb                    自动挂载（存在即生效，可配置多目录）
```

**IPC**：`kb:list / kb:read`；**工具**：`search_knowledge`（关键词行检索，命中文件:行号）
**UI**：设置页「知识库」分区：目录列表 + 挂载新目录 + 文件浏览
**测试**：`test/verify-kb.js`（挂载/检索/越界拦截）

### 3.3 PROVIDERS 扩充 + 环境变量自动识别

```js
PROVIDERS = {
  …现有…,
  minimax: { label: 'MiniMax', baseURL: 'https://api.minimax.chat/v1', model: 'MiniMax-M3.1-Flash' },
}
```
`config:test` 时若 apiKey 为空，按 `MINIMAX_CN_API_KEY → BAILIAN_API_KEY → DEEPSEEK_API_KEY` 顺序探测
环境变量自动填充（UI 上标注"来自环境变量"）。已实测：M3.1-Flash 工具调用可靠。

---

## 4. P2 · 生成能力与多智能体

### 4.1 本地生成（ComfyUI）

移植 `comfy.js` → `core/comfy.js`，工具 `generate_image / generate_video`（Wan2.1 1.3B 预设）。
ComfyUI 未运行时返回带指引的错误（已验证的优雅降级）。设置页「生成」分区：COMFY_URL /
COMFY_CHECKPOINT / COMFY_WAN_* 四项。**文档修改链路**：文本小改 python-docx/openpyxl → convert_document 交付 PDF（规则 17 已就位）。

### 4.2 多智能体（dispatch_task）

**为什么**：现有 run_agent 是"调外部 AI 工具"，缺"内部角色分工"。两者互补，不冲突。

**角色存储**（沿用 SKILL.md 生态的心智模型）：
```
<userData>/roles/<id>/
  ├─ AGENTS.md     人设（frontmatter: name/emoji + 正文职责）
  ├─ meta.json     {builtin: bool}
  └─ MEMORY.md     角色级长期记忆（remember 写入）
```
内置 4 角色：captain（编排）/ coder / artist / analyst；用户可在设置页增删改。

**工具**：`dispatch_task {role, task}` → core/chat.js 递归跑 runAgent（嵌套 ≤2 层），
子代理的工具事件以 `[artist] 浏览器打开` 前缀注入 `chat:step`（渲染层步骤面板零改动即可显示）。

**测试**：`test/verify-roles.js`（角色扫描/创建/删除保护/系统提示组装/dispatch 嵌套上限）。

### 4.3 技能源扩展

- github-skills.js 并入递归扫描（walkSkills，深度 3）—— anthropics/skills 这类嵌套仓库一键全装
- 新增 ClawHub 源（`https://clawhub.com/api` 拉取列表 + 下载，做成 skills 源数组的一项，默认关）
- `skills:sync`：按 lock 清单补齐缺失（换机复刻），lock 记 source（bundled/github:URL/local）

---

## 5. P3 · 跨平台发布

### 5.1 平台差异收口（HostAdapter 再加两个窄面）

| 能力 | Windows | macOS/Linux |
|---|---|---|
| 回收站删除 | PowerShell（现有） | `trash` npm 包（唯一允许的新依赖，纯 JS 调系统 API） |
| local-apps 探测 | 现有实现 | 探测 PATH 里的 claude/code/pi 等 CLI，`launch_app` 降级为报错说明 |

### 5.2 npm 包发布

```
package.json:
  "name": "skill-tavern",
  "bin": { "skill-tavern": "bin/skill-tavern.js" },   // npx skill-tavern 一键起 Web 形态
  "files": ["core/", "host/", "server/", "web-shim/", "renderer/", "skills/", "prompts/", "tools.js", …]
```
`bin/skill-tavern.js`：检测无 electron 依赖直接起 web-server（Electron 作为 optionalDependencies，
装了就能 `--desktop` 起桌面形态）。CI：GitHub Actions 三平台跑 `npm test` + web 冒烟。

### 5.3 移动端（PWA）

renderer 加 `manifest.webmanifest` + 轻量 Service Worker（仅缓存静态资源，聊天永远走网络）。
手机浏览器 `HOST=0.0.0.0 npm run serve` 后可"添加到主屏幕"。删除确认在移动端用自定义模态替换
confirm()（confirm 在部分内嵌浏览器被禁）。

---

## 6. 测试与断言治理

**现有痛点**：工具计数断言写死在 3 处（这次 22→23 改了三遍）。
**治理**：`llm.js` 导出 `TOOLS`，测试改为：

```js
const { TOOLS } = require('../llm.js');
const EXPECTED_TOOLS = ['use_skill','save_memory', …];   // 只列关键工具
EXPECTED_TOOLS.forEach(t => ok(names.includes(t), 'TOOLS 含 ' + t));
ok(names.length >= 23, 'TOOLS 只增不减');                 // 基线断言，加工具不再改测试
```

新增测试清单：verify-core / verify-vault / verify-kb / verify-roles / verify-web（invoke 全通道冒烟）。

---

## 7. 里程碑与验收

| 阶段 | 内容 | 验收标准 |
|---|---|---|
| **P0** 同核 | core/ 抽取 + 双宿主瘦身 | npm test 全绿；verify-core 通过；main.js/web-server.js 各 <200 行 |
| **P1** 安全与知识 | vault + kb + providers | verify-vault 9 项全过；知识库可检索 qiming_kb |
| **P2** 生成与多智能体 | comfy + roles/dispatch + 技能源扩展 | 生图/视频优雅降级；captain 可派活 analyst 出表 |
| **P3** 跨平台发布 | 平台收口 + npm 包 + PWA | 三平台 CI 绿；npx skill-tavern 可用；手机可装 PWA |

P0 是硬前置（不做则每个功能写两遍）；P1/P2 可按需调序；P3 独立收尾。

---

## 8. 风险与对策

| 风险 | 对策 |
|---|---|
| core 抽取动 main.js 引入回归 | 5 个小步迁移，每步全量测试；main.js 只删不加 |
| 密码库密文与明文边界 | 红线全在 core 层实现，宿主无法绕过；redact 挂在 chat 编排的必经点 |
| Web 形态暴露公网被滥用 | 默认 127.0.0.1；HOST=0.0.0.0 时启动横幅警告 + 可选访问口令（P3） |
| renderer 功能入口增多 | 设置页分区制（现有飞书模式），不新增顶级页面，UI 改动最小化 |
| relay 经济体系与新 provider 冲突 | 环境变量识别只在 apiKey 为空时兜底，relay 优先级不变 |
