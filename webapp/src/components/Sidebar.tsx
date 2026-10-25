import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { api } from '@/lib/api';
import { cn, relTime } from '@/lib/utils';
import type { AgentInfo, Conversation, Skill } from '@/types';
import {
  ChevronDown, ChevronRight, FolderPlus, Plus, RefreshCw, Search, Settings, Sparkles, Trash2,
} from 'lucide-react';

interface Props {
  convs: Conversation[];
  curId: string;
  folders: string[];
  skills: Skill[];
  activeSkills: string[];
  agents: AgentInfo[];
  onSelect: (id: string) => void;
  onNew: () => void;
  onNewFolder: () => void;
  onMove: (id: string, folder: string) => void;
  onDelete: (id: string) => void;
  onActivateSkill: (name: string) => void;
  onRefreshAgents: () => void;
  onOpenSettings: () => void;
}

export default function Sidebar(p: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [catCollapsed, setCatCollapsed] = useState<Record<string, boolean>>({});
  const [skillQuery, setSkillQuery] = useState('');
  const [installLog, setInstallLog] = useState<Record<string, string>>({});

  const sorted = useMemo(() => [...p.convs].sort((a, b) => b.updatedAt - a.updatedAt), [p.convs]);
  const groups = useMemo(() => {
    const g = new Map<string, Conversation[]>();
    for (const c of sorted) {
      const k = c.folder || '';
      if (!g.has(k)) g.set(k, []);
      g.get(k)!.push(c);
    }
    return g;
  }, [sorted]);
  const folderNames = useMemo(() => {
    const s = new Set(p.folders);
    p.convs.forEach((c) => c.folder && s.add(c.folder));
    return [...s].sort((a, b) => a.localeCompare(b, 'zh'));
  }, [p.folders, p.convs]);

  const filteredSkills = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    if (!q) return p.skills;
    return p.skills.filter((s) =>
      (s.name + (s.zhName || '') + s.description).toLowerCase().includes(q),
    );
  }, [p.skills, skillQuery]);

  const skillsByCategory = useMemo(() => {
    const g: Record<string, Skill[]> = {};
    for (const s of p.skills) {
      const cat = s.category || '未分类';
      if (!g[cat]) g[cat] = [];
      g[cat].push(s);
    }
    return g;
  }, [p.skills]);

  async function install(id: string) {
    setInstallLog((m: Record<string, string>) => ({ ...m, [id]: '安装中…' }));
    await api.installAgent(id);
    // 进度经 connectEvents；这里轮询兜底
    const t = setInterval(() => {
      api.listAgents().then((l: AgentInfo[]) => {
        const a = l.find((x) => x.id === id);
        if (a?.installed) {
          clearInterval(t);
          setInstallLog((m) => ({ ...m, [id]: '' }));
          p.onRefreshAgents();
        }
      });
    }, 3000);
    setTimeout(() => clearInterval(t), 300000);
  }

  return (
    <aside className="flex w-72 flex-col border-r bg-muted/30">
      {/* 品牌 */}
      <div className="flex items-center gap-2.5 px-4 py-3.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground font-bold">鸣</div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">小鸣AI启动器</div>
          <div className="text-[11px] text-muted-foreground">一键装好你的 AI 军团</div>
        </div>
        <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" onClick={p.onOpenSettings} title="设置">
          <Settings className="h-4 w-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1">
        {/* 对话区 */}
        <section className="px-2">
          <div className="flex items-center px-2 py-1.5 text-xs text-muted-foreground">
            对话
            <Button variant="ghost" size="icon" className="ml-auto h-6 w-6" onClick={() => p.onNew()} title="新对话"><Plus className="h-3.5 w-3.5" /></Button>
            <Button variant="ghost" size="icon" className="h-6 w-6" onClick={p.onNewFolder} title="新建文件夹"><FolderPlus className="h-3.5 w-3.5" /></Button>
          </div>
          {/* 未分类 */}
          {(groups.get('') || []).map((c) => (
            <ConvItem key={c.id} c={c} active={c.id === p.curId} {...p} />
          ))}
          {folderNames.map((f) => (
            <div key={f}>
              <button
                className="flex w-full items-center gap-1 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => setCollapsed((m) => ({ ...m, [f]: !m[f] }))}
              >
                {collapsed[f] ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                {f}
                <span className="ml-auto opacity-60">{(groups.get(f) || []).length}</span>
              </button>
              {!collapsed[f] && (groups.get(f) || []).map((c) => <ConvItem key={c.id} c={c} active={c.id === p.curId} {...p} />)}
            </div>
          ))}
        </section>

        {/* AI 启动器 */}
        <section className="mt-3 px-2">
          <div className="flex items-center px-2 py-1.5 text-xs text-muted-foreground">
            AI 启动器
            <Button variant="ghost" size="icon" className="ml-auto h-6 w-6" onClick={p.onRefreshAgents} title="重新探测"><RefreshCw className="h-3 w-3" /></Button>
          </div>
          <div className="space-y-1 px-1">
            {p.agents.map((a) => (
              <div key={a.id} className="group rounded-lg px-2 py-1.5 hover:bg-accent/50">
                <div className="flex items-center gap-2">
                  <span className="text-base">{a.icon}</span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <span className="truncate">{a.name}</span>
                      {a.installed ? (
                        <Badge variant="success" className="px-1 py-0 text-[9px]">{a.version.slice(0, 10)}</Badge>
                      ) : null}
                      {a.serviceUp ? <Badge variant="secondary" className="px-1 py-0 text-[9px]">在线</Badge> : null}
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground" title={a.zh}>{a.zh}</div>
                  </div>
                  {a.installed ? (
                    <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      {a.serviceUp && a.serviceUrl ? (
                        <Button variant="secondary" size="sm" className="h-6 px-2 text-[10px]" onClick={() => window.open(a.serviceUrl, '_blank')}>Web</Button>
                      ) : null}
                      <Button variant="secondary" size="sm" className="h-6 px-2 text-[10px]" onClick={() => api.launchAgent(a.id)}>启动</Button>
                    </div>
                  ) : (
                    <Button size="sm" className="h-6 px-2 text-[10px]" onClick={() => install(a.id)}>安装</Button>
                  )}
                </div>
                {installLog[a.id] ? <div className="mt-1 text-[10px] text-muted-foreground">{installLog[a.id]}</div> : null}
              </div>
            ))}
            {!p.agents.length && <div className="px-2 text-[11px] text-muted-foreground">探测中…</div>}
          </div>
        </section>

        {/* 技能区：分类分组 */}
        <section className="mt-3 px-2 pb-6">
          <div className="flex items-center px-2 py-1.5 text-xs text-muted-foreground">
            技能
            <Badge variant="secondary" className="ml-1.5 px-1.5 py-0 text-[9px]">{p.skills.length}</Badge>
          </div>
          <div className="relative px-1 pb-2">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={skillQuery} onChange={(e) => setSkillQuery(e.target.value)} placeholder="搜索技能" className="h-7 pl-8 text-xs" />
          </div>
          {/* 搜索时平铺，否则按分类折叠 */}
          {skillQuery.trim() ? (
            <div className="space-y-0.5 px-1">
              {filteredSkills.map((s) => (
                <SkillItem key={s.id} s={s} active={p.activeSkills.includes(s.name)} onActivate={p.onActivateSkill} />
              ))}
            </div>
          ) : (
            Object.entries(skillsByCategory).map(([cat, list]) => (
              <div key={cat}>
                <button
                  className="flex w-full items-center gap-1 px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground"
                  onClick={() => setCatCollapsed((m) => ({ ...m, [cat]: !m[cat] }))}
                >
                  {catCollapsed[cat] ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  {cat}
                  <span className="ml-auto opacity-60">{list.length}</span>
                </button>
                {!catCollapsed[cat] && (
                  <div className="space-y-0.5 px-1">
                    {list.map((s) => (
                      <SkillItem key={s.id} s={s} active={p.activeSkills.includes(s.name)} onActivate={p.onActivateSkill} />
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      </ScrollArea>
    </aside>
  );
}

function SkillItem({ s, active, onActivate }: { s: Skill; active: boolean; onActivate: (n: string) => void }) {
  return (
    <button
      onClick={() => onActivate(s.name)}
      title={s.whenToUse || s.description}
      className={cn(
        'flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent/50',
        active && 'bg-primary/15 ring-1 ring-primary/40',
      )}
    >
      <Sparkles className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-xs font-medium'>{s.zhName || s.name}</span>
        <span className='block truncate text-[10px] text-muted-foreground'>{s.description}</span>
      </span>
    </button>
  );
}
function ConvItem({ c, active, onMove, onDelete, onSelect }: Props & { c: Conversation; active: boolean }) {
  return (
    <div
      onClick={() => onSelect(c.id)}
      className={cn(
        'group flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-accent/50',
        active && 'bg-accent text-accent-foreground',
      )}
    >
      <span className="min-w-0 flex-1 truncate">{c.title || '新对话'}</span>
      <span className="text-[10px] text-muted-foreground opacity-0 group-hover:opacity-0" style={{ opacity: undefined }}>{relTime(c.updatedAt)}</span>
      <span className="hidden gap-1 group-hover:flex">
        <button
          className="text-muted-foreground hover:text-foreground"
          title="移动到文件夹"
          onClick={(e) => {
            e.stopPropagation();
            const f = prompt('移动到文件夹（留空=未分类）', c.folder || '');
            if (f !== null) onMove(c.id, f.trim());
          }}
        >
          <FolderPlus className="h-3 w-3" />
        </button>
        <button
          className="text-muted-foreground hover:text-destructive"
          title="删除对话"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(c.id);
          }}
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </span>
      <span className="text-[10px] text-muted-foreground group-hover:hidden">{relTime(c.updatedAt)}</span>
    </div>
  );
}
