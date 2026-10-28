// DshShell —— DeepSeek Harness 版主界面：以 dsh 自己的 Web UI 为主体，
// 本应用只做管理壳（状态/启动/profiles/无头快捷任务）。仅在 flavor=dsh 渲染。
import { useEffect, useRef, useState } from 'react';
import { api, streamMultiChat } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Loader2, Play, RotateCw, Square, TerminalSquare, ExternalLink } from 'lucide-react';

const DSH_WEB = 'http://127.0.0.1:3080';

interface Info { webUp: boolean; profiles: string[]; }

export default function DshShell() {
  const [info, setInfo] = useState<Info | null>(null);
  const [frameOk, setFrameOk] = useState(true);
  const [task, setTask] = useState('');
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  async function refresh() {
    try {
      const i = await api.invoke('runtime:info');
      setInfo({ webUp: !!i.webUp, profiles: i.profiles || [] });
    } catch { setInfo({ webUp: false, profiles: [] }); }
  }
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000); // 状态自动刷新
    return () => clearInterval(t);
  }, []);

  const launch = async () => { await api.invoke('agents:launch', 'dsh').catch(() => {}); setTimeout(refresh, 6000); };

  const runHeadless = async () => {
    if (!task.trim() || running) return;
    setRunning(true); setOutput('');
    const ac = new AbortController(); abortRef.current = ac;
    try {
      await streamMultiChat(['dsh'], task.trim(), (ev) => {
        if (ev.type === 'chunk' && ev.text) setOutput((p) => p + ev.text);
        if (ev.type === 'done' && ev.error) setOutput((p) => p + '\n[' + ev.error + ']');
      }, ac.signal);
    } catch { /* 中止 */ } finally { setRunning(false); }
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden">
      {/* 管理条：状态 + 动作 + profiles */}
      <div className="glass mx-3 mt-3 flex flex-wrap items-center gap-3 rounded-xl px-4 py-2">
        <span className="text-base leading-none">🐋</span>
        <span className="text-sm font-medium">DeepSeek Harness</span>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className={cn('h-1.5 w-1.5 rounded-full', info?.webUp ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
          Web UI {info?.webUp ? '在线' : '未启动'}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {info?.webUp ? (
            <>
              <button onClick={() => { window.open(DSH_WEB); }} className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground">
                <ExternalLink className="h-3 w-3" />新标签打开
              </button>
              <button onClick={launch} title="重启 dsh Web（新窗口实例）" className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground">
                <RotateCw className="h-3 w-3" />重启
              </button>
            </>
          ) : (
            <button onClick={launch} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-[11px] font-medium text-[#0b1020]">
              <Play className="h-3 w-3" />启动 dsh Web
            </button>
          )}
          {!!info?.profiles?.length && (
            <span className="hidden text-[10px] text-muted-foreground/60 md:inline">profiles：{info.profiles.join(' · ')}</span>
          )}
        </div>
      </div>

      {/* 主体：在线=内嵌 dsh Web UI；离线=启动引导 + 无头快捷任务 */}
      <div className="relative m-3 mt-2.5 flex-1 overflow-hidden rounded-2xl">
        {info?.webUp ? (
          frameOk ? (
            <iframe
              src={DSH_WEB}
              className="h-full w-full rounded-2xl border border-white/[0.08] bg-background"
              onError={() => setFrameOk(false)}
              title="dsh Web UI"
            />
          ) : (
            <div className="glass flex h-full flex-col items-center justify-center gap-3 rounded-2xl text-sm text-muted-foreground">
              dsh Web UI 不允许内嵌，请点右上「新标签打开」
            </div>
          )
        ) : (
          <div className="glass flex h-full flex-col items-center justify-center rounded-2xl px-6">
            <div className="aurora-bg shadow-pop mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"><span className="text-2xl">🐋</span></div>
            <div className="text-lg font-semibold">DeepSeek Harness · 一切皆插件</div>
            <div className="mt-1 text-xs text-muted-foreground">点上方「启动 dsh Web」拉起它的原生界面；或直接在下面跑一个无头任务</div>

            {/* 无头快捷任务 */}
            <div className="glass-strong mt-6 w-full max-w-xl rounded-2xl p-3">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <TerminalSquare className="h-3.5 w-3.5" /> 无头快捷任务（dsh headless，跑完即出结果）
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  value={task}
                  onChange={(e) => setTask(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runHeadless(); } }}
                  rows={2}
                  placeholder="例如：总结 D:/docs 目录下的文档要点（Ctrl+Enter 执行）"
                  className="glass-inner flex-1 resize-none rounded-xl bg-transparent px-3 py-2 text-sm outline-none"
                />
                {running ? (
                  <button onClick={() => abortRef.current?.abort()} className="flex h-9 items-center gap-1.5 rounded-xl bg-destructive/90 px-3 text-xs text-white"><Square className="h-3 w-3" />停止</button>
                ) : (
                  <button onClick={runHeadless} disabled={!task.trim()} className="flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-[#0b1020] disabled:opacity-40"><Play className="h-3 w-3" />执行</button>
                )}
              </div>
              {(output || running) && (
                <pre className="glass-inner mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl p-3 text-xs leading-relaxed">
                  {running && !output ? '执行中…' : output}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 底部状态条 */}
      <div className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-white/[0.06] px-3 py-1.5 text-[10px] text-muted-foreground/60">
        <Loader2 className={cn('h-3 w-3', !info && 'animate-spin')} />
        {info?.webUp ? 'dsh Web UI 已内嵌 · 每 5 秒自动巡检' : '等待启动 · 小鸣管理壳（模型配置经设置同步到 dsh）'}
        <span className="ml-auto">作者 冯麒鸣 · 微信 Aigc1668888</span>
      </div>
    </div>
  );
}
