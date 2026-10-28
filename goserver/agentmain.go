// agentmain —— 单运行时迷你启动器模式。
// 聚合版 exe（BuildFlavor==""）是完整 Web 应用；分体版通过
//   go build -ldflags "-X main.BuildFlavor=pi" …
// 注入 flavor，双击后只做三件事：探测/安装 → 拉起运行时 → 打开它的界面。
// 与聚合版共用 AGENT_SPECS（命令均来自实测修正：dsh 无 tui profile、
// openclaw 需 gateway run、start 标题必须引号）。
package main

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"time"
)

// BuildFlavor 由构建注入："" / pi / dsh / hermes / openclaw
var BuildFlavor = ""

type agentSpec struct {
	ID, Name, Icon string
	Bin            string // where 探测
	InstallWin     string // 缺失时执行（cmd 串；空 = 引导官网）
	InstallHint    string // 无自动安装时的提示
	LaunchWin      string // start "名" cmd /k <此命令>
	ServiceHost    string // 可选：启动后轮询的 host:port
	ServiceURL     string // 可选：就绪后打开的界面
	Homepage       string
}

var AGENT_SPECS = map[string]agentSpec{
	"pi": {
		ID: "pi", Name: "Pi Agent", Icon: "🥧",
		Bin:         "pi",
		InstallWin:  "npm install -g --ignore-scripts @earendil-works/pi-coding-agent",
		LaunchWin:   "pi",
		Homepage:    "https://pi.dev",
	},
	"dsh": {
		ID: "dsh", Name: "DeepSeek Harness", Icon: "🐋",
		Bin:         "dsh",
		InstallWin:  "npm install -g @deepseek-ai/dsh",
		LaunchWin:   "dsh web",
		ServiceHost: "127.0.0.1:3080",
		ServiceURL:  "http://127.0.0.1:3080",
		Homepage:    "https://github.com/deepseek-ai/deepseek-harness",
	},
	"hermes": {
		ID: "hermes", Name: "Hermes Agent", Icon: "☤",
		Bin:  "hermes",
		InstallHint: "Windows 暂无静默安装：即将打开官网，下载 .appinstaller 双击安装后重试",
		LaunchWin:   "hermes --tui",
		Homepage:    "https://hermes-agent.nousresearch.com",
	},
	"openclaw": {
		ID: "openclaw", Name: "OpenClaw", Icon: "🦞",
		Bin:        "openclaw",
		InstallWin: "powershell -NoProfile -ExecutionPolicy Bypass -Command \"irm https://openclaw.ai/install.ps1 | iex\"",
		LaunchWin:  "openclaw gateway run",
		ServiceHost: "127.0.0.1:18789",
		ServiceURL:  "http://127.0.0.1:18789",
		Homepage:    "https://openclaw.ai",
	},
}

func (s agentSpec) binExists() bool {
	return exec.Command("cmd", "/c", "where", s.Bin).Run() == nil
}

func (s agentSpec) serviceUp() bool {
	if s.ServiceHost == "" {
		return false
	}
	conn, err := net.DialTimeout("tcp", s.ServiceHost, 800*time.Millisecond)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func (s agentSpec) waitForService(max time.Duration) bool {
	if s.ServiceHost == "" {
		return false
	}
	deadline := time.Now().Add(max)
	for time.Now().Before(deadline) {
		if s.serviceUp() {
			return true
		}
		time.Sleep(500 * time.Millisecond)
	}
	return s.serviceUp()
}

// launchConsole：新开可见控制台窗口运行 cmd（start 标题加引号防参数吞噬）
func (s agentSpec) launchConsole() {
	_ = exec.Command("cmd", "/c", "start", "\""+s.Name+"\"", "cmd", "/k", s.LaunchWin).Start()
}

// runLauncherMode：分体版入口。返回进程退出码。
func runLauncherMode() int {
	spec, ok := AGENT_SPECS[BuildFlavor]
	if !ok {
		fmt.Println("未知 BuildFlavor:", BuildFlavor)
		return 2
	}
	fmt.Printf("%s 小鸣启动器 · %s（%s）\n\n", spec.Icon, spec.Name, Version)
	fmt.Println("作者 冯麒鸣 · 微信 Aigc1668888 · 欢迎商务合作\n")

	// 1. 服务已在线 → 直接开界面
	if spec.ServiceHost != "" && spec.serviceUp() {
		fmt.Println("✓ 检测到 " + spec.Name + " 已在运行，直接打开界面…")
		openBrowser(spec.ServiceURL)
		pause()
		return 0
	}

	// 2. 未安装 → 安装
	if !spec.binExists() {
		fmt.Println("· 未检测到 " + sbin(spec) + "，开始安装…")
		if spec.InstallWin == "" {
			fmt.Println("  " + spec.InstallHint)
			openBrowser(spec.Homepage)
			pause()
			return 1
		}
		if npmNeeded(spec.InstallWin) && exec.Command("cmd", "/c", "where", "npm").Run() != nil {
			fmt.Println("  ✗ 此运行时需要 Node.js（npm）。即将打开 nodejs.org，安装 Node 后重新运行本启动器。")
			openBrowser("https://nodejs.org")
			pause()
			return 1
		}
		fmt.Println("  $ " + spec.InstallWin)
		cmd := exec.Command("cmd", "/c", spec.InstallWin)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Run(); err != nil {
			fmt.Println("  ✗ 安装未成功：" + err.Error() + "\n  手动安装指引：" + spec.Homepage)
			pause()
			return 1
		}
		if !spec.binExists() {
			fmt.Println("  ✗ 安装命令完成但仍未探测到 " + sbin(spec) + "，请重开本窗口重试或手动安装：" + spec.Homepage)
			pause()
			return 1
		}
		fmt.Println("  ✓ 安装完成")
	}

	// 3. 拉起
	fmt.Println("· 正在新窗口启动 " + spec.Name + " …")
	spec.launchConsole()

	// 4. 有 Web 界面的等服务就绪再开浏览器
	if spec.ServiceURL != "" {
		fmt.Println("· 等待 " + spec.ServiceURL + " 就绪（最多 90 秒）…")
		if spec.waitForService(90 * time.Second) {
			fmt.Println("✓ 已就绪，打开界面")
			openBrowser(spec.ServiceURL)
		} else {
			fmt.Println("! 等待超时：服务窗口可能仍在启动，稍后手动访问 " + spec.ServiceURL)
		}
	} else {
		fmt.Println("✓ 已在新窗口启动（交互式终端，关闭该窗口即退出）")
	}
	pause()
	return 0
}

func sbin(s agentSpec) string { return s.Bin + " 命令" }

func npmNeeded(installCmd string) bool {
	return len(installCmd) > 3 && installCmd[:3] == "npm"
}

func pause() {
	fmt.Print("\n按回车键退出…")
	_, _ = fmt.Scanln()
}
