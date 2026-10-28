// OpenClawShell —— OpenClaw 版主界面：以内嵌 OpenClaw 自己的 Control UI 为主体，
// 本应用为管理壳（Gateway 状态/启动/agents 档案）。仅在 flavor=openclaw 渲染。
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Loader2, Play, RotateCw, ExternalLink } from 'lucide-react';

const OC_UI = 'http://127.0.0.1:18789';

interface Info { gatewayUp: boolean; agents: string[]; }

export default function OpenClawShell() {
  const [info, setInfo] = useState<Info | null>(null);
  const [frameOk, setFrameOk] = useState(true);

  async function refresh() {
    try {
      const i = await api.invoke('runtime:info');
      setInfo({ gatewayUp: !!i.gatewayUp, agents: i.agents || [] });
    } catch { setInfo({ gatewayUp: false, agents: [] }); }
  }
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, []);

  const launch = async () => { await api.invoke('agents:launch', 'openclaw').catch(() => {}); setTimeout(refresh, 8000); };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden">
      {/* 管理条 */}
      <div className="glass mx-3 mt-3 flex flex-wrap items-center gap-3 rounded-xl px-4 py-2">
        <span className="text-base leading-none">🦞</span>
        <span className="text-sm font-medium">OpenClaw</span>
        <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className={cn('h-1.5 w-1.5 rounded-full', info?.gatewayUp ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
          Gateway {info?.gatewayUp ? '在线' : '未启动'}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          {info?.gatewayUp ? (
            <>
              <button onClick={() => window.open(OC_UI)} className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground">
                <ExternalLink className="h-3 w-3" />新标签打开
              </button>
              <button onClick={launch} title="重启 Gateway（新窗口实例）" className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground">
                <RotateCw className="h-3 w-3" />重启
              </button>
            </>
          ) : (
            <button onClick={launch} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-[11px] font-medium text-[#0b1020]">
              <Play className="h-3 w-3" />启动 Gateway
            </button>
          )}
          {!!info?.agents?.length && (
            <span className="hidden text-[10px] text-muted-foreground/60 md:inline">agents：{info.agents.join(' · ')}</span>
          )}
        </div>
      </div>

      {/* 主体：在线=内嵌 Control UI；离线=启动引导 */}
      <div className="m-3 mt-2.5 flex-1 overflow-hidden rounded-2xl">
        {info?.gatewayUp ? (
          frameOk ? (
            <iframe
              src={OC_UI}
              className="h-full w-full rounded-2xl border border-white/[0.08] bg-background"
              onError={() => setFrameOk(false)}
              title="OpenClaw Control UI"
            />
          ) : (
            <div className="glass flex h-full flex-col items-center justify-center gap-3 rounded-2xl text-sm text-muted-foreground">
              Control UI 不允许内嵌，请点右上「新标签打开」
            </div>
          )
        ) : (
          <div className="glass flex h-full flex-col items-center justify-center rounded-2xl px-6">
            <div className="aurora-bg shadow-pop mb-4 flex h-14 w-14 items-center justify-center rounded-2xl"><span className="text-2xl">🦞</span></div>
            <div className="text-lg font-semibold">OpenClaw · 个人 AI 助理平台</div>
            <div className="mt-1 max-w-md text-center text-xs text-muted-foreground">
              点上方「启动 Gateway」拉起 Control UI（多智能体 / 多通道消息 / 定时任务都在它的界面里管理）
            </div>
          </div>
        )}
      </div>

      {/* 底部状态条 */}
      <div className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-white/[0.06] px-3 py-1.5 text-[10px] text-muted-foreground/60">
        <Loader2 className={cn('h-3 w-3', !info && 'animate-spin')} />
        {info?.gatewayUp ? 'Control UI 已内嵌 · 每 5 秒自动巡检' : '等待启动 · 小鸣管理壳'}
        <span className="ml-auto">作者 冯麒鸣 · 微信 Aigc1668888</span>
      </div>
    </div>
  );
}
