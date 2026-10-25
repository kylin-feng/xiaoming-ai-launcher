const $ = (sel) => document.querySelector(sel);

const messagesEl = $('#messages');
const inputEl = $('#input');
const sendBtn = $('#btn-send');
const skillListEl = $('#skill-list');
const skillCountEl = $('#skill-count');
const topbarModelEl = $('#topbar-model');
const topbarTitleEl = $('#topbar-title');
const convListEl = $('#conv-list');

let history = []; // 当前会话的 messages 引用
let conversations = []; // [{id, title, messages, updatedAt}]
let currentConvId = null;
let streaming = false;
let currentAssistant = null;
let streamingAcc = '';
let lastUserText = '';
let pendingFollowUps = []; // Steer 队列：生成中追加的消息

const isElectron = typeof window.api !== 'undefined';

// 聊天事件处理：全局只注册一次，避免监听器累积
function handleChatEvent(ev) {
  if (ev.type === 'chunk') {
    streamingAcc += ev.text;
    if (currentAssistant) {
      currentAssistant.md.classList.remove('typing');
      currentAssistant.md.innerHTML = window.api.markdown(streamingAcc);
      scrollBottom();
    }
  } else if (ev.type === 'skill') {
    if (currentAssistant) {
      const chip = document.createElement('div');
      chip.className = 'skill-chip';
      chip.textContent = '技能：' + ev.name;
      currentAssistant.wrap.prepend(chip);
    }
  } else if (ev.type === 'memory') {
    if (currentAssistant) {
      const chip = document.createElement('div');
      chip.className = 'skill-chip';
      chip.textContent = '已记住：' + ev.content;
      currentAssistant.wrap.prepend(chip);
    }
  } else if (ev.type === 'step') {
    renderStep(ev.step);
  } else if (ev.type === 'usage') {
    onUsage(ev.usage, currentAssistant);
  } else if (ev.type === 'done' || ev.type === 'stopped') {
    if (currentAssistant) currentAssistant.md.classList.remove('typing');
    if (streamingAcc) history.push({ role: 'assistant', content: streamingAcc });
    touchConversation();
    renderConvList();
    setStreaming(false);
    if (!procUsed) {
      renderStepLegacy({
        kind: 'done',
        title: ev.type === 'stopped' ? '已停止' : '完成',
        detail: (streamingAcc || '').length + ' 字',
      });
    }
    finishProc(ev.type === 'stopped' ? '已停止' : '已完成');
    // 排队的 Follow-up：自动继续
    if (pendingFollowUps.length) {
      const next = pendingFollowUps.shift();
      setTimeout(() => {
        inputEl.value = next;
        autoResize();
        send();
      }, 50);
    }
  } else if (ev.type === 'error') {
    finishProc('出错了');
    if (currentAssistant) {
      currentAssistant.md.classList.remove('typing');
      currentAssistant.md.innerHTML = '<p style="color:#c0392b">出错了：' + escapeHtml(ev.message) + '</p>';
      const retry = document.createElement('button');
      retry.className = 'msg-copy';
      retry.textContent = '重试';
      retry.style.color = '#c0392b';
      retry.onclick = retryLast;
      currentAssistant.wrap.appendChild(retry);
    }
    setStreaming(false);
    renderStep({ kind: 'error', title: '出错', detail: ev.message });
  }
}

function retryLast() {
  if (streaming || !lastUserText) return;
  if (history.length && history[history.length - 1].role === 'user') history.pop();
  renderConversation();
  inputEl.value = lastUserText;
  autoResize();
  send();
}

// ---------- 会话树分支 ----------
function forkFromMessage(idx) {
  if (streaming) return;
  const conv = currentConv();
  if (!conv) return;
  const branchId = 'b' + Date.now().toString(36).slice(-4);
  const branchName = '分支 ' + (Object.keys(conv.branches || {}).length + 1);
  conv.branches = conv.branches || {};
  conv.branches[branchId] = {
    name: branchName,
    parentBranchId: conv.activeBranch || 'main',
    parentMessageIdx: idx,
    messages: history.slice(0, idx + 1),
    createdAt: Date.now(),
  };
  conv.activeBranch = branchId;
  // 当前 messages 数组只保留到分支点前，分支里保存
  history.length = 0;
  history.push(...conv.branches[branchId].messages);
  touchConversation();
  renderConversation();
  inputEl.focus();
  addMessage('assistant', '已开新分支「' + branchName + '」，从这里开始提问。原对话保留为其他分支。输入 `/tree` 查看所有分支。');
}

function listBranches() {
  const conv = currentConv();
  if (!conv) return '无当前对话';
  const branches = conv.branches || {};
  const all = [{ id: 'main', name: '主线', ...{} }].concat(Object.entries(branches).map(([id, b]) => ({ id, ...b })));
  const lines = all.map((b) => (b.id === conv.activeBranch ? '→ ' : '   ') + b.id + '：' + b.name + '（' + (b.messages ? b.messages.length : history.length) + ' 条消息）');
  return '**当前对话分支（' + all.length + '）**\n\n' + lines.join('\n') + '\n\n使用 `/switch <id>` 切换分支（如 `/switch b1`）。';
}

function switchBranch(branchId) {
  if (streaming) return;
  const conv = currentConv();
  if (!conv) return;
  const branches = conv.branches || {};
  let targetMessages;
  if (branchId === 'main') {
    targetMessages = (branches.main && branches.main.messages) || [];
  } else if (branches[branchId]) {
    targetMessages = branches[branchId].messages || [];
  } else {
    return '未找到分支：' + branchId;
  }
  conv.activeBranch = branchId;
  history.length = 0;
  history.push(...targetMessages);
  touchConversation();
  renderConversation();
  return true;
}

if (isElectron) {
  window.api.onChat(handleChatEvent);
  // GitHub 技能后台拉取完成后，主进程推送，刷新侧边栏
  window.api.onSkillsUpdated(() => {
    if (typeof window.api.getSkills === 'function') {
      window.api.getSkills().then((skills) => {
        currentSkills = skills || [];
        skillsLoading = false;
        renderSkills(currentSkills);
      });
    }
  });
}

// ---------- skills ----------
let currentSkills = [];
let templates = [];
let skillsLoading = false;
// 线条 SVG 星标（GitHub star 数展示用，禁文字/emoji）
const STAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l2.5 5.2 5.5.8-4 4 .9 5.6-4.9-2.7-4.9 2.7.9-5.6-4-4 5.5-.8z"/></svg>';

// ---------- 技能激活（气泡）----------
// 规则：默认一次只激活一个技能；激活第二个先弹警告（token 消耗 + 分散模型注意力，不建议），
// 用户点「仍要激活」才允许并存。气泡不可编辑，只能整体移除（×）。
let activeSkills = []; // [{ id, name, zhName, zh }]
let pendingSkill = null; // 等待用户在警告弹窗里确认的技能

function activeSkillsEl() { return document.getElementById('active-skills'); }

