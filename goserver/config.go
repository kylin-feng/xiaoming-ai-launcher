// config / memory / prompts —— 与 Node 版 config.json / memory.md 完全互通
package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type SkillsCfg struct {
	FetchFromGithub bool           `json:"fetchFromGithub"`
	Repos           []map[string]any `json:"repos"`
	CacheTtlMs      int64          `json:"cacheTtlMs"`
}
type RelayCfg struct {
	Enabled        bool     `json:"enabled"`
	BaseURL        string   `json:"baseURL"`
	APIKey         string   `json:"apiKey"`
	Model          string   `json:"model"`
	TokensPerPoint int      `json:"tokensPerPoint"`
	InviteCodes    []string `json:"inviteCodes"`
	Activated      bool     `json:"activated"`
	RechargeURL    string   `json:"rechargeUrl"`
}
type FeishuCfg struct {
	AppID     string `json:"appId"`
	AppSecret string `json:"appSecret"`
}
type Config struct {
	Provider          string     `json:"provider"`
	BaseURL           string     `json:"baseURL"`
	APIKey            string     `json:"apiKey"`
	Model             string     `json:"model"`
	Temperature       float64    `json:"temperature"`
	CustomInstructions string    `json:"customInstructions"`
	Mode              string     `json:"mode"`
	Skills            SkillsCfg  `json:"skills"`
	Relay             RelayCfg   `json:"relay"`
	Feishu            FeishuCfg  `json:"feishu"`
}

var defaultConfig = Config{
	Provider: "deepseek", BaseURL: "https://api.deepseek.com",
	Model: "deepseek-flash", Temperature: 0.6,
	Skills: SkillsCfg{Repos: []map[string]any{{"repo": "anthropics/skills", "subDir": "skills"}}, CacheTtlMs: 600000},
}

func configFile() string  { return filepath.Join(USER_DATA, "config.json") }
func memoryFile() string  { return filepath.Join(USER_DATA, "memory.md") }
func promptsDir() string  { return filepath.Join(USER_DATA, "prompts") }
func runtimesDir() string { return filepath.Join(ROOT, "runtimes") }

func relayDefaults() RelayCfg {
	var r RelayCfg
	b, err := os.ReadFile(filepath.Join(ROOT, "relay.default.json"))
	if err == nil {
		_ = json.Unmarshal(b, &r)
	}
	r.Enabled = true
	if r.TokensPerPoint == 0 {
		r.TokensPerPoint = 5000
	}
	return r
}

func loadConfig() Config {
	cfg := defaultConfig
	cfg.Relay = relayDefaults()
	b, err := os.ReadFile(configFile())
	if err == nil {
		_ = json.Unmarshal(b, &cfg) // 字段级覆盖（缺省保留默认）
	}
	return cfg
}

func saveConfig(cfg Config) error {
	_ = os.MkdirAll(USER_DATA, 0o755)
	b, _ := json.MarshalIndent(cfg, "", "  ")
	return os.WriteFile(configFile(), b, 0o644)
}

func effectiveConfig(cfg Config) (baseURL, apiKey, model string, temp float64) {
	if cfg.Relay.Enabled && cfg.Relay.BaseURL != "" && cfg.Relay.APIKey != "" {
		return cfg.Relay.BaseURL, cfg.Relay.APIKey, cfg.Relay.Model, cfg.Temperature
	}
	return cfg.BaseURL, cfg.APIKey, cfg.Model, cfg.Temperature
}

func relayActivated(cfg Config) bool {
	if len(cfg.Relay.InviteCodes) == 0 {
		return true
	}
	return cfg.Relay.Activated
}

// ---------- memory ----------
func loadMemory() string {
	b, err := os.ReadFile(memoryFile())
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
func saveMemory(s string) {
	_ = os.MkdirAll(USER_DATA, 0o755)
	_ = os.WriteFile(memoryFile(), []byte(strings.TrimSpace(s)+"\n"), 0o644)
}

// ---------- prompts ----------
func scanPrompts() []map[string]string {
	var out []map[string]string
	entries, err := os.ReadDir(promptsDir())
	if err != nil {
		return out
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") {
			continue
		}
		b, err := os.ReadFile(filepath.Join(promptsDir(), e.Name()))
		if err != nil {
			continue
		}
		out = append(out, map[string]string{
			"name":    strings.TrimSuffix(e.Name(), ".md"),
			"content": strings.TrimSpace(string(b)),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i]["name"] < out[j]["name"] })
	return out
}
