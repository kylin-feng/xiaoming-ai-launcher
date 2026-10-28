// model-sync —— 模型配置一键下发：启动器配的 Key/模型 同步到四个 AI 运行时。
// 原则：写前备份；识别 baseURL 归入平台原生 provider 家族（minimax/deepseek/bailian/…），
// 尽量复用各平台已有的 env 引用（MINIMAX_CN_API_KEY 等已在用户环境），自定义 baseURL 落 literal key。
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const HOME = os.homedir();

// baseURL → 平台家族识别（决定 provider id 与各平台的原生写法）
function detectFamily(baseURL, model) {
  const u = String(baseURL || '').toLowerCase();
  if (u.includes('minimax')) return { id: 'minimax', hermesId: 'minimax-cn', dshId: 'minimax-cn', envKey: 'MINIMAX_CN_API_KEY', api: 'openai-completions' };
  if (u.includes('deepseek')) return { id: 'deepseek', hermesId: 'deepseek', dshId: 'deepseek', envKey: 'DEEPSEEK_API_KEY', api: 'openai-completions' };
  if (u.includes('dashscope') || u.includes('aliyun') || /qwen/i.test(String(model))) return { id: 'bailian', hermesId: 'alibaba-coding-plan', dshId: 'bailian', envKey: 'BAILIAN_API_KEY', api: 'openai-completions' };
  if (u.includes('bigmodel') || /glm/i.test(String(model))) return { id: 'zai', hermesId: 'zai', dshId: 'zai', envKey: 'ZAI_API_KEY', api: 'openai-completions' };
  return { id: 'launcher', hermesId: 'launcher', dshId: 'launcher', envKey: null, api: 'openai-completions' }; // 自定义中转
}

function backup(file) {
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak-xm-' + Date.now());
  } catch { /* 备份失败继续，尽量不阻断 */ }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function report(ok, detail) { return { ok, detail: String(detail).slice(0, 200) }; }

// ---------------- pi ----------------
// ~/.pi/agent/models.json：upsert provider（含模型）+ 尝试写 defaultModel（pi 未文档化，多写几个候选键，读不识别会被忽略）
function syncPi(cfg, fam, model) {
  const dir = path.join(HOME, '.pi', 'agent');
  const file = path.join(dir, 'models.json');
  backup(file);
  const j = readJson(file, { $schema: 'https://pi.dev/schemas/models.schema.json', providers: {} });
  j.providers = j.providers || {};
  const apiKey = fam.envKey && process.env[fam.envKey] ? '$' + fam.envKey : cfg.apiKey;
  j.providers[fam.id] = {
    name: '小鸣下发 · ' + fam.id,
    baseUrl: cfg.baseURL,
    api: fam.api,
    apiKey,
    models: [{ id: model, name: model, reasoning: true, maxTokens: 8192 }],
  };
  const settingsFile = path.join(dir, 'settings.json');
  backup(settingsFile);
  const st = readJson(settingsFile, {});
  // pi 的默认模型键名未文档化：多候选写入（不识别的键会被忽略，无害）
  st.defaultModel = fam.id + '/' + model;
  st.model = fam.id + '/' + model;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(j, null, 2));
  fs.writeFileSync(settingsFile, JSON.stringify(st, null, 2));
  return report(true, `models.json providers.${fam.id} + settings 默认模型已写入`);
}

// ---------------- hermes ----------------
// ~/AppData/Local/hermes/config.yaml：model.provider / model.default 两行替换（保留其余 YAML 原样）
function syncHermes(cfg, fam, model) {
  const file = path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'hermes', 'config.yaml');
  if (!fs.existsSync(file)) return report(false, 'hermes config.yaml 不存在（未安装？）');
  backup(file);
  let y = fs.readFileSync(file, 'utf8');
  const hid = fam.hermesId || fam.id;
  const already = new RegExp('(^model:\\s*\\n\\s+provider:\\s*)' + hid + '(\\s*\\n\\s+default:\\s*)' + model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm');
  if (already.test(y)) return report(true, `已是目标配置（${hid}/${model}），无需改动`);
  const before = y;
  // 仅替换文件头部 model: 段的 provider/default 两行（hermes 注册表里的 provider id，如 minimax-cn）
  y = y.replace(/(^model:\s*\n\s+provider:\s*)(\S+)/m, '$1' + hid);
  y = y.replace(/(^model:\s*\n\s+provider:\s*\S+\s*\n\s+default:\s*)(\S+)/m, '$1' + model);
  if (y === before) return report(false, 'config.yaml 未匹配到 model 段（格式变化）');
  fs.writeFileSync(file, y);
  return report(true, `model.provider=${hid} default=${model}（凭据走环境变量 ${fam.envKey || '需自行配置'}）`);
}

