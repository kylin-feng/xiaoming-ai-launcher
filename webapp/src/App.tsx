import { useEffect, useRef, useState } from 'react';
import { api, connectEvents, streamChat, stopChat, getCapabilities } from '@/lib/api';
import type { AppConfig, Conversation, Skill } from '@/types';
import Sidebar from '@/components/Sidebar';
import Chat from '@/components/Chat';
import SettingsDialog from '@/components/SettingsDialog';
import MultiAgentChat from '@/components/MultiAgentChat';
import DshShell from '@/components/DshShell';
import OpenClawShell from '@/components/OpenClawShell';
import { FLAVOR } from '@/flavor';
import { Bot } from 'lucide-react';

const CONVS_KEY = 'xm.conversations';
const CUR_KEY = 'xm.currentConv';

function newConv(): Conversation {
  return { id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6), title: '新对话', folder: '', messages: [], updatedAt: Date.now() };
}

function loadConvs(): Conversation[] {
  try {
    const l = JSON.parse(localStorage.getItem(CONVS_KEY) || '[]');
    if (Array.isArray(l) && l.length) return l;
  } catch { /* */ }
  try {
    const old = JSON.parse(localStorage.getItem('codeming.conversations') || '[]');
    if (Array.isArray(old) && old.length) { localStorage.setItem(CONVS_KEY, JSON.stringify(old)); return old; }
  } catch { /* */ }
  return [newConv()];
}

