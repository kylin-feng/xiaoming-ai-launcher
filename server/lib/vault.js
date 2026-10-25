// Skill酒馆 - 个人密码库（纯模块，无 Electron 依赖，可独立测试）
//
// 安全模型（与「删除硬拦」同一哲学：红线在代码层，不靠提示词自觉）：
//   1. 落盘永远密文：AES-256-GCM，主密码 scrypt 派生密钥；文件在用户主目录（~/.skill-tavern-vault.json），
//      不进 userData，避免随应用数据被误打包/误同步
//   2. 解锁密钥只在内存，10 分钟无操作自动上锁；主密码不落盘不进日志
//   3. 模型永远拿不到明文：list_passwords 只回元数据；use_secret 只允许 {{secret}} 占位符注入执行，
//      输出强制脱敏；llm.js 在工具结果入列处还有一道中央脱敏（纵深防御）
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const AUTO_LOCK_MS = 10 * 60 * 1000;
let vaultFile = path.join(os.homedir(), '.skill-tavern-vault.json');

const state = { key: null, salt: null, entries: null, lastUse: 0 };

function configure(opts = {}) {
  if (opts.file) vaultFile = opts.file;
}

function deriveKey(master, saltB64) {
  return crypto.scryptSync(master, Buffer.from(saltB64, 'base64'), 32, { N: 16384, r: 8, p: 1 });
}

function readVaultFile() {
  return JSON.parse(fs.readFileSync(vaultFile, 'utf8'));
}

function save() {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', state.key, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(state.entries), 'utf8'), cipher.final()]);
  fs.writeFileSync(vaultFile, JSON.stringify({
    version: 1,
    kdf: 'scrypt-N16384',
    salt: state.salt,
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
    ct: ct.toString('base64'),
    updatedAt: new Date().toISOString(),
  }, null, 2));
}

function touch() {
  state.lastUse = Date.now();
}

function requireUnlocked() {
  if (!isUnlocked()) throw new Error('密码库未解锁：请到 设置 → 密码库 输入主密码解锁');
}

function exists() {
  return fs.existsSync(vaultFile);
}

function isUnlocked() {
  if (!state.key) return false;
  if (Date.now() - state.lastUse > AUTO_LOCK_MS) {
    lock();
    return false;
  }
  return true;
}

function createVault(master) {
  if (exists()) throw new Error('密码库已存在（用主密码解锁即可）');
  if (!master || master.length < 6) throw new Error('主密码至少 6 位');
  state.salt = crypto.randomBytes(16).toString('base64');
  state.key = deriveKey(master, state.salt);
  state.entries = [];
  touch();
  save();
  return true;
}

function unlock(master) {
  const v = readVaultFile();
  const key = deriveKey(master, v.salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(v.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(v.authTag, 'base64'));
  let pt;
  try {
    pt = Buffer.concat([decipher.update(Buffer.from(v.ct, 'base64')), decipher.final()]);
  } catch {
    throw new Error('主密码不正确');
  }
  state.key = key;
  state.salt = v.salt;
  state.entries = JSON.parse(pt.toString('utf8'));
  touch();
  return true;
}

function lock() {
  state.key = null;
  state.salt = null;
  state.entries = null;
}

// 元数据（不含密码）——给 UI 和 list_passwords 工具
function listEntries() {
  requireUnlocked();
  touch();
  return (state.entries || []).map(({ id, site, username, notes, updatedAt }) => ({ id, site, username, notes, updatedAt }));
}

function addEntry({ site, username, password, notes }) {
  requireUnlocked();
  const e = {
    id: crypto.randomBytes(6).toString('hex'),
    site: String(site || ''),
    username: String(username || ''),
    password: String(password || ''),
    notes: String(notes || ''),
    updatedAt: new Date().toISOString(),
  };
  state.entries.push(e);
  touch();
  save();
  return { id: e.id, site: e.site };
}

// 明文唯一出口：UI 复制 / use_secret 注入（都不经过模型）
function getSecret(id) {
  requireUnlocked();
  const e = state.entries.find((x) => x.id === id);
  if (!e) throw new Error('密码条目不存在: ' + id);
  touch();
  return e.password;
}

function deleteEntry(id) {
  requireUnlocked();
  const before = state.entries.length;
  state.entries = state.entries.filter((x) => x.id !== id);
  touch();
  save();
  return state.entries.length < before;
}

// 中央脱敏：任何文本进模型上下文前，把所有已知密码替换成 ***
function redact(text) {
  if (!state.entries || !text) return text;
  let t = String(text);
  for (const e of state.entries) {
    if (e.password && e.password.length >= 4) t = t.split(e.password).join('***');
  }
  return t;
}

// UI 状态（不泄密码）
function status() {
  return { exists: exists(), unlocked: isUnlocked() };
}

module.exports = {
  configure, exists, isUnlocked, status,
  createVault, unlock, lock,
  listEntries, addEntry, getSecret, deleteEntry,
  redact,
};
