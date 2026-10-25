import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { renderMarkdown } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { AppConfig, Conversation, StepInfo } from '@/types';
import { Check, ChevronUp, Copy, Download, Loader2, X } from 'lucide-react';

interface Props {
  conv: Conversation;
  streaming: boolean;
  activeSkills: string[];
  onRemoveSkill: (n: string) => void;
  onSend: (t: string) => void;
  onStop: () => void;
  onClear: () => void;
  onRename: (title: string) => void;
  config: AppConfig;
}

const COMMANDS = [
  { cmd: '/clear', desc: '清空当前对话' },
  { cmd: '/memory', desc: '查看长期记忆' },
  { cmd: '/export', desc: '导出对话为 Markdown' },
  { cmd: '/rename', desc: '重命名对话' },
  { cmd: '/agents', desc: '重新探测 AI 运行时' },
];

export default function Chat(p: Props) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const [atIdx, setAtIdx] = useState(0);
  const [slashIdx, setSlashIdx] = useState(0);
  const [memoryView, setMemoryView] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [p.conv.messages]);

  // @ 技能匹配
  const atMatch = useMemo(() => {
    const m = input.match(/@([^\s@]{0,20})$/);
    return m ? m[1] : null;
  }, [input]);
  const atSkills = useMemo(() => {
    if (atMatch === null) return [];
    const all: { id: string; name: string; description: string }[] = (window as any).__xmSkills || [];
    return all.filter((s) => (s.name + s.description).toLowerCase().includes(atMatch!.toLowerCase())).slice(0, 6);
  }, [atMatch]);

  // / 命令匹配（仅在开头）
  const slashMatch = useMemo(() => {
    if (!input.startsWith('/') || /[\s\n]/.test(input.slice(1))) return null;
    return input.slice(1).toLowerCase();
  }, [input]);
  const slashCmds = useMemo(() => {
    if (slashMatch === null) return [];
    return COMMANDS.filter((c) => c.cmd.slice(1).startsWith(slashMatch));
  }, [slashMatch]);

  function activateSkill(name: string) {
    setInput((v) => v.replace(/@([^\s@]*)$/, ''));
    document.dispatchEvent(new CustomEvent('xm-skill-activate', { detail: name }));
  }

  function exportConv() {
    const text = p.conv.messages
      .map((m) => (m.role === 'user' ? '## 🧑 我\n\n' : '## 🤖 小鸣\n\n') + m.content)
      .join('\n\n---\n\n');
    const blob = new Blob(['# ' + (p.conv.title || '对话') + '\n\n' + text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (p.conv.title || '对话') + '.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  async function runCommand(cmd: string) {
    setInput('');
    if (cmd === '/clear') {
      if (confirm('清空当前对话？')) p.onClear();
    } else if (cmd === '/export') {
      exportConv();
    } else if (cmd === '/rename') {
      const t = prompt('重命名对话', p.conv.title);
      if (t?.trim()) p.onRename(t.trim());
    } else if (cmd === '/memory') {
      const { api } = await import('@/lib/api');
      setMemoryView(await api.getMemory());
    } else if (cmd === '/agents') {
      document.dispatchEvent(new CustomEvent('xm-refresh-agents'));
    }
  }

  function send() {
    const t = input.trim();
    if (!t || p.streaming) return;
    // 命令直接执行
    if (t.startsWith('/') && !t.includes(' ')) {
      const hit = COMMANDS.find((c) => c.cmd === t);
      if (hit) {
        runCommand(t);
        return;
      }
    }
    setInput('');
    p.onSend(t);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // IME 输入法组合期间不触发（中文输入关键修复）
    if (e.nativeEvent.isComposing || composingRef.current) return;

    if (atSkills.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAtIdx((i) => (i + 1) % atSkills.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAtIdx((i) => (i - 1 + atSkills.length) % atSkills.length); return; }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        activateSkill(atSkills[atIdx].name);
        return;
      }
    }
    if (slashCmds.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashCmds.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashCmds.length) % slashCmds.length); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runCommand(slashCmds[slashIdx].cmd); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      {/* 顶栏 */}
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <span
          className="cursor-text truncate text-sm font-medium"
          onDoubleClick={() => {
            const t = prompt('重命名对话', p.conv.title);
            if (t?.trim()) p.onRename(t.trim());
          }}
          title="双击重命名"
        >
          {p.conv.title || '新对话'}
        </span>
        <Badge variant="secondary" className="ml-auto text-[10px]">
          {p.config.relay?.enabled ? '官方算力' : '自备 Key'} · {p.config.model || '未配置'}
        </Badge>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={exportConv} title="导出 Markdown">
          <Download className="h-3.5 w-3.5" />
        </Button>
      </header>

      {/* 记忆查看弹层 */}
      {memoryView !== null && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50" onClick={() => setMemoryView(null)}>
          <div className="max-h-[70vh] w-[500px] overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-sm font-semibold">长期记忆</h3>
            <pre className="whitespace-pre-wrap text-xs text-muted-foreground">{memoryView || '（空）'}</pre>
            <Button size="sm" className="mt-4" onClick={() => setMemoryView(null)}>关闭</Button>
          </div>
        </div>
      )}

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          {p.conv.messages.length === 0 && (
            <div className="flex flex-col items-center pt-20 text-muted-foreground">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground">鸣</div>
              <div className="text-lg font-semibold text-foreground">小鸣AI启动器</div>
              <div className="mt-1 text-sm">左侧点技能 · @选技能 · /命令 · 让四家 agent 帮你干活</div>
            </div>
          )}
          {p.conv.messages.map((m, i) => (
            <div key={i} className={cn('flex gap-3', m.role === 'user' && 'justify-end')}>
              {m.role === 'assistant' && (
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">鸣</div>
              )}
              <div className="group relative min-w-0 max-w-[85%] space-y-2">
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
                  <>
                    <div
                      className="prose-chat text-sm leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }}
                    />
                    <button
                      className="absolute -right-8 top-0 hidden text-muted-foreground hover:text-foreground group-hover:block"
                      title="复制"
                      onClick={() => {
                        navigator.clipboard.writeText(m.content);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1200);
                      }}
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </>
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
            {/* / 命令菜单 */}
            {slashCmds.length > 0 && (
              <Popup>
                <div className="px-2 py-1 text-[10px] text-muted-foreground">命令（↑↓ 选择 · Enter 执行）</div>
                {slashCmds.map((c, i) => (
                  <div
                    key={c.cmd}
                    className={cn('cursor-pointer rounded-lg px-2 py-1.5 text-xs', i === slashIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); runCommand(c.cmd); }}
                  >
                    <b className="text-primary">{c.cmd}</b> <span className="text-muted-foreground">{c.desc}</span>
                  </div>
                ))}
              </Popup>
            )}
            {/* @ 技能菜单 */}
            {atSkills.length > 0 && slashCmds.length === 0 && (
              <Popup>
                <div className="px-2 py-1 text-[10px] text-muted-foreground">技能（↑↓ 选择 · Enter 激活）</div>
                {atSkills.map((s, i) => (
                  <div
                    key={s.id}
                    className={cn('cursor-pointer rounded-lg px-2 py-1.5 text-xs', i === atIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); activateSkill(s.name); }}
                  >
                    <b>{s.name}</b> <span className="text-muted-foreground">{s.description.slice(0, 40)}</span>
                  </div>
                ))}
              </Popup>
            )}
            <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 focus-within:ring-1 focus-within:ring-ring">
              <textarea
                value={input}
                rows={1}
                placeholder="输入消息（@选技能 · /命令 · Shift+回车换行）"
                className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                onCompositionStart={() => (composingRef.current = true)}
                onCompositionEnd={() => (composingRef.current = false)}
              />
              {p.streaming ? (
                <Button size="sm" variant="destructive" onClick={p.onStop}>停止</Button>
              ) : (
                <Button size="sm" onClick={send} disabled={!input.trim()}>发送</Button>
              )}
            </div>
          </div>
          <div className="mt-1 text-center text-[10px] text-muted-foreground">对话经本地后端处理 · 密码占位符注入永不上行</div>
        </div>
      </div>
    </main>
  );
}

function Popup({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl border bg-card p-1 shadow-lg">
      {children}
    </div>
  );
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
              <span className={cn('w-4 text-center text-muted-foreground', (s.kind === 'error' || s.ok === false) && 'text-destructive')}>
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
