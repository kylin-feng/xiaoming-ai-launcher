// pi 模式：PiRpcClient（JSONL stdio）事件流 → SSE，对齐 Node 版 pi 接线
package main

import (
	"bufio"
	"encoding/json"
	"os"
	"net/http"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const piOutputRules = "【输出要求，最高优先级】回答务必简洁，直接给结论和必要信息，不要铺垫、寒暄、复述问题或长篇大论；全程禁止使用任何 emoji 或表情/图形图标，只用纯文字。凡需要图标/logo 的场合一律用线条风格 SVG 绘制（stroke 描边、viewBox 24x24、stroke-width 1.6、圆头圆角、单色 currentColor），严禁文字 logo（名字首字母图标）、严禁 emoji、严禁位图。" +
	"【执行准则】自主执行不要审批：直接动手做完，不要反问。遇到问题自己换工具、换参数、换思路多轮尝试。" +
	"【唯一例外：删除必须确认】删除文件或目录前必须先向用户确认。"

func piBin() (string, bool) {
	if v := os.Getenv("PI_BIN"); v != "" {
		if _, err := os.Stat(v); err == nil {
			return v, true
		}
	}
	// 整合包 runtimes/pi 优先
	if runtime.GOOS == "windows" {
		local := filepath.Join(runtimesDir(), "pi", "pi.cmd")
		if _, err := os.Stat(local); err == nil {
			return local, true
		}
	}
	if p, err := exec.LookPath("pi"); err == nil {
		return p, true
	}
	return "", false
}

func handleChatPi(w http.ResponseWriter, r *http.Request) {
	var body struct{ Messages []chatMsg `json:"messages"` }
	_ = json.NewDecoder(r.Body).Decode(&body)
	raw := ""
	if len(body.Messages) > 0 && body.Messages[len(body.Messages)-1].Role == "user" {
		raw = msgContent(body.Messages[len(body.Messages)-1])
	}

	bin, ok := piBin()
	if !ok {
		f := sseStart(w)
		sw := sseWriter{w, f}
		sw.send(map[string]any{"type": "error", "message": "未找到 pi（可在 AI 启动器安装）"})
		sw.send(map[string]any{"type": "done"})
		return
	}
	ext := filepath.Join(ROOT, "pi-extension", "codeming-provider.js")
	cfg := loadConfig()
	base, key, model, _ := effectiveConfig(cfg)

	f := sseStart(w)
	sw := sseWriter{w, f}

	args := []string{"--mode", "rpc", "--no-session", "--provider", "codeming", "-e", ext}
	if key != "" {
		args = append(args, "--api-key", key)
	}
	if model != "" {
		args = append(args, "--model", "codeming/"+model)
	}
	cmd := exec.Command(bin, args...)
	cmd.Env = append(os.Environ(),
		"OPENAI_BASE_URL="+base, "OPENAI_API_KEY="+key, "OPENAI_MODEL="+model)
	stdin, _ := cmd.StdinPipe()
	stdout, _ := cmd.StdoutPipe()
	if err := cmd.Start(); err != nil {
		sw.send(map[string]any{"type": "error", "message": "启动 pi 失败：" + err.Error()})
		sw.send(map[string]any{"type": "done"})
		return
	}
	go func() { _ = cmd.Wait() }()

	settled := make(chan struct{}, 2)
	go func() {
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 1024*1024), 1024*1024)
		for sc.Scan() {
			var ev map[string]any
			if json.Unmarshal(sc.Bytes(), &ev) != nil {
				continue
			}
			t, _ := ev["type"].(string)
			switch t {
			case "message_update":
				ame, _ := ev["assistantMessageEvent"].(map[string]any)
				if ame == nil {
					continue
				}
				switch ame["type"] {
				case "text_delta":
					if d, ok := ame["delta"].(string); ok {
						sw.send(map[string]any{"type": "chunk", "text": d})
					}
				case "thinking_delta":
					if d, ok := ame["delta"].(string); ok {
						sw.send(map[string]any{"type": "step", "step": map[string]any{"kind": "thinking", "title": "思考中", "detail": truncate(d, 80)}})
					}
				}
				if u, ok := ev["usage"].(map[string]any); ok {
					if tt, ok := u["totalTokens"].(float64); ok && tt > 0 {
						sw.send(map[string]any{"type": "usage", "usage": map[string]any{"tokens": int(tt)}})
					}
				}
			case "tool_execution_start":
				name, _ := ev["toolName"].(string)
				id, _ := ev["toolCallId"].(string)
				if id == "" {
					id = "pi" + time.Now().Format("150405.000")
				}
				sw.send(map[string]any{"type": "skill", "name": name})
				sw.send(map[string]any{"type": "step", "step": map[string]any{
					"stepId": id, "kind": "tool", "title": toolLabel(name), "detail": truncate(json_Args(map[string]any{"args": ev["args"]}), 120), "running": true}})
			case "tool_execution_end":
				name, _ := ev["toolName"].(string)
				id, _ := ev["toolCallId"].(string)
				isErr, _ := ev["isError"].(bool)
				detail := json_Args(map[string]any{"r": ev["result"]})
				if s, ok := ev["result"].(string); ok {
					detail = s
				}
				sw.send(map[string]any{"type": "step", "step": map[string]any{
					"stepId": id, "kind": "tool", "title": toolLabel(name), "detail": truncate(detail, 160), "ok": !isErr, "running": false}})
			case "agent_end", "agent_settled":
				settled <- struct{}{}
			}
		}
	}()

	msg := raw
	if raw != "" {
		msg = piOutputRules + "\n\n" + raw
	}
	_, _ = stdin.Write([]byte(jsonMust(map[string]any{"type": "prompt", "message": msg, "id": "r1"}) + "\n"))

	select {
	case <-settled:
	case <-time.After(10 * time.Minute):
	}
	_ = cmd.Process.Kill()
	sw.send(map[string]any{"type": "done"})
}

func jsonMust(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

var _ = strings.TrimSpace