export default function App() {
  const [convs, setConvs] = useState<Conversation[]>(loadConvs);
  const [curId, setCurId] = useState<string>(() => localStorage.getItem(CUR_KEY) || '');
  const [folders, setFolders] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('xm.folders') || '[]'); } catch { return []; }
  });
  const [skills, setSkills] = useState<Skill[]>([]);
  const [activeSkills, setActiveSkills] = useState<string[]>([]);
  const [config, setConfig] = useState<AppConfig>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [view, setView] = useState<'chat' | 'multi'>('chat');
  const [caps, setCaps] = useState<{ multiChat?: boolean; plugins?: boolean; employees?: boolean }>({});
  const [employee, setEmployee] = useState<{ id: string; name: string; emoji: string } | null>(null);
  const [streaming, setStreaming] = useState(false);
  // 流式文本独立状态（绕过 patchCur 闭包问题）
  const [streamText, setStreamText] = useState('');
  const [streamSteps, setStreamSteps] = useState<any[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const curIdRef = useRef<string>('');

  const cur = convs.find((c) => c.id === curId) || convs[0];
  curIdRef.current = cur.id;

  useEffect(() => {
    if (!convs.some((c) => c.id === curId)) setCurId(convs[0].id);
  }, [convs, curId]);
  useEffect(() => { localStorage.setItem(CONVS_KEY, JSON.stringify(convs)); }, [convs]);
  useEffect(() => { localStorage.setItem(CUR_KEY, curId); }, [curId]);

  useEffect(() => {
    api.getSkills().then((l: Skill[]) => { setSkills(l || []); (window as any).__xmSkills = l || []; }).catch(() => {});
    api.getConfig().then((r: { config: AppConfig }) => setConfig(r.config || {})).catch(() => {});
    const es = connectEvents({
      onSkillsUpdated: () => api.getSkills().then((l: Skill[]) => setSkills(l || [])).catch(() => {}),
      onAgentInstall: () => {},
    });
    return () => es.close();
  }, []);

  async function send(text: string) {
    if (!text.trim() || streaming) return;

    const convId = curIdRef.current;
    let outgoing = text;
    if (activeSkills.length) {
      const tags = activeSkills.map((n) => `[Skill: ${n}]`).join('\n');
      outgoing = tags + '\n' + text;
    }

    const history = [...cur.messages, { role: 'user', content: outgoing }].map((m) => ({ role: m.role, content: m.content }));

    // 添加用户消息（员工模式下给会话打员工标记）
    setConvs((prev) => prev.map((c) => c.id === convId ? {
      ...c,
      title: c.messages.length === 0 ? (employee ? employee.emoji + ' ' : '') + text.slice(0, 18) : c.title,
      employee: employee ? { id: employee.id, name: employee.name, emoji: employee.emoji } : c.employee,
      messages: [...c.messages, { role: 'user', content: text, skills: activeSkills.length ? [...activeSkills] : undefined }],
      updatedAt: Date.now(),
    } : c));

    // 重置流式状态
    setStreamText('');
    setStreamSteps([]);
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let acc = '';
    let steps: any[] = [];
    let errMsg = '';

    try {
      await streamChat(history, (ev) => {
        if (ev.type === 'chunk') {
          acc += ev.text;
          setStreamText(acc); // 直接更新独立状态，不经过 patchCur
        } else if (ev.type === 'step') {
          const idx = steps.findIndex((s: any) => s.stepId && s.stepId === ev.step?.stepId);
          if (idx >= 0) steps[idx] = { ...steps[idx], ...ev.step };
          else steps.push(ev.step);
          setStreamSteps([...steps]);
        } else if (ev.type === 'error') {
          errMsg = (ev as any).message || '未知错误';
        }
      }, ctrl.signal, employee?.id);
      // 流结束后，把完整回复写入对话（错误/空回复也要可见，不能静默吞掉）
      const final = errMsg ? '错误: ' + errMsg : acc || '（模型返回了空回复）';
      setConvs((prev) => prev.map((c) => c.id === convId ? {
        ...c,
        messages: [...c.messages, { role: 'assistant', content: final, steps: [...steps], skills: [] }],
        updatedAt: Date.now(),
      } : c));
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setConvs((prev) => prev.map((c) => c.id === convId ? {
          ...c,
          messages: [...c.messages, { role: 'assistant', content: '错误: ' + (e?.message || String(e)), steps: [], skills: [] }],
          updatedAt: Date.now(),
        } : c));
      }
    } finally {
      setStreaming(false);
      setStreamText('');
      setStreamSteps([]);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
    stopChat().catch(() => {});
    // 把已收到的部分写入对话
    if (streamText) {
      const convId = curIdRef.current;
      setConvs((prev) => prev.map((c) => c.id === convId ? {
        ...c,
        messages: [...c.messages, { role: 'assistant', content: streamText, steps: [...streamSteps], skills: [] }],
        updatedAt: Date.now(),
      } : c));
    }
    setStreaming(false);
    setStreamText('');
    setStreamSteps([]);
  }

  useEffect(() => {
    document.title = FLAVOR.label;
    getCapabilities().then(setCaps).catch(() => {});
  }, []);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* dsh / openclaw 版：以运行时自己的 Web UI 为主体，本应用为管理壳 */}
      {FLAVOR.id === 'dsh' ? (
        <DshShell />
      ) : FLAVOR.id === 'openclaw' ? (
        <OpenClawShell />
      ) : view === 'multi' ? (
        <MultiAgentChat onBack={() => setView('chat')} />
      ) : (
        <>
      <Sidebar
        convs={convs}
        curId={cur.id}
        folders={folders}
        skills={skills}
        activeSkills={activeSkills}
        onSelect={(id: string) => { if (!streaming) setCurId(id); }}
        onNew={() => { const c = newConv(); setConvs((p) => [c, ...p]); setCurId(c.id); }}
        onNewFolder={() => { const n = prompt('文件夹名称'); if (n?.trim()) setFolders((p) => (p.includes(n.trim()) ? p : [...p, n.trim()])); }}
        onMove={(id: string, folder: string) => setConvs((p) => p.map((c) => (c.id === id ? { ...c, folder } : c)))}
        onDelete={(id: string) => setConvs((p) => (p.length > 1 ? p.filter((c) => c.id !== id) : [newConv()]))}
        onActivateSkill={(name: string) => setActiveSkills((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]))}
        onOpenSettings={() => setSettingsOpen(true)}
        showPluginsTab={caps.plugins}
        onSelectEmployee={(emp) => setEmployee(emp)}
        showStaffTab={caps.employees}
      />
      <Chat
        conv={cur}
        streaming={streaming}
        streamText={streamText}
        streamSteps={streamSteps}
        activeSkills={activeSkills}
        onRemoveSkill={(n: string) => setActiveSkills((p) => p.filter((x) => x !== n))}
        activeEmployee={employee}
        onClearEmployee={() => setEmployee(null)}
        onSend={send}
        onStop={stop}
        onClear={() => setConvs((prev) => prev.map((c) => c.id === curIdRef.current ? { ...c, messages: [], title: '新对话' } : c))}
        onRename={(t: string) => setConvs((prev) => prev.map((c) => c.id === curIdRef.current ? { ...c, title: t } : c))}
        onOpenSettings={() => setSettingsOpen(true)}
        config={config}
      />
        </>
      )}
      {view === 'chat' && caps.multiChat && (
        <button
          onClick={() => setView('multi')}
          className="glass fixed left-1/2 top-[56px] z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] text-muted-foreground shadow-sm transition-colors hover:text-foreground"
        >
          <Bot className="h-3.5 w-3.5" /> 多智能体同问
        </button>
      )}
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} config={config} onSaved={(c) => setConfig(c)} />
    </div>
  );
}
