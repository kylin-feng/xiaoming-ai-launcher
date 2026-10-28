import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { renderMarkdown, api } from '@/lib/api';
import { FLAVOR } from '@/flavor';
import RuntimeHub from '@/components/RuntimeHub';
import { cn } from '@/lib/utils';
import type { AppConfig, Conversation, StepInfo } from '@/types';
import {
  ArrowUp, Bot, Check, ChevronDown, Clock, Code2, Copy, Cpu, Download,
  FileText, Image, Loader2, Mic, Search, Settings,
  Sparkles, Terminal, Trash2, Zap,
} from 'lucide-react';

interface Props {
  conv: Conversation;
  streaming: boolean;
  streamText: string;
  streamSteps: any[];
  activeSkills: string[];
  onRemoveSkill: (n: string) => void;
  activeEmployee?: { id: string; name: string; emoji: string } | null;
  onClearEmployee?: () => void;
  onSend: (t: string) => void;
  onStop: () => void;
  onClear: () => void;
  onRename: (t: string) => void;
  onOpenSettings: () => void;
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
  const [slashIdx, setSlashIdx] = useState(0);
  const [memoryView, setMemoryView] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showQuickSkills, setShowQuickSkills] = useState(true);

  const quickSkills = useMemo(() => {
    const all: { id: string; name: string; description: string }[] = (window as any).__xmSkills || [];
    return all.slice(0, 8);
  }, []);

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
      .map((m) => (m.role === 'user' ? '## 我\n\n' : '## 小鸣\n\n') + m.content)
      .join('\n\n---\n\n');
    const blob = new Blob(['# ' + (p.conv.title || '对话') + '\n\n' + text], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (p.conv.title || '对话') + '.md';
    a.click();
  }

  async function runCommand(cmd: string) {
    setInput('');
    if (cmd === '/clear') { if (confirm('清空当前对话？')) p.onClear(); }
    else if (cmd === '/export') exportConv();
    else if (cmd === '/rename') {
      const t = prompt('重命名对话', p.conv.title);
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
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashCmds.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashCmds.length) % slashCmds.length); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); runCommand(slashCmds[slashIdx].cmd); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }

  return (
    <main className="flex h-screen min-w-0 flex-1 flex-col">
      {/* 顶栏 */}
      <header className="glass mx-3 mt-3 flex items-center gap-2 rounded-xl px-4 py-2">
        <span
          className="cursor-text text-sm font-medium text-foreground/80"
          onDoubleClick={() => { const t = prompt('重命名', p.conv.title); if (t?.trim()) p.onRename(t.trim()); }}
        >
          {p.conv.title || '新对话'}
        </span>
        {p.activeEmployee && (
          <span className="aurora-edge flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] text-primary" title="当前数字员工（人设+技能包已注入），点 ✕ 退出">
            {p.activeEmployee.emoji} {p.activeEmployee.name}
            <button className="text-muted-foreground/60 hover:text-foreground" onClick={p.onClearEmployee}>✕</button>
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {FLAVOR.id === 'pi' && (
            <Badge variant="secondary" className="gap-1 text-[10px] font-normal" title="聊天直驱 pi RPC；42 工具已经 codeming-mcp 注入 pi">
              🥧 pi RPC · 42 工具已接
            </Badge>
          )}
          <Badge variant="secondary" className="gap-1 text-[10px] font-normal">
            <Cpu className="h-3 w-3" />
            {p.config.model?.split('-').slice(0, 2).join('-') || '未配置'}
          </Badge>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={exportConv} title="导出">
            <Download className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={p.onOpenSettings} title="设置">
            <Settings className="h-3.5 w-3.5" />
          </Button>
        </div>
      </header>

      {/* 记忆弹层 */}
      {memoryView !== null && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={() => setMemoryView(null)}>
          <div className="glass-strong shadow-pop max-h-[70vh] w-[520px] overflow-y-auto rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-muted-foreground" />长期记忆
            </h3>
            <pre className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">{memoryView || '（空）'}</pre>
            <Button size="sm" variant="outline" className="mt-4" onClick={() => setMemoryView(null)}>关闭</Button>
          </div>
        </div>
      )}

      {/* 消息流 */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {p.conv.messages.length === 0 && !p.streaming && <EmptyState onPick={(t) => setInput(t)} needsKey={!p.config.apiKey && !p.config.relay?.enabled} onOpenSettings={p.onOpenSettings} />}
          {p.conv.messages.map((m, i) => (
            <MessageItem key={i} m={m} isLast={i === p.conv.messages.length - 1} streaming={false}
              copied={copied} setCopied={setCopied} />
          ))}
          {/* 流式回复（实时渲染） */}
          {p.streaming && (
            <div className="flex gap-3">
              <div className="shadow-sm mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70">
                <Zap className="h-3 w-3 text-primary-foreground" />
              </div>
              <div className="min-w-0 max-w-[82%] space-y-2">
                {p.streamSteps.length > 0 && <ProcessBlock steps={p.streamSteps} done={false} />}
                {p.streamText ? (
                  <div className="prose-chat text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMarkdown(p.streamText) }} />
                ) : (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span>工作中...</span>
                  </div>
                )}
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* 输入区 */}
      <div className="px-4 pb-4 pt-2">
        <div className="mx-auto max-w-3xl">
          {/* 已激活技能卡片（更醒目） */}
          {p.activeSkills.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5">
              <span className="flex items-center gap-1 text-[11px] font-medium text-primary">
                <Sparkles className="h-3.5 w-3.5" />已激活
              </span>
              {p.activeSkills.map((n) => (
                <span key={n} className="flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground shadow-sm">
                  {n}
                  <button onClick={() => p.onRemoveSkill(n)} className="ml-0.5 opacity-70 hover:opacity-100">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <span className="ml-auto text-[10px] text-muted-foreground">发送时自动注入技能指引</span>
            </div>
          )}
          {/* 快速激活技能栏 */}
          {p.activeSkills.length === 0 && showQuickSkills && (
            <div className="glass-strong shadow-card mb-3 rounded-xl p-2">
              <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[10px] font-medium text-muted-foreground">
                <Sparkles className="h-3 w-3 text-primary" />快速激活技能
                <button className="ml-auto" onClick={() => setShowQuickSkills(false)}>
                  <Trash2 className="h-3 w-3 text-muted-foreground/50" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {quickSkills.map((s) => (
                  <button key={s.id}
                    onClick={() => activateSkill(s.name)}
                    title={s.description}
                    className="flex items-center gap-1 rounded-lg border bg-muted/50 px-2.5 py-1 text-[11px] font-medium transition-all hover:border-primary/40 hover:bg-accent">
                    <Sparkles className="h-2.5 w-2.5 text-primary/70" />
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="relative">
            {/* / 命令弹出 */}
            {slashCmds.length > 0 && (
              <div className="glass-strong shadow-pop absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl p-1.5">
                {slashCmds.map((c, i) => (
                  <div key={c.cmd} className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs', i === slashIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); runCommand(c.cmd); }}>
                    <span className="text-primary">{c.icon}</span>
                    <span className="font-medium">{c.cmd}</span>
                    <span className="text-muted-foreground">{c.desc}</span>
                  </div>
                ))}
              </div>
            )}
            {/* @ 技能弹出 */}
            {atSkills.length > 0 && slashCmds.length === 0 && (
              <div className="glass-strong shadow-pop absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl p-1.5">
                <div className="px-3 py-1 text-[10px] text-muted-foreground">技能（↑↓ 选择 · Enter 激活）</div>
                {atSkills.map((s, i) => (
                  <div key={s.id} className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs', i === atIdx && 'bg-accent')}
                    onMouseDown={(e) => { e.preventDefault(); activateSkill(s.name); }}>
                    <Sparkles className="h-3 w-3 text-primary" />
                    <span className="font-medium">{s.name}</span>
                    <span className="truncate text-muted-foreground">{s.description.slice(0, 36)}</span>
                  </div>
                ))}
              </div>
            )}

            {/* 输入框 */}
            <div className="glass-strong input-glow rounded-2xl">
              <textarea
                value={input}
                rows={2}
                placeholder="描述你的任务..."
                className="w-full resize-none bg-transparent px-4 pt-3.5 text-sm outline-none placeholder:text-muted-foreground/60"
                onChange={(e) => { setInput(e.target.value); setSlashIdx(0); }}
                onKeyDown={onKeyDown}
                onCompositionStart={() => (composingRef.current = true)}
                onCompositionEnd={() => (composingRef.current = false)}
                style={{ maxHeight: '160px' }}
              />
              {/* 工具栏 */}
              <div className="flex items-center gap-0.5 px-3 pb-2.5 pt-1">
                <button className="tool-btn" onClick={() => setInput((v) => v + '@')} title="技能"><Sparkles className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('/')} title="命令"><Terminal className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={p.onOpenSettings} title="AI 启动器"><Bot className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('搜一下我的文件库里关于 ')} title="搜库"><Search className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('画一张')} title="生图"><Image className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('用我的声音说：')} title="配音"><Mic className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('每天早上9点')} title="定时"><Clock className="h-3.5 w-3.5" /></button>
                <button className="tool-btn" onClick={() => setInput('转换 ')} title="文档"><FileText className="h-3.5 w-3.5" /></button>
                <div className="ml-auto flex items-center gap-2">
                  {p.streaming ? (
                    <Button size="sm" variant="destructive" className="h-8 gap-1.5 rounded-xl px-4" onClick={p.onStop}>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />停止
                    </Button>
                  ) : (
                    <Button size="sm" className="h-8 gap-1.5 rounded-xl px-4" onClick={send} disabled={!input.trim()}>
                      <ArrowUp className="h-3.5 w-3.5" />发送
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

/* ---------- 消息条 ---------- */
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
    <div className="group relative flex gap-3">
      <div className="aurora-bg mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-sm">
        <Zap className="h-3 w-3 text-[#0b1020]" />
      </div>
      <div className="glass aurora-edge min-w-0 max-w-[82%] space-y-2 rounded-2xl rounded-tl-md px-4 py-3">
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
            <span>工作中...</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- 空状态 ---------- */
function EmptyState({ onPick, needsKey, onOpenSettings }: { onPick: (t: string) => void; needsKey?: boolean; onOpenSettings?: () => void }) {
  const items = [
    { icon: <Search className="h-4 w-4" />, label: '搜索文件库', text: '搜一下我的文件库里关于 AI 的笔记' },
    { icon: <Image className="h-4 w-4" />, label: 'AI 生图', text: '画一张赛博朋克城市夜景' },
    { icon: <Code2 className="h-4 w-4" />, label: 'pi 编码', text: '用 pi 帮我写一个 TODO 应用' },
    { icon: <Mic className="h-4 w-4" />, label: '声音克隆', text: '用我的声音说：你好，我是小鸣' },
    { icon: <Clock className="h-4 w-4" />, label: '定时任务', text: '每天早上9点调研写日报' },
    { icon: <FileText className="h-4 w-4" />, label: '文档转换', text: '把 C:/tmp/demo.docx 转成 PDF' },
  ];
  return (
    <div className="flex flex-col items-center pt-14">
      {/* 首跑引导：未配置模型 Key 时显著提示 */}
      {needsKey && (
        <button
          onClick={onOpenSettings}
          className="aurora-edge glass-strong mb-5 flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs text-foreground transition-colors hover:text-primary"
        >
          ⚡ 还没配置模型 API Key，点这里去设置（1 分钟搞定，配好即可对话）
        </button>
      )}
      {/* 独立版本：运行时中心（聚合版 all 不渲染） */}
      <RuntimeHub onPick={onPick} />
      {/* Seedream 生成的主视觉（AI工作站设计参考包 · 极光玻璃风格） */}
      <img src="/img/ui-welcome-hero.jpeg" alt="" className="glass mb-4 max-w-[380px] rounded-2xl opacity-95" />
      <div className="text-2xl font-bold tracking-tight"><span className="aurora-text">{FLAVOR.brand}</span></div>
      <div className="mt-2 text-sm text-muted-foreground">40 个工具 · @技能 · /命令 · 一句话搞定</div>
      <div className="mt-10 grid w-full max-w-lg grid-cols-2 gap-2">
        {items.map((s, i) => (
          <button key={i} onClick={() => onPick(s.text)}
            className="glass shadow-card group flex items-center gap-3 rounded-xl p-3.5 text-left transition-all hover:border-primary/40 hover:shadow-pop">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              {s.icon}
            </div>
            <div>
              <div className="text-xs font-medium">{s.label}</div>
              <div className="text-[11px] text-muted-foreground">{s.text.slice(0, 36)}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- 过程块 ---------- */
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
        <span className="font-medium">{done ? '已完成' : '正在工作'}</span>
        <span className="text-muted-foreground">
          {done ? `${Math.max(1, secs)}s` : `${secs}s`} · {steps.length} 步
        </span>
        <ChevronDown className={cn('ml-auto h-3.5 w-3.5 text-muted-foreground/50 transition-transform', open && 'rotate-180')} />
      </button>
      {(open || !done) && (
        <div className="max-h-56 space-y-px overflow-y-auto border-t border-white/[0.07] px-3.5 py-2.5">
          {steps.map((s, i) => (
            <div key={i} className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/30">
              <span className={cn('flex w-4 items-center justify-center', s.ok === false && 'text-destructive')}>
                {s.running ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : (stepIcon[s.kind || 'info'] || <FileText className="h-2.5 w-2.5" />)}
              </span>
              <span className="shrink-0 text-[11px] font-medium">{s.title}</span>
              {s.detail ? <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground" title={s.detail}>{s.detail}</span> : null}
              {s.ms != null && !s.running ? <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground/60">{s.ms}ms</span> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

