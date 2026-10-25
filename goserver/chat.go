// chat —— LLM 工具循环 + 流式输出（对齐 Node llm.js runChat 的事件契约）
// chat:compact 通道也在这里
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

type chatMsg struct {
	Role       string          `json:"role"`
	Content    any             `json:"content"` // string 或数组（兼容前端历史）
	ToolCalls  []chatToolCall  `json:"tool_calls,omitempty"`
	ToolCallID string          `json:"tool_call_id,omitempty"`
	Name       *string         `json:"name,omitempty"`
}
type chatToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

func msgContent(m chatMsg) string {
	if s, ok := m.Content.(string); ok {
		return s
	}
	if arr, ok := m.Content.([]any); ok {
		var sb strings.Builder
		for _, p := range arr {
			if pm, ok := p.(map[string]any); ok {
				if t, ok := pm["text"].(string); ok {
					sb.WriteString(t)
				}
			}
		}
		return sb.String()
	}
	return ""
}

var (
	chatBusy   atomic.Bool
	chatStop   chan struct{}
	chatMuCh   = make(chan struct{}, 1)
)

func chatAbort() {
	select {
	case <-chatMuCh:
		chatStop = make(chan struct{})
		chatMuCh <- struct{}{}
	default:
	}
}

// ---------- OpenAI 兼容请求 ----------
func chatRequest(base, key, model string, temp float64, msgs []chatMsg, tools []map[string]any, stream bool) (*httpRequest, error) {
	payload := map[string]any{"model": model, "temperature": temp, "messages": msgs, "stream": stream}
	if len(tools) > 0 {
		payload["tools"] = tools
	}
	b, _ := json.Marshal(payload)
	return httpNew("POST", base+"/chat/completions", key, b)
}

// ---------- 工具执行 ----------
func execToolGo(name string, args map[string]any, sw sseWriter) string {
	switch name {
	case "run_command":
		cmdStr, _ := args["command"].(string)
		return runBash(cmdStr, 60)
	case "list_directory":
		p, _ := args["path"].(string)
		return listDir(p)
	case "read_file":
		p, _ := args["path"].(string)
		return readFileTrunc(p, 20000)
	case "write_file":
		p, _ := args["path"].(string)
		c, _ := args["content"].(string)
		return writeFile(p, c)
	case "edit_file":
		p, _ := args["path"].(string)
		o, _ := args["oldText"].(string)
		n, _ := args["newText"].(string)
		return editFile(p, o, n)
	case "convert_document":
		return convertDocument(args)
	case "search_knowledge":
		q, _ := args["query"].(string)
		return kbSearch(q)
	case "list_passwords":
		if !vaultUnlocked() {
			return "错误：密码库未解锁：请到 设置 → 密码库 输入主密码解锁"
		}
		b, _ := json.MarshalIndent(vaultList(), "", " ")
		return "密码库条目：\n" + string(b)
	case "use_secret":
		id, _ := args["entry_id"].(string)
		cmdStr, _ := args["command"].(string)
		if !strings.Contains(cmdStr, "{{secret}}") {
			return "错误：command 里没有 {{secret}} 占位符——密码只允许通过占位符注入"
		}
		secret, err := vaultGetSecret(id)
		if err != nil {
			return "错误：" + err.Error()
		}
		out := runBash(strings.ReplaceAll(cmdStr, "{{secret}}", secret), 60)
		return vaultRedact(out) + "\n（密码已本地注入执行，输出已脱敏）"
	case "save_memory":
		content, _ := args["content"].(string)
		cur := loadMemory()
		if cur != "" {
			cur += "\n" + content
		} else {
			cur = content
		}
		saveMemory(cur)
		sw.send(map[string]any{"type": "memory", "content": content})
		return "已保存到长期记忆。"
	case "use_skill":
		skillName, _ := args["skill"].(string)
		for _, s := range scanSkills() {
			if s.Name == skillName || s.ID == skillName || s.ZhName == skillName {
				sw.send(map[string]any{"type": "skill", "name": skillName})
				return s.Body
			}
		}
		return "错误：技能不存在 " + skillName
	default:
		// JS 专属（浏览器/飞书/本地应用/删除到回收站等）→ Node sidecar
		b, _ := json.Marshal(map[string]any{"tool": name, "args": []any{args}})
		v, _ := sidecarRun(b)
		if s, ok := v.(string); ok {
			return vaultRedact(s)
		}
		jb, _ := json.Marshal(v)
		return vaultRedact(string(jb))
	}
}

