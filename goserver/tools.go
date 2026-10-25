// tools 定义（OpenAI function calling schema，与 Node llm.js TOOLS 一致）
// + HTTP 帮手（httpRequest / httpDo 弥补标准库封装）
package main

import (
	"bytes"
	"net/http"
	"strconv"
	"time"
)

type httpRequest struct {
	req    *http.Request
	Header http.Header
}

func newRequest(method, url string, body []byte) (*httpRequest, error) {
	req, err := http.NewRequest(method, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	return &httpRequest{req: req, Header: req.Header}, nil
}

var httpClient = &http.Client{Timeout: 10 * time.Minute}

func httpDo(hr *httpRequest) (*http.Response, error) {
	return httpClient.Do(hr.req)
}

func io_ReadAll(r interface{ Read([]byte) (int, error) }) ([]byte, error) {
	var buf bytes.Buffer
	tmp := make([]byte, 32*1024)
	for {
		n, err := r.Read(tmp)
		if n > 0 {
			buf.Write(tmp[:n])
		}
		if err != nil {
			if err.Error() == "EOF" {
				return buf.Bytes(), nil
			}
			return buf.Bytes(), err
		}
	}
}

func toolLabel(name string) string {
	if l, ok := toolLabels[name]; ok {
		return l
	}
	return name
}

var toolLabels = map[string]string{
	"use_skill": "加载技能", "save_memory": "保存记忆", "list_directory": "列目录",
	"read_file": "读文件", "write_file": "写文件", "edit_file": "改文件",
	"run_command": "执行命令", "open_url": "打开网址", "delete_to_recycle_bin": "删除到回收站",
	"browser_open": "浏览器打开", "browser_click": "浏览器点击", "browser_type": "浏览器输入",
	"browser_extract": "浏览器提取", "browser_screenshot": "浏览器截图", "browser_evaluate": "浏览器执行脚本", "browser_close": "关闭浏览器",
	"list_local_apps": "列出本地应用", "run_agent": "调用本地AI工具", "launch_app": "启动应用",
	"send_feishu_message": "发飞书消息", "list_feishu_chats": "列出飞书群",
	"save_skill": "保存为技能", "convert_document": "文档转换", "search_knowledge": "搜文件库",
	"list_passwords": "列密码", "use_secret": "用密码",
}

func toolDefs() []map[string]any {
	mk := func(name, desc string, props map[string]any, required ...string) map[string]any {
		return map[string]any{
			"type": "function",
			"function": map[string]any{"name": name, "description": desc, "parameters": map[string]any{
				"type": "object", "properties": props, "required": required}},
		}
	}
	return []map[string]any{
		mk("use_skill", "调用一个内置 Skill，获取其详细执行指引。", map[string]any{
			"skill": map[string]any{"type": "string", "description": "技能名，与可用列表一致"}}, "skill"),
		mk("save_memory", "用户要求记住某事时保存到长期记忆。", map[string]any{
			"content": map[string]any{"type": "string"}}, "content"),
		mk("list_directory", "列目录", map[string]any{"path": map[string]any{"type": "string"}}, "path"),
		mk("read_file", "读文件", map[string]any{"path": map[string]any{"type": "string"}}, "path"),
		mk("write_file", "写文件", map[string]any{
			"path": map[string]any{"type": "string"}, "content": map[string]any{"type": "string"}}, "path", "content"),
		mk("edit_file", "精确改文件（oldText 精确替换）", map[string]any{
			"path": map[string]any{"type": "string"}, "oldText": map[string]any{"type": "string"}, "newText": map[string]any{"type": "string"}}, "path", "oldText", "newText"),
		mk("run_command", "在 Git Bash 执行命令", map[string]any{
			"command": map[string]any{"type": "string"}}, "command"),
		mk("convert_document", "LibreOffice 文档格式互转（pdf/docx/xlsx/pptx/csv 等）", map[string]any{
			"path": map[string]any{"type": "string"}, "to": map[string]any{"type": "string"}}, "path", "to"),
		mk("search_knowledge", "检索个人文件库（文件名+全文 ripgrep）", map[string]any{
			"query": map[string]any{"type": "string"}}, "query"),
		mk("list_passwords", "列出密码库条目（不含密码明文）", map[string]any{}),
		mk("use_secret", "安全使用密码：命令里 {{secret}} 占位符本地注入执行，输出脱敏", map[string]any{
			"entry_id": map[string]any{"type": "string"}, "command": map[string]any{"type": "string"}}, "entry_id", "command"),
		mk("save_skill", "把跑通的做法沉淀为技能", map[string]any{
			"name": map[string]any{"type": "string"}, "description": map[string]any{"type": "string"},
			"body": map[string]any{"type": "string"}, "category": map[string]any{"type": "string"}}, "name", "description", "body"),
		mk("delete_to_recycle_bin", "删除文件到回收站（需用户确认）", map[string]any{
			"path": map[string]any{"type": "string"}}, "path"),
		mk("open_url", "打开网址", map[string]any{"url": map[string]any{"type": "string"}}, "url"),
		mk("browser_open", "浏览器自动化：打开页面", map[string]any{"url": map[string]any{"type": "string"}}, "url"),
		mk("browser_click", "浏览器自动化：点击元素", map[string]any{
			"selector": map[string]any{"type": "string"}}, "selector"),
		mk("browser_type", "浏览器自动化：输入文字", map[string]any{
			"selector": map[string]any{"type": "string"}, "text": map[string]any{"type": "string"}}, "selector", "text"),
		mk("browser_extract", "浏览器自动化：提取内容", map[string]any{
			"selector": map[string]any{"type": "string"}}, "selector"),
		mk("browser_screenshot", "浏览器自动化：截图", map[string]any{}),
		mk("browser_close", "浏览器自动化：关闭", map[string]any{}),
		mk("list_local_apps", "列出可控的本地 AI 工具", map[string]any{}),
		mk("run_agent", "把任务发给本地 AI 编码工具执行（pi/dsh/openclaw/claude 等）", map[string]any{
			"agent": map[string]any{"type": "string"}, "prompt": map[string]any{"type": "string"}}, "agent", "prompt"),
		mk("launch_app", "启动本地应用", map[string]any{"name": map[string]any{"type": "string"}}, "name"),
		mk("send_feishu_message", "飞书发消息", map[string]any{
			"to": map[string]any{"type": "string"}, "text": map[string]any{"type": "string"}}, "to", "text"),
		mk("list_feishu_chats", "列出飞书群", map[string]any{}),
	}
}

var _ = strconv.Itoa
