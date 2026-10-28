// 发布包内嵌资源：单 exe 分发时前端/技能/提示词全部打进二进制。
// embedded/ 目录由构建脚本（scripts/build-win.js）在编译前填充；
// 开发模式（go run）下只有占位文件，各使用方自动落回磁盘目录。
package main

import (
	"embed"
	"path"
	"strings"
)

//go:embed all:embedded
var embeddedFS embed.FS

// embeddedRead：按正斜杠相对路径读内嵌文件（rel 如 "web-react/index.html"）。
// Windows 的 filepath.Clean 会把 / 换成 \ 且保留前导分隔符（"\assets\x.js"），
// 拼接还可能产生 "//"；embed.FS 只认干净的 / 路径，用 path.Clean 一次归一。
func embeddedRead(rel string) ([]byte, bool) {
	rel = path.Clean(strings.ReplaceAll(rel, "\\", "/"))
	b, err := embeddedFS.ReadFile("embedded/" + rel)
	return b, err == nil
}

// embeddedList：列内嵌某目录的一级条目名（dir 如 "skills"、"prompts"）
func embeddedList(dir string) []string {
	entries, err := embeddedFS.ReadDir("embedded/" + dir)
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(entries))
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return out
}
