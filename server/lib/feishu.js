// CodeMing - 飞书连接器（纯模块，可单测；fetch 注入，token 缓存内存）
//
// 能力（自建应用 App ID + App Secret，tenant_access_token 鉴权）：
//   - getToken：获取并缓存 tenant_access_token（有效期 2 小时，提前 5 分钟刷新）
//   - resolveUser：手机号/邮箱 → open_id（batch_get_id）
//   - sendMessage：发文本消息到 open_id / chat_id / 邮箱（receive_id_type 自动判断）
//   - listChats：列出机器人所在群
//   - testConnection：校验 App ID/Secret 是否可用
// 全部 API 失败不抛错，返回 { ok:false, message }。
'use strict';

const BASE = 'https://open.feishu.cn/open-apis';
const TIMEOUT_MS = 15000;

// token 缓存：{ token, expireAt }（按 appId 隔离）
const tokenCache = new Map();

async function api(pathname, opts = {}) {
  const f = opts.fetchImpl || globalThis.fetch;
  const res = await f(BASE + pathname, {
    method: opts.method || 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(opts.token ? { Authorization: 'Bearer ' + opts.token } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(opts.timeoutMs || TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// 获取 tenant_access_token（带缓存）
async function getToken(appId, appSecret, opts = {}) {
  const key = String(appId || '');
  const cached = tokenCache.get(key);
  if (cached && cached.expireAt > Date.now()) return { ok: true, token: cached.token };
  if (!appId || !appSecret) return { ok: false, message: '请先在设置中填写飞书应用的 App ID 和 App Secret' };
  try {
    const { status, data } = await api('/auth/v3/tenant_access_token/internal', {
      body: { app_id: appId, app_secret: appSecret },
      ...opts,
    });
    if (data.code === 0 && data.tenant_access_token) {
      const expireAt = Date.now() + Math.max(60, (data.expire || 7200) - 300) * 1000;
      tokenCache.set(key, { token: data.tenant_access_token, expireAt });
      return { ok: true, token: data.tenant_access_token };
    }
    return { ok: false, message: '获取 token 失败：' + (data.msg || 'HTTP ' + status) };
  } catch (e) {
    return { ok: false, message: '网络错误：' + String((e && e.message) || e).slice(0, 200) };
  }
}

// 判断接收者类型：oc_ 开头是群 chat_id；ou_ 开头是 open_id；含 @ 是邮箱；纯数字是国内手机号
function classifyRecipient(to) {
  const s = String(to || '').trim();
  if (!s) return null;
  if (/^oc_[a-z0-9]+$/i.test(s)) return { type: 'chat_id', value: s };
  if (/^ou_[a-z0-9]+$/i.test(s)) return { type: 'open_id', value: s };
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) return { type: 'email', value: s };
  if (/^\+?\d{7,15}$/.test(s)) return { type: 'mobile', value: s.replace(/^\+86/, '') };
  return null; // 群名等无法直接解析
}

// 手机号/邮箱 → open_id
async function resolveUser(appId, appSecret, to, opts = {}) {
  const t = await getToken(appId, appSecret, opts);
  if (!t.ok) return t;
  const cls = classifyRecipient(to);
  if (!cls) return { ok: false, message: '无法识别接收者「' + to + '」，请给手机号、邮箱、open_id（ou_）或群 chat_id（oc_）' };
  if (cls.type === 'open_id') return { ok: true, openId: cls.value };
  if (cls.type === 'mobile' || cls.type === 'email') {
    try {
      const body = cls.type === 'mobile' ? { mobiles: [cls.value] } : { emails: [cls.value] };
      const { data } = await api('/contact/v3/users/batch_get_id?user_id_type=open_id', {
        token: t.token, body, ...opts,
      });
      const list = (data.data && data.data.user_list) || [];
      const hit = list[0] && list[0].user_id;
      if (data.code === 0 && hit) return { ok: true, openId: hit };
      if (data.code === 0) return { ok: false, message: '通讯录中未找到「' + to + '」对应的飞书用户（应用需要通讯录读取权限，且对方在应用可用范围内）' };
      return { ok: false, message: '查询用户失败：' + (data.msg || 'code ' + data.code) };
    } catch (e) {
      return { ok: false, message: '网络错误：' + String((e && e.message) || e).slice(0, 200) };
    }
  }
  return { ok: false, message: '「' + to + '」不是可解析的用户标识' };
}

// 发文本消息。to：手机号/邮箱/open_id/chat_id
async function sendText(appId, appSecret, to, text, opts = {}) {
  const content = String(text == null ? '' : text).trim();
  if (!content) return { ok: false, message: '消息内容不能为空' };
  const cls = classifyRecipient(to);
  let receiveIdType, receiveId;
  if (cls && (cls.type === 'open_id' || cls.type === 'chat_id')) {
    receiveIdType = cls.type;
    receiveId = cls.value;
  } else {
    const r = await resolveUser(appId, appSecret, to, opts);
    if (!r.ok) return r;
    receiveIdType = 'open_id';
    receiveId = r.openId;
  }
  const t = await getToken(appId, appSecret, opts);
  if (!t.ok) return t;
  try {
    const { data } = await api('/im/v1/messages?receive_id_type=' + receiveIdType, {
      token: t.token,
      body: { receive_id: receiveId, msg_type: 'text', content: JSON.stringify({ text: content }) },
      ...opts,
    });
    if (data.code === 0) return { ok: true, messageId: data.data && data.data.message_id };
    return { ok: false, message: '发送失败：' + (data.msg || 'code ' + data.code) };
  } catch (e) {
    return { ok: false, message: '网络错误：' + String((e && e.message) || e).slice(0, 200) };
  }
}

// 列出机器人所在群
async function listChats(appId, appSecret, opts = {}) {
  const t = await getToken(appId, appSecret, opts);
  if (!t.ok) return t;
  try {
    const { data } = await api('/im/v1/chats?page_size=50', { method: 'GET', token: t.token, ...opts });
    if (data.code === 0) {
      const items = (data.data && data.data.items) || [];
      return { ok: true, chats: items.map((c) => ({ chatId: c.chat_id, name: c.name, description: c.description || '' })) };
    }
    return { ok: false, message: '获取群列表失败：' + (data.msg || 'code ' + data.code) };
  } catch (e) {
    return { ok: false, message: '网络错误：' + String((e && e.message) || e).slice(0, 200) };
  }
}

// 绑定测试：拿 token 即证明 App ID/Secret 正确
async function testConnection(appId, appSecret, opts = {}) {
  tokenCache.delete(String(appId || ''));
  const t = await getToken(appId, appSecret, opts);
  return t.ok ? { ok: true, message: '飞书应用连接成功' } : t;
}

module.exports = {
  BASE,
  classifyRecipient,
  getToken,
  resolveUser,
  sendText,
  listChats,
  testConnection,
  _clearTokenCache: () => tokenCache.clear(),
};
