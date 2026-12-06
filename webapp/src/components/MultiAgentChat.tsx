// 多智能体同问面板：一个 prompt 同时发给多个本地 AI 运行时，并排流式回答
import { useEffect, useRef, useState } from 'react';
import { api, streamMultiChat, renderMarkdown } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ArrowLeft, Bot, Check, Copy, Cpu, Diamond, Loader2, Send, Square, Terminal, TerminalSquare } from 'lucide-react';
import type { ComponentType } from 'react';

// 与后端 agents 注册表/启动器一致的展示元数据（线性图标，禁 emoji）
const AGENT_META: Record<string, { icon: ComponentType<{ className?: string }>; name: string }> = {
  pi: { icon: TerminalSquare, name: 'Pi' },
  dsh: { icon: Bot, name: 'DeepSeek Harness' },
  hermes: { icon: Cpu, name: 'Hermes' },
  openclaw: { icon: Terminal, name: 'OpenClaw' },
  claude: { icon: Bot, name: 'Claude Code' },
  codex: { icon: Diamond, name: 'Codex' },
  gemini: { icon: Diamond, name: 'Gemini' },
  qwen: { icon: Cpu, name: 'Qwen Code' },
  opencode: { icon: Terminal, name: 'OpenCode' },
};
// 默认勾选的四家（用户的核心军团）
import { FLAVOR } from '@/flavor';
const DEFAULT_PICK = FLAVOR.defaultPick;

interface AgentState {
  status: 'running' | 'done' | 'error';
  text: string;
  ms?: number;
  error?: string;
}

