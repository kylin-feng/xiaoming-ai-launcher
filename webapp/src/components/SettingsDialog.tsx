import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

import type { AppConfig } from '@/types';
import { Copy, Lock, LockOpen, Trash2 } from 'lucide-react';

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
  async function test() {
    setTestMsg('测试中…');
    const r = await api.testConnection();
    setTestMsg(r.message);
  }

  // ---------- vault ----------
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

  const relayOn = !!draft.relay?.enabled;

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>设置</DialogTitle>
        </DialogHeader>

        {/* 模型配置 */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">模型（自备 Key）</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">Base URL</span>
              <Input value={draft.baseURL || ''} onChange={(e) => setDraft({ ...draft, baseURL: e.target.value })} placeholder="https://api.minimax.chat/v1" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">模型</span>
              <Input value={draft.model || ''} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="MiniMax-M3.1-Flash" />
            </label>
          </div>
          <label className="block space-y-1 text-xs">
            <span className="text-muted-foreground">API Key</span>
            <Input type="password" value={draft.apiKey || ''} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder="sk-…" />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-muted-foreground">自定义指令（注入系统提示）</span>
            <Textarea rows={2} value={draft.customInstructions || ''} onChange={(e) => setDraft({ ...draft, customInstructions: e.target.value })} />
          </label>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={test}>测试连接</Button>
            {testMsg ? <span className="text-xs text-muted-foreground">{testMsg}</span> : null}
          </div>
          <div className="flex items-center gap-2 rounded-lg border p-2.5 text-xs">
            <input type="checkbox" checked={relayOn} onChange={(e) => setDraft({ ...draft, relay: { ...draft.relay, enabled: e.target.checked } })} />
            <span>官方算力（中转）{relayOn ? '· 已启用（优先于自备 Key）' : ''}</span>
            {relayOn && !draft.relay?.activated && draft.relay?.inviteCodes?.length ? (
              <Button size="sm" variant="outline" className="ml-auto h-6"
                onClick={async () => {
                  const code = prompt('输入邀请码');
                  if (!code) return;
                  const r = await api.activateRelay(code);
                  alert(r.message);
                }}>激活邀请码</Button>
            ) : null}
          </div>
        </section>

        {/* 密码库 */}
        <section className="space-y-3 border-t pt-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            密码库
            <Badge variant={vault.unlocked ? 'success' : 'secondary'} className="text-[10px]">
              {vault.unlocked ? '已解锁' : vault.exists ? '已锁定' : '未创建'}
            </Badge>
          </h3>
          <div className="flex gap-2">
            <Input type="password" value={master} onChange={(e) => setMaster(e.target.value)} placeholder={vault.exists ? '主密码' : '设置主密码（至少 6 位）'} />
            {!vault.unlocked ? (
              <Button size="sm" onClick={vaultToggle}>{vault.exists ? '解锁' : '创建'}</Button>
            ) : (
              <Button size="sm" variant="outline" onClick={async () => { await api.vaultLock(); api.vaultStatus().then(setVault); }}>
                <Lock className="mr-1 h-3.5 w-3.5" />锁定
              </Button>
            )}
          </div>
          {vault.unlocked && (
            <>
              <div className="space-y-1">
                {(vault.entries || []).map((e) => (
                  <div key={e.id} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs">
                    <LockOpen className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="font-medium">{e.site}</span>
                    <span className="text-muted-foreground">{e.username}</span>
                    <button className="ml-auto text-muted-foreground hover:text-foreground" title="复制密码"
                      onClick={async () => {
                        const r = await api.vaultGet(e.id);
                        if (r.password) { await navigator.clipboard.writeText(r.password); setTestMsg('已复制'); }
                      }}>
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button className="text-muted-foreground hover:text-destructive"
                      onClick={async () => { await api.vaultDelete(e.id); api.vaultStatus().then(setVault); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                <Input value={newEntry.site} onChange={(e) => setNewEntry({ ...newEntry, site: e.target.value })} placeholder="站点" />
                <Input value={newEntry.username} onChange={(e) => setNewEntry({ ...newEntry, username: e.target.value })} placeholder="用户名" />
                <Input type="password" value={newEntry.password} onChange={(e) => setNewEntry({ ...newEntry, password: e.target.value })} placeholder="密码" />
                <Button size="sm" onClick={vaultAdd}>新增</Button>
              </div>
            </>
          )}
          <p className="text-[11px] text-muted-foreground">AES-256 本地加密；AI 只能占位符注入使用，永远看不到明文；10 分钟自动上锁。</p>
        </section>

        {/* AI 启动器 */}
        <AgentsSection />

        <div className="flex justify-end border-t pt-4">
          <Button onClick={save}>保存</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface VaultEntry { id: string; site: string; username: string; notes?: string }

// ---------- AI 启动器（从 Sidebar 移入设置） ----------
import { api } from '@/lib/api';
import type { AgentInfo } from '@/types';
import { RefreshCw } from 'lucide-react';

function AgentsSection() {
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [installLog, setInstallLog] = useState<Record<string, string>>({});

  useEffect(() => {
    api.listAgents().then((l: AgentInfo[]) => setAgents(l || [])).catch(() => {});
  }, []);

  async function install(id: string) {
    setInstallLog((m) => ({ ...m, [id]: '安装中…' }));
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
    <section className="space-y-3 border-t pt-4">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">AI 启动器</h3>
        <span className="text-[11px] text-muted-foreground">一键装好你的 AI 军团</span>
        <Button variant="ghost" size="icon" className="ml-auto h-6 w-6" onClick={() => api.listAgents().then((l: AgentInfo[]) => setAgents(l || []))} title="重新探测">
          <RefreshCw className="h-3 w-3" />
        </Button>
      </div>
      <div className="space-y-2">
        {agents.map((a) => (
          <div key={a.id} className="flex items-center gap-3 rounded-lg border p-2.5">
            <span className="text-xl">{a.icon}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                {a.name}
                {a.installed ? (
                  <Badge variant="success" className="text-[9px]">{a.version.slice(0, 12)}</Badge>
                ) : null}
                {a.serviceUp ? <Badge variant="secondary" className="text-[9px]">服务在线</Badge> : null}
              </div>
              <div className="truncate text-xs text-muted-foreground" title={a.zh}>{a.zh}</div>
              {a.note ? <div className="mt-0.5 text-[10px] text-muted-foreground opacity-70">{a.note}</div> : null}
            </div>
            <div className="flex shrink-0 gap-1.5">
              {a.installed ? (
                <>
                  {a.serviceUp && a.serviceUrl ? (
                    <Button variant="outline" size="sm" className="h-7" onClick={() => window.open(a.serviceUrl, '_blank')}>Web</Button>
                  ) : null}
                  <Button variant="secondary" size="sm" className="h-7" onClick={() => api.launchAgent(a.id)}>启动</Button>
                </>
              ) : (
                <Button size="sm" className="h-7" onClick={() => install(a.id)}>安装</Button>
              )}
            </div>
            {installLog[a.id] ? <div className="text-[10px] text-muted-foreground">{installLog[a.id]}</div> : null}
          </div>
        ))}
        {!agents.length && <div className="py-3 text-center text-xs text-muted-foreground">探测中…</div>}
      </div>
    </section>
  );
}
