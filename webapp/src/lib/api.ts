// 统一 API 客户端：与后端（Node/Go）唯一契约，等价旧版 web/api.js
const invoke = (ch: string, ...args: unknown[]) =>
  fetch('/api/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ch, args }),
  }).then((r) => r.json());

export const api = {
  invoke,
  getConfig: () => invoke('config:get'),
  setConfig: (cfg: unknown) => invoke('config:set', cfg),
  testConnection: () => invoke('config:test'),
  getSkills: () => invoke('skills:list'),
  refreshSkills: () => invoke('skills:refresh'),
  getMemory: () => invoke('memory:get'),
  setMemory: (c: string) => invoke('memory:set', c),
  getMode: () => invoke('mode:get'),
  setMode: (m: string) => invoke('mode:set', m),
  activateRelay: (code: string) => invoke('relay:activate', code),
  kbStatus: () => invoke('kb:status'),
  kbReindex: () => invoke('kb:reindex'),
  vaultStatus: () => invoke('vault:status'),
  vaultCreate: (m: string) => invoke('vault:create', m),
  vaultUnlock: (m: string) => invoke('vault:unlock', m),
  vaultLock: () => invoke('vault:lock'),
  vaultAdd: (e: unknown) => invoke('vault:add', e),
  vaultGet: (id: string) => invoke('vault:get', id),
  vaultDelete: (id: string) => invoke('vault:delete', id),
  listAgents: () => invoke('agents:list'),
  installAgent: (id: string, proxy = '') => invoke('agents:install', id, proxy),
  launchAgent: (id: string) => invoke('agents:launch', id),
  getFeishu: () => invoke('feishu:get'),
  saveFeishu: (c: unknown) => invoke('feishu:save', c),
  unbindFeishu: () => invoke('feishu:unbind'),
  testFeishu: (c?: unknown) => invoke('feishu:test', c),
};

export type ChatEvent =
  | { type: 'chunk'; text: string }
  | { type: 'skill'; name: string }
  | { type: 'memory'; content: string }
  | { type: 'step'; step: StepEvent }
  | { type: 'usage'; usage: { tokens: number; points?: number; relayEnabled?: boolean } }
  | { type: 'done' }
  | { type: 'stopped' }
  | { type: 'error'; message: string };

export interface StepEvent {
  stepId?: string;
  kind?: string;
  title?: string;
  detail?: string;
  ms?: number;
  ok?: boolean;
  running?: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  steps?: StepEvent[];
  skills?: string[];
}

// 聊天流（SSE），abort 支持
export async function streamChat(
  messages: { role: string; content: string }[],
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal,
  });
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      try {
        onEvent(JSON.parse(line.slice(6)));
      } catch {
        /* ignore */
      }
    }
  }
}

export function stopChat() {
  return fetch('/api/chat/stop', { method: 'POST' }).catch(() => {});
}

// 全局事件（技能更新/安装进度/删除确认）经 EventSource
export function connectEvents(handlers: {
  onSkillsUpdated?: (n: number) => void;
  onAgentInstall?: (e: any) => void;
  onConfirm?: (e: any) => void;
}) {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    let evt: any;
    try {
      evt = JSON.parse(e.data);
    } catch {
      return;
    }
    if (evt.type === 'skills-updated') handlers.onSkillsUpdated?.(evt.count);
    else if (evt.type === 'agent-install-log' || evt.type === 'agent-install-done') handlers.onAgentInstall?.(evt);
    else if (evt.type === 'confirm-request') {
      const items: string[] = evt.items || [];
      const ok = window.confirm(
        evt.message + '\n\n' + (items.slice(0, 30).join('\n') || '(见上)') + '\n\n【确定=允许 / 取消=拒绝】',
      );
      fetch('/api/confirm/' + evt.id, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ok }),
      }).catch(() => {});
      handlers.onConfirm?.(evt);
    }
  };
  return es;
}

import { marked } from 'marked';
marked.use({ gfm: true, breaks: true });
export function renderMarkdown(text: string): string {
  return marked.parse(text || '') as string;
}
