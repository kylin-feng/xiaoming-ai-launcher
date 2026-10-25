// invoke —— REST 通道注册表（与 Node 版 server/index.js HANDLERS 契约一致）
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type invokeFn func(args []any) (any, error)

var invokeHandlers map[string]invokeFn

func arg(args []any, i int) string {
	if i < len(args) {
		if s, ok := args[i].(string); ok {
			return s
		}
	}
	return ""
}
func argMap(args []any, i int) map[string]any {
	if i < len(args) {
		if m, ok := args[i].(map[string]any); ok {
			return m
		}
	}
	return map[string]any{}
}

func init() {
	invokeHandlers = map[string]invokeFn{
		// ---- config ----
		"config:get": func([]any) (any, error) {
			return map[string]any{"config": loadConfig(), "providers": providersInfo()}, nil
		},
		"config:set": func(args []any) (any, error) {
			cfg := loadConfig()
			patch := argMap(args, 0)
			applyConfigPatch(&cfg, patch)
			return true, saveConfig(cfg)
		},
		"config:test": func([]any) (any, error) {
			cfg := loadConfig()
			base, key, model, temp := effectiveConfig(cfg)
			if key == "" {
				return map[string]any{"ok": false, "message": "请先填写 API Key"}, nil
			}
			body, _ := json.Marshal(map[string]any{
				"model": model, "temperature": temp,
				"messages": []map[string]string{{"role": "user", "content": "你好"}},
			})
			req, _ := httpNew("POST", base+"/chat/completions", key, body)
			resp, err := httpDo(req)
			if err != nil {
				return map[string]any{"ok": false, "message": err.Error()}, nil
			}
			defer resp.Body.Close()
			var out map[string]any
			_ = json.NewDecoder(resp.Body).Decode(&out)
			if out["choices"] != nil {
				return map[string]any{"ok": true, "message": "连接成功，模型正常响应"}, nil
			}
			return map[string]any{"ok": false, "message": "返回格式异常"}, nil
		},

		// ---- skills ----
		"skills:list":     func([]any) (any, error) { return scanSkills(), nil },
		"skills:refresh":  func([]any) (any, error) { return scanSkills(), nil },
		"skills:source": func([]any) (any, error) {
			return map[string]any{"source": "bundled", "repos": []string{}, "count": len(scanBundled()), "customCount": len(loadCustomSkills())}, nil
		},
		"skills:custom-list": func([]any) (any, error) { return loadCustomSkills(), nil },
		"skills:categories": func([]any) (any, error) {
			set := map[string]bool{}
			for _, s := range scanSkills() {
				if s.Category != "" {
					set[s.Category] = true
				}
			}
			out := []string{}
			for k := range set {
				out = append(out, k)
			}
			return out, nil
		},
		"skills:custom-delete": func(args []any) (any, error) {
			id := arg(args, 0)
			list := loadCustomSkills()
			var next []map[string]any
			found := false
			for _, c := range list {
				if str(c, "id") == id {
					found = true
					continue
				}
				next = append(next, c)
			}
			if !found {
				return map[string]any{"ok": false, "message": "未找到该技能"}, nil
			}
			saveCustomSkills(next)
			broadcastGlobal(map[string]any{"type": "skills-updated", "count": len(scanSkills())})
			return map[string]any{"ok": true}, nil
		},
		"skills:skill-save": func(args []any) (any, error) {
			return sidecarTool("save_skill", args) // 复用 Node 的 custom-skills 校验/落盘
		},
		"skills:local-import": func([]any) (any, error) {
			return map[string]any{"ok": false, "message": "请在弹出的输入框里填写技能文件夹路径"}, nil
		},
		"skills:local-import-path": func(args []any) (any, error) {
			return sidecarToolArgs("import_local_path", arg(args, 0))
		},

		// ---- prompts / memory / mode ----
		"prompts:list": func([]any) (any, error) { return scanPrompts(), nil },
		"memory:get":   func([]any) (any, error) { return loadMemory(), nil },
		"memory:append": func(args []any) (any, error) {
			cur := loadMemory()
			line := strings.TrimSpace(arg(args, 0))
			if line == "" {
				return cur, nil
			}
			if cur != "" {
				cur += "\n" + line
			} else {
				cur = line
			}
			saveMemory(cur)
			return loadMemory(), nil
		},
		"memory:set": func(args []any) (any, error) {
			saveMemory(arg(args, 0))
			return true, nil
		},
		"mode:get": func([]any) (any, error) {
			c := loadConfig()
			if c.Mode == "" {
				return "local", nil
			}
			return c.Mode, nil
		},
		"mode:set": func(args []any) (any, error) {
			cfg := loadConfig()
			cfg.Mode = "local"
			if arg(args, 0) == "pi" {
				cfg.Mode = "pi"
			}
			return cfg.Mode, saveConfig(cfg)
		},

		// ---- relay ----
		"relay:activate": func(args []any) (any, error) {
			cfg := loadConfig()
			if len(cfg.Relay.InviteCodes) == 0 {
				return map[string]any{"ok": true, "message": "无需邀请码，官方算力已开放"}, nil
			}
			code := strings.TrimSpace(arg(args, 0))
			if code == "" {
				return map[string]any{"ok": false, "message": "请输入邀请码"}, nil
			}
			for _, c := range cfg.Relay.InviteCodes {
				if c == code {
					cfg.Relay.Activated = true
					return map[string]any{"ok": true, "message": "激活成功"}, saveConfig(cfg)
				}
			}
			return map[string]any{"ok": false, "message": "邀请码无效"}, nil
		},

		// ---- kb ----
		"kb:status": func([]any) (any, error) {
			dirs := kbResolveDirs(loadConfig())
			idx := kbGetIndex(false)
			return map[string]any{"dirs": dirs, "count": idx.Count, "builtAt": idx.BuiltAt, "stale": false}, nil
		},
		"kb:reindex": func([]any) (any, error) {
			idx := kbGetIndex(true)
			return map[string]any{"ok": true, "count": idx.Count, "dirs": idx.Dirs}, nil
		},

		// ---- vault ----
		"vault:status": func([]any) (any, error) {
			m := vaultStatus()
			if vaultUnlocked() {
				m["entries"] = vaultList()
			}
			return m, nil
		},
		"vault:create": func(args []any) (any, error) {
			if err := vaultCreate(arg(args, 0)); err != nil {
				return map[string]any{"error": err.Error()}, nil
			}
			return map[string]any{"ok": true}, nil
		},
		"vault:unlock": func(args []any) (any, error) {
			if err := vaultUnlock(arg(args, 0)); err != nil {
				return map[string]any{"error": err.Error()}, nil
			}
			return map[string]any{"ok": true}, nil
		},
		"vault:lock": func([]any) (any, error) {
			vaultLock()
			return map[string]any{"ok": true}, nil
		},
		"vault:add": func(args []any) (any, error) {
			m := argMap(args, 0)
			id, err := vaultAdd(str(m, "site"), str(m, "username"), str(m, "password"), str(m, "notes"))
			if err != nil {
				return map[string]any{"error": err.Error()}, nil
			}
			return map[string]any{"ok": true, "id": id, "site": str(m, "site")}, nil
		},
		"vault:get": func(args []any) (any, error) {
			pw, err := vaultGetSecret(arg(args, 0))
			if err != nil {
				return map[string]any{"error": err.Error()}, nil
			}
			return map[string]any{"password": pw}, nil
		},
		"vault:delete": func(args []any) (any, error) {
			ok, err := vaultDelete(arg(args, 0))
			if err != nil {
				return map[string]any{"error": err.Error()}, nil
			}
			return map[string]any{"ok": ok}, nil
		},

		// ---- AI 启动器 ----
		"agents:list": func([]any) (any, error) { return agentsList(), nil },
		"agents:install": func(args []any) (any, error) {
			ok, err := agentsInstall(arg(args, 0), arg(args, 1))
			if err != "" || !ok {
				return map[string]any{"ok": false, "error": err}, nil
			}
			return map[string]any{"ok": true, "started": true}, nil
		},
		"agents:launch": func(args []any) (any, error) {
			ok, err := agentsLaunch(arg(args, 0))
			return map[string]any{"ok": ok, "error": err}, nil
		},

		// ---- 委托 Node sidecar 的通道（浏览器/飞书/本地应用） ----
		"apps:list": func([]any) (any, error) { return sidecarJSON("list_local_apps") },
	}
}