function renderActiveSkills() {
  const box = activeSkillsEl();
  if (!box) return;
  box.innerHTML = '';
  if (!activeSkills.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const I = window.Icons;
  for (const s of activeSkills) {
    const chip = document.createElement('div');
    chip.className = 'skill-chip';
    chip.title = '已激活技能：' + (s.zhName || s.name) + (s.name ? '（' + s.name + '）' : '');
    const iconBox = document.createElement('span');
    iconBox.className = 'skill-chip-icon';
    iconBox.innerHTML = I ? I.iconFor(s) : '';
    const label = document.createElement('span');
    label.className = 'skill-chip-label';
    label.textContent = s.zhName && s.zhName !== s.name ? s.zhName : s.name;
    const en = document.createElement('span');
    en.className = 'skill-chip-en';
    en.textContent = s.name;
    const x = document.createElement('button');
    x.className = 'skill-chip-x';
    x.type = 'button';
    x.title = '取消激活';
    x.innerHTML = I ? I.icon('close') : '×';
    x.onclick = (e) => { e.stopPropagation(); deactivateSkill(s.id); };
    chip.appendChild(iconBox);
    chip.appendChild(label);
    if (s.zhName && s.zhName !== s.name) chip.appendChild(en);
    chip.appendChild(x);
    box.appendChild(chip);
  }
  renderSkills(currentSkills); // 同步列表里的高亮态
}

function findSkill(idOrName) {
  return currentSkills.find((s) => s.id === idOrName || s.name === idOrName) || null;
}

function activateSkill(s) {
  if (!s) return;
  const dup = activeSkills.find((a) => a.id === s.id);
  if (dup) { deactivateSkill(s.id); return; } // 再点一次 = 取消激活
  const t = skillZh(s);
  const entry = { id: s.id, name: s.name, zhName: t.has ? t.zhName : '', zh: t.has ? t.zh : '' };
  if (activeSkills.length >= 1) {
    // 已有激活技能 → 先警告，用户确认后才并存
    pendingSkill = entry;
    showSkillWarn(activeSkills.map((a) => a.zhName || a.name).join('、'), entry.zhName || entry.name);
    return;
  }
  activeSkills.push(entry);
  renderActiveSkills();
}

function deactivateSkill(id) {
  activeSkills = activeSkills.filter((a) => a.id !== id);
  renderActiveSkills();
}

function confirmPendingSkill() {
  if (!pendingSkill) return;
  activeSkills.push(pendingSkill);
  pendingSkill = null;
  hideSkillWarn();
  renderActiveSkills();
}

function showSkillWarn(currentText, newText) {
  const mask = document.getElementById('skill-warn-mask');
  if (!mask) return;
  const c = document.getElementById('skill-warn-current');
  const n = document.getElementById('skill-warn-new');
  if (c) c.textContent = currentText;
  if (n) n.textContent = newText;
  mask.hidden = false;
}
function hideSkillWarn() {
  const mask = document.getElementById('skill-warn-mask');
  if (mask) mask.hidden = true;
  pendingSkill = null;
}

// 把激活的技能转成给模型的显式指令（拼在用户消息末尾）
function withSkillDirective(text, skills) {
  if (!skills || !skills.length) return text;
  const names = skills.map((s) => s.name).filter(Boolean);
  if (!names.length) return text;
  return text + '\n\n[已激活技能：' + names.join('、') +
    '] 请先调用 use_skill 获取上述技能的执行指引，再严格按指引完成本次任务。';
}

// 消息气泡：把已激活技能渲染成不可编辑的小气泡（历史消息里也保留）
function renderMsgSkillChips(container, skills) {
  if (!container || !skills || !skills.length) return;
  const I = window.Icons;
  const row = document.createElement('div');
  row.className = 'msg-skill-chips';
  for (const s of skills) {
    const chip = document.createElement('span');
    chip.className = 'msg-skill-chip';
    chip.title = '本条消息激活的技能：' + (s.zhName || s.name);
    const icon = document.createElement('span');
    icon.className = 'skill-chip-icon';
    icon.innerHTML = I ? I.iconFor(findSkill(s.id) || s) : '';
    const label = document.createElement('span');
    label.textContent = s.zhName && s.zhName !== s.name ? s.zhName + ' · ' + s.name : s.name;
    chip.appendChild(icon);
    chip.appendChild(label);
    row.appendChild(chip);
  }
  container.prepend(row); // 气泡固定在消息文本上方，不可编辑
}

async function deleteCustomSkill(skill) {
  // 删除前确认（本地导入的技能是用户资产，给一次确认）
  const okDel = window.confirm('确定删除本地导入的技能「' + (skill.zhName || skill.name) + '」？此操作不可撤销。');
  if (!okDel) return;
  try {
    const r = await window.api.deleteCustomSkill(skill.id);
    if (!r.ok) { toast(r.message || '删除失败', true); return; }
    // 若该技能处于激活态，一并移除
    if (activeSkills.some((a) => a.id === skill.id)) deactivateSkill(skill.id);
    const skills = await window.api.getSkills();
    currentSkills = skills || [];
    renderSkills(currentSkills);
    toast('已删除技能「' + (skill.zhName || skill.name) + '」');
  } catch (e) {
    toast('删除异常：' + (e.message || e), true);
  }
}

// ---------- 我的技能：管理面板（查看 / 编辑 / 改分类 / 删除）----------
let mgrEditingId = null; // null = 列表态，否则为编辑中的技能 id

function openSkillManager() {
  const mask = $('#skill-mgr-mask');
  if (!mask) return;
  mgrEditingId = null;
  mask.hidden = false;
  renderSkillManager();
}

function closeSkillManager() {
  const mask = $('#skill-mgr-mask');
  if (mask) mask.hidden = true;
  mgrEditingId = null;
}

// 面板主体：列表态（按分类归纳）或编辑态
function renderSkillManager() {
  const body = $('#skill-mgr-body');
  if (!body) return;
  const mine = currentSkills.filter((s) => packOf(s) === PACK_MINE);

  if (mgrEditingId) {
    const s = mine.find((x) => x.id === mgrEditingId);
    if (!s) { mgrEditingId = null; renderSkillManager(); return; }
    body.innerHTML =
      '<div class="mgr-edit">' +
      '<label class="field"><span>技能名</span><input id="mgr-name" type="text" maxlength="60"></label>' +
      '<label class="field"><span>描述（做什么 + 产出什么）</span><input id="mgr-desc" type="text" maxlength="500"></label>' +
      '<label class="field"><span>什么时候用</span><input id="mgr-when" type="text" maxlength="500"></label>' +
      '<label class="field"><span>分类（用于归纳分组）</span><input id="mgr-cat" type="text" maxlength="20" list="mgr-cat-options">' +
      '<datalist id="mgr-cat-options"></datalist></label>' +
      '<label class="field"><span>执行手册正文（Markdown）</span><textarea id="mgr-body-text" rows="12" maxlength="20000"></textarea></label>' +
      '</div>' +
      '<div class="mgr-result" id="mgr-result" hidden></div>' +
      '<div class="mgr-actions"><button class="btn-secondary" id="mgr-cancel" type="button">取消</button>' +
      '<button class="btn-primary" id="mgr-save" type="button">保存</button></div>';
    $('#mgr-name').value = s.name || '';
    $('#mgr-desc').value = s.description || '';
    $('#mgr-when').value = s.whenToUse || '';
    $('#mgr-cat').value = s.category || '';
    $('#mgr-body-text').value = s.body || '';
    fillCategoryOptions();
    ['mgr-name', 'mgr-desc', 'mgr-when', 'mgr-cat', 'mgr-body-text'].forEach((id) => {
      const el = $('#' + id);
      if (el) el.addEventListener('keydown', (e) => e.stopPropagation());
    });
    $('#mgr-cancel').onclick = () => { mgrEditingId = null; renderSkillManager(); };
    $('#mgr-save').onclick = saveMgrSkill;
    return;
  }

  let html = '<div class="mgr-hint">对话里说「把这个存成技能」，或在这里手动新建。同类技能按分类自动归纳。</div>' +
    '<div class="mgr-actions top"><button class="btn-secondary" id="mgr-new" type="button">新建技能</button></div>';
  if (!mine.length) {
    html += '<div class="mgr-empty">还没有「我的技能」。在对话中让它把跑通的流程存下来，就会出现在这里。</div>';
  } else {
    for (const c of groupByCategory(mine)) {
      html += '<div class="mgr-cat"><span class="cat-name">' + escapeHtml(c.category) + '</span>' +
        '<span class="cat-count">' + c.count + '</span></div>';
      for (const s of c.skills) {
        html += '<div class="mgr-row" data-id="' + escapeHtml(s.id) + '">' +
          '<div class="mgr-main"><div class="mgr-name">' + escapeHtml(s.zhName || s.name) +
          (s.source === 'chat' ? '<span class="mgr-src">对话生成</span>' : '') + '</div>' +
          '<div class="mgr-desc">' + escapeHtml(s.description || '') + '</div></div>' +
          '<button class="mgr-act" data-act="edit" type="button">编辑</button>' +
          '<button class="mgr-act danger" data-act="del" type="button">删除</button>' +
          '</div>';
      }
    }
  }
  body.innerHTML = html;
  const nb = $('#mgr-new');
  if (nb) nb.onclick = () => { mgrEditingId = '__new__'; renderSkillManagerForNew(); };
  body.querySelectorAll('.mgr-row').forEach((row) => {
    const id = row.dataset.id;
    const skill = mine.find((x) => x.id === id);
    row.querySelectorAll('.mgr-act').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.act === 'edit') { mgrEditingId = id; renderSkillManager(); }
        else if (b.dataset.act === 'del') deleteCustomSkill(skill).then(() => renderSkillManager());
      };
    });
  });
}

function renderSkillManagerForNew() {
  mgrEditingId = '__new__';
  const body = $('#skill-mgr-body');
  if (!body) return;
  body.innerHTML =
    '<div class="mgr-edit">' +
    '<label class="field"><span>技能名</span><input id="mgr-name" type="text" maxlength="60" placeholder="如 竞品对比表"></label>' +
    '<label class="field"><span>描述（做什么 + 产出什么）</span><input id="mgr-desc" type="text" maxlength="500"></label>' +
    '<label class="field"><span>什么时候用</span><input id="mgr-when" type="text" maxlength="500"></label>' +
    '<label class="field"><span>分类（用于归纳分组）</span><input id="mgr-cat" type="text" maxlength="20" list="mgr-cat-options">' +
    '<datalist id="mgr-cat-options"></datalist></label>' +
    '<label class="field"><span>执行手册正文（Markdown）</span><textarea id="mgr-body-text" rows="12" maxlength="20000"></textarea></label>' +
    '</div>' +
    '<div class="mgr-result" id="mgr-result" hidden></div>' +
    '<div class="mgr-actions"><button class="btn-secondary" id="mgr-cancel" type="button">取消</button>' +
    '<button class="btn-primary" id="mgr-save" type="button">保存</button></div>';
  fillCategoryOptions();
  ['mgr-name', 'mgr-desc', 'mgr-when', 'mgr-cat', 'mgr-body-text'].forEach((id) => {
    const el = $('#' + id);
    if (el) el.addEventListener('keydown', (e) => e.stopPropagation());
  });
  $('#mgr-cancel').onclick = () => { mgrEditingId = null; renderSkillManager(); };
  $('#mgr-save').onclick = saveMgrSkill;
  const n = $('#mgr-name');
  if (n) setTimeout(() => n.focus(), 30);
}

async function fillCategoryOptions() {
  const dl = $('#mgr-cat-options');
  if (!dl) return;
  try {
    const cats = await window.api.listCategories();
    dl.innerHTML = (cats || []).map((c) => '<option value="' + escapeHtml(c) + '"></option>').join('');
  } catch { /* 联想失败不影响填写 */ }
}

async function saveMgrSkill() {
  const res = $('#mgr-result');
  const btn = $('#mgr-save');
  const input = {
    name: $('#mgr-name').value,
    description: $('#mgr-desc').value,
    whenToUse: $('#mgr-when').value,
    category: $('#mgr-cat').value,
    body: $('#mgr-body-text').value,
  };
  btn.disabled = true;
  btn.textContent = '保存中…';
  try {
    const isNew = mgrEditingId === '__new__';
    const r = await window.api.saveSkill(input, isNew ? null : mgrEditingId);
    if (!r || !r.ok) {
      if (res) { res.hidden = false; res.textContent = (r && r.message) || '保存失败'; res.style.color = '#c0392b'; }
      return;
    }
    const skills = await window.api.getSkills();
    currentSkills = skills || [];
    renderSkills(currentSkills);
    mgrEditingId = null;
    renderSkillManager();
    toast(isNew ? '技能已创建' : '技能已更新');
  } catch (e) {
    if (res) { res.hidden = false; res.textContent = '保存异常：' + (e.message || e); res.style.color = '#c0392b'; }
  } finally {
    btn.disabled = false;
    btn.textContent = '保存';
  }
}

// 轻量提示条（右下角，自动消失）
function toast(msg, isErr) {
  let box = document.getElementById('toast-box');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast-box';
    box.className = 'toast-box';
    document.body.appendChild(box);
  }
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => {
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 300);
  }, 3200);
}


async function loadSkills() {
  if (!isElectron) return;
  skillsLoading = true;
  renderSkills(currentSkills);
  try {
    const skills = await window.api.getSkills();
    currentSkills = skills || [];
  } finally {
    skillsLoading = false;
    renderSkills(currentSkills);
  }
}

async function loadPrompts() {
  if (!isElectron) return;
  templates = await window.api.getPrompts();
}

let skillQuery = '';

// 取技能的中文译名/译述（renderer/skill-i18n.js），无译则回退英文
// 本地导入技能与内置技能自带中文 name/description，直接用它们自己的
function skillZh(s) {
  if (s && (s.custom || s.bundled)) {
    return {
      zhName: s.zhName || s.name || '',
      zh: s.description || s.whenToUse || '',
      has: true,
    };
  }
  if (window.SkillI18n && typeof window.SkillI18n.zhOf === 'function') return window.SkillI18n.zhOf(s);
  return { zhName: s.name || '', zh: s.description || s.whenToUse || '', has: false };
}

// ---- 技能分组 = 来源（默认技能 / 我的技能 / 本地导入）+ 分类归纳（与 custom-skills.js 对齐）----
const PACK_DEFAULT = '默认技能';
const PACK_MINE = '我的技能';
const PACK_LOCAL = '本地导入';
const CATEGORY_NONE = '未分类';
const UNGROUPED = PACK_DEFAULT;

function packOf(s) {
  if (!s) return PACK_DEFAULT;
  const src = String((s && s.source) || '');
  if (src === 'local') return PACK_LOCAL;
  if (s.custom || src === 'chat') return PACK_MINE;
  return PACK_DEFAULT;
}

function categoryOf(s) {
  const c = ((s && (s.category || s.cat)) || '').trim();
  return c || CATEGORY_NONE;
}

const PACK_ORDER = [PACK_DEFAULT, PACK_MINE, PACK_LOCAL];

function groupByPack(skills) {
  const map = new Map();
  for (const s of skills || []) {
    const p = packOf(s);
    if (!map.has(p)) map.set(p, []);
    map.get(p).push(s);
  }
  return PACK_ORDER.filter((p) => map.has(p)).map((p) => ({ pack: p, count: map.get(p).length, skills: map.get(p) }));
}

// 组内按分类归纳（未分类垫底）
function groupByCategory(skills) {
  const map = new Map();
  for (const s of skills || []) {
    const c = categoryOf(s);
    if (!map.has(c)) map.set(c, []);
    map.get(c).push(s);
  }
  return [...map.entries()]
    .map(([category, list]) => ({ category, count: list.length, skills: list }))
    .sort((a, b) => {
      if (a.category === CATEGORY_NONE) return 1;
      if (b.category === CATEGORY_NONE) return -1;
      return b.count - a.count || a.category.localeCompare(b.category, 'zh');
    });
}

