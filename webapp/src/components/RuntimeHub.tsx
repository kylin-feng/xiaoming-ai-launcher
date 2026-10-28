// RuntimeHub —— 独立版本的「运行时中心」：欢迎页顶部的本运行时专属面板
//（状态/档案/快捷动作/专属示例）。聚合版（all）不渲染。
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { FLAVOR } from '@/flavor';
import { Loader2 } from 'lucide-react';

interface Info {
  kind: string;
  webUp?: boolean; webUrl?: string;
  profiles?: string[];
  providers?: string[]; mcpServers?: string[];
  version?: string;
  gatewayUp?: boolean; controlUrl?: string; agents?: string[];
}

export default function RuntimeHub({ onPick }: { onPick?: (t: string) => void }) {
  const [info, setInfo] = useState<Info | null>(null);

  useEffect(() => {
    if (FLAVOR.id === 'all') return;
    api.invoke('runtime:info').then(setInfo).catch(() => setInfo({ kind: FLAVOR.id }));
  }, []);

  if (FLAVOR.id === 'all') return null;

  const dots = (up?: boolean) => (
    <span className={`h-1.5 w-1.5 rounded-full ${up ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
  );
  const launch = () => api.invoke('agents:launch', FLAVOR.id).catch(() => {});

  const body = (() => {
    if (!info) return <span className="flex items-center gap-2 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> 读取运行时状态…</span>;
    switch (info.kind) {
      case 'dsh':
        return (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1.5">{dots(info.webUp)} Web UI {info.webUp ? '在线' : '未启动'}</span>
            <button className="text-primary hover:underline" onClick={() => info.webUp ? window.open(info.webUrl) : launch()}>
              {info.webUp ? '打开 Web UI →' : '启动 dsh Web →'}
            </button>
            {!!info.profiles?.length && <span className="text-muted-foreground">profiles：{info.profiles.join(' · ')}</span>}
          </div>
        );
      case 'pi':
        return (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-muted-foreground">providers：{(info.providers || []).join(' · ') || '未配置'}</span>
            <span className="text-muted-foreground">MCP：{(info.mcpServers || []).join(' · ') || '无'}</span>
            <button className="text-primary hover:underline" onClick={launch}>打开 pi 终端 →</button>
          </div>
        );
      case 'hermes':
        return (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-muted-foreground">{info.version || 'hermes'}</span>
            <button className="text-primary hover:underline" onClick={launch}>打开 Hermes TUI →</button>
          </div>
        );
      case 'openclaw':
        return (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1.5">{dots(info.gatewayUp)} Gateway {info.gatewayUp ? '在线' : '未启动'}</span>
            <button className="text-primary hover:underline" onClick={() => info.gatewayUp ? window.open(info.controlUrl) : launch()}>
              {info.gatewayUp ? '打开 Control UI →' : '启动 Gateway →'}
            </button>
            <span className="text-muted-foreground">agents：{(info.agents || []).join(' · ')}</span>
          </div>
        );
      default:
        return null;
    }
  })();

  const example: Record<string, string> = {
    dsh: '用 dsh 无头模式跑一个任务：总结 D:/docs 下的文档',
    pi: '用 pi 帮我写一个 TODO 命令行应用（多文件）',
    hermes: '让 Hermes 自治完成：调研一个主题并产出报告',
    openclaw: '通过 OpenClaw 给我安排明天的日程提醒',
  };

  return (
    <div className="glass aurora-edge mb-5 w-full max-w-[520px] rounded-2xl px-4 py-3">
      <div className="mb-1.5 flex items-center gap-2 text-xs font-medium">
        <span className="text-base leading-none">{FLAVOR.emoji}</span>
        {FLAVOR.brand} · 运行时中心
      </div>
      {body}
      {example[FLAVOR.id] && (
        <button className="mt-2 text-[11px] text-muted-foreground/70 transition-colors hover:text-primary"
          onClick={() => onPick?.(example[FLAVOR.id])}>
          试试：{example[FLAVOR.id]}
        </button>
      )}
    </div>
  );
}
