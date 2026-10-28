// agents —— 整合包模式：pi/dsh 本地安装到 runtimes/，hermes/openclaw 系统安装+探测
package main

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type AgentSvc struct {
	Name string `json:"name"`
	Port int    `json:"port"`
	URL  string `json:"url"`
}
type AgentDef struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Zh       string    `json:"zh"`
	Icon     string    `json:"icon"`
	Homepage string    `json:"homepage"`
	Bin      string    `json:"bin"`
	VersionArgs []string `json:"-"`
	InstallWin  string `json:"-"`
	InstallUnix string `json:"-"`
	WinAlt      string `json:"winAlt"`
	Note        string `json:"note"`
	LaunchTui   string `json:"-"`
	Service     *AgentSvc `json:"-"`
	Local       bool      // 是否整合包本地安装（runtimes/<id>）
}

var agentRegistry = []AgentDef{
	{ID: "pi", Name: "Pi Agent", Zh: "pi 编码代理（极简 harness，应用内置内核）", Icon: "🥧",
		Homepage: "https://pi.dev", Bin: "pi", VersionArgs: []string{"--version"},
		InstallWin: "npm install --prefix %RUNTIME_DIR% --ignore-scripts @earendil-works/pi-coding-agent",
		InstallUnix: "npm install --prefix %RUNTIME_DIR% --ignore-scripts @earendil-works/pi-coding-agent",
		Note: "整合包本地安装（runtimes/pi），不污染全局", LaunchTui: "pi", Local: true},
	{ID: "dsh", Name: "DeepSeek Harness", Zh: "dsh（一切皆插件的 agent harness）", Icon: "🐋",
		Homepage: "https://github.com/deepseek-ai/deepseek-harness", Bin: "dsh", VersionArgs: []string{"--version"},
		InstallWin:  "npm install --prefix %RUNTIME_DIR% @deepseek-ai/dsh",
		InstallUnix: "npm install --prefix %RUNTIME_DIR% @deepseek-ai/dsh",
		Note: "整合包本地安装；Web UI 端口 3080", LaunchTui: "dsh",
		Service: &AgentSvc{Name: "Web UI", Port: 3080, URL: "http://127.0.0.1:3080"}, Local: true},
	{ID: "hermes", Name: "Hermes Agent", Zh: "Hermes 自治代理（自我改进，Nous Research）", Icon: "☤",
		Homepage: "https://hermes-agent.nousresearch.com", Bin: "hermes", VersionArgs: []string{"--version"},
		InstallWin:  "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash",
		InstallUnix: "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash",
		WinAlt: "桌面安装包更稳：官网下载 .appinstaller 双击安装",
		Note: "官方安装器只认自家目录（%LOCALAPPDATA%\\hermes），故系统级安装", LaunchTui: "hermes --tui"},
	{ID: "openclaw", Name: "OpenClaw", Zh: "OpenClaw（个人 AI 助理平台，多智能体/多通道）", Icon: "🦞",
		Homepage: "https://openclaw.ai", Bin: "openclaw", VersionArgs: []string{"--version"},
		InstallWin:  "powershell -NoProfile -ExecutionPolicy Bypass -Command \"irm https://openclaw.ai/install.ps1 | iex\"",
		InstallUnix: "curl -fsSL https://openclaw.ai/install.sh | bash",
		Note: "官方安装到 ~/.openclaw；Control UI 端口 18789", LaunchTui: "openclaw",
		Service: &AgentSvc{Name: "Control UI", Port: 18789, URL: "http://127.0.0.1:18789"}},
}

func runtimeBinDir(id string) string { return filepath.Join(runtimesDir(), id) }

// resolveAgentBin：本地 runtimes/<id> 优先，其次系统 PATH
func resolveAgentBin(a AgentDef) string {
	if a.Local {
		if runtime.GOOS == "windows" {
			local := filepath.Join(runtimeBinDir(a.ID), a.Bin+".cmd")
			if _, err := os.Stat(local); err == nil {
				return local
			}
		} else {
			local := filepath.Join(runtimeBinDir(a.ID), "bin", a.Bin)
			if _, err := os.Stat(local); err == nil {
				return local
			}
		}
	}
	return a.Bin
}