// 折叠状态（记忆在 localStorage，跨会话保留）
let collapsedPacks = new Set();
try {
  const saved = JSON.parse(localStorage.getItem('codeming.collapsedPacks') || '[]');
  if (Array.isArray(saved)) collapsedPacks = new Set(saved);
} catch { /* 忽略 */ }

function saveCollapsedPacks() {
  try { localStorage.setItem('codeming.collapsedPacks', JSON.stringify([...collapsedPacks])); } catch { /* 忽略 */ }
}

// 单条技能 DOM（分组/平铺两种模式共用）
function buildSkillItem(s) {
  const el = document.createElement('div');
  el.className = 'skill-item' + (s.custom ? ' custom' : '');
  const svg = window.Icons ? window.Icons.iconFor(s) : '';
  const t = skillZh(s);
  const star = s.starsText
    ? `<div class="skill-star" title="GitHub Star：${s.stars || 0}">${STAR_SVG}${escapeHtml(s.starsText)}</div>`
    : '';
  const customBadge = s.custom
    ? '<span class="skill-badge-custom" title="来自本地文件夹导入">本地</span>'
    : '';
  const enName = escapeHtml(s.name || '');
  const zhName = t.has ? escapeHtml(t.zhName) : enName;
  const nameEn = t.has && t.zhName !== s.name ? `<span class="skill-name-en" title="${s.custom ? '英文名' : 'GitHub 名称'}">${enName}</span>` : '';
  const desc = t.has ? escapeHtml(t.zh) : escapeHtml(s.description || s.whenToUse || '');
  const actions = s.custom
    ? `<span class="skill-acts"><button class="skill-act" data-act="del" title="删除">${window.Icons ? window.Icons.icon('close') : '删除'}</button></span>`
    : '';
  el.innerHTML =
    `<div class="skill-icon">${svg}</div>` +
    `<div class="skill-body"><div class="skill-name-row"><span class="skill-name-zh">${zhName}</span>${nameEn}${customBadge}${star}${actions}</div>` +
    `<div class="skill-desc">${desc}</div></div>`;
  const enDesc = String(s.description || s.whenToUse || '');
  const tipParts = [];
  if (t.has) tipParts.push(t.zh);
  if (enDesc && enDesc !== t.zh) tipParts.push('英文原文: ' + enDesc);
  if (s.custom) {
    tipParts.push('本地导入' + (s.localPath ? '：' + s.localPath : '') + '（点 × 删除）');
  } else if (s.bundled) {
    tipParts.push('内置技能（随安装包分发，离线可用）');
  } else if (s.repo) {
    tipParts.push('来源: github.com/' + s.repo);
  }
  el.title = tipParts.join('\n');
  if (activeSkills.some((a) => a.id === s.id)) el.classList.add('active');
  el.onclick = () => {
    activateSkill(s);
  };
  if (s.custom) {
    el.querySelectorAll('.skill-act').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (btn.dataset.act === 'del') deleteCustomSkill(s);
      };
    });
  }
  return el;
}

// 一级分组头（来源）：名称 + 数量 + 展开/收起箭头；「我的技能」额外带管理入口
function buildPackHeader(g) {
  const head = document.createElement('div');
  head.className = 'skill-pack-head';
  const collapsed = collapsedPacks.has(g.pack);
  if (collapsed) head.classList.add('collapsed');
  const chevron = '<svg class="pack-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';
  const manage = g.pack === PACK_MINE
    ? '<button class="pack-manage" type="button" title="管理我的技能（编辑 / 改分类 / 删除）">管理</button>'
    : '';
  head.innerHTML = chevron + '<span class="pack-name">' + escapeHtml(g.pack) + '</span>' +
    '<span class="pack-count">' + g.count + '</span>' + manage;
  head.title = '点击' + (collapsed ? '展开' : '收起') + '「' + g.pack + '」';
  head.onclick = () => {
    if (collapsedPacks.has(g.pack)) collapsedPacks.delete(g.pack);
    else collapsedPacks.add(g.pack);
    saveCollapsedPacks();
    renderSkills(currentSkills);
  };
  const btn = head.querySelector('.pack-manage');
  if (btn) {
    btn.onclick = (e) => {
      e.stopPropagation();
      openSkillManager();
    };
  }
  return head;
}

// 二级分组头（分类归纳）：不可折叠，纯标签
function buildCategoryHeader(cat, count) {
  const el = document.createElement('div');
  el.className = 'skill-cat-head';
  el.innerHTML = '<span class="cat-name">' + escapeHtml(cat) + '</span><span class="cat-count">' + count + '</span>';
  return el;
}

function renderSkills(skills) {
  const q = skillQuery.trim().toLowerCase();
  const filtered = q
    ? skills.filter((s) => {
        const t = skillZh(s);
        return [s.name, s.id, s.repo, s.pack, s.category, s.description, s.whenToUse, t.zhName, t.zh].some((v) =>
          String(v || '').toLowerCase().includes(q)
        );
      })
    : skills;
  skillCountEl.textContent = q ? filtered.length + '/' + skills.length : String(skills.length);
  skillListEl.innerHTML = '';
  if (skillsLoading) {
    skillListEl.innerHTML = '<div class="skill-desc" style="padding:6px">正在载入技能…</div>';
    return;
  }
  if (!skills.length) {
    skillListEl.innerHTML = '<div class="skill-desc" style="padding:6px">没有载入到技能，请点侧栏「刷新技能列表」</div>';
    return;
  }
  if (!filtered.length) {
    skillListEl.innerHTML = '<div class="skill-desc" style="padding:6px">没有匹配「' + escapeHtml(skillQuery) + '」的技能</div>';
    return;
  }
  // 搜索时平铺（跨分组找结果更直观）；平时「来源 + 分类」两级归纳
  if (q) {
    for (const s of filtered) skillListEl.appendChild(buildSkillItem(s));
    return;
  }
  for (const g of groupByPack(filtered)) {
    skillListEl.appendChild(buildPackHeader(g));
    if (collapsedPacks.has(g.pack)) continue;
    const box = document.createElement('div');
    box.className = 'skill-pack-body';
    const cats = groupByCategory(g.skills);
    const showCats = cats.length > 1 || (cats.length === 1 && cats[0].category !== CATEGORY_NONE);
    for (const c of cats) {
      if (showCats) box.appendChild(buildCategoryHeader(c.category, c.count));
      for (const s of c.skills) box.appendChild(buildSkillItem(s));
    }
    skillListEl.appendChild(box);
  }
}

// ---------- messages ----------
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function addMessage(role, content) {
  const empty = document.getElementById('empty-state');
  if (empty) empty.remove();
  const row = document.createElement('div');
  row.className = 'msg-row ' + role;
  const avatar = document.createElement('div');
  avatar.className = 'msg-avatar';
  if (role === 'user') {
    avatar.textContent = '我';
  } else {
    const img = document.createElement('img');
    img.src = 'assets/logo.webp';
    img.alt = 'Skill酒馆';
    avatar.appendChild(img);
  }
  const wrap = document.createElement('div');
  wrap.className = 'msg-content';
  row.appendChild(avatar);
  row.appendChild(wrap);
  messagesEl.appendChild(row);

  if (role === 'user') {
    wrap.textContent = content;
    // 分支按钮：在任意一条消息下「从这里继续」
    const idx = history.length - 1;
    const forkBtn = document.createElement('button');
    forkBtn.className = 'msg-copy';
    forkBtn.textContent = '↳ 从这里继续';
    forkBtn.onclick = () => forkFromMessage(idx);
    wrap.appendChild(document.createElement('br'));
    wrap.appendChild(forkBtn);
    scrollBottom();
    return row;
  }

  const md = document.createElement('div');
  md.className = 'md';
  wrap.appendChild(md);
  if (content) md.innerHTML = isElectron ? window.api.markdown(content) : '<p>' + escapeHtml(content) + '</p>';

  const actions = document.createElement('div');
  actions.className = 'msg-actions';
  const copyBtn = document.createElement('button');
  copyBtn.className = 'msg-copy';
  copyBtn.textContent = '复制';
  copyBtn.onclick = () => {
    const t = md.innerText || '';
    if (!t) return;
    const done = () => { copyBtn.textContent = '已复制'; setTimeout(() => (copyBtn.textContent = '复制'), 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done).catch(done);
    else done();
  };
  actions.appendChild(copyBtn);
  wrap.appendChild(actions);
  scrollBottom();
  return { row, wrap, md };
}

function scrollBottom() {
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------- chat ----------
function send() {
  const text = inputEl.value.trim();
  if (!text || streaming) return;
  if (!isElectron) {
    addMessage('assistant', '当前为浏览器预览，仅展示界面。请在本机执行 `npm start` 后使用。');
    return;
  }
  // 斜杠命令：本地执行，不发给大模型
  if (text.startsWith('/')) {
    if (execCommand(text)) {
      inputEl.value = '';
      autoResize();
      return;
    }
    // 提示词模板展开
    const tpl = templates.find((t) => '/' + t.name.toLowerCase() === text.toLowerCase());
    if (tpl) {
      inputEl.value = tpl.content + '\n';
      autoResize();
      inputEl.focus();
      return;
    }
    addMessage('assistant', '未知命令 `' + escapeHtml(text) + '`。输入 `/help` 查看可用命令。');
    inputEl.value = '';
    autoResize();
    return;
  }
  // 快照当前激活的技能（气泡随消息固化，不可再修改）
  const msgSkills = activeSkills.slice();
  history.push({ role: 'user', content: text, skills: msgSkills.length ? msgSkills : undefined });
  lastUserText = text;
  const conv = currentConv();
  if (conv && (!conv.title || conv.title === '新对话')) {
    conv.title = text.length > 18 ? text.slice(0, 18) + '…' : text;
    renderConvList();
    updateTopbarTitle();
  }
  const userRow = addMessage('user', text);
  if (msgSkills.length && userRow) renderMsgSkillChips(userRow.querySelector('.msg-content'), msgSkills);
  inputEl.value = '';
  autoResize();
  setStreaming(true);

  streamingAcc = '';
  currentAssistant = addMessage('assistant', '');
  currentAssistant.md.classList.add('typing');
  clearSteps();
  renderStep({ kind: 'user', title: '用户', detail: text });

  // 按模式二选一：pi 模式走 RPC 子进程，本地模式走直连 LLM
  const mode = getMode();
  if (mode === 'pi') {
    renderStep({ kind: 'info', title: '启动 pi agent', detail: '通过 RPC 子进程执行', running: true });
    try { window.api.sendPiChat([{ role: 'user', content: withSkillDirective(text, msgSkills) }]); } catch (e) {}
  } else if (mode === 'local') {
    // 激活技能的显式指令只注入发送副本的最后一条用户消息，历史存储保持原文
    const payload = history
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role, content: m.content }));
    if (msgSkills.length) {
      for (let i = payload.length - 1; i >= 0; i--) {
        if (payload[i].role === 'user') {
          payload[i].content = withSkillDirective(payload[i].content, msgSkills);
          break;
        }
      }
    }
    window.api.sendChat(payload);
  }
}

function getMode() {
  try { return JSON.parse(localStorage.getItem('codeming:mode') || '"local"'); } catch { return 'local'; }
}
function setModeLocal(mode) {
  try { localStorage.setItem('codeming:mode', JSON.stringify(mode)); } catch {}
}

function setStreaming(on) {
  streaming = on;
  const I = window.Icons;
  if (on) {
    sendBtn.disabled = false;
    sendBtn.classList.add('stop');
    sendBtn.innerHTML = I ? I.icon('stop') : '';
    sendBtn.title = '停止生成';
  } else {
    sendBtn.classList.remove('stop');
    sendBtn.innerHTML = I ? I.icon('send') : '';
    sendBtn.title = '发送';
  }
}