// ---------- 主循环 ----------
func handleChat(w http.ResponseWriter, r *http.Request, piMode bool) {
	if piMode {
		handleChatPi(w, r)
		return
	}
	if chatBusy.Load() {
		f := sseStart(w)
		sw := sseWriter{w, f}
		sw.send(map[string]any{"type": "error", "message": "上一个任务还在执行中"})
		sw.send(map[string]any{"type": "done"})
		return
	}
	chatBusy.Store(true)
	defer chatBusy.Store(false)

	var body struct{ Messages []chatMsg `json:"messages"` }
	_ = json.NewDecoder(r.Body).Decode(&body)

	f := sseStart(w)
	sw := sseWriter{w, f}

	cfg := loadConfig()
	base, key, model, temp := effectiveConfig(cfg)
	if cfg.Relay.Enabled && !relayActivated(cfg) {
		sw.send(map[string]any{"type": "error", "message": "请先输入邀请码激活官方算力，或切换到「自备 Key」"})
		sw.send(map[string]any{"type": "done"})
		return
	}
	if key == "" {
		sw.send(map[string]any{"type": "error", "message": "请先在设置中填写 API Key"})
		sw.send(map[string]any{"type": "done"})
		return
	}

	// 系统提示：技能清单 + 自定义指令 + 长期记忆
	sys := buildSystemPrompt()
	msgs := append([]chatMsg{{Role: "system", Content: sys}}, body.Messages...)

	stepSeq := 0
	for round := 0; round < 12; round++ {
		stepSeq++
		sw.send(map[string]any{"type": "step", "step": map[string]any{
			"stepId": "req" + itoa2(round), "kind": "llm", "title": "请求模型",
			"detail": "第 " + itoa2(round+1) + " 轮 · " + model, "running": true}})
		req, err := chatRequest(base, key, model, temp, msgs, toolDefs(), false)
		if err != nil {
			sw.send(map[string]any{"type": "error", "message": err.Error()})
			break
		}
		resp, err := httpDo(req)
		if err != nil {
			sw.send(map[string]any{"type": "error", "message": err.Error()})
			break
		}
		var out struct {
			Choices []struct {
				Message struct {
					Content   any           `json:"content"`
					ToolCalls []chatToolCall `json:"tool_calls"`
				} `json:"message"`
			} `json:"choices"`
			Error *struct{ Message string `json:"message"` } `json:"error"`
		}
		b, _ := io_ReadAll(resp.Body)
		resp.Body.Close()
		_ = json.Unmarshal(b, &out)
		if out.Error != nil {
			sw.send(map[string]any{"type": "error", "message": out.Error.Message})
			break
		}
		if len(out.Choices) == 0 {
			sw.send(map[string]any{"type": "error", "message": "模型返回为空"})
			break
		}
		m := out.Choices[0].Message
		calls := m.ToolCalls

		if len(calls) == 0 {
			sw.send(map[string]any{"type": "step", "step": map[string]any{
				"stepId": "req" + itoa2(round), "kind": "llm", "title": "模型返回",
				"detail": "第 " + itoa2(round+1) + " 轮 · 直接作答", "running": false}})
			// 流式阶段
			sw.send(map[string]any{"type": "step", "step": map[string]any{
				"stepId": "stream", "kind": "llm", "title": "生成回复", "detail": "流式输出中…", "running": true}})
			req2, _ := chatRequest(base, key, model, temp, append(msgs, chatMsg{Role: "assistant", Content: msgContent(chatMsg{Content: m.Content})}), nil, true)
			streamChat(sw, req2)
			sw.send(map[string]any{"type": "done"})
			return
		}

		sw.send(map[string]any{"type": "step", "step": map[string]any{
			"stepId": "req" + itoa2(round), "kind": "llm", "title": "模型返回",
			"detail": "第 " + itoa2(round+1) + " 轮 · 决定调用 " + itoa2(len(calls)) + " 个工具", "running": false}})

		// assistant（带 tool_calls）入列
		am := chatMsg{Role: "assistant", Content: msgContent(chatMsg{Content: m.Content})}
		am.ToolCalls = calls
		msgs = append(msgs, am)

		for _, tc := range calls {
			var targs map[string]any
			_ = json.Unmarshal([]byte(tc.Function.Arguments), &targs)
			label := toolLabel(tc.Function.Name)
			sw.send(map[string]any{"type": "step", "step": map[string]any{
				"stepId": tc.ID, "kind": "tool", "title": label,
				"detail": truncate(json_Args(targs), 160), "running": true}})
			t0 := time.Now()
			result := execToolGo(tc.Function.Name, targs, sw)
			result = vaultRedact(result)
			sw.send(map[string]any{"type": "step", "step": map[string]any{
				"stepId": tc.ID, "kind": "tool", "title": label,
				"detail": truncate(result, 160), "ms": time.Since(t0).Milliseconds(), "ok": !strings.HasPrefix(result, "错误"), "running": false}})
			msgs = append(msgs, chatMsg{Role: "tool", ToolCallID: tc.ID, Content: result})
		}
	}
	sw.send(map[string]any{"type": "done"})
}

