// Skill酒馆 server/core —— 纯逻辑层（无 HTTP/Electron 依赖，可单测）
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..', '..');
const USER_DATA =
  process.env.CODEMING_HOME ||
  (process.platform === 'win32'
    ? path.join(os.homedir(), 'AppData', 'Roaming', 'codeming')
    : path.join(os.homedir(), '.codeming'));

const CONFIG_FILE = () => path.join(USER_DATA, 'config.json');
const MEMORY_FILE = () => path.join(USER_DATA, 'memory.md');
const LOG_FILE = () => path.join(USER_DATA, 'log.txt');
const CUSTOM_SKILLS_FILE = () => path.join(USER_DATA, 'custom-skills.json');
const SKILLS_CACHE_FILE = () => path.join(USER_DATA, 'github-skills-cache.json');
const PROMPTS_DIR = () => path.join(USER_DATA, 'prompts');
const BUNDLED_SKILLS_DIR = () => path.join(ROOT, 'skills');
const BUNDLED_PROMPTS_DIR = () => path.join(ROOT, 'prompts');

function log(line) {
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.appendFileSync(LOG_FILE(), '[' + new Date().toISOString() + '] ' + line + String.fromCharCode(10));
  } catch {}
}

module.exports = {
  ROOT, USER_DATA,
  CONFIG_FILE, MEMORY_FILE, LOG_FILE, CUSTOM_SKILLS_FILE, SKILLS_CACHE_FILE,
  PROMPTS_DIR, BUNDLED_SKILLS_DIR, BUNDLED_PROMPTS_DIR, log,
};