function stopChat() {
  if (!streaming) return;
  window.api.stopChat();
}

// ---------- 会话管理 ----------
const CONVS_KEY = 'codeming:conversations';
const CUR_KEY = 'codeming:currentId';

function makeConv() {
  return {
    id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6),
    title: '新对话',
    folder: '', // 所属文件夹（'' = 未分类）
    messages: [],
    branches: {}, // {branchId: {name, parentBranchId, parentMessageIdx, createdAt}}
    activeBranch: 'main', // 当前展示的分支 id
    updatedAt: Date.now(),
  };
}

function currentConv() {
  return conversations.find((c) => c.id === currentConvId) || null;
}

function loadConversations() {
  loadFolders();
  try {
    conversations = JSON.parse(localStorage.getItem(CONVS_KEY)) || [];
  } catch {
    conversations = [];
  }
  if (!Array.isArray(conversations) || !conversations.length) {
    conversations = [makeConv()];
  }
  const cur = localStorage.getItem(CUR_KEY);
  currentConvId = cur && conversations.some((c) => c.id === cur) ? cur : conversations[0].id;
  history = currentConv().messages;
}

function saveConversations() {
  try {
    localStorage.setItem(CONVS_KEY, JSON.stringify(conversations));
    localStorage.setItem(CUR_KEY, currentConvId || '');
  } catch {}
}

function touchConversation() {
  const conv = currentConv();
  if (conv) conv.updatedAt = Date.now();
  saveConversations();
}

function showEmptyState() {
  messagesEl.innerHTML = '';
  const empty = document.createElement('div');
  empty.className = 'empty-state';
  empty.id = 'empty-state';
  empty.innerHTML =
    '<img class="empty-logo-img" src="assets/logo.webp" alt="Skill酒馆" />' +
    '<div class="empty-title">Skill酒馆</div>' +
    '<div class="empty-sub">点左侧技能开始，聊出好方法就存成技能。</div>';
  messagesEl.appendChild(empty);
}

function renderConversation() {
  messagesEl.innerHTML = '';
  currentAssistant = null;
  if (!history.length) {
    showEmptyState();
  } else {
    for (const m of history) {
      if (m.role === 'user' || m.role === 'assistant') {
        const row = addMessage(m.role, m.content);
        if (m.role === 'user' && m.skills && m.skills.length && row) {
          renderMsgSkillChips(row.querySelector('.msg-content'), m.skills);
        }
      }
    }
    scrollBottom();
  }
  updateTopbarTitle();
}

function updateTopbarTitle() {
  const conv = currentConv();
  topbarTitleEl.textContent = conv ? conv.title || '新对话' : '新对话';
}

// ---- 对话文件夹 ----
const FOLDERS_KEY = 'codeming.folders';
const FOLDERS_COLLAPSED_KEY = 'codeming.collapsedFolders';
let folders = [];
let foldersCollapsed = new Set();
function loadFolders() {
  try { folders = JSON.parse(localStorage.getItem(FOLDERS_KEY)) || []; } catch { folders = []; }
  try { foldersCollapsed = new Set(JSON.parse(localStorage.getItem(FOLDERS_COLLAPSED_KEY)) || []); } catch { foldersCollapsed = new Set(); }
}
function saveFolders() {
  try {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
    localStorage.setItem(FOLDERS_COLLAPSED_KEY, JSON.stringify([...foldersCollapsed]));
  } catch {}
}
function folderNames() {
  // 已有对话所在的文件夹 + 手动建的空文件夹，去重排序（未分类始终在最前）
  const used = new Set(folders);
  for (const c of conversations) if (c.folder) used.add(c.folder);
  return [...used].sort((a, b) => a.localeCompare(b, 'zh'));
}
function moveConversation(id, folder) {
  const conv = conversations.find((c) => c.id === id);
  if (!conv) return;
  conv.folder = folder;
  saveConversations();
  renderConvList();
}

function renderConvList() {
  convListEl.innerHTML = '';
  const groups = new Map(); // folder -> [conv]
  for (const c of conversations.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
    const key = c.folder || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const order = ['', ...folderNames()];
  for (const folder of order) {
    const list = groups.get(folder) || [];
    if (folder && !list.length && !folders.includes(folder)) continue; // 空文件夹不占位
    // 文件夹头（未分类不显示折叠头）
    if (folder) {
      const head = document.createElement('div');
      head.className = 'conv-folder-head';
      const collapsed = foldersCollapsed.has(folder);
      head.innerHTML =
        '<span class="conv-folder-arrow' + (collapsed ? '' : ' open') + '">&#9654;</span>' +
        '<span class="conv-folder-name" title="双击重命名文件夹">' + escapeHtml(folder) + '</span>' +
        '<span class="conv-folder-count">' + list.length + '</span>';
      head.querySelector('.conv-folder-arrow').onclick = (e) => {
        e.stopPropagation();
        if (foldersCollapsed.has(folder)) foldersCollapsed.delete(folder);
        else foldersCollapsed.add(folder);
        saveFolders();
        renderConvList();
      };
      head.querySelector('.conv-folder-name').ondblclick = () => {
        const name = window.prompt('重命名文件夹「' + folder + '」', folder);
        if (!name || name === folder) return;
        const i = folders.indexOf(folder);
        if (i >= 0) folders[i] = name;
        for (const c of conversations) if ((c.folder || '') === folder) c.folder = name;
        saveFolders();
        saveConversations();
        renderConvList();
      };
      convListEl.appendChild(head);
      if (collapsed) continue;
    }
    for (const c of list) {
      const it = document.createElement('div');
      it.className = 'conv-item' + (c.id === currentConvId ? ' active' : '');
      const title = document.createElement('span');
      title.className = 'conv-title';
      title.textContent = c.title || '新对话';
      title.title = (c.title || '新对话') + '（双击重命名 · 右侧按钮：移动/删除）';
      title.ondblclick = (e) => {
        e.stopPropagation();
        const name = window.prompt('重命名对话', c.title || '新对话');
        if (name && name.trim()) {
          c.title = name.trim();
          saveConversations();
          renderConvList();
          updateTopbarTitle();
        }
      };
      const move = document.createElement('button');
      move.className = 'conv-del conv-move';
      move.title = '移动到文件夹';
      move.innerHTML = window.Icons ? window.Icons.icon('folder') || '&#128193;' : '&#128193;';
      move.onclick = (e) => {
        e.stopPropagation();
        const names = folderNames();
        const tip = names.filter((n) => n).join(' / ') || '（还没有文件夹，输入名字即新建）';
        const target = window.prompt('移动到文件夹（留空 = 未分类）。已有：' + tip, c.folder || '');
        if (target === null) return;
        const t = target.trim();
        if (t && !folders.includes(t)) folders.push(t);
        moveConversation(c.id, t);
      };
      const del = document.createElement('button');
      del.className = 'conv-del';
      del.innerHTML = window.Icons ? window.Icons.icon('close') : '×';
      del.title = '删除对话';
      del.onclick = (e) => {
        e.stopPropagation();
        deleteConversation(c.id);
      };
      // dsh 式右对齐相对时间戳
      const time = document.createElement('span');
      time.className = 'conv-time';
      const diff = Date.now() - (c.updatedAt || 0);
      const mins = Math.floor(diff / 60000);
      time.textContent = mins < 1 ? '刚刚' : mins < 60 ? mins + '分' : mins < 1440 ? Math.floor(mins / 60) + '时' : Math.floor(mins / 1440) + '天';
      it.appendChild(title);
      it.appendChild(time);
      it.appendChild(move);
      it.appendChild(del);
      it.onclick = () => switchConversation(c.id);
      convListEl.appendChild(it);
    }
  }
}

function switchConversation(id) {
  if (streaming) return;
  if (id === currentConvId) return;
  currentConvId = id;
  history = currentConv().messages;
  renderConversation();
  saveConversations();
  renderConvList();
}

function deleteConversation(id) {
  if (streaming) return;
  conversations = conversations.filter((c) => c.id !== id);
  if (id === currentConvId) {
    if (!conversations.length) conversations = [makeConv()];
    currentConvId = conversations[0].id;
    history = conversations[0].messages;
    renderConversation();
  }
  saveConversations();
  renderConvList();
}

function newConversation() {
  if (streaming) return;
  const conv = makeConv();
  conversations.push(conv);
  currentConvId = conv.id;
  history = conv.messages;
  renderConversation();
  saveConversations();
  renderConvList();
  inputEl.focus();
}

// ---------- usage ----------
function onUsage(usage, assistant) {
  if (!usage || !assistant || !usage.tokens) return;
  const chip = document.createElement('div');
  chip.className = 'points-chip';
  chip.textContent = '本次约 ' + usage.tokens + ' token';
  assistant.wrap.appendChild(chip);
}

// ---------- 实时 Agent 步骤面板 ----------
function ensureStepsPanel() {
  let panel = $('#steps-panel');
  if (panel) return panel;
  panel = document.createElement('div');
  panel.id = 'steps-panel';
  panel.className = 'steps-panel';
  panel.innerHTML =
    '<div class="steps-head"><span class="steps-title">执行过程</span>' +
    '<span class="steps-count" id="steps-count"></span>' +
    '<span class="steps-toggle" id="steps-toggle">收起</span></div>' +
    '<div class="steps-body" id="steps-body"></div>';
  messagesEl.parentNode.insertBefore(panel, messagesEl.nextSibling);
  panel.querySelector('#steps-toggle').addEventListener('click', () => {
    panel.classList.toggle('collapsed');
    panel.querySelector('#steps-toggle').textContent = panel.classList.contains('collapsed') ? '展开' : '收起';
  });
  return panel;
}

function timeStr() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false });
}

// 渲染/更新一条步骤。step: {stepId, kind, title, detail, ms, ok, running}
// 带 stepId 时：若已存在同一行则原地更新（运行中 -> 完成），否则新建。
// ---------- 智谱风格执行过程（消息内嵌：正在工作/已完成 + 折叠步骤） ----------
let procState = null; // { el, start, timer, done }
let procUsed = false; // 本回合是否用了内嵌过程块（决定 done 时走哪条收尾）
const PROC_ICONS = {
  llm: '✦', tool: '◆', bash: '❯', browser: '⌗', skill: '✧', memory: '◈',
  thinking: '…', stderr: '⚠', info: '·', user: '●', done: '✓', error: '✕',
};

function ensureProc() {
  if (procState && document.contains(procState.el)) return procState.el;
  if (!currentAssistant || !currentAssistant.wrap) return null;
  const el = document.createElement('div');
  el.className = 'proc';
  el.innerHTML =
    '<div class="proc-head">' +
    '<span class="proc-spinner"></span>' +
    '<span class="proc-head-title">正在工作</span>' +
    '<span class="proc-head-time">0s</span>' +
    '<span class="proc-head-count"></span>' +
    '<span class="proc-head-chevron">⌃</span>' +
    '</div>' +
    '<div class="proc-steps"></div>';
  currentAssistant.wrap.insertBefore(el, currentAssistant.wrap.firstChild);
  const start = Date.now();
  const timer = setInterval(() => {
    const t = el.querySelector('.proc-head-time');
    if (t) t.textContent = Math.floor((Date.now() - start) / 1000) + 's';
  }, 1000);
  procState = { el, start, timer, done: false };
  procUsed = true;
  el.querySelector('.proc-head').addEventListener('click', () => {
    if (!procState || !procState.done) return; // 运行中不允许折叠
    el.classList.toggle('collapsed');
  });
  return el;
}

