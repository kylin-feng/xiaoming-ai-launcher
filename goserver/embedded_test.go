package main

import (
	"os"
	"path/filepath"
	"testing"
)

// TestEmbeddedReadSlash：验证 Windows 反斜杠路径能命中内嵌资源（曾因 embed.FS 只认 / 而 404）
func TestEmbeddedReadSlash(t *testing.T) {
	// 找到真实资产名
	entries, err := os.ReadDir(filepath.Join("embedded", "web-react", "assets"))
	if err != nil || len(entries) == 0 {
		t.Skip("embedded/ 未填充（开发模式），跳过")
	}
	name := entries[0].Name()
	cases := []string{
		"web-react/assets/" + name,
		"web-react\\assets\\" + name, // Windows filepath.Clean 产物
	}
	for _, c := range cases {
		if b, ok := embeddedRead(c); !ok || len(b) == 0 {
			t.Errorf("embeddedRead(%q) 失败（ok=%v len=%d）", c, ok, len(b))
		} else {
			t.Logf("embeddedRead(%q) ✓ %d 字节", c, len(b))
		}
	}
	// 技能
	if b, ok := embeddedRead("skills\\agent-pi\\SKILL.md"); !ok {
		// 目录名可能不同，扫一个
		dirs := embeddedList("skills")
		if len(dirs) == 0 {
			t.Errorf("内嵌技能列表为空")
		} else if b2, ok2 := embeddedRead("skills/" + dirs[0] + "/SKILL.md"); !ok2 || len(b2) == 0 {
			t.Errorf("内嵌技能 %s 读取失败", dirs[0])
		} else {
			t.Logf("内嵌技能 %s ✓ %d 字节", dirs[0], len(b2))
		}
	} else {
		t.Logf("内嵌技能 agent-pi ✓ %d 字节", len(b))
	}
}
