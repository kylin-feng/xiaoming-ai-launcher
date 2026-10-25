// 小鸣AI启动器 · Go 后端
// 前后端分离：静态托管 ../web，REST/SSE 与 Node 版 server/ 契约完全一致（web/api.js 无需改动）
// 设计原则：只用标准库；JS 专属能力（puppeteer 浏览器/飞书 SDK 细节）经 Node sidecar 委托
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

var (
	ROOT      string // 项目根（goserver/..）
	USER_DATA string // 与 Node 版共享的数据目录
	PORT      = envOr("PORT", "5288")
	HOST      = envOr("HOST", "127.0.0.1")
)

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}

func init() {
	exe, _ := os.Executable()
	// go run 时 Executable 在临时目录，用工作目录推算
	wd, _ := os.Getwd()
	if strings.Contains(filepath.ToSlash(exe), "go-build") {
		ROOT = filepath.Dir(wd) // 假定在 goserver/ 里 go run
		if _, err := os.Stat(filepath.Join(ROOT, "web")); err != nil {
			ROOT = wd
		}
	} else {
		ROOT = filepath.Dir(filepath.Dir(exe))
	}
	if _, err := os.Stat(filepath.Join(ROOT, "web")); err != nil {
		ROOT = wd
	}
	home, _ := os.UserHomeDir()
	if p := os.Getenv("CODEMING_HOME"); p != "" {
		USER_DATA = p
	} else {
		USER_DATA = filepath.Join(home, ".codeming")
		if _, err := os.Stat(filepath.Join(home, "AppData", "Roaming", "codeming")); err == nil {
			USER_DATA = filepath.Join(home, "AppData", "Roaming", "codeming")
		}
	}
}

// ---------- SSE 全局事件通道 ----------
var (
	globalMu    sync.Mutex
	globalChans = map[chan string]struct{}{}
)

func broadcastGlobal(v any) {
	b, _ := json.Marshal(v)
	globalMu.Lock()
	defer globalMu.Unlock()
	for ch := range globalChans {
		select {
		case ch <- "data: " + string(b) + "\n\n":
		default: // 慢消费者丢弃
		}
	}
}

// ---------- 工具函数 ----------
func readJSONBody(r *http.Request) map[string]any {
	var m map[string]any
	_ = json.NewDecoder(r.Body).Decode(&m)
	if m == nil {
		m = map[string]any{}
	}
	return m
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("content-type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func sseStart(w http.ResponseWriter) http.Flusher {
	w.Header().Set("content-type", "text/event-stream")
	w.Header().Set("cache-control", "no-cache")
	w.Header().Set("connection", "keep-alive")
	return w.(http.Flusher)
}

type sseWriter struct {
	w http.ResponseWriter
	f http.Flusher
}

func (s sseWriter) send(v any) {
	b, _ := json.Marshal(v)
	fmt.Fprintf(s.w, "data: %s\n\n", b)
	s.f.Flush()
}

// ---------- 静态资源 ----------
var mimeTypes = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8", ".json": "application/json",
	".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
	".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2",
}

// webDir：React 版（web-react/，若已构建）优先，可用 CODEMING_WEB_DIR 覆盖
func webDir() string {
	if d := os.Getenv("CODEMING_WEB_DIR"); d != "" {
		return d
	}
	if _, err := os.Stat(filepath.Join(ROOT, "web-react", "index.html")); err == nil {
		return filepath.Join(ROOT, "web-react")
	}
	return filepath.Join(ROOT, "web")
}

func serveStatic(w http.ResponseWriter, rel string) {
	abs := filepath.Join(webDir(), filepath.FromSlash(rel))
	data, err := os.ReadFile(abs)
	if err != nil {
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	mt := mimeTypes[strings.ToLower(filepath.Ext(abs))]
	if mt == "" {
		mt = "application/octet-stream"
	}
	w.Header().Set("content-type", mt)
	w.Header().Set("cache-control", "no-cache")
	_, _ = w.Write(data)
}

// ---------- 入口 ----------
func main() {
	mux := http.NewServeMux()

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if p == "/" || p == "/index.html" {
			serveStatic(w, "index.html")
			return
		}
		if strings.HasPrefix(p, "/api/") {
			apiRouter(w, r)
			return
		}
		// web/ 下相对路径（防穿越）
		clean := filepath.Clean(p)
		if !strings.Contains(clean, "..") {
			serveStatic(w, strings.TrimPrefix(clean, "/"))
			return
		}
		writeJSON(w, 404, map[string]string{"error": "not found"})
	})

	addr := HOST + ":" + PORT
	log.Printf("小鸣AI启动器 · Go 后端 http://%s  （web=%s data=%s）", addr, filepath.Join(ROOT, "web"), USER_DATA)
	_ = os.MkdirAll(USER_DATA, 0o755)
	vaultInit()
	kbInit()
	skillsSeed()
	log.Fatal(http.ListenAndServe(addr, mux))
}

// ---------- API 路由 ----------
func apiRouter(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	switch {
	case p == "/api/health":
		writeJSON(w, 200, map[string]any{"ok": true, "arch": "go-server"})

	case p == "/api/invoke" && r.Method == "POST":
		body := readJSONBody(r)
		ch, _ := body["ch"].(string)
		args, _ := body["args"].([]any)
		fn, ok := invokeHandlers[ch]
		if !ok {
			writeJSON(w, 404, map[string]string{"error": "未知 channel: " + ch})
			return
		}
		res, err := fn(args)
		if err != nil {
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		if res == nil {
			res = true
		}
		writeJSON(w, 200, res)

	case p == "/api/chat" && r.Method == "POST":
		handleChat(w, r, false)
	case p == "/api/pi-chat" && r.Method == "POST":
		handleChatPi(w, r)
	case p == "/api/chat/stop" && r.Method == "POST":
		chatAbort()
		writeJSON(w, 200, map[string]bool{"ok": true})
	case strings.HasPrefix(p, "/api/confirm/") && r.Method == "POST":
		id := strings.TrimPrefix(p, "/api/confirm/")
		body := readJSONBody(r)
		okV, _ := body["ok"].(bool)
		resolveConfirm(id, okV)
		writeJSON(w, 200, map[string]bool{"ok": true})

	case p == "/api/events" && r.Method == "GET":
		f := sseStart(w)
		ch := make(chan string, 64)
		globalMu.Lock()
		globalChans[ch] = struct{}{}
		globalMu.Unlock()
		fmt.Fprint(w, "data: {\"type\":\"hello\"}\n\n")
		f.Flush()
		defer func() {
			globalMu.Lock()
			delete(globalChans, ch)
			globalMu.Unlock()
		}()
		for msg := range ch {
			fmt.Fprint(w, msg)
			f.Flush()
		}

	default:
		writeJSON(w, 404, map[string]string{"error": "no route"})
	}
}
