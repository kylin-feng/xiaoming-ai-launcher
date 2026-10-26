// Skill酒馆 server/core —— 纯逻辑层（无 HTTP/Electron 依赖，可单测）
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, CONFIG_FILE } = require('./paths.js');

const DEFAULT_CONFIG = {
  provider: 'deepseek',
  baseURL: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  temperature: 0.6,
  customInstructions: '',
  skills: {
    fetchFromGithub: false,
    repos: [{ repo: 'anthropics/skills', subDir: 'skills' }],
    cacheTtlMs: 10 * 60 * 1000,
  },
  relay: {
    enabled: true,
    baseURL: '',
    apiKey: '',
    model: '',
    tokensPerPoint: 5000,
    balance: 200,
    rechargeUrl: 'https://aigcbox.com.cn/smarterai',
  },
  feishu: { appId: '', appSecret: '' },
};

const PROVIDERS = {
  deepseek: { label: 'DeepSeek', baseURL: 'https://api.deepseek.com', model: 'deepseek-flash' },
  qwen: { label: '通义千问', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  openai: { label: 'OpenAI', baseURL: 'https://www.openai.com/v1', model: 'gpt-4o-mini' },
  custom: { label: '自定义', baseURL: '', model: '' },
};

function loadRelayDefaults() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'relay.default.json'), 'utf8'));
  } catch {
    return {};
  }
}

function loadConfig() {
  const base = { ...DEFAULT_CONFIG, relay: { ...DEFAULT_CONFIG.relay, ...loadRelayDefaults() } };
  try {
    const saved = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    return {
      ...base,
      ...saved,
      relay: { ...base.relay, ...(saved.relay || {}) },
      skills: { ...base.skills, ...(saved.skills || {}) },
      feishu: { ...base.feishu, ...(saved.feishu || {}) },
    };
  } catch {
    return base;
  }
}

function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE()), { recursive: true });
  fs.writeFileSync(CONFIG_FILE(), JSON.stringify(cfg, null, 2));
}

function effectiveConfig(cfg) {
  const r = cfg.relay || {};
  if (r.enabled && r.baseURL && r.apiKey) {
    return { baseURL: r.baseURL, apiKey: r.apiKey, model: r.model, temperature: cfg.temperature };
  }
  return { baseURL: cfg.baseURL, apiKey: cfg.apiKey, model: cfg.model, temperature: cfg.temperature };
}

function relayActivated(cfg) {
  const r = cfg.relay || {};
  const codes = Array.isArray(r.inviteCodes) ? r.inviteCodes : [];
  if (!codes.length) return true;
  return !!r.activated;
}

module.exports = { DEFAULT_CONFIG, PROVIDERS, loadConfig, saveConfig, effectiveConfig, relayActivated };
