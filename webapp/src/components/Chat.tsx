import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { renderMarkdown, api } from '@/lib/api';
import { cn, relTime } from '@/lib/utils';
import type { AppConfig, Conversation, StepInfo } from '@/types';
import {
  Bot, Check, ChevronUp, Copy, Download, History, Loader2, Plus, Settings, Sparkles, Trash2, X, Zap,
  Terminal, Search, Image, FileText, Clock, Wand2,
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
  { cmd: '/clear', desc: '清空对话', icon: <X className="h-3 w-3" /> },
  { cmd: '/export', desc: '导出 Markdown', icon: <Download className="h-3 w-3" /> },
  { cmd: '/rename', desc: '重命名对话', icon: <FileText className="h-3 w-3" /> },
  { cmd: '/agents', desc: '重新探测 AI', icon: <Bot className="h-3 w-3" /> },
  { cmd: '/memory', desc: '查看记忆', icon: <Clock className="h-3 w-3" /> },
];

export default function Chat(p: Props) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const [atIdx, setAtIdx] = useState(0);
  const [slashIdx, setSlashIdx] = useState(0);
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
    return all.filter((s) => (s.name + s.description).toLowerCase().includes(atMatch!.toLowerCase())).slice(0, 8);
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
    if (cmd === '/clear') { if (confirm('清空当前对话？')) p.onClear(); }
    else if (cmd === '/export') exportConv();
    else if (cmd === '/rename') {
      const t = prompt('重命名对话', p.conv.title);
      if (t?.trim()) p.onRename(t.trim());
    } else if (cmd === '/memory') {
      setMemoryView(await api.getMemory());
    } else if (cmd === '/agents') {
      document.dispatchEvent(new CustomEvent('xm-refresh-agents'));
    }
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
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashCmds.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashCmds.length) % slashCmds.length); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runCommand(slashCmds[slashIdx].cmd); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col bg-background text-foreground dark">
      {/* 顶栏 */}
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <div className="flex h-6 w-6 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">鸣</div>
        {/* 对话历史下拉 */}
        <div className="relative">
          <button
            className="flex items-center gap-1.5 text-sm font-medium hover:text-primary"
            onClick={() => setShowHistory(!showHistory)}
          >
            <span className="max-w-48 truncate">{p.conv.title || '新对话'}</span>
            <History className="h-3.5 w-3.5 text-muted-foreground" />
          </button>
          {showHistory && (
            <HistoryPanel
              convs={p.convs || []}
              curId={p.conv.id}
              onSelect={(id) => { p.onSelectConv(id); setShowHistory(false); }}
              onNew={() => { p.onNewConv(); setShowHistory(false); }}
              onDelete={(id) => p.onDeleteConv(id)}
              onClose={() => setShowHistory(false)}
            />
          )}
        </div>
        {/* 技能浏览 */}
        <div className="relative">
          <button
            className={cn('flex items-center gap-1 rounded-lg px-2 py-1 text-xs', showSkills ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => { setShowSkills(!showSkills); setShowHistory(false); }}
          >
            <Sparkles className="h-3.5 w-3.5" />技能
          </button>
          {showSkills && (
            <SkillsPanel
              onActivate={(name) => { activateSkill(name); setShowSkills(false); }}
              onClose={() => setShowSkills(false)}
            />
          )}
        </div>
        <Badge variant="secondary" className="ml-auto text-[10px]">
          {p.config.model || '未配置模型'}
        </Badge>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={exportConv} title="导出"><Download className="h-3.5 w-3.5" /></Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={p.onOpenSettings} title="设置"><Settings className="h-3.5 w-3.5" /></Button>
      </header>

      {/* 记忆弹层 */}
      {memoryView !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50" onClick={() => setMemoryView(null)}>
          <div className="max-h-[70vh] w-[500px] overflow-y-auto rounded-xl border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-sm font-semibold">长期记忆</h3>
            <pre className="whitespace-pre-wrap text-xs text-muted-foreground">{memoryView || '（空）'}</pre>
            <Button size="sm" className="mt-4" onClick={() => setMemoryView(null)}>关闭</Button>
          </div>
        </div>
      )}

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-3xl space-y-4">
          {p.conv.messages.length === 0 && <EmptyState onPick={(t) => setInput(t)} />}
          {p.conv.messages.map((m, i) => (
            <div key={i} className={cn('flex gap-3', m.role === 'user' && 'justify-end')}>
              {m.role === 'assistant' && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">鸣</div>
              )}
              <div className="group relative min-w-0 max-w-[85%] space-y-2">
                {m.skills?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {m.skills.map((s, j) => <Badge key={j} variant="outline" className="text-[10px] text-primary">{s}</Badge>)}
                  </div>
                ) : null}
                {m.steps?.length ? <ProcessBlock steps={m.steps} done={!(i === p.conv.messages.length - 1 && p.streaming)} /> : null}
                {m.role === 'user' ? (
                  <div className="rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm text-primary-foreground">{m.content}</div>
                ) : m.content ? (
                  <>
                    <div className="prose-chat text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />
                    <button
                      className="absolute -right-7 top-0 hidden text-muted-foreground hover:text-foreground group-hover:block"
                      onClick={() => { navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
                    >
                      {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </>
                ) : i === p.conv.messages.length - 1 && p.streaming ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 工作中…</div>
                ) : null}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* ========== ZCode 风格输入区 ========== */}
      <div className="border-t px-4 pb-4 pt-3">
        <div className="mx-auto max-w-3xl">
          {/* 激活的技能标签 */}
          {p.activeSkills.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {p.activeSkills.map((n) => (
                <Badge key={n} className="gap-1 text-[11px]">{n}<button onClick={() => p.onRemoveSkill(n)}><X className="h-3 w-3" /></button></Badge>
              ))}
            </div>
          )}

          <div className="relative">
            {/* / 命令弹出 */}
            {slashCmds.length > 0 && (
              <Popup>
                {slashCmds.map((c, i) => (
                  <div key={c.cmd} className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs', i === slashIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); runCommand(c.cmd); }}>
                    <span className="text-primary">{c.icon}</span>
                    <b>{c.cmd}</b> <span className="text-muted-foreground">{c.desc}</span>
                  </div>
                ))}
              </Popup>
            )}
            {/* @ 技能弹出 */}
            {atSkills.length > 0 && slashCmds.length === 0 && (
              <Popup>
                <div className="px-2.5 py-1 text-[10px] text-muted-foreground">技能（↑↓ Enter 激活）</div>
                {atSkills.map((s, i) => (
                  <div key={s.id} className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs', i === atIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); activateSkill(s.name); }}>
                    <Sparkles className="h-3 w-3 text-primary" />
                    <b>{s.name}</b> <span className="text-muted-foreground">{s.description.slice(0, 36)}</span>
                  </div>
                ))}
              </Popup>
            )}

            {/* 输入框主体 */}
            <div className="rounded-2xl border bg-card shadow-sm focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
              <textarea
                value={input}
                rows={2}
                placeholder="描述你的任务…（@选技能 · /命令）"
                className="w-full resize-none bg-transparent px-4 pt-3 text-sm outline-none placeholder:text-muted-foreground"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={onKeyDown}
                onCompositionStart={() => (composingRef.current = true)}
                onCompositionEnd={() => (composingRef.current = false)}
                style={{ maxHeight: '160px' }}
              />
              {/* 底部工具栏：ZCode 风格 */}
              <div className="flex items-center gap-1 px-3 pb-2.5 pt-1">
                <ToolBtn icon={<Sparkles className="h-3.5 w-3.5" />} label="技能" onClick={() => setInput('@')} active={input.endsWith('@')} />
                <ToolBtn icon={<Terminal className="h-3.5 w-3.5" />} label="命令" onClick={() => setInput('/')} active={input === '/'} />
                <ToolBtn icon={<Bot className="h-3.5 w-3.5" />} label="AI军团" onClick={() => document.dispatchEvent(new CustomEvent('xm-open-settings-agents'))} />
                <ToolBtn icon={<Search className="h-3.5 w-3.5" />} label="搜库" onClick={() => setInput('搜一下我的文件库里关于 ')} />
                <ToolBtn icon={<Image className="h-3.5 w-3.5" />} label="生图" onClick={() => setInput('画一张')} />
                <ToolBtn icon={<Wand2 className="h-3.5 w-3.5" />} label="配音" onClick={() => setInput('用我的声音说：')} />
                <ToolBtn icon={<Clock className="h-3.5 w-3.5" />} label="定时" onClick={() => setInput('每天早上9点')} />
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-[10px] text-muted-foreground">Shift+↵ 换行</span>
                  {p.streaming ? (
                    <Button size="sm" variant="destructive" className="h-8 rounded-xl px-4" onClick={p.onStop}>停止</Button>
                  ) : (
                    <Button size="sm" className="h-8 rounded-xl px-4" onClick={send} disabled={!input.trim()}>
                      <Zap className="mr-1 h-3.5 w-3.5" />发送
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

// ---------- 子组件 ----------
function ToolBtn({ icon, label, onClick, active }: { icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-medium transition-colors',
        active ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function Popup({ children }: { children: React.ReactNode }) {
  return <div className="absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl border bg-card p-1.5 shadow-lg">{children}</div>;
}

// ---------- 对话历史面板（顶栏下拉） ----------
function HistoryPanel({ convs, curId, onSelect, onNew, onDelete, onClose }: {
  convs: Conversation[];
  curId: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const sorted = [...convs].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute left-0 top-full z-50 mt-1 w-72 rounded-xl border bg-card p-1.5 shadow-xl">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-xs font-medium text-muted-foreground">对话历史</span>
          <Button variant="ghost" size="sm" className="h-6 gap-1 text-xs" onClick={onNew}>
            <Plus className="h-3 w-3" />新对话
          </Button>
        </div>
        <div className="max-h-72 overflow-y-auto">
          {sorted.map((c) => (
            <div
              key={c.id}
              className={cn(
                'group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-accent/50',
                c.id === curId && 'bg-primary/15 text-primary',
              )}
              onClick={() => onSelect(c.id)}
            >
              <span className="min-w-0 flex-1 truncate font-medium">{c.title || '新对话'}</span>
              <span className="text-[9px] text-muted-foreground">{relTime(c.updatedAt)}</span>
              <button
                className="hidden text-muted-foreground hover:text-destructive group-hover:block"
                onClick={(e) => { e.stopPropagation(); onDelete(c.id); }}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
          {!sorted.length && <div className="px-3 py-4 text-center text-xs text-muted-foreground">暂无历史</div>}
        </div>
      </div>
    </>
  );
}

// ---------- 技能浏览面板（顶栏下拉） ----------
function SkillsPanel({ onActivate, onClose }: { onActivate: (name: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const skills: { id: string; name: string; description: string; category?: string }[] = (window as any).__xmSkills || [];
  const filtered = query.trim()
    ? skills.filter((s) => (s.name + s.description).toLowerCase().includes(query.toLowerCase()))
    : skills;
  const byCat: Record<string, typeof skills> = {};
  for (const s of filtered) {
    const c = s.category || '未分类';
    if (!byCat[c]) byCat[c] = [];
    byCat[c].push(s);
  }
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute left-0 top-full z-50 mt-1 w-80 rounded-xl border bg-card p-1.5 shadow-xl">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索技能…"
          className="mb-1.5 w-full rounded-lg border bg-transparent px-3 py-1.5 text-xs outline-none focus:border-ring"
          autoFocus
        />
        <div className="max-h-72 overflow-y-auto">
          {Object.entries(byCat).map(([cat, list]) => (
            <div key={cat}>
              <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">{cat} ({list.length})</div>
              {list.map((s) => (
                <button
                  key={s.id}
                  className="flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-accent/50"
                  onClick={() => onActivate(s.name)}
                >
                  <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{s.name}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{s.description}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
          {!filtered.length && <div className="px-3 py-4 text-center text-xs text-muted-foreground">无匹配</div>}
        </div>
      </div>
    </>
  );
}

function EmptyState({ onPick }: { onPick: (t: string) => void }) {
  const suggestions = [
    { icon: <Search className="h-4 w-4" />, text: '搜一下我的文件库里关于 AI 的笔记' },
    { icon: <Image className="h-4 w-4" />, text: '画一张赛博朋克风格的城市夜景' },
    { icon: <Bot className="h-4 w-4" />, text: '用 pi 帮我写一个 TODO 应用' },
    { icon: <Wand2 className="h-4 w-4" />, text: '用我的声音说：你好，我是小鸣' },
    { icon: <Clock className="h-4 w-4" />, text: '每天早上9点帮我调研写日报' },
    { icon: <FileText className="h-4 w-4" />, text: '把 C:/tmp/demo.docx 转成 PDF' },
  ];
  return (
    <div className="flex flex-col items-center pt-16">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-3xl font-bold text-primary-foreground">鸣</div>
      <div className="text-2xl font-bold">小鸣AI启动器</div>
      <div className="mt-2 text-sm text-muted-foreground">40 个工具 · @选技能 · /命令 · 一句话搞定</div>
      <div className="mt-8 grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
        {suggestions.map((s, i) => (
          <button
            key={i}
            onClick={() => onPick(s.text)}
            className="flex items-center gap-3 rounded-xl border bg-card p-3 text-left text-xs hover:border-ring hover:bg-accent/50"
          >
            <span className="text-primary">{s.icon}</span>
            <span>{s.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const stepIcons: Record<string, string> = {
  llm: '✦', tool: '◆', bash: '❯', browser: '⌗', skill: '✧', memory: '◈',
  thinking: '…', stderr: '⚠', info: '·', user: '●', done: '✓', error: '✕',
};

function ProcessBlock({ steps, done }: { steps: StepInfo[]; done: boolean }) {
  const [open, setOpen] = useState(false);
  const [secs, setSecs] = useState(0);
  useEffect(() => { if (done) return; const t = setInterval(() => setSecs((s) => s + 1), 1000); return () => clearInterval(t); }, [done]);
  return (
    <div className="rounded-xl border bg-muted/40 text-xs">
      <button className="flex w-full items-center gap-2 px-3 py-2" onClick={() => setOpen(!open)}>
        {done ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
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