func agentRunDetect(a AgentDef) (string, bool) {
	bin := resolveAgentBin(a)
	cmd := exec.Command(bin, a.VersionArgs...)
	if runtime.GOOS == "windows" && bin == a.Bin {
		cmd = exec.Command("cmd", append([]string{"/c", bin}, a.VersionArgs...)...)
	}
	out, err := cmd.Output()
	if err != nil {
		return "", false
	}
	v := strings.TrimSpace(strings.SplitN(string(out), "\r\n", 2)[0])
	v = strings.TrimSpace(strings.SplitN(v, "\n", 2)[0])
	if v == "" {
		return "", false
	}
	if len(v) > 60 {
		v = v[:60] // 版本行过长截断（hermes 带构建信息）
	}
	return v, true
}

func probeTCPPort(port int) bool {
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 700*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func agentsList() []map[string]any {
	out := []map[string]any{}
	for _, a := range agentRegistry {
		if !flavorRuntimeAllowed(a.ID) { // 独立版本：只列本运行时
			continue
		}
		version, installed := agentRunDetect(a)
		svcUp := false
		if installed && a.Service != nil {
			svcUp = probeTCPPort(a.Service.Port)
		}
		m := map[string]any{
			"id": a.ID, "name": a.Name, "zh": a.Zh, "icon": a.Icon,
			"homepage": a.Homepage, "note": a.Note, "winAlt": a.WinAlt,
			"installed": installed, "version": version,
			"local": a.Local, "localDir": runtimeBinDir(a.ID),
		}
		if a.Service != nil {
			m["serviceName"], m["serviceUrl"] = a.Service.Name, a.Service.URL
		}
		m["serviceUp"] = svcUp
		out = append(out, m)
	}
	return out
}

// agentsInstall：异步安装，进度经 broadcastGlobal（与 Node 版事件契约一致）
func agentsInstall(id, proxy string) (bool, string) {
	var a *AgentDef
	for i := range agentRegistry {
		if agentRegistry[i].ID == id {
			a = &agentRegistry[i]
		}
	}
	if a == nil {
		return false, "未知运行时: " + id
	}
	cmdStr := a.InstallUnix
	if runtime.GOOS == "windows" {
		cmdStr = a.InstallWin
	}
	_ = os.MkdirAll(runtimeBinDir(a.ID), 0o755)
	cmdStr = strings.ReplaceAll(cmdStr, "%RUNTIME_DIR%", runtimeBinDir(a.ID))

	go func() {
		broadcastGlobal(map[string]any{"type": "agent-install-log", "id": id, "line": "$ " + cmdStr})
		cmd := exec.Command("bash", "-c", cmdStr)
		cmd.Env = os.Environ()
		if proxy != "" {
			cmd.Env = append(cmd.Env, "HTTP_PROXY="+proxy, "HTTPS_PROXY="+proxy, "NO_PROXY=localhost,127.0.0.1")
		}
		out, err := cmd.CombinedOutput()
		for _, l := range strings.Split(strings.TrimSpace(string(out)), "\n") {
			if l != "" {
				broadcastGlobal(map[string]any{"type": "agent-install-log", "id": id, "line": truncate(l, 400)})
			}
		}
		if err != nil {
			broadcastGlobal(map[string]any{"type": "agent-install-done", "id": id, "ok": false, "error": err.Error()})
			return
		}
		broadcastGlobal(map[string]any{"type": "agent-install-done", "id": id, "ok": true, "error": ""})
	}()
	return true, ""
}

// agentsLaunch：新终端窗口拉起 TUI（本地 runtimes 优先）
func agentsLaunch(id string) (bool, string) {
	var a *AgentDef
	for i := range agentRegistry {
		if agentRegistry[i].ID == id {
			a = &agentRegistry[i]
		}
	}
	if a == nil || a.LaunchTui == "" {
		return false, "该运行时没有可启动的 TUI"
	}
	tui := a.LaunchTui
	if a.Local {
		bin := resolveAgentBin(*a)
		if bin != a.Bin {
			tui = strings.Replace(tui, a.Bin, "\""+bin+"\"", 1)
		}
	}
	var c *exec.Cmd
	if runtime.GOOS == "windows" {
		c = exec.Command("cmd", "/c", "start", a.ID, "cmd", "/k", tui)
	} else {
		c = exec.Command("x-terminal-emulator", "-e", tui)
	}
	if err := c.Start(); err != nil {
		return false, err.Error()
	}
	go func() { _ = c.Wait() }()
	return true, ""
}

func truncate(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + " …"
}
