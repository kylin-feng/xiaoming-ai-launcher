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

// 聊天流（SSE），abort 支持；employeeId 可选（数字员工模式）
export async function streamChat(
  messages: { role: string; content: string }[],
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
  employeeId?: string,
) {
  const { FLAVOR } = await import('@/flavor');
  // pi 版：聊天直驱 pi RPC（pi 自身无 UI，本应用就是它的 UI）
  if (FLAVOR.id === 'pi') return streamFetch('/api/pi-chat', { messages, employeeId }, onEvent, signal);
  // hermes 版：直驱 hermes -z（经 multi-chat 单 agent 通道，历史压缩进 prompt）
  if (FLAVOR.id === 'hermes') return streamHermes(messages, onEvent, signal);
  return streamFetch('/api/chat', { messages, employeeId }, onEvent, signal);
}

async function streamFetch(
  url: string,
  body: unknown,
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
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

// hermes 版适配：hermes -z 单发无会话态，把近期历史压缩进 prompt 直驱；
// multi-chat 事件映射为聊天事件（chunk/done/error），对话流 UI 无感复用。
async function streamHermes(
  messages: { role: string; content: string }[],
  onEvent: (e: ChatEvent) => void,
  signal?: AbortSignal,
) {
  const hist = messages.slice(-6, -1).map((m) => (m.role === 'user' ? '用户' : '助手') + '：' + m.content.slice(0, 300)).join('\n');
  const last = messages[messages.length - 1];
  const prompt = (messages.length > 1 ? '【对话上下文】\n' + hist + '\n\n【回答当前问题】\n' : '') + (last ? last.content : '');
  let sawChunk = false;
  await streamMultiChat(['hermes'], prompt, (ev) => {
    if (ev.type === 'chunk' && ev.text) { sawChunk = true; onEvent({ type: 'chunk', text: ev.text }); }
    else if (ev.type === 'done' && ev.ok === false && !sawChunk) onEvent({ type: 'error', message: ev.error || 'hermes 执行失败（检查其模型配置/Key 权限）' });
    else if (ev.type === 'all-done') onEvent({ type: 'done' });
  }, signal);
}

export function stopChat() {
  return fetch('/api/chat/stop', { method: 'POST' }).catch(() => {});
}

// 后端能力探测：不支持的能力前端隐藏入口（Go 便携版无多智能体/插件/员工路由）
export interface Capabilities { multiChat?: boolean; plugins?: boolean; employees?: boolean; arch?: string }
export async function getCapabilities(): Promise<Capabilities> {
  try {
    const res = await fetch('/api/capabilities');
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

// 多智能体同问（SSE）：start/chunk/done/all-done，事件带 agent 标识
export interface MultiChatEvent {
  type: 'start' | 'chunk' | 'done' | 'all-done';
  agent?: string;
  text?: string;
  ok?: boolean;
  ms?: number;
  error?: string;
}
export async function streamMultiChat(
  agents: string[],
  prompt: string,
  onEvent: (e: MultiChatEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch('/api/multi-chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agents, prompt }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error('multi-chat 请求失败 HTTP ' + res.status);
  const reader = res.body.getReader();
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

// outputs 产物内联展示：聊天文本里出现的本地产出媒体文件（Windows 绝对路径 / 完整 URL / /outputs 相对路径）
// 统一改写为可访问的 /outputs/... 并渲染成内联 <img>/<video>，避免聊天里只看到一个文件路径
const MEDIA_EXT = 'png|jpe?g|gif|webp|bmp|svg|mp4|webm|mov';
const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
// lookbehind 排除已处于链接/HTML 属性/URL 中段的路径（如 ![](...) 、 src="..." 、 :5188/outputs/...），避免二次包裹
const DRIVE_PATH_RE = new RegExp(String.raw`(?<![(="'）A-Za-z])[A-Za-z]:[\\/](?:[^\s'"<>()[\]]*[\\/])?outputs[\\/]([\w\-./\\]+\.(?:${MEDIA_EXT}))`, 'gi');
const FULL_URL_RE = new RegExp(String.raw`(?<![(="'）])https?://[^\s'"<>()[\]]*/outputs/([\w\-./]+\.(?:${MEDIA_EXT}))`, 'gi');
const REL_URL_RE = new RegExp(String.raw`(?<![(="'）\w:./\\-])/outputs/([\w\-./]+\.(?:${MEDIA_EXT}))`, 'gi');

export function renderMarkdown(text: string): string {
  const inlined = (text || '')
    .replace(DRIVE_PATH_RE, (_m, rel: string) => '/outputs/' + rel.replace(/\\/g, '/'))
    .replace(FULL_URL_RE, '/outputs/$1')
    .replace(REL_URL_RE, (m, rel: string) =>
      IMG_EXT_RE.test(m)
        ? `![产出](/outputs/${rel})`
        : `<video src="/outputs/${rel}" controls playsinline></video>`);
  return marked.parse(inlined) as string;
}