function finishProc(label) {
  if (!procState) return;
  const st = procState;
  procState = null;
  clearInterval(st.timer);
  st.done = true;
  const secs = Math.max(1, Math.round((Date.now() - st.start) / 1000));
  const el = st.el;
  if (!document.contains(el)) return;
  el.classList.add('done');
  el.classList.add('collapsed');
  const sp = el.querySelector('.proc-spinner');
  if (sp) sp.remove();
  const title = el.querySelector('.proc-head-title');
  if (title) title.textContent = (label || '已完成') + ' · 用时 ' + secs + 's';
}

function renderStep(step) {
  if (!step) return;
  const procEl = ensureProc();
  if (!procEl) {
    renderStepLegacy(step); // 无助手消息上下文时退回底部面板
    return;
  }
  const body = procEl.querySelector('.proc-steps');
  if (!body) return;

  let el = null;
  if (step.stepId) el = body.querySelector('[data-step-id="' + step.stepId + '"]');
  const isNew = !el;
  if (!el) {
    el = document.createElement('div');
    el.className = 'pstep';
    if (step.stepId) el.setAttribute('data-step-id', step.stepId);
    el.innerHTML =
      '<span class="pstep-icon"></span>' +
      '<div class="pstep-main">' +
      '<div class="pstep-line"><span class="pstep-title"></span><span class="pstep-dur"></span></div>' +
      '<div class="pstep-sum"></div>' +
      '<div class="pstep-detail"></div>' +
      '</div>';
    el.addEventListener('click', () => {
      const d = el.querySelector('.pstep-detail');
      if (d && d.textContent) el.classList.toggle('open');
    });
    body.appendChild(el);
  }

  const kind = step.kind || 'info';
  el.className = 'pstep k-' + kind + (step.running ? ' running' : '') + (step.ok === false ? ' failed' : '');
  el.querySelector('.pstep-icon').textContent = PROC_ICONS[kind] || '·';
  el.querySelector('.pstep-title').textContent = step.title || '';
  el.querySelector('.pstep-dur').textContent = step.ms != null && !step.running ? step.ms + 'ms' : '';

  // 一行灰色摘要 = detail 首行（截断）；完整 detail 点击展开
  const detail = step.detail || '';
  const dEl = el.querySelector('.pstep-detail');
  const sEl = el.querySelector('.pstep-sum');
  if (detail) {
    dEl.textContent = detail;
    sEl.textContent = String(detail).split('\n')[0].slice(0, 120);
    if (isNew) el.classList.remove('open'); // 默认收起，点击展开
  } else {
    dEl.textContent = '';
    sEl.textContent = '';
  }

  while (body.children.length > 80) body.removeChild(body.children[0]);
  const cnt = procEl.querySelector('.proc-head-count');
  if (cnt) cnt.textContent = body.children.length + ' 步';
  body.scrollTop = body.scrollHeight;
}

function renderStepLegacy(step) {
  if (!step) return;
  ensureStepsPanel();
  const body = $('#steps-body');
  if (!body) return;

  let el = null;
  if (step.stepId) {
    el = body.querySelector('[data-step-id="' + step.stepId + '"]');
  }
  const isNew = !el;
  if (!el) {
    el = document.createElement('div');
    el.className = 'step';
    if (step.stepId) el.setAttribute('data-step-id', step.stepId);
    el.innerHTML =
      '<span class="step-dot"></span>' +
      '<div class="step-main">' +
      '<div class="step-line">' +
      '<span class="step-title"></span>' +
      '<span class="step-meta"></span>' +
      '<span class="step-time"></span>' +
      '</div>' +
      '<div class="step-detail" hidden></div>' +
      '</div>';
    // 详情点击展开/收起
    el.querySelector('.step-line').addEventListener('click', () => {
      const d = el.querySelector('.step-detail');
      if (d && d.textContent) d.hidden = !d.hidden;
    });
    body.appendChild(el);
  }

  const kind = step.kind || 'info';
  el.className = 'step k-' + kind + (step.running ? ' running' : '') + (step.ok === false ? ' failed' : '');

  el.querySelector('.step-title').textContent = step.title || '';
  // meta：耗时 / 状态
  const meta = [];
  if (step.running) meta.push('执行中');
  else if (step.ok === false) meta.push('失败');
  if (step.ms != null) meta.push(step.ms + 'ms');
  el.querySelector('.step-meta').textContent = meta.join(' · ');
  el.querySelector('.step-time').textContent = timeStr();

  const detail = step.detail || '';
  const dEl = el.querySelector('.step-detail');
  if (detail) {
    dEl.textContent = detail;
    dEl.title = '点击展开/收起';
    // 长详情默认折叠（仅新建且非运行态时自动展开短详情）
    if (isNew) dEl.hidden = detail.length > 90;
  } else {
    dEl.textContent = '';
    dEl.hidden = true;
  }

  // 最多保留 80 条；超出移除最早的（但保护正在运行的）
  while (body.children.length > 80) {
    const first = body.children[0];
    if (first.classList.contains('running') && body.children.length > 1) {
      body.removeChild(body.children[1]);
    } else {
      body.removeChild(first);
    }
  }
  const cnt = $('#steps-count');
  if (cnt) cnt.textContent = body.children.length + ' 步';
  body.scrollTop = body.scrollHeight;
}

function clearSteps() {
  if (procState) {
    clearInterval(procState.timer);
    procState = null;
  }
  procUsed = false;
  const body = $('#steps-body');
  if (body) body.innerHTML = '';
  const cnt = $('#steps-count');
  if (cnt) cnt.textContent = '';
}

// ---------- settings ----------
let providers = {};

async function openSettings() {
  if (!isElectron) return;
  const { config, providers: p } = await window.api.getConfig();
  providers = p;
  const sel = $('#cfg-provider');
  sel.innerHTML = '';
  for (const [key, v] of Object.entries(p)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = v.label;
    sel.appendChild(opt);
  }
  sel.value = config.provider;
  $('#cfg-base').value = config.baseURL;
  $('#cfg-model').value = config.model;
  $('#cfg-key').value = config.apiKey;
  $('#cfg-temp').value = config.temperature;
  $('#cfg-custom').value = config.customInstructions || '';
  const r = config.relay || {};
  $('#cfg-mode').value = r.enabled ? 'relay' : 'own';
  $('#cfg-relay-model').value = r.model || 'qwen-plus';
  updateInviteStatus(r);
  updateModeVisibility();
  // 飞书绑定状态
  const f = config.feishu || {};
  $('#cfg-feishu-appid').value = f.appId || '';
  $('#cfg-feishu-secret').value = '';
  $('#cfg-feishu-secret').placeholder = f.appSecret ? '已保存（留空则不修改）' : '应用凭证密钥';
  $('#feishu-badge').hidden = !(f.appId && f.appSecret);
  $('#btn-feishu-unbind').hidden = !(f.appId && f.appSecret);
  $('#feishu-status').textContent = '';
  vaultRefresh();
  $('#settings-mask').hidden = false;
  refreshTopbar(config);
}

function updateModeVisibility() {
  const mode = $('#cfg-mode').value;
  const own = mode === 'own';
  $('#own-key-fields').style.display = own ? '' : 'none';
  $('#relay-fields').style.display = own ? 'none' : '';
}

function updateInviteStatus(r) {
  const el = $('#invite-status');
  if (!el) return;
  const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes : [];
  if (!codes.length) {
    el.textContent = '官方算力已开放，无需邀请码。';
  } else if (r.activated) {
    el.textContent = '已激活' + (r.inviteCode ? '（邀请码：' + r.inviteCode + '）' : '');
  } else {
    el.textContent = '未激活：输入邀请码才能使用官方算力。';
  }
}

function closeSettings() {
  $('#settings-mask').hidden = true;
}

function clearConversation() {
  if (streaming) return;
  history.length = 0;
  currentAssistant = null;
  renderConversation();
  clearSteps();
  saveConversations();
}

// ---------- 斜杠指令 ----------
const COMMANDS = [
  { cmd: '/help', desc: '显示所有命令' },
  { cmd: '/clear', desc: '清空当前对话' },
  { cmd: '/new', desc: '开始新对话' },
  { cmd: '/skills', desc: '列出所有技能' },
  { cmd: '/prompts', desc: '列出所有提示词模板' },
  { cmd: '/memory', desc: '查看长期记忆' },
  { cmd: '/remember', desc: '记住内容（/remember 内容）' },
  { cmd: '/clearmemory', desc: '清空记忆' },
  { cmd: '/model', desc: '切换模型 / 结算方式' },
  { cmd: '/reload', desc: '重新加载技能和模板' },
  { cmd: '/compact', desc: '压缩当前对话（长对话摘要）' },
  { cmd: '/theme', desc: '切换浅色/暗色主题' },
  { cmd: '/export', desc: '导出对话为 Markdown' },
  { cmd: '/exporthtml', desc: '导出对话为 HTML' },
  { cmd: '/followup', desc: '生成中追加追问（Alt+Enter 也可）' },
  { cmd: '/tree', desc: '列出当前对话的所有分支' },
  { cmd: '/switch', desc: '切换到指定分支（/switch main 或 b1）' },
  { cmd: '/version', desc: '版本信息' },
  { cmd: '/feishu', desc: '发飞书消息（/feishu 手机号或群 内容）' },
  { cmd: '/apps', desc: '列出本机可控制的 AI 工具和应用' },
];

const slashMenuEl = $('#slash-menu');

function execCommand(raw) {
  const cmd = raw.trim().toLowerCase();
  // /remember 带参数
  if (cmd === '/remember') {
    addMessage('assistant', '用法：`/remember 要记住的内容`，例如 `/remember 我叫张三`。');
    return true;
  }
  if (cmd.startsWith('/remember ')) {
    const content = raw.trim().slice('/remember '.length).trim();
    rememberTo(content);
    return true;
  }
  // /feishu 接收者 内容 —— 直接发消息（不经模型）
  if (cmd === '/feishu') {
    addMessage('assistant', '用法：`/feishu 接收者 消息内容`。接收者支持手机号、邮箱、open_id、群 chat_id；输入 `/feishu 群` 可列出机器人所在的群。需先在设置 → 飞书连接器绑定应用。');
    return true;
  }
  if (cmd.startsWith('/feishu ')) {
    const rest = raw.trim().slice('/feishu '.length).trim();
    feishuSendCommand(rest);
    return true;
  }
  if (cmd === '/apps') {
    listAppsCommand();
    return true;
  }
  switch (cmd) {
    case '/help': {
      const lines = COMMANDS.map((c) => '`' + c.cmd + '` — ' + c.desc).join('\n');
      addMessage('assistant', '**Skill酒馆 命令列表**\n\n' + lines + '\n\n在输入框输入 `/` 可快速选择。');
      return true;
    }
    case '/clear':
    case '/new':
      clearConversation();
      return true;
    case '/memory':
      viewMemory();
      return true;
    case '/clearmemory':
      clearMemory();
      return true;
    case '/skills': {
      if (!currentSkills.length) {
        addMessage('assistant', '当前没有加载到技能。技能来自 GitHub 仓库，请检查网络后点侧边栏「刷新技能列表」。');
        return true;
      }
      const groups = groupByPack(currentSkills);
      const list = groups
        .map((g) => {
          const items = g.skills
            .map((s) => {
              const star = s.starsText ? ' · star ' + s.starsText : '';
              const src = s.custom ? ' · 本地导入' : s.repo ? ' · ' + s.repo : '';
              const zh = s.custom && s.zhName ? '（' + s.zhName + '）' : '';
              return '**' + s.name + '**' + zh + star + src + '\n' + (s.description || s.whenToUse || '');
            })
            .join('\n\n');
          return '### ' + g.pack + '（' + g.count + '）\n\n' + items;
        })
        .join('\n\n');
      addMessage('assistant', '**技能工作台（' + currentSkills.length + ' 个技能 · ' + groups.length + ' 个技能包）**\n\n' + list);
      return true;
    }
    case '/prompts': {
      if (!templates.length) {
        addMessage('assistant', '当前没有提示词模板。把 `.md` 文件放进提示词目录即可。');
        return true;
      }
      const list = templates.map((t) => '`/' + t.name + '`').join('、');
      addMessage('assistant', '**提示词模板（' + templates.length + '）**\n\n输入模板名即可展开：' + list);
      return true;
    }
    case '/model':
      openSettings();
      return true;
    case '/reload':
      loadSkills();
      loadPrompts();
      addMessage('assistant', '已重新加载技能和提示词模板。');
      return true;
    case '/compact':
      compactConversation();
      return true;
    case '/theme':
      toggleTheme();
      return true;
    case '/export':
      exportConversation();
      return true;
    case '/exporthtml':
      exportConversationHTML();
      return true;
    case '/tree':
      addMessage('assistant', listBranches());
      return true;
    case '/switch': {
      if (cmd === '/switch') return true;
      const id = raw.trim().slice(8).trim() || 'main';
      const ok = switchBranch(id);
      if (ok === true) addMessage('assistant', '已切换到分支：' + id);
      else addMessage('assistant', ok);
      return true;
    }
    case '/version':
      addMessage('assistant', '**Skill酒馆** v0.1.0 · 专注 Skill 的分享与执行');
      return true;
    default:
      return false;
  }
}

