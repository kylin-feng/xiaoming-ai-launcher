---
name: Midscene 视觉测试
description: 用自然语言驱动浏览器做自动化测试和网页操作（字节 web-infra 出品，视觉定位不依赖 CSS 选择器）
when_to_use: 用户提到"自动化测试""视觉测试""网页操作""爬数据""填表""截图验证"时用 ai_* 系列工具
category: 效率协作
---

# Midscene 视觉 GUI 自动化

字节 web-infra 出品的视觉 AI Agent，用自然语言描述操作意图，AI 视觉模型自动定位并执行。
比 browser_*（CSS 选择器）更智能：能理解"左上角蓝色按钮""搜索结果第一条"这类视觉描述。

## 工具清单

| 工具 | 用途 | 示例 |
|---|---|---|
| `ai_navigate` | 打开网页（自动启动可视化浏览器） | `ai_navigate(url: "github.com/trending")` |
| `ai_act` | 自然语言操作 | `ai_act(action: "在搜索框输入 flask 然后点搜索")` |
| `ai_query` | 结构化提取 | `ai_query(query: "{name: string, stars: number}[] 提取前 10 个仓库名和 star 数")` |
| `ai_assert` | 视觉断言 | `ai_assert(assertion: "页面显示的仓库 star 数都大于 1000")` |
| `ai_screenshot` | 截图存证 | `ai_screenshot(filename: "trending_page")` |
| `ai_close` | 关闭浏览器 | 任务完成后释放资源 |

## 典型流程

```
ai_navigate → ai_act → ai_query/ai_assert → ai_screenshot → ai_close
```

## E2E 测试用例示例

用户说"帮我测试一下 GitHub trending 页面"，你应该：

1. `ai_navigate(url: "github.com/trending")`
2. `ai_assert(assertion: "页面显示了仓库列表，每个条目有仓库名、描述和 star 数")`
3. `ai_query(query: "{name: string, stars: string, desc: string}[] 提取前 5 个热门仓库")`
4. `ai_screenshot(filename: "gh_trending")` → 截图保存到 outputs/midscene/
5. `ai_close()`

## 何时选 Midscene vs browser_*

| 场景 | 推荐 |
|---|---|
| 精确选择器已知（#submit-btn） | browser_*（更快） |
| 自然语言描述位置（"左上角蓝色按钮"） | ai_*（更直观） |
| E2E 测试 / 视觉验证 | ai_*（自带断言） |
| 简单页面抓取 | browser_extract |
| 结构化数据提取 | ai_query（更强） |
| 登录/填表等复杂交互 | ai_act（视觉定位不易因页面改版断） |

## 注意

- Midscene 需要 LLM API（豆包/Qwen/GPT/Gemini），模型配置自动从应用设置继承
- 浏览器 headed 模式运行（可以看到操作过程），用完记得 ai_close 释放
