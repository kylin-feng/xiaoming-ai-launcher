// kb —— 个人文件库（索引 + ripgrep 全文），与 Node 版 kb-index.json 互通
package main

import (
	"strconv"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

type kbFile struct {
	P string `json:"p"`
	S int64  `json:"s"`
	M int64  `json:"m"`
}
type kbIndex struct {
	BuiltAt int64    `json:"builtAt"`
	Dirs    []string `json:"dirs"`
	Count   int      `json:"count"`
	Files   []kbFile `json:"files"`
}

var (
	kbMu       sync.Mutex
	kbIdx      *kbIndex
	kbTextExts = map[string]bool{".md": true, ".txt": true, ".csv": true, ".json": true, ".log": true, ".yml": true, ".yaml": true, ".docx": true, ".pdf": true, ".canvas": true, ".html": true}
	kbSkipDirs = map[string]bool{".obsidian": true, ".cache": true, ".git": true, ".trash": true, "node_modules": true, ".baiducloud": true}
)

func kbIndexFile() string { return filepath.Join(USER_DATA, "kb-index.json") }

func kbAutoDirs() []string {
	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, "Desktop", "麒鸣知识库", "BaiduSyncdisk"),
		filepath.Join(home, "Desktop", "麒鸣知识库"),
	}
	for _, c := range candidates {
		if st, err := os.Stat(c); err == nil && st.IsDir() {
			return []string{c}
		}
	}
	return nil
}

func kbResolveDirs(cfg Config) []string {
	dirs := kbAutoDirs()
	// config.kb.dirs 覆盖（读取原始 JSON 里的 kb 段）
	var raw map[string]any
	if b, err := os.ReadFile(configFile()); err == nil {
		_ = json.Unmarshal(b, &raw)
		if kb, ok := raw["kb"].(map[string]any); ok {
			if arr, ok := kb["dirs"].([]any); ok && len(arr) > 0 {
				dirs = nil
				for _, v := range arr {
					if s, ok := v.(string); ok {
						if st, err := os.Stat(s); err == nil && st.IsDir() {
							dirs = append(dirs, s)
						}
					}
				}
			}
		}
	}
	return dirs
}

func kbWalk(dir string, out *[]kbFile) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if len(*out) >= 50000 {
			return
		}
		name := e.Name()
		if kbSkipDirs[name] || strings.HasPrefix(name, ".") {
			continue
		}
		full := filepath.Join(dir, name)
		if e.IsDir() {
			kbWalk(full, out)
			continue
		}
		if !kbTextExts[strings.ToLower(filepath.Ext(name))] {
			continue
		}
		if st, err := os.Stat(full); err == nil {
			*out = append(*out, kbFile{P: full, S: st.Size(), M: st.ModTime().Unix()})
		}
	}
}

func kbBuild(dirs []string) *kbIndex {
	var files []kbFile
	for _, d := range dirs {
		kbWalk(d, &files)
	}
	idx := &kbIndex{BuiltAt: time.Now().UnixMilli(), Dirs: dirs, Count: len(files), Files: files}
	b, _ := json.Marshal(idx)
	_ = os.MkdirAll(USER_DATA, 0o755)
	_ = os.WriteFile(kbIndexFile(), b, 0o644)
	return idx
}

func kbGetIndex(force bool) *kbIndex {
	kbMu.Lock()
	defer kbMu.Unlock()
	dirs := kbResolveDirs(loadConfig())
	if len(dirs) == 0 {
		return &kbIndex{}
	}
	if !force {
		if kbIdx != nil && kbIdx.Count > 0 && equalDirs(kbIdx.Dirs, dirs) && time.Now().UnixMilli()-kbIdx.BuiltAt < 10*60*1000 {
			return kbIdx
		}
		b, err := os.ReadFile(kbIndexFile())
		if err == nil {
			var idx kbIndex
			if json.Unmarshal(b, &idx) == nil && equalDirs(idx.Dirs, dirs) && idx.Count > 0 && time.Now().UnixMilli()-idx.BuiltAt < 10*60*1000 {
				kbIdx = &idx
				return kbIdx
			}
		}
	}
	kbIdx = kbBuild(dirs)
	return kbIdx
}

func equalDirs(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// kbSearch：文件名（首个词）+ ripgrep 内容命中
func kbSearch(query string) string {
	q := strings.TrimSpace(query)
	if q == "" {
		return "错误：缺少 query 参数"
	}
	idx := kbGetIndex(false)
	if idx.Count == 0 {
		return "个人文件库为空或未配置。"
	}
	first := strings.Fields(q)[0]
	type nameHit struct {
		f    kbFile
		score int
	}
	var names []nameHit
	for _, f := range idx.Files {
		base := strings.ToLower(filepath.Base(f.P))
		full := strings.ToLower(f.P)
		var sc int
		if strings.Contains(base, strings.ToLower(first)) {
			sc = 2
		} else if strings.Contains(full, strings.ToLower(first)) {
			sc = 1
		}
		if sc > 0 {
			names = append(names, nameHit{f, sc})
		}
		if len(names) > 60 {
			break
		}
	}
	sort.Slice(names, func(i, j int) bool { return names[i].score > names[j].score || names[i].f.M > names[j].f.M })

	var sb strings.Builder
	sb.WriteString("【文件库检索：" + q + "】（共索引 " + strconv.Itoa(idx.Count) + " 个文件）\n\n")
	if len(names) > 0 {
		sb.WriteString("■ 文件名命中：\n")
		for i, n := range names {
			if i >= 20 {
				break
			}
			sb.WriteString("- " + n.f.P + "\n")
		}
		sb.WriteString("\n")
	}
	if hits := rgSearch(idx.Dirs, q); len(hits) > 0 {
		sb.WriteString("■ 内容命中：\n")
		for _, h := range hits {
			sb.WriteString("- " + h + "\n")
		}
	}
	if len(names) == 0 && len(rgSearch(idx.Dirs, q)) == 0 {
		sb.WriteString("（无命中。可换关键词；多词用 | 连接做 OR）\n")
	}
	sb.WriteString("\n提示：docx/pdf 只能搜文件名，读内容先用 convert_document 转成 txt/md。")
	return sb.String()
}

func rgSearch(dirs []string, q string) []string {
	args := []string{"-n", "-m", "2", "-M", "200", "--max-filesize", "2M", "--no-messages", "--no-heading",
		"-g", "*.md", "-g", "*.txt", "-g", "*.csv", "-e", q}
	for _, d := range dirs {
		args = append(args, d)
	}
	cmd := exec.Command("rg", args...)
	out, err := cmd.Output()
	if err != nil && len(out) == 0 {
		return nil
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	var hits []string
	for i, l := range lines {
		if l == "" || i >= 20 {
			break
		}
		hits = append(hits, truncate(l, 200))
	}
	return hits
}

func kbInit() { go kbGetIndex(false) }
