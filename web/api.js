// Skill酒馆 Web shim —— 浏览器里的 window.api（接口与 preload.js 完全一致）
// 由 server/web-server.js 注入到 renderer/index.html；桌面 Electron 环境有真 preload，此文件不会加载。
(function () {
  if (window.api) return;

  const invoke = (ch) =>
    fetch('/api/invoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ch, args: Array.prototype.slice.call(arguments, 1) }),
    }).then((r) => r.json());

  // markdown：与 preload 相同的 marked 配置（hljs 存在则高亮，否则安全转义）
  function setupMarkdown() {
    if (!window.marked) return function (t) { return String(t == null ? '' : t); };
    window.marked.use({ gfm: true, breaks: true });
    const renderer = new window.marked.Renderer();
    renderer.code = function (token) {
      const code = typeof token === 'string' ? token : token.text;
      const lang = typeof token === 'string' ? '' : token.lang;
      const esc = function (s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      };
      let html;
      try {
        if (window.hljs && lang && window.hljs.getLanguage(lang)) {
          html = window.hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
        } else if (window.hljs) {
          html = window.hljs.highlightAuto(code).value;
        } else {
          html = esc(code);
        }
      } catch (e) {
        html = esc(code);
      }
      return '<pre><code class="hljs language-' + (lang || '') + '">' + html + '</code></pre>';
    };
    window.marked.use({ renderer });
    return function (t) { return window.marked.parse(t || ''); };
  }
  const md = setupMarkdown();

  // ---- 全局事件流：skills 更新 / 删除确认 / 打开网址 ----
  const skillsUpdatedCbs = [];
  const agentInstallCbs = [];
  const es = new EventSource('/api/events');
  es.onmessage = function (e) {
    let evt;
    try { evt = JSON.parse(e.data); } catch (err) { return; }
    if (evt.type === 'skills-updated') {
      skillsUpdatedCbs.forEach(function (cb) { cb(evt.count); });
    } else if (evt.type === 'confirm-request') {
      const items = evt.items || [];
      const list = items.slice(0, 30).join('\n');
      const more = items.length > 30 ? '\n…等共 ' + items.length + ' 项' : '';
      const ok = window.confirm(evt.message + '\n\n' + (list || '(见上)') + more + '\n\n【Web 模式】确定 = 允许 / 取消 = 拒绝');
      fetch('/api/confirm/' + evt.id, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ok: ok }),
      }).catch(function () {});
    } else if (evt.type === 'agent-install-log' || evt.type === 'agent-install-done') {
      agentInstallCbs.forEach(function (cb) { cb(evt); });
    } else if (evt.type === 'open-url') {
      window.open(evt.url, '_blank');
    }
  };

  // ---- 聊天流（SSE）：事件形态与 preload.onChat 完全一致 ----
  const chatHandlers = [];
  let chatCtrl = null;
  async function streamChat(endpoint, messages) {
    if (chatCtrl) return;
    chatCtrl = new AbortController();
    let sentStopped = false;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: messages }),
        signal: chatCtrl.signal,
      });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        buf += dec.decode(r.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let evt;
          try { evt = JSON.parse(line.slice(6)); } catch (err) { continue; }
          if (evt.type === 'stopped') sentStopped = true;
          chatHandlers.forEach(function (cb) { cb(evt); });
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') {
        if (!sentStopped) chatHandlers.forEach(function (cb) { cb({ type: 'stopped' }); });
      } else {
        chatHandlers.forEach(function (cb) { cb({ type: 'error', message: String((e && e.message) || e) }); });
      }
    } finally {
      chatCtrl = null;
    }
  }

  window.api = {
    markdown: md,
    getConfig: function () { return invoke('config:get'); },
    setConfig: function (cfg) { return invoke('config:set', cfg); },
    testConnection: function () { return invoke('config:test'); },
    getSkills: function () { return invoke('skills:list'); },
    refreshSkills: function () { return invoke('skills:refresh'); },
    getSkillSource: function () { return invoke('skills:source'); },
    onSkillsUpdated: function (cb) { skillsUpdatedCbs.push(cb); },
    onAgentInstall: function (cb) { agentInstallCbs.push(cb); },
    listCustomSkills: function () { return invoke('skills:custom-list'); },
    saveSkill: function (input, editId) { return invoke('skills:skill-save', input, editId); },
    listCategories: function () { return invoke('skills:categories'); },
    deleteCustomSkill: function (id) { return invoke('skills:custom-delete', id); },
    importLocalSkills: async function () {
      const p = window.prompt('Web 模式：输入技能文件夹的完整路径\n（根目录一个 SKILL.md，或一层子目录各含 SKILL.md）');
      if (!p) return { ok: false, canceled: true };
      return invoke('skills:local-import-path', p);
    },
    importLocalSkillsPath: function (dirPath) { return invoke('skills:local-import-path', dirPath); },
    getPrompts: function () { return invoke('prompts:list'); },
    getMemory: function () { return invoke('memory:get'); },
    appendMemory: function (line) { return invoke('memory:append', line); },
    setMemory: function (content) { return invoke('memory:set', content); },
    activateRelay: function (code) { return invoke('relay:activate', code); },
    compactChat: function (messages) { return invoke('chat:compact', messages); },
    // Web 模式差异：新标签打开 / 浏览器下载，替代桌面 shell/保存框
    openExternal: function (url) {
      if (/^https?:\/\//.test(String(url))) window.open(url, '_blank');
      return Promise.resolve(true);
    },
    exportConversation: async function (content) {
      const fmt = content && content.format === 'html' ? 'html' : 'md';
      const text = String((content && content.text) || '');
      const blob = new Blob([text], { type: fmt === 'html' ? 'text/html' : 'text/markdown' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'SkillTavern-' + new Date().toISOString().slice(0, 10) + '.' + fmt;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
      return true;
    },
    getMode: function () { return invoke('mode:get'); },
    setMode: function (mode) { return invoke('mode:set', mode); },
    getFeishu: function () { return invoke('feishu:get'); },
    saveFeishu: function (creds) { return invoke('feishu:save', creds); },
    unbindFeishu: function () { return invoke('feishu:unbind'); },
    testFeishu: function (creds) { return invoke('feishu:test', creds); },
    sendFeishu: function (msg) { return invoke('feishu:send', msg); },
    lookupFeishuUser: function (to) { return invoke('feishu:lookup', to); },
    listFeishuChats: function () { return invoke('feishu:chats'); },
    listLocalApps: function () { return invoke('apps:list'); },
    // 个人文件库
    kbStatus: function () { return invoke('kb:status'); },
    // AI 启动器
    listAgents: function () { return invoke('agents:list'); },
    installAgent: function (id, proxy) { return invoke('agents:install', id, proxy); },
    launchAgent: function (id) { return invoke('agents:launch', id); },
    kbReindex: function () { return invoke('kb:reindex'); },
    // 个人密码库
    vaultStatus: function () { return invoke('vault:status'); },
    vaultCreate: function (master) { return invoke('vault:create', master); },
    vaultUnlock: function (master) { return invoke('vault:unlock', master); },
    vaultLock: function () { return invoke('vault:lock'); },
    vaultAdd: function (entry) { return invoke('vault:add', entry); },
    vaultGet: function (id) { return invoke('vault:get', id); },
    vaultDelete: function (id) { return invoke('vault:delete', id); },
    sendPiChat: function (messages) { return streamChat('/api/pi-chat', messages); },
    sendChat: function (messages) { return streamChat('/api/chat', messages); },
    stopChat: function () {
      if (chatCtrl) chatCtrl.abort();
      return fetch('/api/chat/stop', { method: 'POST' }).catch(function () {});
    },
    onChat: function (cb) { chatHandlers.push(cb); },
  };
})();
