// vault —— 个人密码库（AES-256-GCM + scrypt），与 Node 版 ~/.skill-tavern-vault.json 密文互通
package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"golang.org/x/crypto/scrypt"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type vaultEntry struct {
	ID       string `json:"id"`
	Site     string `json:"site"`
	Username string `json:"username"`
	Password string `json:"password"`
	Notes    string `json:"notes"`
	UpdatedAt string `json:"updatedAt"`
}
type vaultFile struct {
	Version  int    `json:"version"`
	KDF      string `json:"kdf"`
	Salt     string `json:"salt"`
	IV       string `json:"iv"`
	AuthTag  string `json:"authTag"`
	CT       string `json:"ct"`
}

type vaultMeta struct {
	ID       string `json:"id"`
	Site     string `json:"site"`
	Username string `json:"username"`
	Notes    string `json:"notes"`
	UpdatedAt string `json:"updatedAt"`
}

var (
	vaultMu       sync.Mutex
	vaultPath     string
	vKey          []byte
	vSalt         string
	vEntries      []vaultEntry
	vLastUse      time.Time
	vAutoLock     = 10 * time.Minute
)

func vaultInit() {
	home, _ := os.UserHomeDir()
	vaultPath = filepath.Join(home, ".skill-tavern-vault.json")
}

func vaultExists() bool {
	_, err := os.Stat(vaultPath)
	return err == nil
}

func vaultUnlocked() bool {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if vKey == nil {
		return false
	}
	if time.Since(vLastUse) > vAutoLock {
		vKey, vSalt, vEntries = nil, "", nil
		return false
	}
	return true
}

func vaultDerive(master, saltB64 string) ([]byte, error) {
	salt, _ := base64.StdEncoding.DecodeString(saltB64)
	return scrypt.Key([]byte(master), salt, 16384, 8, 1, 32)
}

func vaultSaveLocked() error {
	plain, _ := json.Marshal(vEntries)
	iv := make([]byte, 12)
	_, _ = rand.Read(iv)
	block, _ := aes.NewCipher(vKey)
	gcm, _ := cipher.NewGCM(block)
	ct := gcm.Seal(nil, iv, plain, nil)
	vf := vaultFile{Version: 1, KDF: "scrypt-N16384", Salt: vSalt,
		IV: base64.StdEncoding.EncodeToString(iv),
		AuthTag: base64.StdEncoding.EncodeToString(ct[len(ct)-16:]),
		CT: base64.StdEncoding.EncodeToString(ct[:len(ct)-16])}
	b, _ := json.MarshalIndent(vf, "", "  ")
	return os.WriteFile(vaultPath, b, 0o644)
}

func vaultCreate(master string) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if vaultExists() {
		return errNew("密码库已存在（用主密码解锁即可）")
	}
	if len(master) < 6 {
		return errNew("主密码至少 6 位")
	}
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	vSalt = base64.StdEncoding.EncodeToString(salt)
	key, err := vaultDerive(master, vSalt)
	if err != nil {
		return err
	}
	vKey, vEntries, vLastUse = key, []vaultEntry{}, time.Now()
	return vaultSaveLocked()
}

func vaultUnlock(master string) error {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	b, err := os.ReadFile(vaultPath)
	if err != nil {
		return errNew("密码库文件不存在")
	}
	var vf vaultFile
	if json.Unmarshal(b, &vf) != nil {
		return errNew("密码库文件损坏")
	}
	key, err := vaultDerive(master, vf.Salt)
	if err != nil {
		return err
	}
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	iv, _ := base64.StdEncoding.DecodeString(vf.IV)
	ct, _ := base64.StdEncoding.DecodeString(vf.CT)
	tag, _ := base64.StdEncoding.DecodeString(vf.AuthTag)
	plain, err := gcm.Open(nil, iv, append(ct, tag...), nil)
	if err != nil {
		return errNew("主密码不正确")
	}
	vKey, vSalt, vLastUse = key, vf.Salt, time.Now()
	return json.Unmarshal(plain, &vEntries)
}

func vaultLock() {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	vKey, vSalt, vEntries = nil, "", nil
}

func vaultList() []vaultMeta {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	vLastUse = time.Now()
	out := make([]vaultMeta, 0, len(vEntries))
	for _, e := range vEntries {
		out = append(out, vaultMeta{ID: e.ID, Site: e.Site, Username: e.Username, Notes: e.Notes, UpdatedAt: e.UpdatedAt})
	}
	return out
}

func vaultAdd(site, username, password, notes string) (string, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if vKey == nil {
		return "", errNew("密码库未解锁：请到 设置 → 密码库 输入主密码解锁")
	}
	id := randHex(6)
	e := vaultEntry{ID: id, Site: site, Username: username, Password: password, Notes: notes, UpdatedAt: time.Now().Format(time.RFC3339)}
	vEntries = append(vEntries, e)
	vLastUse = time.Now()
	return id, vaultSaveLocked()
}

func vaultGetSecret(id string) (string, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if vKey == nil {
		return "", errNew("密码库未解锁")
	}
	for _, e := range vEntries {
		if e.ID == id {
			vLastUse = time.Now()
			return e.Password, nil
		}
	}
	return "", errNew("密码条目不存在: " + id)
}

func vaultDelete(id string) (bool, error) {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	if vKey == nil {
		return false, errNew("密码库未解锁")
	}
	var next []vaultEntry
	deleted := false
	for _, e := range vEntries {
		if e.ID == id {
			deleted = true
			continue
		}
		next = append(next, e)
	}
	if deleted {
		vEntries = next
		vLastUse = time.Now()
		return true, vaultSaveLocked()
	}
	return false, nil
}

// vaultRedact —— 中央脱敏：任何文本进模型前替换已知密码
func vaultRedact(text string) string {
	vaultMu.Lock()
	defer vaultMu.Unlock()
	for _, e := range vEntries {
		if len(e.Password) >= 4 {
			text = stringsReplaceAll(text, e.Password, "***")
		}
	}
	return text
}

func vaultStatus() map[string]any {
	return map[string]any{"exists": vaultExists(), "unlocked": vaultUnlocked()}
}
