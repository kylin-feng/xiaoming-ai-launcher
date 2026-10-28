// skills —— 内置技能扫描（skills/）+ 自定义技能（custom-skills.json），与 Node 版数据互通
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

type Skill struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	ZhName      string `json:"zhName"`
	Description string `json:"description"`
	WhenToUse   string `json:"whenToUse"`
	Body        string `json:"body"`
	Category    string `json:"category"`
	Repo        string `json:"repo"`
	Bundled     bool   `json:"bundled"`
	Custom      bool   `json:"custom"`
	Source      string `json:"source"`
}

var fmRe = regexp.MustCompile(`(?s)^---\r?\n(.*?)\r?\n---`)

// 迷你 frontmatter 解析（key: value + key: | 块），与 Node 版行为对齐
func parseFrontmatter(md string) (map[string]string, string) {
	m := fmRe.FindStringSubmatch(md)
	meta := map[string]string{}
	if m == nil {
		return meta, md
	}
	body := md[len(m[0]):]
	var curKey string
	var block []string
	flush := func() {
		if curKey != "" {
			meta[curKey] = strings.TrimSpace(strings.Join(block, "\n"))
		}
		curKey = ""
		block = nil
	}
	for _, line := range strings.Split(m[1], "\n") {
		if curKey != "" && (strings.HasPrefix(line, "  ") || strings.TrimSpace(line) == "") {
			block = append(block, strings.TrimPrefix(line, "  "))
			continue
		}
		flush()
		idx := strings.Index(line, ":")
		if idx <= 0 {
			continue
		}
		k := strings.TrimSpace(line[:idx])
		v := strings.TrimSpace(line[idx+1:])
		if v == "|" || v == ">" {
			curKey = k
			block = []string{}
		} else {
			meta[k] = strings.Trim(v, `"'`)
		}
	}
	flush()
	return meta, strings.TrimSpace(body)
}

func customSkillsFile() string { return filepath.Join(USER_DATA, "custom-skills.json") }

func loadCustomSkills() []map[string]any {
	var list []map[string]any
	b, err := os.ReadFile(customSkillsFile())
	if err == nil {
		_ = json.Unmarshal(b, &list)
	}
	return list
}

func saveCustomSkills(list []map[string]any) {
	b, _ := json.MarshalIndent(list, "", " ")
	_ = os.WriteFile(customSkillsFile(), b, 0o644)
}

// scanBundled：skills/<dir>/SKILL.md；磁盘目录缺失时走内嵌（单 exe 发布模式）
func scanBundled() []Skill {
	var out []Skill
	dir := filepath.Join(ROOT, "skills")
	entries, err := os.ReadDir(dir)
	if err != nil {
		return scanBundledEmbedded()
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		if !flavorSkillAllowed(e.Name()) { // 独立版本：裁掉其他运行时的 agent-* 技能
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, e.Name(), "SKILL.md"))
		if err != nil {
			continue
		}
		out = append(out, parseBundledSkill(e.Name(), string(b))...)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// parseBundledSkill：解析一个内置技能的 SKILL.md（磁盘/内嵌共用）
func parseBundledSkill(id, md string) []Skill {
	meta, body := parseFrontmatter(md)
	name := meta["name"]
	desc := meta["description"]
	if name == "" || desc == "" || body == "" {
		return nil
	}
	return []Skill{{
		ID: "bundled/" + id, Name: name, Description: desc, Body: body,
		WhenToUse: firstNonEmpty(meta["when_to_use"], meta["whenToUse"], desc),
		Category:  meta["category"], Repo: "", Bundled: true,
	}}
}

// scanBundledEmbedded：从内嵌资源读 skills/<dir>/SKILL.md
func scanBundledEmbedded() []Skill {
	var out []Skill
	for _, name := range embeddedList("skills") {
		if !flavorSkillAllowed(name) { // 独立版本：裁掉其他运行时的 agent-* 技能
			continue
		}
		b, ok := embeddedRead("skills/" + name + "/SKILL.md")
		if !ok {
			continue
		}
		out = append(out, parseBundledSkill(name, string(b))...)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

// scanSkills：自定义在前 + 内置在后（与 Node 版 mergeCustomSkills 顺序一致）
func scanSkills() []Skill {
	var out []Skill
	for _, c := range loadCustomSkills() {
		out = append(out, Skill{
			ID: str(c, "id"), Name: str(c, "name"), ZhName: str(c, "zhName"),
			Description: str(c, "description"),
			WhenToUse:   firstNonEmpty(str(c, "whenToUse"), str(c, "description")),
			Body:        str(c, "body"), Category: str(c, "category"),
			Repo: "custom", Custom: true, Source: "custom",
		})
	}
	out = append(out, scanBundled()...)
	return out
}

// skillsSeed：启动时把内置 prompts 种到 userData（对齐 Node seedPrompts）；磁盘缺失走内嵌
func skillsSeed() {
	src := filepath.Join(ROOT, "prompts")
	dst := promptsDir()
	_ = os.MkdirAll(dst, 0o755)

	seedOne := func(name string, content []byte) {
		target := filepath.Join(dst, name)
		if _, err := os.Stat(target); err == nil {
			return
		}
		_ = os.WriteFile(target, content, 0o644)
	}

	if _, err := os.Stat(src); err != nil {
		// 单 exe 发布模式：内嵌 prompts
		for _, name := range embeddedList("prompts") {
			if !strings.HasSuffix(name, ".md") {
				continue
			}
			if b, ok := embeddedRead("prompts/" + name); ok {
				seedOne(name, b)
			}
		}
		return
	}
	entries, _ := os.ReadDir(src)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") {
			continue
		}
		b, _ := os.ReadFile(filepath.Join(src, e.Name()))
		seedOne(e.Name(), b)
	}
}

func str(m map[string]any, k string) string {
	if v, ok := m[k].(string); ok {
		return v
	}
	return ""
}
func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
