import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { renderMarkdown } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AppConfig, Conversation, StepInfo } from '@/types';
import { Check, ChevronUp, Loader2, X } from 'lucide-react';

interface Props {
  conv: Conversation;
  streaming: boolean;
  activeSkills: string[];
  onRemoveSkill: (n: string) => void;
  onSend: (t: string) => void;
  onStop: () => void;
  config: AppConfig;
}

export default function Chat(p: Props) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [p.conv.messages]);

  // @ 技能选择器
  const [atIdx, setAtIdx] = useState(0);
  const atMatch = (() => {
    const m = input.match(/@([^\s@]{0,20})$/);
    return m ? m[1] : null;
  })();
  const atSkills = atMatch === null ? [] : skillsFromGlobal().filter((s) => (s.name + s.description).toLowerCase().includes(atMatch!.toLowerCase())).slice(0, 6);

  function send() {
    const t = input.trim();
    if (!t || p.streaming) return;
    setInput('');
    p.onSend(t);
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      {/* 顶栏 */}
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <span className="truncate text-sm font-medium">{p.conv.title || '新对话'}</span>
        <Badge variant="secondary" className="ml-auto text-[10px]">
          {p.config.relay?.enabled ? '官方算力' : '自备 Key'} · {p.config.model || '未配置'}
        </Badge>
      </header>

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          {p.conv.messages.length === 0 && (
            <div className="flex flex-col items-center pt-20 text-muted-foreground">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">鸣</div>
              <div className="text-lg font-semibold text-foreground">小鸣AI启动器</div>
              <div className="mt-1 text-sm">左侧点技能激活 · @选技能 · 让四家 agent 帮你干活</div>
            </div>
          )}
          {p.conv.messages.map((m, i) => (
            <div key={i} className={cn('flex gap-3', m.role === 'user' && 'justify-end')}>
              {m.role === 'assistant' && (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">鸣</div>
              )}
              <div className="min-w-0 max-w-[85%] space-y-2">
                {m.skills?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {m.skills.map((s, j) => (
                      <Badge key={j} variant="outline" className="text-[10px] text-primary">技能：{s}</Badge>
                    ))}
                  </div>
                ) : null}
                {m.steps?.length ? <ProcessBlock steps={m.steps} done={!(i === p.conv.messages.length - 1 && p.streaming)} /> : null}
                {m.role === 'user' ? (
                  <div className="rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">{m.content}</div>
                ) : m.content ? (
                  <div
                    className="prose-chat text-sm leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                  />
                ) : i === p.conv.messages.length - 1 && p.streaming ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> 工作中…
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 输入区 */}
      <div className="border-t px-4 py-3">
        <div className="mx-auto max-w-3xl">
          {p.activeSkills.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {p.activeSkills.map((n) => (
                <Badge key={n} variant="default" className="gap-1 text-[11px]">
                  {n}
                  <button onClick={() => p.onRemoveSkill(n)}><X className="h-3 w-3" /></button>
                </Badge>
              ))}
            </div>
          )}
          <div className="relative">
            {atSkills.length > 0 && (
              <div className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border bg-popover bg-card p-1 shadow-lg">
                <div className="px-2 py-1 text-[10px] text-muted-foreground">技能（↑↓ 选择 · Enter 激活）</div>
                {atSkills.map((s, i) => (
                  <div
                    key={s.id}
                    className={cn('cursor-pointer rounded-lg px-2 py-1.5 text-xs', i === atIdx && 'bg-accent')}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setInput((v) => v.replace(/@([^\s@]*)$/, ''));
                      // 激活：与 Sidebar 共享 activeSkills —— 经由全局事件简化
                      window.dispatchEvent(new CustomEvent('xm-activate-skill', { detail: s.name }));
                    }}
                  >
                    <b>{s.name}</b> <span className="text-muted-foreground">{s.description.slice(0, 40)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 focus-within:ring-1 focus-within:ring-ring">
              <textarea
                ref={taRef}
                value={input}
                rows={1}
                placeholder="输入消息（@选技能 · Shift+回车换行）"
                className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (atSkills.length && e.key === 'ArrowDown') { e.preventDefault(); setAtIdx((i) => (i + 1) % atSkills.length); return; }
                  if (atSkills.length && e.key === 'ArrowUp') { e.preventDefault(); setAtIdx((i) => (i - 1 + atSkills.length) % atSkills.length); return; }
                  if (atSkills.length && e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const s = atSkills[atIdx];
                    setInput((v) => v.replace(/@([^\s@]*)$/, ''));
                    window.dispatchEvent(new CustomEvent('xm-activate-skill', { detail: s.name }));
                    return;
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              {p.streaming ? (
                <Button size="sm" variant="destructive" onClick={p.onStop}>停止</Button>
              ) : (
                <Button size="sm" onClick={send} disabled={!input.trim()}>发送</Button>
              )}
            </div>
          </div>
          <div className="mt-1 text-center text-[10px] text-muted-foreground">对话内容经本地后端处理 · 密码经占位符注入永不上行</div>
        </div>
      </div>
    </main>
  );
}

// 技能列表从 window 共享（App 加载后挂载）
declare global {
  interface Window { __xmSkills?: { id: string; name: string; description: string }[] }
}
function skillsFromGlobal() {
  return window.__xmSkills || [];
}

// ---------- 智谱/dsh 风格过程块 ----------
const stepIcons: Record<string, string> = {
  llm: '✦', tool: '◆', bash: '❯', browser: '⌗', skill: '✧', memory: '◈',
  thinking: '…', stderr: '⚠', info: '·', user: '●', done: '✓', error: '✕',
};

function ProcessBlock({ steps, done }: { steps: StepInfo[]; done: boolean }) {
  const [open, setOpen] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [done]);

  return (
    <div className="rounded-xl border bg-muted/40 text-xs">
      <button className="flex w-full items-center gap-2 px-3 py-2" onClick={() => setOpen(!open)}>
        {done ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" />
        ) : (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        )}
        <span className="font-medium">{done ? '已完成 · 用时 ' + Math.max(1, secs) + 's' : '正在工作 ' + secs + 's'}</span>
        <span className="text-muted-foreground">{steps.length} 步</span>
        <ChevronUp className={cn('ml-auto h-3.5 w-3.5 text-muted-foreground transition-transform', open ? '' : 'rotate-180')} />
      </button>
      {(open || !done) && (
        <div className="max-h-56 space-y-0.5 overflow-y-auto border-t px-3 py-2">
          {steps.map((s, i) => (
            <div key={i} className="flex items-start gap-2 rounded px-1 py-0.5 hover:bg-accent/40">
              <span className={cn('w-4 text-center text-muted-foreground', s.kind === 'error' || s.ok === false ? 'text-destructive' : '')}>
                {s.running ? <Loader2 className="mx-auto h-3 w-3 animate-spin" /> : stepIcons[s.kind || 'info'] || '·'}
              </span>
              <span className="shrink-0 font-medium">{s.title}</span>
              {s.detail ? <span className="min-w-0 flex-1 truncate text-muted-foreground" title={s.detail}>{s.detail}</span> : null}
              {s.ms != null && !s.running ? <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{s.ms}ms</span> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
