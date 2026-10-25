const { contextBridge, ipcRenderer } = require('electron');
const { marked } = require('marked');
const hljs = require('highlight.js');

marked.use({ gfm: true, breaks: true });

// 代码块高亮（marked v13+ 的 renderer.code 收到的是 token 对象）
const renderer = new marked.Renderer();
renderer.code = (token) => {
  const code = typeof token === 'string' ? token : token.text;
  const lang = typeof token === 'string' ? '' : token.lang;
  let html;
  try {
    if (lang && hljs.getLanguage(lang)) {
      html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } else {
      html = hljs.highlightAuto(code).value;
    }
  } catch {
    html = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  return '<pre><code class="hljs language-' + (lang || '') + '">' + html + '</code></pre>';
};
marked.use({ renderer });

contextBridge.exposeInMainWorld('api', {
  markdown: (text) => marked.parse(text || ''),
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  testConnection: () => ipcRenderer.invoke('config:test'),
  getSkills: () => ipcRenderer.invoke('skills:list'),
  refreshSkills: () => ipcRenderer.invoke('skills:refresh'),
  getSkillSource: () => ipcRenderer.invoke('skills:source'),
  onSkillsUpdated: (cb) => ipcRenderer.on('skills:updated', (_e, count) => cb(count)),
  listCustomSkills: () => ipcRenderer.invoke('skills:custom-list'),
  saveSkill: (input, editId) => ipcRenderer.invoke('skills:skill-save', input, editId),
  listCategories: () => ipcRenderer.invoke('skills:categories'),
  deleteCustomSkill: (id) => ipcRenderer.invoke('skills:custom-delete', id),
  // 本地导入技能
  importLocalSkills: () => ipcRenderer.invoke('skills:local-import'),
  importLocalSkillsPath: (dirPath) => ipcRenderer.invoke('skills:local-import-path', dirPath),
  getPrompts: () => ipcRenderer.invoke('prompts:list'),
  getMemory: () => ipcRenderer.invoke('memory:get'),
  appendMemory: (line) => ipcRenderer.invoke('memory:append', line),
  setMemory: (content) => ipcRenderer.invoke('memory:set', content),
  activateRelay: (code) => ipcRenderer.invoke('relay:activate', code),
  compactChat: (messages) => ipcRenderer.invoke('chat:compact', messages),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  exportConversation: (content) => ipcRenderer.invoke('export:save', content),
  getMode: () => ipcRenderer.invoke('mode:get'),
  setMode: (mode) => ipcRenderer.invoke('mode:set', mode),
  // 飞书连接器
  getFeishu: () => ipcRenderer.invoke('feishu:get'),
  saveFeishu: (creds) => ipcRenderer.invoke('feishu:save', creds),
  unbindFeishu: () => ipcRenderer.invoke('feishu:unbind'),
  testFeishu: (creds) => ipcRenderer.invoke('feishu:test', creds),
  sendFeishu: (msg) => ipcRenderer.invoke('feishu:send', msg),
  lookupFeishuUser: (to) => ipcRenderer.invoke('feishu:lookup', to),
  listFeishuChats: () => ipcRenderer.invoke('feishu:chats'),
  // 本地应用/agent 列表
  listLocalApps: () => ipcRenderer.invoke('apps:list'),
  // 个人文件库
  kbStatus: () => ipcRenderer.invoke('kb:status'),
  kbReindex: () => ipcRenderer.invoke('kb:reindex'),
  // 个人密码库
  vaultStatus: () => ipcRenderer.invoke('vault:status'),
  vaultCreate: (master) => ipcRenderer.invoke('vault:create', master),
  vaultUnlock: (master) => ipcRenderer.invoke('vault:unlock', master),
  vaultLock: () => ipcRenderer.invoke('vault:lock'),
  vaultAdd: (entry) => ipcRenderer.invoke('vault:add', entry),
  vaultGet: (id) => ipcRenderer.invoke('vault:get', id),
  vaultDelete: (id) => ipcRenderer.invoke('vault:delete', id),
  sendPiChat: (messages) => ipcRenderer.send('pi:chat', messages),
  sendChat: (messages) => ipcRenderer.send('chat', messages),
  stopChat: () => ipcRenderer.send('chat:stop'),
  onChat: (cb) => {
    ipcRenderer.on('chat:chunk', (_e, t) => cb({ type: 'chunk', text: t }));
    ipcRenderer.on('chat:skill', (_e, name) => cb({ type: 'skill', name }));
    ipcRenderer.on('chat:memory', (_e, content) => cb({ type: 'memory', content }));
    ipcRenderer.on('chat:step', (_e, step) => cb({ type: 'step', step }));
    ipcRenderer.on('chat:usage', (_e, u) => cb({ type: 'usage', usage: u }));
    ipcRenderer.on('chat:done', () => cb({ type: 'done' }));
    ipcRenderer.on('chat:stopped', () => cb({ type: 'stopped' }));
    ipcRenderer.on('chat:error', (_e, msg) => cb({ type: 'error', message: msg }));
  },
});
