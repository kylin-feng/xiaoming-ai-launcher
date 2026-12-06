import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, relTime } from '@/lib/utils';
import { api } from '@/lib/api';
import { FLAVOR } from '@/flavor';
import type { Conversation, Skill } from '@/types';
import {
  BookOpen, Brain, ChevronDown, ChevronRight, FileSpreadsheet,
  FolderPlus, FolderTree, Globe, Loader2, MessageSquare, Newspaper, Plus,
  Puzzle, Search, Settings, Sparkles, Trash2, Users, MonitorPlay,
} from 'lucide-react';

interface Props {
  convs: Conversation[];
  curId: string;
  folders: string[];
  skills: Skill[];
  activeSkills: string[];
  onSelect: (id: string) => void;
  onNew: () => void;
  onNewFolder: () => void;
  onMove: (id: string, folder: string) => void;
  onDelete: (id: string) => void;
  onActivateSkill: (name: string) => void;
  onOpenSettings: () => void;
  showPluginsTab?: boolean;
  onSelectEmployee?: (emp: { id: string; name: string; emoji: string; persona?: string; skills?: string[]; runtime?: string }) => void;
  showStaffTab?: boolean;
}

const COLLAPSED_KEY = 'xm.collapsedFolders';

export default function Sidebar(p: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '{}'); } catch { return {}; }
  });
  const [skillQuery, setSkillQuery] = useState('');
  const [tab, setTab] = useState<'chats' | 'skills' | 'plugins' | 'staff'>('chats');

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

  const filtered技能 = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    if (!q) return p.skills;
    return p.skills.filter((s) => (s.name + (s.zhName || '') + s.description).toLowerCase().includes(q));
  }, [p.skills, skillQuery]);

  const skillsByCat = useMemo(() => {
    const g: Record<string, Skill[]> = {};
    for (const s of filtered技能) {
      const c = s.category || '通用';
      if (!g[c]) g[c] = [];
      g[c].push(s);
    }
    return g;
  }, [filtered技能]);

  function toggleCollapse(f: string) {
    setCollapsed((m) => {
      const next = { ...m, [f]: !m[f] };
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* */ }
      return next;
    });
  }

  return (
    <aside className="glass m-3 mr-2 flex w-[260px] shrink-0 flex-col rounded-2xl">
      {/* Header */}
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <div className="aurora-bg flex h-8 w-8 items-center justify-center rounded-lg shadow-sm">
          <span className="text-base leading-none">{FLAVOR.emoji}</span>
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold tracking-tight"><span className="aurora-text">{FLAVOR.brand}</span></div>
          <div className="text-[10px] text-muted-foreground">{FLAVOR.sub}</div>
        </div>
        <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" onClick={p.onOpenSettings} title="Settings">
          <Settings className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Tab Switch */}
      <div className="glass-inner mx-3 mb-2 flex rounded-xl p-1">
        <button
          className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all',
            tab === 'chats' ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => setTab('chats')}
        >
          <MessageSquare className="h-3 w-3" />对话
        </button>
        <button
          className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all',
            tab === 'skills' ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => setTab('skills')}
        >
          <Sparkles className="h-3 w-3" />技能
        </button>
        {p.showPluginsTab !== false && (
          <button
            className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all',
              tab === 'plugins' ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => setTab('plugins')}
          >
            <Puzzle className="h-3 w-3" />插件
          </button>
        )}
        {p.showStaffTab !== false && (
          <button
            className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all',
              tab === 'staff' ? 'bg-white/10 text-foreground' : 'text-muted-foreground hover:text-foreground')}
            onClick={() => setTab('staff')}
          >
            <Users className="h-3 w-3" />员工
          </button>
        )}
      </div>

      {tab === 'chats' ? (
        <对话Tab groups={groups} folderNames={folderNames} collapsed={collapsed} toggleCollapse={toggleCollapse} p={p} />
      ) : tab === 'skills' ? (
        <技能Tab
          skills={filtered技能}
          skillsByCat={skillsByCat}
          skillQuery={skillQuery}
          setSkillQuery={setSkillQuery}
          active技能={p.activeSkills}
          onActivate={p.onActivateSkill}
        />
      ) : tab === 'plugins' ? (
        <插件Tab />
      ) : (
        <员工Tab skills={p.skills} onSelectEmployee={p.onSelectEmployee} onChat={() => setTab('chats')} />
      )}

      {/* 关于 / 商务 */}
      <div className="mx-3 mb-3 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2 leading-tight">
        <div className="text-[10px] text-muted-foreground/70">作者 冯麒鸣 · 微信 Aigc1668888</div>
        <div className="text-[9px] text-muted-foreground/45">欢迎商务合作</div>
      </div>
    </aside>
  );
}

