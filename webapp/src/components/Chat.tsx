import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { renderMarkdown, api } from '@/lib/api';
import { cn, relTime } from '@/lib/utils';
import type { AppConfig, Conversation, StepInfo } from '@/types';
import {
  ArrowUp, Bot, Check, ChevronDown, Clock, Code2, Copy, Cpu, Download,
  FileText, Image, Loader2, Mic, Plus, Search, Settings,
  Sparkles, Terminal, Trash2, Zap,
} from 'lucide-react';

interface Props {
  conv: Conversation;
  convs: Conversation[];
  streaming: boolean;
  activeSkills: string[];
  onRemoveSkill: (n: string) => void;
  onSend: (t: string) => void;
  onStop: () => void;
  onClear: () => void;
  onRename: (t: string) => void;
  onOpenSettings: () => void;
  onSelectConv: (id: string) => void;
  onNewConv: () => void;
  onDeleteConv: (id: string) => void;
  config: AppConfig;
}

const COMMANDS = [
  { cmd: '/clear', desc: '清空对话', icon: <Trash2 className="h-3 w-3" /> },
  { cmd: '/export', desc: '导出 Markdown', icon: <Download className="h-3 w-3" /> },
  { cmd: '/rename', desc: '重命名对话', icon: <FileText className="h-3 w-3" /> },
  { cmd: '/memory', desc: '查看记忆', icon: <Clock className="h-3 w-3" /> },
];