// streamChat：解析 OpenAI SSE 流，转发 chunk
func streamChat(sw sseWriter, req *httpRequest) {
	resp, err := httpDo(req)
	if err != nil {
		sw.send(map[string]any{"type": "error", "message": err.Error()})
		return
	}
	defer resp.Body.Close()
	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 1024*1024), 1024*1024)
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		data := strings.TrimPrefix(line, "data: ")
		if data == "[DONE]" {
			return
		}
		var ev struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
			Usage *struct{ TotalTokens int `json:"total_tokens"` } `json:"usage"`
		}
		if json.Unmarshal([]byte(data), &ev) != nil {
			continue
		}
		if len(ev.Choices) > 0 && ev.Choices[0].Delta.Content != "" {
			sw.send(map[string]any{"type": "chunk", "text": ev.Choices[0].Delta.Content})
		}
		if ev.Usage != nil && ev.Usage.TotalTokens > 0 {
			sw.send(map[string]any{"type": "usage", "usage": map[string]any{"tokens": ev.Usage.TotalTokens}})
		}
	}
}

// ---------- 系统提示 ----------
func buildSystemPrompt() string {
	skills := scanSkills()
	var sb strings.Builder
	sb.WriteString("你是「小鸣AI启动器」的智能助理，专注 Skill 的分享与执行。\n\n## 可用的 Skill：\n")
	for _, s := range skills {
		sb.WriteString("- " + s.Name + "：" + firstNonEmpty(s.WhenToUse, s.Description) + "\n")
	}
	if cfg := loadConfig(); strings.TrimSpace(cfg.CustomInstructions) != "" {
		sb.WriteString("\n【用户自定义指令】\n" + cfg.CustomInstructions + "\n")
	}
	if mem := loadMemory(); mem != "" {
		sb.WriteString("\n【长期记忆（跨会话）】\n" + mem + "\n")
	}
	return sb.String()
}