async function viewMemory() {
  if (!isElectron) return;
  const m = await window.api.getMemory();
  addMessage(
    'assistant',
    m
      ? '**长期记忆**\n\n' + m
      : '还没有记忆。可以输入 `/remember 内容` 手动添加，或直接对 AI 说「记住我叫张三」，它会自动记。'
  );
}

async function rememberTo(content) {
  if (!isElectron || !content) return;
  await window.api.appendMemory(content);
  addMessage('assistant', '已记住：' + content);
}

// /feishu 群 —— 列群；/feishu <接收者> <内容> —— 发消息
async function feishuSendCommand(rest) {
  if (!isElectron) return;
  const bound = await window.api.getFeishu();
  if (!bound.bound) {
    addMessage('assistant', '尚未绑定飞书应用。请到 设置 → 飞书连接器 填入自建应用的 App ID 和 App Secret。');
    return;
  }
  if (!rest) {
    addMessage('assistant', '用法：`/feishu 接收者 消息内容`，或 `/feishu 群` 列出机器人所在的群。');
    return;
  }
  if (rest === '群' || rest === 'chats') {
    addMessage('assistant', '正在获取群列表…');
    const r = await window.api.listFeishuChats();
    if (!r.ok) { addMessage('assistant', '获取群列表失败：' + r.message); return; }
    if (!r.chats.length) { addMessage('assistant', '机器人当前不在任何群里。请在飞书中把机器人拉进群后再试。'); return; }
    const list = r.chats.map((c) => '- **' + c.name + '**\n  chat_id: `' + c.chatId + '`').join('\n');
    addMessage('assistant', '**机器人所在的群（' + r.chats.length + '）**\n\n' + list + '\n\n发消息：`/feishu <chat_id> 内容`');
    return;
  }
  // 第一个空格前是接收者，后面是内容
  const sp = rest.search(/\s/);
  if (sp < 0) {
    addMessage('assistant', '格式：`/feishu 接收者 消息内容`（接收者后面要有空格和消息内容）');
    return;
  }
  const to = rest.slice(0, sp).trim();
  const text = rest.slice(sp + 1).trim();
  if (!text) { addMessage('assistant', '消息内容不能为空。格式：`/feishu 接收者 消息内容`'); return; }
  addMessage('assistant', '正在发送给 ' + to + ' …');
  const r = await window.api.sendFeishu({ to, text });
  addMessage('assistant', r.ok ? '飞书消息已发送给 ' + to : '发送失败：' + r.message);
}

// /apps —— 列出本机可控制的 AI 工具与应用
async function listAppsCommand() {
  if (!isElectron) return;
  const list = await window.api.listLocalApps();
  const agents = list.filter((a) => a.kind === 'agent');
  const apps = list.filter((a) => a.kind === 'app');
  const fmt = (a) => (a.available ? '[可用] ' : '[未安装] ') + '**' + a.id + '** — ' + a.zh;
  addMessage(
    'assistant',
    '**AI 编程工具（可用 run_agent 调用）**\n\n' + agents.map(fmt).join('\n') +
    '\n\n**应用（可用 launch_app 启动）**\n\n' + apps.map(fmt).join('\n') +
    '\n\n在对话里直接说「让 opencode 帮我…」「打开 VS Code」即可。'
  );
}

async function clearMemory() {
  if (!isElectron) return;
  await window.api.setMemory('');
  addMessage('assistant', '已清空长期记忆。');
}

async function compactConversation() {
  if (!isElectron) return;
  if (streaming) return;
  const msgs = history.filter((m) => m.role === 'user' || m.role === 'assistant');
  if (msgs.length < 4) {
    addMessage('assistant', '对话还比较短，暂不需要压缩。');
    return;
  }
  addMessage('assistant', '正在压缩对话…');
  const r = await window.api.compactChat(msgs);
  if (r.ok && r.summary) {
    history.length = 0;
    history.push({ role: 'assistant', content: '【对话摘要】\n\n' + r.summary });
    touchConversation();
    renderConversation();
    addMessage('assistant', '对话已压缩为摘要，你可以继续提问。');
  } else {
    addMessage('assistant', '压缩失败：' + (r.message || '未知错误'));
  }
}

function toggleTheme() {
  const dark = document.body.classList.toggle('dark');
  try { localStorage.setItem('codeming:theme', dark ? 'dark' : 'light'); } catch {}
}

// ---------- Ctrl+P 切换收藏模型 ----------
function getFavModels() {
  try {
    const arr = JSON.parse(localStorage.getItem('codeming:favModels'));
    if (Array.isArray(arr) && arr.length) return arr;
  } catch {}
  return ['deepseek-flash', 'deepseek-v4-pro', 'qwen-plus', 'qwen3-coder-plus', 'qwen-max', 'doubao-seed-1-6-flash-250615'];
}
function setFavModels(arr) {
  try { localStorage.setItem('codeming:favModels', JSON.stringify(arr)); } catch {}
}

function saveConfig(cfg) {
  // 渲染层简化版：保存到 localStorage（与主进程同步有限），优先 IPC
  if (isElectron) window.api.setConfig(cfg);
  try { localStorage.setItem('codeming:cfg', JSON.stringify(cfg)); } catch {}
}

function cycleModel() {
  if (streaming) return;
  const cfg = loadConfig();
  if (!(cfg.relay && cfg.relay.enabled)) {
    addMessage('assistant', '当前是「自备 Key」模式，请在设置里切换模型。');
    return;
  }
  const favs = getFavModels();
  const cur = cfg.relay.model || favs[0];
  const idx = favs.indexOf(cur);
  const next = favs[(idx + 1) % favs.length];
  cfg.relay = { ...cfg.relay, model: next };
  saveConfig(cfg);
  refreshTopbar(cfg);
  addMessage('assistant', '已切换模型：' + cur + ' → ' + next);
}

function buildExportMarkdown() {
  return history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => '## ' + (m.role === 'user' ? '我' : 'Skill酒馆') + '\n\n' + (m.content || '') + '\n')
    .join('\n');
}

async function exportConversation() {
  if (!history.length) {
    addMessage('assistant', '当前没有可导出的对话。');
    return;
  }
  const md = buildExportMarkdown();
  const ok = await window.api.exportConversation({ format: 'md', text: md });
  addMessage('assistant', ok ? '对话已导出为 Markdown 文件。' : '导出已取消。');
}

async function exportConversationHTML() {
  if (!history.length) {
    addMessage('assistant', '当前没有可导出的对话。');
    return;
  }
  const md = buildExportMarkdown();
  const html = buildExportHTML(md);
  const ok = await window.api.exportConversation({ format: 'html', text: html });
  addMessage('assistant', ok ? '对话已导出为 HTML 文件。' : '导出已取消。');
}