export default function Chat(p: Props) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const [atIdx, setAtIdx] = useState(0);
  const [slashIdx] = useState(0);
  const [memoryView, setMemoryView] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showSkills, setShowSkills] = useState(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [p.conv.messages]);

  const atMatch = useMemo(() => {
    const m = input.match(/@([^\s@]{0,20})$/);
    return m ? m[1] : null;
  }, [input]);
  const atSkills = useMemo(() => {
    if (atMatch === null) return [];
    const all: { id: string; name: string; description: string }[] = (window as any).__xmSkills || [];
    return all.filter((s) => (s.name + s.description).toLowerCase().includes(atMatch!.toLowerCase())).slice(0, 6);
  }, [atMatch]);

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
      .map((m) => (m.role === 'user' ? '## User\n\n' : '## Assistant\n\n') + m.content)
      .join('\n\n---\n\n');
    const blob = new Blob(['# ' + (p.conv.title || 'Conversation') + '\n\n' + text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (p.conv.title || 'conversation') + '.md';
    a.click();
  }

  async function runCommand(cmd: string) {
    setInput('');
    if (cmd === '/clear') { if (confirm('Clear this conversation?')) p.onClear(); }
    else if (cmd === '/export') exportConv();
    else if (cmd === '/rename') {
      const t = prompt('Rename', p.conv.title);
      if (t?.trim()) p.onRename(t.trim());
    } else if (cmd === '/memory') setMemoryView(await api.getMemory());
  }

  function send() {
    const t = input.trim();
    if (!t || p.streaming) return;
    if (t.startsWith('/') && !t.includes(' ')) {
      const hit = COMMANDS.find((c) => c.cmd === t);
      if (hit) { runCommand(t); return; }
    }
    setInput('');
    p.onSend(t);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing || composingRef.current) return;
    if (atSkills.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAtIdx((i) => (i + 1) % atSkills.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAtIdx((i) => (i - 1 + atSkills.length) % atSkills.length); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); activateSkill(atSkills[atIdx].name); return; }
    }
    if (slashCmds.length) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runCommand(slashCmds[slashIdx].cmd); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      {/* 顶栏 */}
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 shadow-sm">
          <Zap className="h-3.5 w-3.5 text-primary-foreground" />
        </div>
        {/* 对话历史 */}
        <div className="relative">
          <button
            className="flex items-center gap-1 text-sm font-medium text-foreground/90 hover:text-foreground"
            onClick={() => { setShowHistory(!showHistory); setShowSkills(false); }}
          >
            <span className="max-w-40 truncate">{p.conv.title || 'New Chat'}</span>
            <ChevronDown className="h-3 w-3 text-muted-foreground" />
          </button>
          {showHistory && (
            <HistoryPanel convs={p.convs} curId={p.conv.id}
              onSelect={(id) => { p.onSelectConv(id); setShowHistory(false); }}
              onNew={() => { p.onNewConv(); setShowHistory(false); }}
              onDelete={p.onDeleteConv} onClose={() => setShowHistory(false)} />
          )}
        </div>
        {/* 技能 */}
        <div className="relative">
          <button
            className={cn('tool-btn', showSkills && 'active')}
            onClick={() => { setShowSkills(!showSkills); setShowHistory(false); }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Skills</span>
          </button>
          {showSkills && (
            <SkillsPanel onActivate={(n) => { activateSkill(n); setShowSkills(false); }} onClose={() => setShowSkills(false)} />
          )}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <Badge variant="secondary" className="gap-1 text-[10px] font-normal">
            <Cpu className="h-3 w-3" />
            {p.config.model?.split('-').slice(0, 2).join('-') || 'Setup'}
          </Badge>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={exportConv} title="Export">
            <Download className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={p.onOpenSettings} title="Settings">
            <Settings className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* 记忆弹层 */}
      {memoryView !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setMemoryView(null)}>
          <div className="shadow-pop max-h-[70vh] w-[520px] overflow-y-auto rounded-xl border bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-muted-foreground" />Memory
            </h3>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{memoryView || '(empty)'}</pre>
            <Button size="sm" variant="outline" className="mt-4" onClick={() => setMemoryView(null)}>Close</Button>
          </div>
        </div>
      )}

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {p.conv.messages.length === 0 && <EmptyState onPick={(t) => setInput(t)} />}
          {p.conv.messages.map((m, i) => (
            <MessageItem key={i} m={m} isLast={i === p.conv.messages.length - 1} streaming={p.streaming}
              copied={copied} setCopied={setCopied} />
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 输入区 */}
      <div className="border-t px-4 pb-5 pt-4">
        <div className="mx-auto max-w-3xl">
          {p.activeSkills.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {p.activeSkills.map((n) => (
                <Badge key={n} className="gap-1 text-[11px]">
                  <Sparkles className="h-3 w-3" />
                  {n}
                  <button onClick={() => p.onRemoveSkill(n)}><Trash2 className="h-2.5 w-2.5" /></button>
                </Badge>
              ))}
            </div>
          )}
          <div className="relative">
            {/* 弹出菜单 */}
            {slashCmds.length > 0 && (
              <div className="shadow-pop absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl border bg-card p-1.5">
                {slashCmds.map((c, i) => (
                  <div key={c.cmd} className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs', i === slashIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); runCommand(c.cmd); }}>
                    <span className="text-primary">{c.icon}</span>
                    <span className="font-medium text-foreground">{c.cmd}</span>
                    <span className="text-muted-foreground">{c.desc}</span>
                  </div>
                ))}
              </div>
            )}
            {atSkills.length > 0 && slashCmds.length === 0 && (
              <div className="shadow-pop absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl border bg-card p-1.5">
                <div className="px-3 py-1 text-[10px] text-muted-foreground">Skills (↑↓ Enter to activate)</div>
                {atSkills.map((s, i) => (
                  <div key={s.id} className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs', i === atIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); activateSkill(s.name); }}>
                    <Sparkles className="h-3 w-3 text-primary" />
                    <span className="font-medium">{s.name}</span>
                    <span className="truncate text-muted-foreground">{s.description.slice(0, 40)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* 输入框 */}
            <div className="shadow-card input-glow rounded-2xl border bg-card">
              <textarea
                value={input}
                rows={2}
                placeholder="Describe your task..."
                className="w-full resize-none bg-transparent px-4 pt-3.5 text-sm outline-none placeholder:text-muted-foreground/60"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                onCompositionStart={() => (composingRef.current = true)}
                onCompositionEnd={() => (composingRef.current = false)}
                style={{ maxHeight: '160px' }}
              />
              {/* 工具栏 */}
              <div className="flex items-center gap-0.5 px-3 pb-2.5 pt-1">
                <button className="tool-btn" onClick={() => setInput((v) => v + '@')} title="Skills">
                  <Sparkles className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('/')} title="Commands">
                  <Terminal className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => p.onOpenSettings()} title="AI Agents">
                  <Bot className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('Search my knowledge base for ')} title="Search KB">
                  <Search className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('Draw a ')} title="Generate Image">
                  <Image className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('Speak with my voice: ')} title="TTS">
                  <Mic className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('Every day at 9am ')} title="Schedule">
                  <Clock className="h-3.5 w-3.5" />
                </button>
                <button className="tool-btn" onClick={() => setInput('Convert ')} title="Document">
                  <FileText className="h-3.5 w-3.5" />
                </button>
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-[10px] text-muted-foreground/60">Shift+Enter</span>
                  {p.streaming ? (
                    <Button size="sm" variant="destructive" className="h-8 gap-1.5 rounded-xl px-4" onClick={p.onStop}>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />Stop
                    </Button>
                  ) : (
                    <Button size="sm" className="h-8 gap-1.5 rounded-xl px-4" onClick={send} disabled={!input.trim()}>
                      <ArrowUp className="h-3.5 w-3.5" />Send
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

// ---------- 消息条 ----------
function MessageItem({ m, isLast, streaming, copied, setCopied }: {
  m: Conversation['messages'][number]; isLast: boolean; streaming: boolean;
  copied: boolean; setCopied: (v: boolean) => void;
}) {
  if (m.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-sm">
          {m.content}
        </div>
      </div>
    );
  }
  return (
    <div className="group flex gap-3">
      <div className="shadow-sm mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70">
        <Zap className="h-3 w-3 text-primary-foreground" />
      </div>
      <div className="min-w-0 max-w-[82%] space-y-2">
        {m.skills?.length ? (
          <div className="flex flex-wrap gap-1">
            {m.skills.map((s, j) => (
              <Badge key={j} variant="outline" className="gap-1 text-[10px]">
                <Sparkles className="h-2.5 w-2.5 text-primary" />{s}
              </Badge>
            ))}
          </div>
        ) : null}
        {m.steps?.length ? <ProcessBlock steps={m.steps} done={!isLast || !streaming} /> : null}
        {m.content ? (
          <>
            <div className="prose-chat text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />
            <button
              className="absolute -right-8 top-0 hidden text-muted-foreground/50 hover:text-muted-foreground group-hover:block"
              onClick={() => { navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </>
        ) : isLast && streaming ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            <span>Working...</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---------- 空状态 ----------
function EmptyState({ onPick }: { onPick: (t: string) => void }) {
  const items = [
    { icon: <Search className="h-4 w-4" />, label: 'Search knowledge base', text: 'Search my knowledge base for AI notes' },
    { icon: <Image className="h-4 w-4" />, label: 'Generate image', text: 'Draw a cyberpunk city at night' },
    { icon: <Code2 className="h-4 w-4" />, label: 'Code with pi', text: 'Use pi to write a TODO app' },
    { icon: <Mic className="h-4 w-4" />, label: 'Voice clone', text: 'Speak with my voice: Hello, I am Xiaoming' },
    { icon: <Clock className="h-4 w-4" />, label: 'Schedule task', text: 'Every day at 9am, research and write a daily report' },
    { icon: <FileText className="h-4 w-4" />, label: 'Convert document', text: 'Convert C:/tmp/demo.docx to PDF' },
  ];
  return (
    <div className="flex flex-col items-center pt-20">
      <div className="shadow-pop mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-primary to-primary/60">
        <Zap className="h-7 w-7 text-primary-foreground" />
      </div>
      <div className="bg-gradient-to-r from-foreground to-foreground/60 bg-clip-text text-2xl font-bold tracking-tight text-transparent">
        Xiaoming AI Launcher
      </div>
      <div className="mt-2 text-sm text-muted-foreground">
        40 tools · @skills · /commands · one sentence to get things done
      </div>
      <div className="mt-10 grid w-full max-w-lg grid-cols-2 gap-2">
        {items.map((s, i) => (
          <button
            key={i}
            onClick={() => onPick(s.text)}
            className="shadow-card group flex items-center gap-3 rounded-xl border bg-card p-3.5 text-left transition-all hover:border-primary/40 hover:shadow-pop"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              {s.icon}
            </div>
            <div>
              <div className="text-xs font-medium">{s.label}</div>
              <div className="text-[11px] text-muted-foreground">{s.text.slice(0, 36)}...</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- 过程块 ----------
const stepIcon: Record<string, React.ReactNode> = {
  llm: <Sparkles className="h-2.5 w-2.5" />,
  tool: <Cpu className="h-2.5 w-2.5" />,
  bash: <Terminal className="h-2.5 w-2.5" />,
  browser: <Search className="h-2.5 w-2.5" />,
  skill: <Sparkles className="h-2.5 w-2.5" />,
  memory: <Clock className="h-2.5 w-2.5" />,
  error: <Trash2 className="h-2.5 w-2.5" />,
  info: <FileText className="h-2.5 w-2.5" />,
};

function ProcessBlock({ steps, done }: { steps: StepInfo[]; done: boolean }) {
  const [open, setOpen] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => { if (done) return; const t = setInterval(() => setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [done]);
  return (
    <div className="proc-glass rounded-xl text-xs">
      <button className="flex w-full items-center gap-2.5 px-3.5 py-2.5" onClick={() => setOpen(!open)}>
        {done ? (
          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15">
            <Check className="h-3 w-3 text-emerald-500" />
          </div>
        ) : (
          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10">
            <Loader2 className="h-3 w-3 animate-spin text-primary" />
          </div>
        )}
        <span className="font-medium">{done ? 'Completed' : 'Working'}</span>
        <span className="text-muted-foreground">
          {done ? `${Math.max(1, secs)}s` : `${secs}s`} · {steps.length} steps
        </span>
        <ChevronDown className={cn('ml-auto h-3.5 w-3.5 text-muted-foreground/50 transition-transform', open && 'rotate-180')} />
      </button>
      {(open || !done) && (
        <div className="max-h-56 space-y-px overflow-y-auto border-t px-3.5 py-2.5">
          {steps.map((s, i) => (
            <div key={i} className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/30">
              <span className={cn('flex w-4 items-center justify-center', s.ok === false && 'text-destructive')}>
                {s.running
                  ? <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  : (stepIcon[s.kind || 'info'] || <FileText className="h-2.5 w-2.5" />)}
              </span>
              <span className="shrink-0 text-[11px] font-medium">{s.title}</span>
              {s.detail ? (
                <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground" title={s.detail}>{s.detail}</span>
              ) : null}
              {s.ms != null && !s.running ? (
                <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground/60">{s.ms}ms</span>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 历史面板 ----------
function HistoryPanel({ convs, curId, onSelect, onNew, onDelete, onClose }: {
  convs: Conversation[]; curId: string;
  onSelect: (id: string) => void; onNew: () => void; onDelete: (id: string) => void; onClose: () => void;
}) {
  const sorted = [...convs].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="shadow-pop absolute left-0 top-full z-50 mt-1.5 w-72 rounded-xl border bg-card p-1.5">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">History</span>
          <Button variant="ghost" size="sm" className="h-6 gap-1 text-[11px]" onClick={onNew}>
            <Plus className="h-3 w-3" />New
          </Button>
        </div>
        <div className="max-h-72 overflow-y-auto">
          {sorted.map((c) => (
            <div key={c.id}
              className={cn('group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-accent/50',
                c.id === curId && 'bg-primary/10 text-primary')}
              onClick={() => onSelect(c.id)}>
              <span className="min-w-0 flex-1 truncate font-medium">{c.title || 'New Chat'}</span>
              <span className="text-[9px] text-muted-foreground/60">{relTime(c.updatedAt)}</span>
              <button className="hidden text-muted-foreground/50 hover:text-destructive group-hover:block"
                onClick={(e) => { e.stopPropagation(); onDelete(c.id); }}>
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
          {!sorted.length && <div className="px-3 py-4 text-center text-xs text-muted-foreground">No history</div>}
        </div>
      </div>
    </>
  );
}

// ---------- 技能面板 ----------
function SkillsPanel({ onActivate, onClose }: { onActivate: (name: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const skills: { id: string; name: string; description: string; category?: string }[] = (window as any).__xmSkills || [];
  const filtered = query.trim()
    ? skills.filter((s) => (s.name + s.description).toLowerCase().includes(query.toLowerCase()))
    : skills;
  const byCat: Record<string, typeof skills> = {};
  for (const s of filtered) {
    const c = s.category || 'General';
    if (!byCat[c]) byCat[c] = [];
    byCat[c].push(s);
  }
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="shadow-pop absolute left-0 top-full z-50 mt-1.5 w-80 rounded-xl border bg-card p-1.5">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search skills..."
          className="mb-1.5 w-full rounded-lg border bg-transparent px-3 py-2 text-xs outline-none focus:border-ring"
          autoFocus
        />
        <div className="max-h-72 overflow-y-auto">
          {Object.entries(byCat).map(([cat, list]) => (
            <div key={cat}>
              <div className="flex items-center gap-1.5 px-2 py-1.5 text-[10px] font-medium text-muted-foreground">
                <Sparkles className="h-2.5 w-2.5" />{cat} ({list.length})
              </div>
              {list.map((s) => (
                <button key={s.id}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-accent/50"
                  onClick={() => onActivate(s.name)}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{s.name}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{s.description}</div>
                  </div>
                </button>
              ))}
            </div>
          ))}
          {!filtered.length && <div className="px-3 py-4 text-center text-xs text-muted-foreground">No matches</div>}
        </div>
      </div>
    </>
  );
}