// ---------------- dsh ----------------
// ~/.dsh/settings.yaml：热加载 provider 注册表（apiKeyEnv 引用环境变量）。
// 注意：文件必须是合法单根键 YAML——重复根键会被 dsh 消毒机制隔离（曾踩坑），整文件重写。
function syncDsh(cfg, fam, model) {
  const dir = path.join(HOME, '.dsh');
  if (!fs.existsSync(dir)) return report(false, '~/.dsh 不存在（未安装）');
  const apiKeyEnv = fam.envKey || 'LAUNCHER_API_KEY';
  const did = fam.dshId || fam.id;
  const block =
    `# DeepSeek Harness 用户配置（小鸣启动器下发，热加载）\n` +
    `llm-pi-ai:\n` +
    `  providers:\n` +
    `    ${did}:\n` +
    `      apiKeyEnv: ${apiKeyEnv}\n` +
    `      displayName: 小鸣下发(${did})\n` +
    `      api: ${fam.api}\n` +
    `      baseURL: ${cfg.baseURL}\n` +
    `      models:\n` +
    `        - id: ${model}\n` +
    `          name: ${model}\n`;
  const file = path.join(dir, 'settings.yaml');
  backup(file);
  try {
    let existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const stripped = existing.replace(/# —— 小鸣启动器下发 ——[\s\S]*$/m, '').replace(/^# DeepSeek Harness 用户配置（小鸣启动器下发[^\n]*\n/m, '');
    // 已有同键手写内容则放弃合并（保用户配置），否则整写
    if (stripped.includes('llm-pi-ai:')) {
      return report(false, 'settings.yaml 已有手写 llm-pi-ai 配置，跳过以免覆盖');
    }
    fs.writeFileSync(file, block);
  } catch (e) {
    return report(false, '写入失败：' + e.message);
  }
  return report(true, `settings.yaml providers.${did}（key 走 ${apiKeyEnv}）`);
}

// ---------------- openclaw ----------------
// openclaw.json：models.providers.<id> + agents.defaults.model
function syncOpenclaw(cfg, fam, model) {
  const file = path.join(HOME, '.openclaw', 'openclaw.json');
  if (!fs.existsSync(file)) return report(false, 'openclaw.json 不存在（未安装）');
  backup(file);
  const j = readJson(file, {});
  j.models = j.models || {};
  j.models.providers = j.models.providers || {};
  j.models.providers[fam.id] = {
    baseUrl: cfg.baseURL.replace(/\/+$/, '') + (fam.id === 'deepseek' ? '/v1' : ''),
    apiKey: cfg.apiKey,
    api: fam.api,
    models: [{ id: model, name: model }],
  };
  j.agents = j.agents || {};
  j.agents.defaults = j.agents.defaults || {};
  j.agents.defaults.model = fam.id + '/' + model;
  fs.writeFileSync(file, JSON.stringify(j, null, 2));
  return report(true, `providers.${fam.id} + agents.defaults.model=${fam.id}/${model}`);
}

// ---------------- 入口 ----------------
function syncModelConfig(cfgInput) {
  const cfg = {
    baseURL: String((cfgInput && cfgInput.baseURL) || ''),
    apiKey: String((cfgInput && cfgInput.apiKey) || ''),
    model: String((cfgInput && cfgInput.model) || ''),
  };
  if (!cfg.baseURL || !cfg.apiKey || !cfg.model) {
    return { ok: false, error: '请先在设置里配好 baseURL/apiKey/模型再同步' };
  }
  const fam = detectFamily(cfg.baseURL, cfg.model);
  const { FLAVOR, IS_ALL } = require('../core/flavor.js');
  const skip = (id) => ({ ok: false, detail: '非本版本焦点（' + FLAVOR + ' 版），已跳过' });
  return {
    ok: true,
    family: fam.id,
    pi: IS_ALL || FLAVOR === 'pi' ? syncPi(cfg, fam, cfg.model) : skip('pi'),
    hermes: IS_ALL || FLAVOR === 'hermes' ? syncHermes(cfg, fam, cfg.model) : skip('hermes'),
    dsh: IS_ALL || FLAVOR === 'dsh' ? syncDsh(cfg, fam, cfg.model) : skip('dsh'),
    openclaw: IS_ALL || FLAVOR === 'openclaw' ? syncOpenclaw(cfg, fam, cfg.model) : skip('openclaw'),
  };
}

module.exports = { syncModelConfig, detectFamily };