func providersInfo() map[string]any {
	return map[string]any{
		"deepseek": map[string]string{"label": "DeepSeek", "baseURL": "https://api.deepseek.com", "model": "deepseek-flash"},
		"qwen":     map[string]string{"label": "通义千问", "baseURL": "https://dashscope.aliyuncs.com/compatible-mode/v1", "model": "qwen-plus"},
		"openai":   map[string]string{"label": "OpenAI", "baseURL": "https://api.openai.com/v1", "model": "gpt-4o-mini"},
		"custom":   map[string]string{"label": "自定义", "baseURL": "", "model": ""},
	}
}

func applyConfigPatch(cfg *Config, patch map[string]any) {
	b, _ := json.Marshal(patch)
	var flat map[string]any
	_ = json.Unmarshal(b, &flat)
	if v, ok := flat["provider"].(string); ok {
		cfg.Provider = v
	}
	if v, ok := flat["baseURL"].(string); ok {
		cfg.BaseURL = v
	}
	if v, ok := flat["apiKey"].(string); ok && v != "" {
		cfg.APIKey = v
	}
	if v, ok := flat["model"].(string); ok {
		cfg.Model = v
	}
	if v, ok := flat["temperature"].(float64); ok {
		cfg.Temperature = v
	}
	if v, ok := flat["customInstructions"].(string); ok {
		cfg.CustomInstructions = v
	}
	if v, ok := flat["mode"].(string); ok {
		cfg.Mode = v
	}
	if rel, ok := flat["relay"].(map[string]any); ok {
		if v, ok := rel["enabled"].(bool); ok {
			cfg.Relay.Enabled = v
		}
	}
}