function buildExportHTML(md) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // 简单 Markdown → HTML：标题/列表/段落
  const lines = md.split('\n');
  let out = '';
  for (const line of lines) {
    if (line.startsWith('## ')) out += '<h2>' + esc(line.slice(3)) + '</h2>\n';
    else if (line.startsWith('- ')) out += '<li>' + esc(line.slice(2)) + '</li>\n';
    else if (line.trim() === '') out += '';
    else out += '<p>' + esc(line) + '</p>\n';
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Skill酒馆 对话</title>
<style>body{font-family:-apple-system,'Microsoft YaHei',sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#222;line-height:1.7}
h2{margin:24px 0 8px;font-size:18px;border-left:3px solid #4f46e5;padding-left:10px}
p{margin:8px 0;white-space:pre-wrap}
li{margin:4px 0}</style></head><body>${out}</body></html>`;
}

// ---------- @技能选择器（输入框内 @ 唤起，回车激活） ----------
const atMenuEl = $('#at-menu');
let atItems = [];   // 当前候选技能
let atStart = -1;   // @ 在输入框里的下标

function atMatch(s, q) {
  const zh = skillZh(s);
  const hay = ((zh.has ? zh.zhName + ' ' + zh.zh : '') + ' ' + (s.name || '') + ' ' + (s.description || '') + ' ' + (s.whenToUse || '')).toLowerCase();
  return hay.includes(q.toLowerCase());
}

function renderAtMenu() {
  const caret = inputEl.selectionStart;
  const before = inputEl.value.slice(0, caret);
  const m = before.match(/(^|\s)@([^@\s]{0,30})$/);
  if (!m) {
    hideAtMenu();
    return;
  }
  atStart = caret - m[2].length - 1;
  const q = m[2];
  atItems = currentSkills.filter((s) => !q || atMatch(s, q)).slice(0, 8);
  if (!atItems.length) {
    hideAtMenu();
    return;
  }
  atMenuEl.innerHTML = '';
  atMenuEl.appendChild(buildAtTip());
  atItems.forEach((sk, i) => {
    const t = skillZh(sk);
    const nameText = t.has ? t.zhName : sk.name;
    const descText = t.has ? t.zh : (sk.description || sk.whenToUse || '');
    const it = document.createElement('div');
    it.className = 'at-item' + (i === 0 ? ' active' : '');
    it.innerHTML =
      '<span class="at-name">' + escapeHtml(nameText || sk.name) + '</span>' +
      '<span class="at-desc">' + escapeHtml(String(descText).slice(0, 46)) + '</span>';
    it.onmousedown = (e) => {
      e.preventDefault();
      pickAt(i);
    };
    atMenuEl.appendChild(it);
  });
  atMenuEl.hidden = false;
}

function buildAtTip() {
  const tip = document.createElement('div');
  tip.className = 'at-tip';
  tip.textContent = '技能（↑↓ 选择 · Enter 激活 · Esc 关闭）';
  return tip;
}

function hideAtMenu() {
  atMenuEl.hidden = true;
  atItems = [];
  atStart = -1;
}

function moveAtSelection(dir) {
  const items = atMenuEl.querySelectorAll('.at-item');
  if (!items.length) return;
  let idx = [...items].findIndex((x) => x.classList.contains('active'));
  idx = (idx + dir + items.length) % items.length;
  items.forEach((x, i) => x.classList.toggle('active', i === idx));
  items[idx].scrollIntoView({ block: 'nearest' });
}

function pickAt(idx) {
  const sk = atItems[idx];
  if (!sk) return;
  // 移除输入框里的 @token
  const caret = inputEl.selectionStart;
  inputEl.value = inputEl.value.slice(0, atStart) + inputEl.value.slice(caret);
  hideAtMenu();
  activateSkill(sk); // 复用侧边栏激活（气泡、注入逻辑一致）
  inputEl.focus();
}

function renderSlashMenu() {
  const val = inputEl.value;
  if (!val.startsWith('/') || /[\s\n]/.test(val.slice(1))) {
    hideSlashMenu();
    return;
  }
  const q = val.slice(1).toLowerCase();
  const items = [
    ...COMMANDS.map((c) => ({ cmd: c.cmd, desc: c.desc, isTpl: false })),
    ...templates.map((t) => ({ cmd: '/' + t.name, desc: '提示词模板', isTpl: true })),
  ].filter((it) => it.cmd.slice(1).toLowerCase().startsWith(q));
  if (!items.length) {
    hideSlashMenu();
    return;
  }
  slashMenuEl.innerHTML = '';
  items.forEach((c, i) => {
    const it = document.createElement('div');
    it.className = 'slash-item' + (i === 0 ? ' active' : '');
    const icon = c.isTpl ? '<span class="slash-cmd">' + c.cmd + '</span><span class="slash-tpl">模板</span>' : '<span class="slash-cmd">' + c.cmd + '</span>';
    it.innerHTML = icon + '<span class="slash-desc">' + escapeHtml(c.desc) + '</span>';
    it.onmousedown = (e) => {
      e.preventDefault();
      runSlashCommand(c.cmd);
    };
    slashMenuEl.appendChild(it);
  });
  slashMenuEl.hidden = false;
}

function hideSlashMenu() {
  slashMenuEl.hidden = true;
}

function runSlashCommand(cmd) {
  hideSlashMenu();
  const tpl = templates.find((t) => '/' + t.name === cmd);
  if (tpl) {
    inputEl.value = tpl.content + '\n';
  } else {
    inputEl.value = '';
    execCommand(cmd);
  }
  autoResize();
  inputEl.focus();
}

function moveSlashSelection(dir) {
  const items = [...slashMenuEl.querySelectorAll('.slash-item')];
  if (!items.length) return;
  const idx = items.findIndex((it) => it.classList.contains('active'));
  const next = (idx + dir + items.length) % items.length;
  items.forEach((it, i) => it.classList.toggle('active', i === next));
  items[next].scrollIntoView({ block: 'nearest' });
}

async function testConnection() {
  if (!isElectron) return;
  const el = $('#test-result');
  el.hidden = false;
  el.className = 'test-result';
  el.textContent = '测试中…';
  const r = await window.api.testConnection();
  el.className = 'test-result ' + (r.ok ? 'ok' : 'fail');
  el.textContent = r.message;
}

// ---- 飞书连接器 ----
function feishuStatus(msg, ok) {
  const el = $('#feishu-status');
  el.textContent = msg || '';
  el.className = 'feishu-status' + (msg ? (ok ? ' ok' : ' fail') : '');
}

async function testFeishu() {
  if (!isElectron) return;
  const appId = $('#cfg-feishu-appid').value.trim();
  const secret = $('#cfg-feishu-secret').value.trim();
  if (!appId) { feishuStatus('请先填写 App ID', false); return; }
  feishuStatus('测试中…', null);
  // 表单里有新 Secret 用新的；留空则用已保存的
  const r = await window.api.testFeishu(secret ? { appId, appSecret: secret } : undefined);
  feishuStatus(r.message, r.ok);
  if (r.ok) {
    // 测试通过顺手保存，省得用户再点保存
    await window.api.saveFeishu({ appId, appSecret: secret });
    $('#feishu-badge').hidden = false;
    $('#btn-feishu-unbind').hidden = false;
    $('#cfg-feishu-secret').value = '';
    $('#cfg-feishu-secret').placeholder = '已保存（留空则不修改）';
  }
}

async function unbindFeishu() {
  if (!isElectron) return;
  if (!window.confirm('确定解绑飞书连接器吗？解绑后将无法通过飞书发消息。')) return;
  await window.api.unbindFeishu();
  $('#cfg-feishu-appid').value = '';
  $('#cfg-feishu-secret').value = '';
  $('#cfg-feishu-secret').placeholder = '应用凭证密钥';
  $('#feishu-badge').hidden = true;
  $('#btn-feishu-unbind').hidden = true;
  feishuStatus('已解绑', true);
}

async function saveSettings() {
  const provider = $('#cfg-provider').value;
  const base = $('#cfg-base').value.trim();
  const model = $('#cfg-model').value.trim();
  const key = $('#cfg-key').value.trim();
  const temp = parseFloat($('#cfg-temp').value) || 0.6;
  const cfg = {
    provider,
    baseURL: base,
    model,
    apiKey: key,
    temperature: temp,
    customInstructions: $('#cfg-custom').value.trim(),
    relay: { enabled: $('#cfg-mode').value === 'relay', model: $('#cfg-relay-model').value.trim() },
  };
  await window.api.setConfig(cfg);
  // 飞书凭据单独保存（Secret 留空 = 保持已存的不变）
  const fsAppId = $('#cfg-feishu-appid').value.trim();
  const fsSecret = $('#cfg-feishu-secret').value.trim();
  if (fsAppId || fsSecret) {
    await window.api.saveFeishu({ appId: fsAppId, appSecret: fsSecret });
  }
  const { config: full } = await window.api.getConfig();
  refreshTopbar(full);
  closeSettings();
}

function refreshTopbar(cfg) {
  const mode = (cfg && cfg.mode) || getMode();
  const r = cfg.relay || {};
  if (mode === 'pi') {
    topbarModelEl.textContent = 'pi agent 后端';
    return;
  }
  if (r.enabled) {
    const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes : [];
    const activated = !codes.length || r.activated;
    if (!activated) {
      topbarModelEl.textContent = '官方算力（未激活）';
    } else if (r.baseURL && r.apiKey) {
      topbarModelEl.textContent = '官方算力 · ' + (r.model || '默认模型');
    } else {
      topbarModelEl.textContent = '官方算力（待配置）';
    }
  } else {
    topbarModelEl.textContent = cfg.apiKey ? `自备 Key · ${cfg.model}` : '自备 Key（未配置）';
  }
}

// ---------- input ----------
function autoResize() {
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + 'px';
}

// ---------- events ----------
sendBtn.addEventListener('click', () => {
  if (streaming) stopChat();
  else send();
});
inputEl.addEventListener('keydown', (e) => {
  // @技能菜单：打开时优先接管方向键/回车/Esc
  if (!atMenuEl.hidden) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveAtSelection(1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); moveAtSelection(-1); return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const idx = [...atMenuEl.querySelectorAll('.at-item')].findIndex((x) => x.classList.contains('active'));
      pickAt(idx < 0 ? 0 : idx);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); hideAtMenu(); return; }
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    hideSlashMenu();
    hideAtMenu();
    send();
    return;
  }
  // Steer: 生成中按 Alt+Enter 把消息追加到当前回合（不打断）
  if (streaming && e.key === 'Enter' && !e.shiftKey && e.altKey) {
    e.preventDefault();
    const text = inputEl.value.trim();
    if (!text) return;
    inputEl.value = '';
    autoResize();
    addMessage('user', text + '  ⏳（生成完会继续发）');
    pendingFollowUps.push(text);
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!slashMenuEl.hidden) {
      const active = slashMenuEl.querySelector('.slash-item.active .slash-cmd');
      if (active) {
        runSlashCommand(active.textContent);
        return;
      }
    }
    send();
  } else if (e.key === 'ArrowDown' && !slashMenuEl.hidden) {
    e.preventDefault();
    moveSlashSelection(1);
  } else if (e.key === 'ArrowUp' && !slashMenuEl.hidden) {
    e.preventDefault();
    moveSlashSelection(-1);
  } else if (e.key === 'Escape') {
    hideSlashMenu();
  }
});
inputEl.addEventListener('input', autoResize);
inputEl.addEventListener('input', renderSlashMenu);
inputEl.addEventListener('input', renderAtMenu);
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-close').addEventListener('click', closeSettings);
$('#btn-save').addEventListener('click', saveSettings);
$('#btn-clear').addEventListener('click', clearConversation);
$('#btn-test').addEventListener('click', testConnection);
$('#btn-feishu-test').addEventListener('click', testFeishu);
$('#btn-feishu-unbind').addEventListener('click', unbindFeishu);

// ---- AI 启动器：pi / dsh / hermes / openclaw 一键安装 ----
let agentsCache = [];
async function loadAgents() {
  const box = $('#agents-list');
  if (!box) return;
  box.innerHTML = '<div class="skill-desc" style="padding:4px 8px">探测中…</div>';
  try {
    agentsCache = (await window.api.listAgents()) || [];
  } catch (e) {
    agentsCache = [];
  }
  renderAgents();
}

function renderAgents() {
  const box = $('#agents-list');
  if (!box) return;
  box.innerHTML = '';
  for (const a of agentsCache) {
    const row = document.createElement('div');
    row.className = 'agent-row' + (a.installed ? ' installed' : '');
    row.id = 'agent-' + a.id;
    let ops = '';
    if (a.installed) {
      if (a.serviceUp && a.serviceUrl) {
        ops += '<button class="btn-secondary agent-web" data-id="' + a.id + '" title="' + escapeHtml(a.serviceUrl) + '">Web</button>';
      }
      ops += '<button class="btn-secondary agent-launch" data-id="' + a.id + '" title="在新终端打开 TUI">启动</button>';
    } else {
      ops += '<button class="btn-secondary agent-install" data-id="' + a.id + '">安装</button>';
    }
    row.innerHTML =
      '<span class="agent-icon">' + a.icon + '</span>' +
      '<div class="agent-body">' +
      '<div class="agent-name">' + escapeHtml(a.name) +
      (a.installed ? ' <span class="agent-ver" title="' + escapeHtml(a.version) + '">' + escapeHtml(String(a.version).slice(0, 14)) + '</span>' : '') +
      (a.serviceUp ? ' <span class="agent-svc" title="' + escapeHtml(a.serviceUrl) + '">服务在线</span>' : '') +
      '</div>' +
      '<div class="agent-desc" title="' + escapeHtml(a.zh) + '">' + escapeHtml(a.zh) + '</div>' +
      '</div>' + ops;
    const btn = row.querySelector('.agent-install');
    if (btn) btn.onclick = () => installAgent(a.id, btn);
    const lb = row.querySelector('.agent-launch');
    if (lb) lb.onclick = async () => {
      lb.disabled = true;
      const r = await window.api.launchAgent(a.id);
      lb.disabled = false;
      if (r && r.ok) { lb.textContent = '已打开'; setTimeout(() => (lb.textContent = '启动'), 1500); }
      else alert((r && r.error) || '启动失败');
    };
    const wb = row.querySelector('.agent-web');
    if (wb) wb.onclick = () => window.open(a.serviceUrl, '_blank');
    box.appendChild(row);
  }
}

async function installAgent(id, btn) {
  if (btn) {
    btn.disabled = true;
    btn.textContent = '安装中…';
  }
  const row = document.getElementById('agent-' + id);
  if (row) {
    const log = document.createElement('div');
    log.className = 'agent-log';
    log.textContent = '开始安装…';
    row.appendChild(log);
    row._log = log;
  }
  await window.api.installAgent(id, '');
}

function onAgentInstallEvent(evt) {
  const row = document.getElementById('agent-' + evt.id);
  if (!row) return;
  const log = row._log;
  const NL = String.fromCharCode(10);
  if (evt.type === 'agent-install-log' && log) {
    const lines = (log.textContent + NL + evt.line).split(NL);
    log.textContent = lines.slice(-6).join(NL).slice(-500);
  } else if (evt.type === 'agent-install-done') {
    if (log) log.textContent = evt.ok ? '安装完成，正在重新探测版本…' : '安装失败：' + (evt.error || '见日志');
    if (evt.ok) setTimeout(loadAgents, 1500);
    else {
      const btn = row.querySelector('.agent-install');
      if (btn) { btn.disabled = false; btn.textContent = '重试'; }
    }
  }
}

$('#btn-agents-refresh').addEventListener('click', loadAgents);

// ---- 个人密码库 ----
async function vaultRefresh() {
  const s = await window.api.vaultStatus();
  const badge = $('#vault-badge');
  const unlockBtn = $('#btn-vault-unlock');
  const lockBtn = $('#btn-vault-lock');
  const addRow = $('#vault-add-row');
  const box = $('#vault-entries');
  const masterInput = $('#vault-master');
  box.innerHTML = '';
  if (!s.exists) {
    badge.hidden = true;
    unlockBtn.textContent = '创建';
    lockBtn.hidden = true;
    addRow.hidden = true;
    masterInput.placeholder = '设置主密码（至少 6 位，忘了无法找回）';
  } else if (!s.unlocked) {
    badge.hidden = true;
    unlockBtn.textContent = '解锁';
    lockBtn.hidden = true;
    addRow.hidden = true;
    masterInput.placeholder = '主密码';
  } else {
    badge.hidden = false;
    unlockBtn.textContent = '已解锁';
    lockBtn.hidden = false;
    addRow.hidden = false;
    masterInput.value = '';
    masterInput.placeholder = '已解锁（上方可重新锁定）';
    for (const e of s.entries || []) {
      const row = document.createElement('div');
      row.className = 'vault-entry';
      row.innerHTML =
        '<span class="vault-entry-name" title="' + escapeHtml(e.notes || '') + '">' +
        escapeHtml(e.site) + ' · ' + escapeHtml(e.username) + '</span>' +
        '<span class="vault-entry-ops"><i data-act="copy" title="复制密码">复制</i><i data-act="del" title="删除">删除</i></span>';
      row.querySelector('[data-act=copy]').onclick = async () => {
        const r = await window.api.vaultGet(e.id);
        if (r && r.password) {
          try {
            await navigator.clipboard.writeText(r.password);
            $('#vault-status').textContent = '已复制 ' + e.site + ' 的密码';
          } catch (err) {
            $('#vault-status').textContent = '剪贴板不可用';
          }
          setTimeout(() => ($('#vault-status').textContent = ''), 1800);
        } else {
          $('#vault-status').textContent = (r && r.error) || '获取失败';
        }
      };
      row.querySelector('[data-act=del]').onclick = async () => {
        if (!window.confirm('删除「' + e.site + ' / ' + e.username + '」的密码？')) return;
        await window.api.vaultDelete(e.id);
        vaultRefresh();
      };
      box.appendChild(row);
    }
    if (!(s.entries || []).length) box.innerHTML = '<div class="relay-hint">（空，用下方新增第一条）</div>';
  }
}

async function vaultToggle() {
  const master = $('#vault-master').value;
  if (!master) return alert('请输入主密码');
  const s = await window.api.vaultStatus();
  const r = s.exists ? await window.api.vaultUnlock(master) : await window.api.vaultCreate(master);
  if (r && r.error) $('#vault-status').textContent = r.error;
  else $('#vault-master').value = '';
  vaultRefresh();
}

$('#btn-vault-unlock').addEventListener('click', vaultToggle);
$('#btn-vault-lock').addEventListener('click', async () => {
  await window.api.vaultLock();
  vaultRefresh();
});
$('#btn-vault-add').addEventListener('click', async () => {
  const site = $('#vault-site').value.trim();
  const pass = $('#vault-pass').value;
  if (!site || !pass) return alert('站点和密码必填');
  const r = await window.api.vaultAdd({
    site,
    username: $('#vault-user').value.trim(),
    password: pass,
  });
  if (r && r.error) return void ($('#vault-status').textContent = r.error);
  $('#vault-site').value = '';
  $('#vault-user').value = '';
  $('#vault-pass').value = '';
  $('#vault-status').textContent = '已保存 ' + site;
  setTimeout(() => ($('#vault-status').textContent = ''), 1800);
  vaultRefresh();
});
$('#btn-new').addEventListener('click', newConversation);

// 新建对话文件夹
$('#btn-new-folder').addEventListener('click', () => {
  const name = window.prompt('新建文件夹名称');
  if (!name || !name.trim()) return;
  const t = name.trim();
  if (!folders.includes(t)) folders.push(t);
  saveFolders();
  renderConvList();
});

// 技能搜索
const skillSearchEl = $('#skill-search');
skillSearchEl.addEventListener('input', () => {
  skillQuery = skillSearchEl.value;
  renderSkills(currentSkills);
});
skillSearchEl.addEventListener('keydown', (e) => {
  e.stopPropagation(); // 避免触发全局快捷键
  if (e.key === 'Escape') {
    skillSearchEl.value = '';
    skillQuery = '';
    renderSkills(currentSkills);
  }
});

// 本地文件夹导入：弹系统目录选择框 → 扫描 SKILL.md → 归入「本地导入」包
$('#btn-import-local').addEventListener('click', async () => {
  if (!isElectron) return;
  const btn = $('#btn-import-local');
  btn.disabled = true;
  try {
    const r = await window.api.importLocalSkills();
    if (r && r.canceled) return; // 用户取消选择
    if (!r || !r.ok) { toast((r && r.message) || '导入失败', true); return; }
    const skills = await window.api.getSkills();
    currentSkills = skills || [];
    collapsedPacks.delete('本地导入'); // 导入后自动展开本地导入包，让用户立刻看到结果
    saveCollapsedPacks();
    renderSkills(currentSkills);
    toast(r.message || ('已导入 ' + (r.count || 0) + ' 个本地技能'));
  } catch (e) {
    toast('导入异常：' + (e.message || e), true);
  } finally {
    btn.disabled = false;
  }
});

topbarModelEl.addEventListener('click', openSettings);
topbarModelEl.title = '点击切换模型 / 结算方式';
$('#settings-mask').addEventListener('click', (e) => {
  if (e.target.id === 'settings-mask') closeSettings();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const mgr = $('#skill-mgr-mask');
    if (mgr && !mgr.hidden) { closeSkillManager(); return; }
    const warn = $('#skill-warn-mask');
    if (warn && !warn.hidden) { hideSkillWarn(); return; }
    if (!$('#settings-mask').hidden) closeSettings();
    else hideSlashMenu();
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); clearConversation(); return; }
    if (e.key === 'l' || e.key === 'L') { e.preventDefault(); openSettings(); return; }
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); cycleModel(); return; }
    if (e.key === '/') { e.preventDefault(); inputEl.focus(); inputEl.value = '/'; renderSlashMenu(); return; }
  }
});
$('#btn-refresh-skills').addEventListener('click', async () => {
  if (!isElectron) return;
  const btn = $('#btn-refresh-skills');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '刷新中…';
  skillsLoading = true;
  renderSkills(currentSkills);
  try {
    const skills = await window.api.refreshSkills(); // 强制重拉 GitHub
    currentSkills = skills || [];
  } catch {
    /* 主进程已容错，返回旧缓存 */
  } finally {
    skillsLoading = false;
    renderSkills(currentSkills);
    btn.disabled = false;
    btn.textContent = old;
  }
});
// 技能激活警告弹窗（多技能并存需用户二次确认）
$('#skill-warn-close').addEventListener('click', hideSkillWarn);
$('#skill-warn-cancel').addEventListener('click', hideSkillWarn);
$('#skill-warn-confirm').addEventListener('click', confirmPendingSkill);

// 我的技能管理面板
$('#skill-mgr-close').addEventListener('click', closeSkillManager);
$('#skill-mgr-mask').addEventListener('click', (e) => {
  if (e.target.id === 'skill-mgr-mask') closeSkillManager();
});
$('#skill-warn-mask').addEventListener('click', (e) => {
  if (e.target.id === 'skill-warn-mask') hideSkillWarn();
});

// 新手引导弹窗（首次启动自动显示，侧栏「教程」可重看）
function showGuide() {
  const mask = $('#guide-mask');
  if (mask) mask.hidden = false;
}
function hideGuide() {
  const mask = $('#guide-mask');
  if (mask) mask.hidden = true;
  try { localStorage.setItem('codeming:onboarded:3', '1'); } catch {}
}
$('#guide-close').addEventListener('click', hideGuide);
$('#guide-skip').addEventListener('click', hideGuide);
$('#guide-start').addEventListener('click', hideGuide);
$('#guide-mask').addEventListener('click', (e) => { if (e.target.id === 'guide-mask') hideGuide(); });
$('#btn-guide').addEventListener('click', showGuide);

$('#cfg-provider').addEventListener('change', (e) => {
  const p = providers[e.target.value];
  if (p) {
    $('#cfg-base').value = p.baseURL || '';
    if (p.model) $('#cfg-model').value = p.model;
  }
});
$('#cfg-mode').addEventListener('change', updateModeVisibility);
$('#btn-activate').addEventListener('click', async () => {
  if (!isElectron) return;
  const code = $('#cfg-invite').value.trim();
  const r = await window.api.activateRelay(code);
  const el = $('#invite-status');
  if (r.ok) {
    const { config } = await window.api.getConfig();
    updateInviteStatus(config.relay || {});
    refreshTopbar(config);
  } else {
    el.textContent = r.message || '邀请码无效';
    el.style.color = '#c0392b';
  }
});

// ---------- init ----------
(async function init() {
  try { if (localStorage.getItem('codeming:theme') === 'dark') document.body.classList.add('dark'); } catch {}
  if (!isElectron) {
    const banner = document.createElement('div');
    banner.className = 'banner';
    banner.textContent = '当前为浏览器预览，仅展示界面。实际运行请在本项目目录执行 npm start。';
    document.querySelector('.topbar').prepend(banner);
    renderSkills([
      { name: 'docx', id: 'mock/docx', description: '创建、读取、编辑 Word 文档', repo: 'anthropics/skills', stars: 175000, starsText: '175k' },
      { name: 'pdf', id: 'mock/pdf', description: 'PDF 读取、合并、拆分、表单处理', repo: 'anthropics/skills', stars: 175000, starsText: '175k' },
    ]);
    return;
  }
  await loadSkills();
  await loadPrompts();
  const { config } = await window.api.getConfig();
  refreshTopbar(config);
  loadConversations();
  renderConvList();
  renderConversation();
  loadAgents();
  window.api.onAgentInstall(onAgentInstallEvent);
  // 首次启动弹出新手引导
  try {
    if (!localStorage.getItem('codeming:onboarded:3')) showGuide();
  } catch {}
})();