function 对话Tab({ groups, folderNames, collapsed, toggleCollapse, p }: {
  groups: Map<string, Conversation[]>;
  folderNames: string[];
  collapsed: Record<string, boolean>;
  toggleCollapse: (f: string) => void;
  p: Props;
}) {
  const recent = groups.get('') || [];
  return (
    <>
      <div className="px-3 pb-2">
        <Button onClick={p.onNew} className="h-9 w-full justify-start gap-2 rounded-xl text-[13px]" variant="outline">
          <Plus className="h-4 w-4" />新对话
        </Button>
      </div>
      <ScrollArea className="flex-1 px-2 pb-4">
        {recent.length > 0 && <ConvGroup label="最近" conversations={recent} p={p} />}
        {folderNames.map((f) => (
          <div key={f} className="mt-1">
            <button
              className="group flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              onClick={() => toggleCollapse(f)}
            >
              {collapsed[f] ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              <span className="truncate">{f}</span>
              <span className="ml-auto text-[9px] tabular-nums opacity-50">{(groups.get(f) || []).length}</span>
            </button>
            {!collapsed[f] && (
              <div className="ml-2 border-l border-border/50 pl-1">
                {(groups.get(f) || []).map((c) => <ConvItem key={c.id} c={c} p={p} />)}
              </div>
            )}
          </div>
        ))}
        <button
          className="mt-2 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] text-muted-foreground/60 hover:bg-accent/40 hover:text-muted-foreground"
          onClick={p.onNewFolder}
        >
          <FolderPlus className="h-3 w-3" />新建文件夹
        </button>
      </ScrollArea>
    </>
  );
}

function ConvGroup({ label, conversations, p }: { label: string; conversations: Conversation[]; p: Props }) {
  return (
    <div className="mb-1">
      <div className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">{label}</div>
      {conversations.map((c) => <ConvItem key={c.id} c={c} p={p} />)}
    </div>
  );
}

function ConvItem({ c, p }: { c: Conversation; p: Props }) {
  return (
    <div
      className={cn(
        'group flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-[7px] text-xs transition-colors hover:bg-accent/50',
        c.id === p.curId && 'bg-white/[0.09] text-foreground',
      )}
      onClick={() => p.onSelect(c.id)}
    >
      {c.employee ? (
        <span className="shrink-0 text-sm leading-none" title={'数字员工：' + c.employee.name}>{c.employee.emoji}</span>
      ) : (
        <MessageSquare className={cn('h-3 w-3 shrink-0', c.id === p.curId ? 'text-primary' : 'text-muted-foreground/50')} />
      )}
      <span className="min-w-0 flex-1 truncate font-medium">{c.title || '未命名'}</span>
      <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground/50 group-hover:hidden">{relTime(c.updatedAt)}</span>
      <div className="hidden shrink-0 gap-0.5 group-hover:flex">
        <button className="p-0.5 text-muted-foreground/50 hover:text-foreground" title="移动"
          onClick={(e) => {
            e.stopPropagation();
            const f = prompt('移动到文件夹（留空=未分类）', c.folder || '');
            if (f !== null) p.onMove(c.id, f.trim());
          }}>
          <FolderPlus className="h-3 w-3" />
        </button>
        <button className="p-0.5 text-muted-foreground/50 hover:text-destructive" title="删除"
          onClick={(e) => { e.stopPropagation(); p.onDelete(c.id); }}>
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

function 技能Tab({ skills, skillsByCat, skillQuery, setSkillQuery, active技能, onActivate }: {
  skills: Skill[];
  skillsByCat: Record<string, Skill[]>;
  skillQuery: string;
  setSkillQuery: (v: string) => void;
  active技能: string[];
  onActivate: (name: string) => void;
}) {
  const [catCollapsed, setCatCollapsed] = useState<Record<string, boolean>>({});
  return (
    <>
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground/50" />
          <Input value={skillQuery} onChange={(e) => setSkillQuery(e.target.value)}
            placeholder="搜索技能" className="h-8 rounded-lg pl-7 text-xs" />
        </div>
      </div>
      <ScrollArea className="flex-1 px-2 pb-4">
        {Object.entries(skillsByCat).map(([cat, list]) => (
          <div key={cat} className="mb-1">
            <button
              className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-accent/50"
              onClick={() => setCatCollapsed((m) => ({ ...m, [cat]: !m[cat] }))}
            >
              {catCollapsed[cat] ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              {cat}
              <span className="ml-auto text-[9px] tabular-nums opacity-50">{list.length}</span>
            </button>
            {!catCollapsed[cat] && (
              <div className="ml-1">
                {list.map((s) => {
                  const active = active技能.includes(s.name);
                  return (
                    <button key={s.id} onClick={() => onActivate(s.name)} title={s.whenToUse || s.description}
                      className={cn(
                        'flex w-full items-start gap-2 rounded-lg px-2.5 py-[7px] text-left text-xs transition-colors hover:bg-accent/50',
                        active && 'bg-primary/10 text-primary hover:bg-primary/15',
                      )}>
                      <Sparkles className={cn('mt-0.5 h-3 w-3 shrink-0', active ? 'text-primary' : 'text-muted-foreground/40')} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{s.zhName || s.name}</span>
                        <span className="block truncate text-[10px] text-muted-foreground/60">{s.description}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {!skills.length && <div className="py-6 text-center text-xs text-muted-foreground">未找到技能</div>}
      </ScrollArea>
    </>
  );
}

/* ---------- 插件 Tab：外部 MCP server 即插件，装进来即可被聊天调度 ---------- */
interface PluginItem { id: string; name: string; command: string; args: string[]; enabled: boolean; status: string; toolCount: number; }
interface PluginPreset { id: string; name: string; icon: string; desc: string; command: string; args: string[]; }

// 预设图标映射（id → Lucide 图标组件；禁 emoji，统一线性图标）
const PRESET_ICONS: Record<string, typeof Puzzle> = {
  fetch: Globe, memory: Brain, filesystem: FolderTree, context7: BookOpen,
  playwright: MonitorPlay, hotnews: Newspaper, excel: FileSpreadsheet,
};

function 插件Tab() {
  const [items, setItems] = useState<PluginItem[]>([]);
  const [presets, setPresets] = useState<PluginPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ id: '', name: '', command: '', args: '' });
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setItems((await api.invoke('plugins:list')) as PluginItem[]);
      setPresets((await api.invoke('plugins:presets')) as PluginPreset[]);
    } catch { /* */ }
    setLoading(false);
  }
  useEffect(() => { refresh(); }, []);

  const installPreset = async (ps: PluginPreset) => {
    setBusy(true);
    try {
      const r = await api.invoke('plugins:add', { id: ps.id, name: ps.name, command: ps.command, args: ps.args });
      if (!(r && r.ok)) alert((r && r.error) || '安装失败');
      await refresh();
    } finally { setBusy(false); }
  };

  const add = async () => {
    if (!form.id.trim() || !form.command.trim()) return;
    setBusy(true);
    try {
      const r = await api.invoke('plugins:add', {
        id: form.id, name: form.name || form.id, command: form.command,
        args: form.args.trim() ? form.args.trim().split(/\s+/) : [],
      });
      if (r && r.ok) { setAdding(false); setForm({ id: '', name: '', command: '', args: '' }); await refresh(); }
      else alert((r && r.error) || '添加失败');
    } finally { setBusy(false); }
  };

  const toggle = async (id: string) => { await api.invoke('plugins:toggle', id).catch(() => {}); refresh(); };
  const remove = async (id: string) => { if (confirm('删除该插件？')) { await api.invoke('plugins:remove', id).catch(() => {}); refresh(); } };

  return (
    <ScrollArea className="flex-1 px-2 pb-4">
      <div className="px-1.5 py-2 text-[10px] leading-relaxed text-muted-foreground/70">
        插件 = 任意 MCP 服务器。装好后其工具自动并入聊天，可被直接调用。例：npx -y @modelcontextprotocol/server-filesystem D:/
      </div>

      {items.map((pl) => (
        <div key={pl.id} className="glass-inner mb-1.5 rounded-xl px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full',
              pl.status === 'ok' ? 'bg-emerald-500' : pl.status === 'off' ? 'bg-muted-foreground/30' : 'bg-destructive')}
              title={pl.status} />
            <span className="truncate text-[11px] font-medium">{pl.name}</span>
            <span className="ml-auto shrink-0 text-[9px] tabular-nums text-muted-foreground/60">
              {pl.status === 'ok' ? pl.toolCount + ' 工具' : pl.status === 'off' ? '已停用' : '连接失败'}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[9px] text-muted-foreground/50" title={[pl.command, ...pl.args].join(' ')}>
            {pl.command} {pl.args.join(' ')}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button className="rounded px-1.5 py-0.5 text-[9px] text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              onClick={() => toggle(pl.id)}>{pl.enabled ? '停用' : '启用'}</button>
            <button className="rounded px-1.5 py-0.5 text-[9px] text-muted-foreground/60 hover:bg-accent/50 hover:text-destructive"
              onClick={() => remove(pl.id)}>删除</button>
          </div>
        </div>
      ))}

      {!loading && !items.length && (
        <div className="py-4 text-center text-xs text-muted-foreground">还没有插件，下面挑一个一键安装</div>
      )}
      {loading && <div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground/50" /></div>}

      {/* 推荐插件：开源 MCP server 一键装 */}
      {!loading && (
        <div className="mt-2 px-1.5 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">推荐插件</div>
      )}
      {presets.map((ps) => {
        const installed = items.some((it) => it.id === ps.id);
        return (
          <div key={ps.id} className="glass-inner mb-1.5 flex items-center gap-2 rounded-xl px-2.5 py-1.5">
            {(() => { const Ic = PRESET_ICONS[ps.id] || Puzzle; return <Ic className="h-3.5 w-3.5 shrink-0 text-muted-foreground/70" />; })()}
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[11px] font-medium">{ps.name}</div>
              <div className="truncate text-[9px] text-muted-foreground/60" title={ps.desc}>{ps.desc}</div>
            </div>
            <button
              disabled={busy || installed}
              className={cn('shrink-0 rounded px-2 py-0.5 text-[9px] transition-colors',
                installed ? 'text-emerald-600' : 'text-primary hover:bg-primary/10')}
              onClick={() => !installed && installPreset(ps)}
            >{installed ? '已装' : '安装'}</button>
          </div>
        );
      })}
      <div className="px-1.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">自定义</div>

      {adding ? (
        <div className="glass-inner mt-2 space-y-1.5 rounded-xl p-2.5">
          <Input value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="ID（英文，如 fs）" className="h-7 text-[11px]" />
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="显示名（可空）" className="h-7 text-[11px]" />
          <Input value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder="命令，如 npx / node / pipx" className="h-7 text-[11px]" />
          <Input value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} placeholder="参数（空格分隔，可空）" className="h-7 text-[11px]" />
          <div className="flex gap-1.5 pt-0.5">
            <Button size="sm" className="h-7 flex-1 text-[11px]" disabled={busy} onClick={add}>保存</Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setAdding(false)}>取消</Button>
          </div>
        </div>
      ) : (
        <button
          className="mt-2 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] text-muted-foreground/60 hover:bg-accent/40 hover:text-muted-foreground"
          onClick={() => setAdding(true)}
        >
          <Plus className="h-3 w-3" />添加插件
        </button>
      )}
    </ScrollArea>
  );
}

/* ---------- 员工 Tab：数字员工档案（人设+技能包+运行时），一键对话/启动 ---------- */
interface EmployeeItem { id: string; name: string; emoji: string; persona: string; skills: string[]; runtime: string; }

function 员工Tab({ skills, onSelectEmployee, onChat }: {
  skills: Skill[];
  onSelectEmployee?: (emp: EmployeeItem) => void;
  onChat: () => void;
}) {
  const [items, setItems] = useState<EmployeeItem[]>([]);
  const [presetsEmp, setPresetsEmp] = useState<{ id: string; name: string; emoji: string; persona: string; skills: string[] }[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EmployeeItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', emoji: '🤖', persona: '', runtime: 'local' });
  const [picked, setPicked] = useState<string[]>([]);

  async function refresh() {
    try {
      const [list, presets] = await Promise.all([
        api.invoke('employees:list'),
        api.invoke('employees:presets').catch(() => []),
      ]);
      setItems(list as EmployeeItem[]);
      setPresetsEmp((presets || []) as typeof presetsEmp);
    } catch { /* */ }
    setLoading(false);
  }
  useEffect(() => { refresh(); }, []);

  const installPresetEmp = async (ps: { id: string; name: string; emoji: string; persona: string; skills: string[] }) => {
    setBusy(true);
    try {
      const r = await api.invoke('employees:save', { id: ps.id, name: ps.name, emoji: ps.emoji, persona: ps.persona, skills: ps.skills, runtime: 'local' });
      if (!(r && r.ok)) alert((r && r.error) || '创建失败');
      await refresh();
    } finally { setBusy(false); }
  };

  const startEdit = (emp: EmployeeItem) => {
    setEditing(emp); setAdding(false);
    setForm({ name: emp.name, emoji: emp.emoji, persona: emp.persona, runtime: emp.runtime });
    setPicked(emp.skills || []);
  };
  const startAdd = () => { setEditing(null); setAdding(true); setForm({ name: '', emoji: '🤖', persona: '', runtime: 'local' }); setPicked([]); };

  const save = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const r = await api.invoke('employees:save', { id: editing?.id, ...form, skills: picked });
      if (r && r.ok) { setAdding(false); setEditing(null); await refresh(); }
      else alert((r && r.error) || '保存失败');
    } finally { setBusy(false); }
  };

  const chat = (emp: EmployeeItem) => { onSelectEmployee?.(emp); onChat(); };
  const launch = async (emp: EmployeeItem) => {
    if (emp.runtime === 'local') { chat(emp); return; }
    const r = await api.launchAgent(emp.runtime).catch(() => null);
    alert(r && r.ok ? `已在新窗口启动 ${emp.runtime}（人设与技能包见员工档案）` : `启动失败：${emp.runtime}`);
  };

  return (
    <ScrollArea className="flex-1 px-2 pb-4">
      <div className="px-1.5 py-2 text-[10px] leading-relaxed text-muted-foreground/70">
        数字员工 = 人设卡 + 技能包 + 专属记忆。点「对话」以此员工身份在主聊天工作。
      </div>

      {items.map((emp) => (
        <div key={emp.id} className="glass-inner mb-1.5 rounded-xl px-2.5 py-2">
          <div className="flex items-center gap-2">
            <span className="text-base">{emp.emoji}</span>
            <span className="truncate text-[11px] font-medium">{emp.name}</span>
            <span className="ml-auto shrink-0 text-[9px] text-muted-foreground/60">{emp.runtime}</span>
          </div>
          <div className="mt-0.5 line-clamp-2 text-[9px] leading-snug text-muted-foreground/60">{emp.persona}</div>
          {!!emp.skills?.length && (
            <div className="mt-1 truncate text-[9px] text-primary/80">🛠 {emp.skills.join(' · ')}</div>
          )}
          <div className="mt-1.5 flex items-center gap-1.5">
            <button className="rounded bg-primary/15 px-2 py-0.5 text-[9px] text-primary hover:bg-primary/25" onClick={() => chat(emp)}>对话</button>
            <button className="rounded px-1.5 py-0.5 text-[9px] text-muted-foreground hover:bg-accent/50 hover:text-foreground" onClick={() => launch(emp)}>启动{emp.runtime !== 'local' ? emp.runtime : ''}</button>
            <button className="rounded px-1.5 py-0.5 text-[9px] text-muted-foreground/60 hover:bg-accent/50 hover:text-foreground" onClick={() => startEdit(emp)}>编辑</button>
            <button className="rounded px-1.5 py-0.5 text-[9px] text-muted-foreground/60 hover:bg-accent/50 hover:text-destructive"
              onClick={async () => { if (confirm('删除该员工？')) { await api.invoke('employees:delete', emp.id).catch(() => {}); refresh(); } }}>删除</button>
          </div>
        </div>
      ))}

      {!loading && (
        <div className="px-1.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">推荐员工</div>
      )}
      {(presetsEmp || []).map((ps) => {
        const exists = items.some((it) => it.id === ps.id);
        return (
          <div key={ps.id} className="glass-inner mb-1.5 flex items-center gap-2 rounded-xl px-2.5 py-1.5">
            <span className="text-sm">{ps.emoji}</span>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-[11px] font-medium">{ps.name}</div>
              <div className="truncate text-[9px] text-muted-foreground/60" title={ps.persona}>{ps.persona.slice(0, 26)}…</div>
            </div>
            <button
              disabled={busy || exists}
              className={cn('shrink-0 rounded px-2 py-0.5 text-[9px] transition-colors',
                exists ? 'text-emerald-600' : 'text-primary hover:bg-primary/10')}
              onClick={() => installPresetEmp(ps)}
            >{exists ? '已建' : '创建'}</button>
          </div>
        );
      })}

      {!loading && <div className="px-1.5 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/50">我的员工</div>}
      {loading && <div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground/50" /></div>}

      {(adding || editing) && (
        <div className="glass-inner mt-2 space-y-1.5 rounded-xl p-2.5">
          <div className="flex gap-1.5">
            <Input value={form.emoji} onChange={(e) => setForm({ ...form, emoji: e.target.value })} className="h-7 w-12 text-center text-[13px]" placeholder="🤖" />
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-7 flex-1 text-[11px]" placeholder="员工名称" />
          </div>
          <textarea value={form.persona} onChange={(e) => setForm({ ...form, persona: e.target.value })}
            rows={3} className="glass-inner w-full resize-none rounded-lg bg-transparent px-2 py-1.5 text-[10px] outline-none" placeholder="人设：你是谁、擅长什么、输出风格…" />
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] text-muted-foreground/60">运行时</span>
            <select value={form.runtime} onChange={(e) => setForm({ ...form, runtime: e.target.value })}
              className="glass-inner h-6 rounded-md bg-transparent px-1 text-[10px] outline-none">
              {['local', 'pi', 'dsh', 'hermes', 'openclaw'].map((r) => <option key={r} value={r} className="bg-background">{r}</option>)}
            </select>
          </div>
          <div>
            <div className="mb-1 text-[9px] text-muted-foreground/60">技能包（点选）</div>
            <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto">
              {skills.map((s) => {
                const on = picked.includes(s.name);
                return (
                  <button key={s.name}
                    className={cn('rounded-full px-2 py-0.5 text-[9px] transition-colors',
                      on ? 'bg-primary/20 text-primary' : 'bg-muted/60 text-muted-foreground hover:text-foreground')}
                    onClick={() => setPicked((prev) => (on ? prev.filter((x) => x !== s.name) : [...prev, s.name]))}>
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex gap-1.5 pt-0.5">
            <Button size="sm" className="h-7 flex-1 text-[11px]" disabled={busy} onClick={save}>保存</Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => { setAdding(false); setEditing(null); }}>取消</Button>
          </div>
        </div>
      )}

      {!adding && !editing && (
        <button
          className="mt-2 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] text-muted-foreground/60 hover:bg-accent/40 hover:text-muted-foreground"
          onClick={startAdd}
        >
          <Plus className="h-3 w-3" />新建数字员工
        </button>
      )}
    </ScrollArea>
  );
}
