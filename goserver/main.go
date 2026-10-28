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
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// Version 由发布构建注入：go build -ldflags "-X main.Version=v0.0.2"
var Version = "dev"

// FlavorFilter 由聚合版构建注入（dsh/pi/hermes/openclaw；空=all）：
// 与 BuildFlavor（迷你启动器模式开关）互不相干。
var FlavorFilter = ""

// flavorRuntimeAllowed：独立版本只放行本运行时（agent 注册表过滤）
func flavorRuntimeAllowed(id string) bool {
	return FlavorFilter == "" || FlavorFilter == "all" || FlavorFilter == id
}

// flavorSkillAllowed：独立版本裁掉其他运行时的 agent-* 技能
func flavorSkillAllowed(dirName string) bool {
	if FlavorFilter == "" || FlavorFilter == "all" {
		return true
	}
	for _, rt := range []string{"pi", "dsh", "hermes", "openclaw"} {
		if dirName == "agent-"+rt {
			return rt == FlavorFilter
		}
	}
	return true
}

var (
	ROOT      string // 项目根（goserver/..）；便携模式 = exe 所在目录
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
	// 便携模式：exe 单独分发（无仓库目录结构）时，ROOT 落在 exe 所在目录，
	// outputs/ 等运行时产出跟着 exe 走；前端/技能走内嵌资源。
	if _, e1 := os.Stat(filepath.Join(ROOT, "skills")); e1 != nil {
		if _, e2 := os.Stat(filepath.Join(ROOT, "web")); e2 != nil {
			if _, e3 := os.Stat(filepath.Join(ROOT, "web-react")); e3 != nil {
				if exeDir := filepath.Dir(exe); exeDir != "" && exeDir != "." {
					ROOT = exeDir
				}
			}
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
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
	".gif": "image/gif", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm",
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
	serveStaticFrom(w, webDir(), rel)
}

// serveStaticFrom：从指定根目录托管静态文件（web 前端 / outputs 产出共用）。
// 磁盘未命中且属于前端资源时，落回内嵌 web-react（单 exe 发布模式）。
func serveStaticFrom(w http.ResponseWriter, base, rel string) {
	abs := filepath.Join(base, filepath.FromSlash(rel))
	data, err := os.ReadFile(abs)
	if err != nil {
		if base == webDir() {
			if b, ok := embeddedRead("web-react/" + rel); ok {
				serveBytes(w, rel, b)
				return
			}
		}
		writeJSON(w, 404, map[string]string{"error": "not found"})
		return
	}
	serveBytes(w, rel, data)
}

func serveBytes(w http.ResponseWriter, rel string, data []byte) {
	mt := mimeTypes[strings.ToLower(filepath.Ext(rel))]
	if mt == "" {
		mt = "application/octet-stream"
	}
	w.Header().Set("content-type", mt)
	w.Header().Set("cache-control", "no-cache")
	_, _ = w.Write(data)
}

// ---------- 入口 ----------
func main() {
	// 分体迷你启动器模式（-ldflags -X main.BuildFlavor=pi 等）：不做 Web 服务
	if BuildFlavor != "" {
		os.Exit(runLauncherMode())
	}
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
		// 运行时产出（outputs/）静态托管：生成的图片/视频在聊天里内联展示
		if strings.HasPrefix(p, "/outputs/") {
			rel := strings.TrimPrefix(p, "/outputs/")
			if rel != "" && !strings.Contains(filepath.Clean(rel), "..") {
				serveStaticFrom(w, filepath.Join(ROOT, "outputs"), rel)
			} else {
				writeJSON(w, 404, map[string]string{"error": "not found"})
			}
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
	log.Printf("小鸣AI启动器 %s · Go 后端 http://%s  （web=%s data=%s）", Version, addr, filepath.Join(ROOT, "web"), USER_DATA)
	log.Printf("作者 冯麒鸣 · 微信 Aigc1668888 · 欢迎商务合作")
	_ = os.MkdirAll(USER_DATA, 0o755)
	vaultInit()
	kbInit()
	skillsSeed()
	// 一键启动：就绪后自动打开默认浏览器（CODEMING_NO_BROWSER=1 可关）
	go func() {
		time.Sleep(500 * time.Millisecond)
		openBrowser("http://" + addr)
	}()
	log.Fatal(http.ListenAndServe(addr, mux))
}

// openBrowser：跨平台拉起默认浏览器（失败静默，服务不受影响）
func openBrowser(url string) {
	if os.Getenv("CODEMING_NO_BROWSER") == "1" {
		return
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("cmd", "/c", "start", "", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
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
