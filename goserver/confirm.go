// 删除确认跨进程：SSE confirm-request → 浏览器确认 → POST /api/confirm/:id
package main

import (
	"sync"
	"time"
)

var (
	confirmMu    sync.Mutex
	confirmWaiters = map[string]chan bool{}
	confirmSeq   int
)

// confirmViaClient：向全局 SSE 广播确认请求，等待浏览器回传（120s 超时=拒绝）
func confirmViaClient(message string, items []string) bool {
	confirmMu.Lock()
	confirmSeq++
	id := "cf_go_" + time.Now().Format("150405") + "_" + randHex(3)
	ch := make(chan bool, 1)
	confirmWaiters[id] = ch
	confirmMu.Unlock()

	broadcastGlobal(map[string]any{"type": "confirm-request", "id": id, "message": message, "items": items})

	select {
	case ok := <-ch:
		return ok
	case <-time.After(120 * time.Second):
		confirmMu.Lock()
		delete(confirmWaiters, id)
		confirmMu.Unlock()
		return false
	}
}

func resolveConfirm(id string, ok bool) {
	confirmMu.Lock()
	ch, found := confirmWaiters[id]
	if found {
		delete(confirmWaiters, id)
	}
	confirmMu.Unlock()
	if found {
		ch <- ok
	}
}
