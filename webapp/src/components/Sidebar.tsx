import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, relTime } from '@/lib/utils';
import type { Conversation, Skill } from '@/types';
import {
  ChevronDown, ChevronRight, FolderPlus, MessageSquare, Plus,
  Search, Settings, Sparkles, Trash2, Zap,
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
}

const COLLAPSED_KEY = 'xm.collapsedFolders';

export default function Sidebar(p: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '{}'); } catch { return {}; }
  });
  const [skillQuery, setSkillQuery] = useState('');
  const [tab, setTab] = useState<'chats' | 'skills'>('chats');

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
    return p.skills.filter((s) => (s.name + (s.zhName || '') + s.description).toLowerCase().includes(q));
  }, [p.skills, skillQuery]);

  const skillsByCat = useMemo(() => {
    const g: Record<string, Skill[]> = {};
    for (const s of filteredSkills) {
      const c = s.category || 'General';
      if (!g[c]) g[c] = [];
      g[c].push(s);
    }
    return g;
  }, [filteredSkills]);

  function toggleCollapse(f: string) {
    setCollapsed((m) => {
      const next = { ...m, [f]: !m[f] };
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* */ }
      return next;
    });
  }

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r bg-muted/20">
      {/* Header */}
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary/70 shadow-sm">
          <Zap className="h-4 w-4 text-primary-foreground" />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold tracking-tight">Xiaoming</div>
          <div className="text-[10px] text-muted-foreground">AI Launcher</div>
        </div>
        <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" onClick={p.onOpenSettings} title="Settings">
          <Settings className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* Tab Switch */}
      <div className="mx-3 mb-2 flex rounded-lg bg-muted p-0.5">
        <button
          className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all',
            tab === 'chats' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => setTab('chats')}
        >
          <MessageSquare className="h-3 w-3" />Chats
        </button>
        <button
          className={cn('flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-all',
            tab === 'skills' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => setTab('skills')}
        >
          <Sparkles className="h-3 w-3" />Skills
        </button>
      </div>

      {tab === 'chats' ? (
        <ChatsTab groups={groups} folderNames={folderNames} collapsed={collapsed} toggleCollapse={toggleCollapse} p={p} />
      ) : (
        <SkillsTab
          skills={filteredSkills}
          skillsByCat={skillsByCat}
          skillQuery={skillQuery}
          setSkillQuery={setSkillQuery}
          activeSkills={p.activeSkills}
          onActivate={p.onActivateSkill}
        />
      )}
    </aside>
  );
}

function ChatsTab({ groups, folderNames, collapsed, toggleCollapse, p }: {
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
          <Plus className="h-4 w-4" />New Chat
        </Button>
      </div>
      <ScrollArea className="flex-1 px-2 pb-4">
        {recent.length > 0 && <ConvGroup label="Recent" conversations={recent} p={p} />}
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
          <FolderPlus className="h-3 w-3" />New Folder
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
        'group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-[7px] text-xs transition-colors hover:bg-accent/50',
        c.id === p.curId && 'bg-primary/10 text-primary hover:bg-primary/15',
      )}
      onClick={() => p.onSelect(c.id)}
    >
      <MessageSquare className={cn('h-3 w-3 shrink-0', c.id === p.curId ? 'text-primary' : 'text-muted-foreground/50')} />
      <span className="min-w-0 flex-1 truncate font-medium">{c.title || 'Untitled'}</span>
      <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground/50 group-hover:hidden">{relTime(c.updatedAt)}</span>
      <div className="hidden shrink-0 gap-0.5 group-hover:flex">
        <button className="p-0.5 text-muted-foreground/50 hover:text-foreground" title="Move"
          onClick={(e) => {
            e.stopPropagation();
            const f = prompt('Move to folder (empty = none)', c.folder || '');
            if (f !== null) p.onMove(c.id, f.trim());
          }}>
          <FolderPlus className="h-3 w-3" />
        </button>
        <button className="p-0.5 text-muted-foreground/50 hover:text-destructive" title="Delete"
          onClick={(e) => { e.stopPropagation(); p.onDelete(c.id); }}>
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

function SkillsTab({ skills, skillsByCat, skillQuery, setSkillQuery, activeSkills, onActivate }: {
  skills: Skill[];
  skillsByCat: Record<string, Skill[]>;
  skillQuery: string;
  setSkillQuery: (v: string) => void;
  activeSkills: string[];
  onActivate: (name: string) => void;
}) {
  const [catCollapsed, setCatCollapsed] = useState<Record<string, boolean>>({});
  return (
    <>
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground/50" />
          <Input value={skillQuery} onChange={(e) => setSkillQuery(e.target.value)}
            placeholder="Search skills" className="h-8 rounded-lg pl-7 text-xs" />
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
                  const active = activeSkills.includes(s.name);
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
        {!skills.length && <div className="py-6 text-center text-xs text-muted-foreground">No skills found</div>}
      </ScrollArea>
    </>
  );
}
