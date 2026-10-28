import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { FLAVOR } from '@/flavor';
import { cn } from '@/lib/utils';
import type { AppConfig, AgentInfo } from '@/types';
import {
  Bot, Brain, Copy, Cpu, ExternalLink, Key, Lock, LockOpen,
  Play, Plus, RefreshCw, Settings as SettingsIcon, Trash2, Wifi, Zap,
} from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  config: AppConfig;
  onSaved: (c: AppConfig) => void;
}

export default function SettingsDialog(p: Props) {
  const [draft, setDraft] = useState<AppConfig>(p.config);
  const [testMsg, setTestMsg] = useState('');
  const [vault, setVault] = useState<{ exists: boolean; unlocked: boolean; entries?: VaultEntry[] }>({ exists: false, unlocked: false });
  const [master, setMaster] = useState('');
  const [newEntry, setNewEntry] = useState({ site: '', username: '', password: '' });

  useEffect(() => { if (p.open) setDraft(p.config); }, [p.open, p.config]);
  useEffect(() => { if (p.open) api.vaultStatus().then(setVault).catch(() => {}); }, [p.open]);

  async function save() {
    await api.setConfig(draft);
    p.onSaved(draft);
    p.onOpenChange(false);
  }
  async function syncModels() {
    setTestMsg('同步中…先保存当前配置');
    await api.setConfig(draft);
    p.onSaved(draft);
    const r = await api.invoke('config:sync-models');
    const parts = (['pi', 'hermes', 'dsh', 'openclaw'] as const).map((k) => {
      const it = (r && r[k]) || { ok: false, detail: '未安装' };
      return `${{ pi: 'Pi', hermes: 'Hermes', dsh: 'dsh', openclaw: '龙虾' }[k]}:${it.ok ? '✓' : '✗'}`;
    });
    setTestMsg(`模型配置下发：${parts.join(' ')}（详见各平台配置文件，已自动备份）`);
  }
  async function test() {
    setTestMsg('测试中...');
    const r = await api.testConnection();
    setTestMsg(r.message);
  }
  async function vaultToggle() {
    if (!master) return;
    const r = vault.exists ? await api.vaultUnlock(master) : await api.vaultCreate(master);
    if (r.error) { setTestMsg(r.error); return; }
    setMaster('');
    api.vaultStatus().then(setVault);
  }
  async function vaultAdd() {
    if (!newEntry.site || !newEntry.password) return;
    const r = await api.vaultAdd(newEntry);
    if (r.error) { setTestMsg(r.error); return; }
    setNewEntry({ site: '', username: '', password: '' });
    api.vaultStatus().then(setVault);
  }

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SettingsIcon className="h-4 w-4" />设置
          </DialogTitle>
        </DialogHeader>

        {/* 模型 */}
        <section className="space-y-3">
          <SectionTitle icon={<Cpu className="h-3.5 w-3.5" />} title="模型" desc="自备 API Key" />
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Base URL">
              <Input value={draft.baseURL || ''} onChange={(e) => setDraft({ ...draft, baseURL: e.target.value })} placeholder="https://api.minimax.chat/v1" className="h-8 text-xs" />
            </Field>
            <Field label="模型">
              <Input value={draft.model || ''} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="MiniMax-M3.1-Flash" className="h-8 text-xs" />
            </Field>
          </div>
          <Field label="API Key">
            <Input type="password" value={draft.apiKey || ''} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder="sk-..." className="h-8 text-xs" />
          </Field>
          <Field label="自定义指令（可选）">
            <Textarea rows={2} value={draft.customInstructions || ''} onChange={(e) => setDraft({ ...draft, customInstructions: e.target.value })} className="text-xs" />
          </Field>
          <div className="flex items-center gap-2.5">
            <Button size="sm" variant="outline" onClick={test} className="h-7 text-xs">测试连接</Button>
            <Button size="sm" variant="outline" onClick={syncModels} className="h-7 text-xs" title="把当前 Key/模型写入 pi/hermes/dsh/openclaw 的配置（原文件自动备份）">同步到各运行时</Button>
            {testMsg && <span className={cn('text-xs', testMsg.includes('成功') ? 'text-emerald-600' : 'text-muted-foreground')}>{testMsg}</span>}
          </div>
          <div className="flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs">
            <input type="checkbox" checked={!!draft.relay?.enabled}
              onChange={(e) => setDraft({ ...draft, relay: { ...draft.relay, enabled: e.target.checked } })}
              className="h-3.5 w-3.5 accent-primary" />
            <span className="text-muted-foreground">使用官方中转（优先于自备 Key）</span>
            {draft.relay?.enabled && !draft.relay?.activated && draft.relay?.inviteCodes?.length ? (
              <Button size="sm" variant="outline" className="ml-auto h-6 text-[11px]"
                onClick={async () => {
                  const code = prompt('输入邀请码');
                  if (!code) return;
                  const r = await api.activateRelay(code);
                  alert(r.message);
                }}>激活</Button>
            ) : null}
          </div>
        </section>

        {/* 密码库 */}
        <section className="space-y-3 border-t pt-5">
          <SectionTitle icon={<Key className="h-3.5 w-3.5" />} title="密码库"
            badge={vault.unlocked ? '已解锁' : vault.exists ? '已锁定' : '未创建'} />
          <div className="flex gap-2">
            <Input type="password" value={master} onChange={(e) => setMaster(e.target.value)}
              placeholder={vault.exists ? '主密码' : '设置主密码（至少 6 位）'} className="h-8 text-xs" />
            {!vault.unlocked ? (
              <Button size="sm" onClick={vaultToggle} className="h-8 shrink-0 text-xs">{vault.exists ? '解锁' : '创建'}</Button>
            ) : (
              <Button size="sm" variant="outline" className="h-8 shrink-0 gap-1.5 text-xs"
                onClick={async () => { await api.vaultLock(); api.vaultStatus().then(setVault); }}>
                <Lock className="h-3 w-3" />锁定
              </Button>
            )}
          </div>
          {vault.unlocked && (
            <>
              <div className="space-y-1.5">
                {(vault.entries || []).map((e) => (
                  <div key={e.id} className="shadow-card flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs">
                    <LockOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="font-medium">{e.site}</span>
                    <span className="text-muted-foreground">{e.username}</span>
                    <button className="ml-auto text-muted-foreground/60 hover:text-foreground" title="复制密码"
                      onClick={async () => {
                        const r = await api.vaultGet(e.id);
                        if (r.password) { await navigator.clipboard.writeText(r.password); setTestMsg('已复制'); setTimeout(() => setTestMsg(''), 1500); }
                      }}>
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button className="text-muted-foreground/60 hover:text-destructive"
                      onClick={async () => { await api.vaultDelete(e.id); api.vaultStatus().then(setVault); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                <Input value={newEntry.site} onChange={(e) => setNewEntry({ ...newEntry, site: e.target.value })} placeholder="站点" className="h-8 text-xs" />
                <Input value={newEntry.username} onChange={(e) => setNewEntry({ ...newEntry, username: e.target.value })} placeholder="用户名" className="h-8 text-xs" />
                <Input type="password" value={newEntry.password} onChange={(e) => setNewEntry({ ...newEntry, password: e.target.value })} placeholder="密码" className="h-8 text-xs" />
                <Button size="sm" onClick={vaultAdd} className="h-8 px-3"><Plus className="h-3.5 w-3.5" /></Button>
              </div>
            </>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            AES-256 本地加密。AI 只能通过占位符注入使用，密码明文永不上行。10 分钟自动锁定。
          </p>
        </section>

        {/* AI 启动器 */}
        <AgentsSection />

        <div className="flex justify-end border-t pt-5">
          <Button onClick={save} className="px-6">保存</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SectionTitle({ icon, title, desc, badge }: { icon: React.ReactNode; title: string; desc?: string; badge?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-accent text-primary">{icon}</div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {desc && <span className="text-[11px] text-muted-foreground">{desc}</span>}
      {badge && <Badge variant={badge === '已解锁' ? 'success' : 'secondary'} className="ml-auto text-[9px]">{badge}</Badge>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

const agentIcons: Record<string, React.ReactNode> = {
  pi: <Zap className="h-4 w-4" />,
  dsh: <Brain className="h-4 w-4" />,
  hermes: <Bot className="h-4 w-4" />,
  openclaw: <Cpu className="h-4 w-4" />,
};

function AgentsSection() {
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [installLog, setInstallLog] = useState<Record<string, string>>({});

  useEffect(() => {
    api.listAgents().then((l: AgentInfo[]) => setAgents([...(l || [])].sort((a, b) => (a.id === FLAVOR.id ? -1 : b.id === FLAVOR.id ? 1 : 0)))).catch(() => {});
  }, []);

  async function install(id: string) {
    setInstallLog((m) => ({ ...m, [id]: '安装中...' }));
    await api.installAgent(id);
    const t = setInterval(() => {
      api.listAgents().then((l: AgentInfo[]) => {
        const a = l.find((x) => x.id === id);
        if (a?.installed) {
          clearInterval(t);
          setAgents(l);
          setInstallLog((m) => ({ ...m, [id]: '' }));
        }
      });
    }, 3000);
    setTimeout(() => clearInterval(t), 300000);
  }

  return (
    <section className="space-y-3 border-t pt-5">
      <SectionTitle icon={<Bot className="h-3.5 w-3.5" />} title="AI 启动器" desc="一键安装 AI 运行时" />
      <div className="space-y-2">
        {agents.map((a) => (
          <div key={a.id} className="shadow-card flex items-center gap-3 rounded-xl border p-3">
            <div className={cn(
              'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
              a.installed ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
            )}>
              {agentIcons[a.id] || <Bot className="h-4 w-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                {a.name}
                {a.installed && <Badge variant="success" className="px-1.5 py-0 text-[9px]">{a.version.slice(0, 12)}</Badge>}
                {a.serviceUp && (
                  <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[9px]">
                    <Wifi className="h-2 w-2" />在线
                  </Badge>
                )}
              </div>
              <div className="truncate text-xs text-muted-foreground" title={a.zh}>{a.zh}</div>
            </div>
            <div className="flex shrink-0 gap-1.5">
              {a.installed ? (
                <>
                  {a.serviceUp && a.serviceUrl && (
                    <Button variant="outline" size="sm" className="h-7 gap-1 text-xs"
                      onClick={() => window.open(a.serviceUrl, '_blank')}>
                      <ExternalLink className="h-3 w-3" />Web
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" className="h-7 gap-1 text-xs"
                    onClick={() => api.launchAgent(a.id)}>
                    <Play className="h-3 w-3" />启动
                  </Button>
                </>
              ) : (
                <Button size="sm" className="h-7 text-xs" onClick={() => install(a.id)}>安装</Button>
              )}
            </div>
            {installLog[a.id] && <span className="text-[10px] text-muted-foreground">{installLog[a.id]}</span>}
          </div>
        ))}
        {!agents.length && (
          <div className="py-4 text-center text-xs text-muted-foreground">
            <RefreshCw className="mx-auto mb-2 h-4 w-4 animate-spin" />探测中...
          </div>
        )}
      </div>
    </section>
  );
}

interface VaultEntry { id: string; site: string; username: string; notes?: string }