// ---------- HTTP 小助手 ----------
func httpNew(method, url, key string, body []byte) (*httpRequest, error) {
	req, err := newRequest(method, url, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("content-type", "application/json")
	if key != "" {
		req.Header.Set("authorization", "Bearer "+key)
	}
	return req, nil
}

// ---------- Node sidecar ----------
// 把 JS 专属工具（浏览器自动化/飞书/本地应用）委托给现有 Node lib，保证 100% 工具平价
func sidecarTool(name string, args []any) (any, error) {
	b, _ := json.Marshal(map[string]any{"tool": name, "args": args})
	return sidecarRun(b)
}
func sidecarToolArgs(name, arg0 string) (any, error) {
	b, _ := json.Marshal(map[string]any{"tool": name, "arg0": arg0})
	return sidecarRun(b)
}
func sidecarJSON(name string) (any, error) {
	b, _ := json.Marshal(map[string]any{"tool": name})
	return sidecarRun(b)
}

func sidecarRun(payload []byte) (any, error) {
	script := filepath.Join(ROOT, "goserver", "sidecar.js")
	if _, err := os.Stat(script); err != nil {
		return nil, errNew("sidecar.js 不存在（需要 Node 才能使用浏览器/飞书等 JS 工具）")
	}
	cmd := exec.Command("node", script)
	cmd.Dir = ROOT
	cmd.Stdin = bytes.NewReader(payload)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return strings.TrimSpace(out.String()), nil // 工具失败也返回文本（与 Node 版行为一致）
	}
	s := strings.TrimSpace(out.String())
	var v any
	if json.Unmarshal([]byte(s), &v) == nil {
		return v, nil
	}
	return s, nil
}

var _ = io.Discard
