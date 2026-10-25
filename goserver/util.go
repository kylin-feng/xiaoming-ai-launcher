// 杂项助手
package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
)

func errNew(msg string) error { return errors.New(msg) }

func stringsReplaceAll(s, old, new string) string { return strings.ReplaceAll(s, old, new) }

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
