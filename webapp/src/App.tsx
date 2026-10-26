import { useEffect, useRef, useState } from 'react';
import { api, connectEvents, streamChat, stopChat } from '@/lib/api';
import type { AppConfig, Conversation, Skill } from '@/types';
import Sidebar from '@/components/Sidebar';
import Chat from '@/components/Chat';
import SettingsDialog from '@/components/SettingsDialog';
import Onboarding, { shouldShowOnboarding } from '@/components/Onboarding';

const CONVS_KEY = 'xm.conversations';
const CUR_KEY = 'xm.currentConv';
const LEGACY_CONVS_KEY = 'codeming.conversations';
const LEGACY_FOLDERS_KEY = 'codeming.folders';

function newConv(): Conversation {
  return { id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6), title: '新对话', folder: '', messages: [], updatedAt: Date.now() };
}

function loadConvs(): Conversation[] {
  try {
    const l = JSON.parse(localStorage.getItem(CONVS_KEY) || '[]');
    if (Array.isArray(l) && l.length) return l;
  } catch { /* */ }
  // 迁移旧版对话（codeming.* → xm.*）
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_CONVS_KEY) || '[]');
    if (Array.isArray(old) && old.length) {
      localStorage.setItem(CONVS_KEY, JSON.stringify(old));
      return old;
    }
  } catch { /* */ }
  return [newConv()];
}

function loadFolders(): string[] {
  try {
    const f = JSON.parse(localStorage.getItem('xm.folders') || '[]');
    if (Array.isArray(f) && f.length) return f;
  } catch { /* */ }
  try {
    const old = JSON.parse(localStorage.getItem(LEGACY_FOLDERS_KEY) || '[]');
    if (Array.isArray(old) && old.length) {
      localStorage.setItem('xm.folders', JSON.stringify(old));
      return old;
    }
  } catch { /* */ }
  return [];
}

export default function App() {
  const [convs, setConvs] = useState<Conversation[]>(loadConvs);
  const [curId, setCurId] = useState<string>(() => localStorage.getItem(CUR_KEY) || '');
  const [folders, setFolders] = useState<string[]>(loadFolders);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [activeSkills, setActiveSkills] = useState<string[]>([]);
  const [config, setConfig] = useState<AppConfig>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(shouldShowOnboarding);
  const abortRef = useRef<AbortController | null>(null);

  const cur = convs.find((c) => c.id === curId) || convs[0];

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

  const patchCur = (fn: (c: Conversation) => Conversation) =>
    setConvs((prev) => prev.map((c) => (c.id === cur.id ? { ...fn(c), updatedAt: Date.now() } : c)));

  async function send(text: string) {
    if (!text.trim() || streaming) return;
    let outgoing = text;
    if (activeSkills.length) {
      const tags = activeSkills.map((n) => `【已激活技能：${n}】`).join('\n');
      outgoing = tags + '\n' + text;
    }
    const userMsg = { role: 'user' as const, content: text, skills: activeSkills.length ? [...activeSkills] : undefined };
    const history = [...cur.messages, { role: 'user', content: outgoing }].map((m) => ({ role: m.role, content: m.content }));
    patchCur((c) => ({ ...c, title: c.messages.length === 0 ? text.slice(0, 18) : c.title, messages: [...c.messages, userMsg] }));
    patchCur((c) => ({ ...c, messages: [...c.messages, { role: 'assistant', content: '', steps: [], skills: [] }] }));
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let acc = '';
    try {
      await streamChat(history, (ev) => {
        if (ev.type === 'chunk') {
          acc += ev.text;
          patchCur((c) => {
            const ms = [...c.messages];
            ms[ms.length - 1] = { ...ms[ms.length - 1], content: acc };
            return { ...c, messages: ms };
          });
        } else if (ev.type === 'step') {
          patchCur((c) => {
            const ms = [...c.messages];
            const last = ms[ms.length - 1];
            ms[ms.length - 1] = { ...last, steps: upsertStep(last.steps || [], ev.step) };
            return { ...c, messages: ms };
          });
        } else if (ev.type === 'skill') {
          patchCur((c) => {
            const ms = [...c.messages];
            const last = ms[ms.length - 1];
            ms[ms.length - 1] = { ...last, skills: [...(last.skills || []), ev.name] };
            return { ...c, messages: ms };
          });
        }
      }, ctrl.signal);
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        patchCur((c) => {
          const ms = [...c.messages];
          ms[ms.length - 1] = { ...ms[ms.length - 1], content: '❌ ' + (e?.message || e) };
          return { ...c, messages: ms };
        });
      }
    }
    setStreaming(false);
    abortRef.current = null;
  }

  function stop() {
    abortRef.current?.abort();
    stopChat();
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Sidebar
        convs={convs}
        curId={cur.id}
        folders={folders}
        skills={skills}
        activeSkills={activeSkills}
        onSelect={(id) => { if (!streaming) setCurId(id); }}
        onNew={() => { const c = newConv(); setConvs((p) => [c, ...p]); setCurId(c.id); }}
        onNewFolder={() => { const n = prompt('Folder name'); if (n?.trim()) setFolders((p) => (p.includes(n.trim()) ? p : [...p, n.trim()])); }}
        onMove={(id: string, folder: string) => setConvs((p) => p.map((c) => (c.id === id ? { ...c, folder } : c)))}
        onDelete={(id: string) => setConvs((p) => (p.length > 1 ? p.filter((c) => c.id !== id) : [newConv()]))}
        onActivateSkill={(name) => setActiveSkills((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]))}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <Chat
        conv={cur}
        streaming={streaming}
        activeSkills={activeSkills}
        onRemoveSkill={(n) => setActiveSkills((p) => p.filter((x) => x !== n))}
        onSend={send}
        onStop={stop}
        onClear={() => patchCur((c) => ({ ...c, messages: [], title: 'New Chat' }))}
        onRename={(t: string) => patchCur((c) => ({ ...c, title: t }))}
        onOpenSettings={() => setSettingsOpen(true)}
        config={config}
      />
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} config={config} onSaved={(c) => setConfig(c)} />
      {showOnboarding && <Onboarding onDone={() => setShowOnboarding(false)} />}
    </div>
  );
}

function upsertStep(steps: any[], s: any) {
  const i = steps.findIndex((x) => x.stepId && x.stepId === s.stepId);
  if (i >= 0) {
    const next = [...steps];
    next[i] = { ...next[i], ...s };
    return next;
  }
  return [...steps, s];
}