export default function MultiAgentChat({ onBack }: { onBack: () => void }) {
  const [agents, setAgents] = useState<{ id: string; zh: string; available: boolean }[]>([]);
  const [agentLoading, setAgentLoading] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [answers, setAnswers] = useState<Record<string, AgentState>>({});
  const [copied, setCopied] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<Record<string, number>>({});

  useEffect(() => {
    api.invoke('apps:list').then((list: { id: string; zh: string; kind: string; available: boolean }[]) => {
      const ag = (list || []).filter((a) => a.kind === 'agent');
      setAgents(ag);
      const avail = ag.filter((a) => a.available).map((a) => a.id);
      setSelected(DEFAULT_PICK.filter((id) => avail.includes(id)));
    }).catch(() => {}).finally(() => setAgentLoading(false));
    return () => { abortRef.current?.abort(); Object.values(timerRef.current).forEach(clearInterval); };
  }, []);

  const tick = (id: string) => {
    clearInterval(timerRef.current[id]);
    const t0 = Date.now();
    timerRef.current[id] = window.setInterval(() => {
      setAnswers((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], ms: Date.now() - t0 } } : prev));
    }, 1000);
  };

  const stopTick = (id: string) => clearInterval(timerRef.current[id]);

  const send = async () => {
    if (!selected.length || !prompt.trim() || running) return;
    setRunning(true);
    const init: Record<string, AgentState> = {};
    for (const id of selected) init[id] = { status: 'running', text: '' };
    setAnswers(init);
    const ac = new AbortController();
    abortRef.current = ac;
    selected.forEach(tick);
    try {
      await streamMultiChat(selected, prompt.trim(), (ev) => {
        if (!ev.agent) return;
        setAnswers((prev) => {
          const cur = prev[ev.agent!] || { status: 'running' as const, text: '' };
          if (ev.type === 'chunk') return { ...prev, [ev.agent!]: { ...cur, text: cur.text + (ev.text || '') } };
          if (ev.type === 'done') {
            stopTick(ev.agent!);
            return { ...prev, [ev.agent!]: { status: ev.ok ? 'done' : 'error', text: cur.text, ms: ev.ms || cur.ms, error: ev.error } };
          }
          return prev;
        });
      }, ac.signal);
    } catch {
      /* 断连/中止：已有内容保留 */
    } finally {
      setRunning(false);
      selected.forEach(stopTick);
    }
  };

  const stop = () => abortRef.current?.abort();

  const copy = (id: string) => {
    const a = answers[id];
    if (!a) return;
    navigator.clipboard.writeText(a.text).then(() => {
      setCopied(id);
      setTimeout(() => setCopied(''), 1500);
    }).catch(() => {});
  };

  const meta = (id: string) => AGENT_META[id] || { icon: Terminal, name: id };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-transparent text-foreground">
      {/* 顶栏 */}
      <div className="glass mx-3 mt-3 flex items-center gap-3 rounded-xl px-4 py-2.5">
        <Button variant="ghost" size="sm" onClick={onBack} className="h-7 gap-1.5 px-2 text-xs">
          <ArrowLeft className="h-3.5 w-3.5" /> 返回对话
        </Button>
        <div className="text-sm font-medium">多智能体同问</div>
        <div className="text-xs text-muted-foreground">一句话，同时问你的 AI 军团</div>
      </div>

      {/* agent 选择 */}
      <div className="glass mx-3 mt-2.5 flex flex-wrap items-center gap-2 rounded-xl px-4 py-2.5">
        {agentLoading && <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> 正在探测本机 AI 运行时…</span>}
        {!agentLoading && !agents.length && <span className="text-[11px] text-muted-foreground">未探测到任何 agent（pi/dsh 等，先安装或检查 PATH）</span>}
        {agents.map((a) => {
          const on = selected.includes(a.id);
          return (
            <button
              key={a.id}
              disabled={!a.available}
              onClick={() => setSelected((p) => (on ? p.filter((x) => x !== a.id) : [...p, a.id]))}
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors',
                on ? 'border-primary bg-primary/15 text-foreground' : 'border-border text-muted-foreground hover:bg-accent/40',
                !a.available && 'cursor-not-allowed opacity-40',
              )}
              title={a.available ? a.zh : a.zh + '（未安装/未探测到）'}
            >
              {(() => { const Ic = meta(a.id).icon; return <Ic className="h-3.5 w-3.5" />; })()}
              {meta(a.id).name}
              {!a.available && <span className="text-[10px]">未装</span>}
            </button>
          );
        })}
      </div>

      {/* 回答区 */}
      <div className="flex-1 overflow-y-auto p-4">
        {Object.keys(answers).length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-sm text-muted-foreground">
            {/* Seedream 生成的空状态插画 */}
            <img src="/img/ui-multi-empty.jpeg" alt="" className="glass mb-4 max-w-[320px] rounded-2xl opacity-90" />
            勾选上方的 agent，在下方输入问题，一次发给所有人
          </div>
        ) : (
          <div className={cn('grid gap-3', selected.length === 1 ? 'grid-cols-1' : selected.length === 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3')}>
            {selected.map((id) => {
              const a = answers[id];
              if (!a) return null;
              return (
                <div key={id} className="glass aurora-edge flex h-full min-h-0 flex-col rounded-2xl">
                  <div className="flex items-center gap-2 border-b px-3 py-2">
                    {(() => { const Ic = meta(id).icon; return <Ic className="h-3.5 w-3.5 text-muted-foreground" />; })()}
                    <span className="text-xs font-medium">{meta(id).name}</span>
                    {a.status === 'running' && <Loader2 className="h-3 w-3 animate-spin text-primary" />}
                    {a.status === 'done' && <Check className="h-3 w-3 text-emerald-500" />}
                    <span className="ml-auto text-[10px] tabular-nums text-muted-foreground">
                      {a.status === 'error' ? a.error || '失败' : `${((a.ms || 0) / 1000).toFixed(0)}s`}
                    </span>
                    {a.text && (
                      <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => copy(id)} title="复制">
                        {copied === id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      </Button>
                    )}
                  </div>
                  <div className="min-h-[120px] flex-1 overflow-y-auto px-3 py-2 text-xs leading-relaxed">
                    {a.text ? (
                      <div className="prose-chat" dangerouslySetInnerHTML={{ __html: renderMarkdown(a.text) }} />
                    ) : (
                      <span className="text-muted-foreground">{a.status === 'running' ? '思考中…' : '(无输出)'}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 输入区 */}
      <div className="glass mx-3 mb-3 rounded-2xl p-3">
        <div className="mx-auto flex max-w-4xl items-end gap-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
            }}
            placeholder={`向 ${selected.length} 个 agent 同时提问…（Ctrl+Enter 发送）`}
            rows={2}
            className="glass-inner flex-1 resize-none rounded-xl bg-transparent px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-ring/60"
          />
          {running ? (
            <Button variant="destructive" size="sm" onClick={stop} className="h-9 gap-1.5">
              <Square className="h-3.5 w-3.5" /> 停止
            </Button>
          ) : (
            <Button size="sm" onClick={send} disabled={!selected.length || !prompt.trim()} className="h-9 gap-1.5">
              <Send className="h-3.5 w-3.5" /> 同问
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