// ---------- chat:compact ----------
func chatCompact(messages []chatMsg) map[string]any {
	cfg := loadConfig()
	base, key, model, temp := effectiveConfig(cfg)
	if key == "" {
		return map[string]any{"ok": false, "message": "未配置模型"}
	}
	msgs := append([]chatMsg{{Role: "system", Content: "你是对话压缩助手。把下面的对话压缩成一份简洁摘要，保留关键人物、决策、待办事项和重要数字。输出纯文本，不超过 300 字，不要用标题。"}}, messages...)
	req, err := chatRequest(base, key, model, temp, msgs, nil, false)
	if err != nil {
		return map[string]any{"ok": false, "message": err.Error()}
	}
	resp, err := httpDo(req)
	if err != nil {
		return map[string]any{"ok": false, "message": err.Error()}
	}
	defer resp.Body.Close()
	var out struct {
		Choices []struct {
			Message struct{ Content string `json:"content"` } `json:"message"`
		} `json:"choices"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&out)
	if len(out.Choices) > 0 {
		return map[string]any{"ok": true, "summary": out.Choices[0].Message.Content}
	}
	return map[string]any{"ok": false, "message": "压缩失败"}
}

// ---------- 原生工具实现 ----------
func runBash(cmdStr string, timeoutSec int) string {
	if timeoutSec > 300 {
		timeoutSec = 300
	}
	c := exec.Command("bash", "-c", cmdStr)
	c.Dir = ROOT
	var out bytes.Buffer
	c.Stdout = &out
	c.Stderr = &out
	done := make(chan error, 1)
	if err := c.Start(); err != nil {
		return "命令出错：" + err.Error()
	}
	go func() { done <- c.Wait() }()
	select {
	case <-done:
	case <-time.After(time.Duration(timeoutSec) * time.Second):
		_ = c.Process.Kill()
		return "[超时被终止]\n" + truncate(out.String(), 8000)
	}
	return truncate(out.String(), 8000)
}

func workspacePath(p string) string {
	if filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(ROOT, p)
}

func listDir(p string) string {
	if p == "" {
		return "错误：缺少 path 参数"
	}
	entries, err := os.ReadDir(workspacePath(p))
	if err != nil {
		return "错误：" + err.Error()
	}
	var sb strings.Builder
	for _, e := range entries {
		tag := "[文件] "
		if e.IsDir() {
			tag = "[目录] "
		}
		sb.WriteString(tag + filepath.Join(p, e.Name()) + "\n")
	}
	if sb.Len() == 0 {
		return "(空目录)"
	}
	return sb.String()
}

func readFileTrunc(p string, n int) string {
	b, err := os.ReadFile(workspacePath(p))
	if err != nil {
		return "错误：" + err.Error()
	}
	if len(b) > n {
		return string(b[:n]) + "…（截断）"
	}
	return string(b)
}

func writeFile(p, content string) string {
	abs := workspacePath(p)
	_ = os.MkdirAll(filepath.Dir(abs), 0o755)
	if err := os.WriteFile(abs, []byte(content), 0o644); err != nil {
		return "错误：" + err.Error()
	}
	return "已写入 " + abs + "（" + itoa2(len(content)) + " 字符）"
}

func editFile(p, oldText, newText string) string {
	abs := workspacePath(p)
	b, err := os.ReadFile(abs)
	if err != nil {
		return "错误：" + err.Error()
	}
	s := string(b)
	if !strings.Contains(s, oldText) {
		return "错误：oldText 未在文件中找到"
	}
	s = strings.Replace(s, oldText, newText, 1)
	if err := os.WriteFile(abs, []byte(s), 0o644); err != nil {
		return "错误：" + err.Error()
	}
	return "已修改 " + abs
}

func convertDocument(args map[string]any) string {
	src, _ := args["path"].(string)
	to, _ := args["to"].(string)
	if src == "" || to == "" {
		return "错误：缺少 path / to 参数"
	}
	if _, err := os.Stat(src); err != nil {
		return "错误：文件不存在：" + src
	}
	allowed := map[string]bool{"pdf": true, "docx": true, "xlsx": true, "pptx": true, "odt": true, "ods": true, "odp": true, "csv": true, "txt": true, "html": true, "rtf": true}
	if !allowed[strings.ToLower(strings.TrimPrefix(to, "."))] {
		return "错误：不支持的目标格式 " + to
	}
	soffice := "soffice"
	if _, err := exec.LookPath(soffice); err != nil {
		home, _ := os.UserHomeDir()
		cand := filepath.Join(home, "LibreOffice-26", "program", "soffice.exe")
		if _, err2 := os.Stat(cand); err2 == nil {
			soffice = cand
		} else {
			return "错误：未找到 LibreOffice"
		}
	}
	outdir := filepath.Dir(src)
	if v, ok := args["outdir"].(string); ok && v != "" {
		outdir = v
	}
	_ = os.MkdirAll(outdir, 0o755)
	c := exec.Command(soffice, "--headless", "--norestore", "--convert-to", to, "--outdir", outdir, src)
	out, _ := c.CombinedOutput()
	expect := filepath.Join(outdir, strings.TrimSuffix(filepath.Base(src), filepath.Ext(src))+"."+to)
	if _, err2 := os.Stat(expect); err2 == nil {
		return "转换成功：" + expect
	}
	return "转换失败：" + truncate(string(out), 300)
}

var thinkRe = regexp.MustCompile(`(?s)<think>(.*?)</think>`)

func itoa2(n int) string { return strconv.Itoa(n) }
func json_Args(m map[string]any) string {
	b, _ := json.Marshal(m)
	return string(b)
}

var _ = errors.New
