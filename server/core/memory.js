// Skill酒馆 server/core —— 纯逻辑层（无 HTTP/Electron 依赖，可单测）
'use strict';

const fs = require('fs');
const path = require('path');
const { MEMORY_FILE } = require('./paths.js');

// ---------------- memory ----------------
function loadMemory() {
  try {
    return fs.readFileSync(MEMORY_FILE(), 'utf8').trim();
  } catch {
    return '';
  }
}
function saveMemory(content) {
  fs.mkdirSync(path.dirname(MEMORY_FILE()), { recursive: true });
  fs.writeFileSync(MEMORY_FILE(), String(content || '').trim() + '\n', 'utf8');
}
function appendMemory(line) {
  const cur = loadMemory();
  const entry = String(line || '').trim();
  if (!entry) return;
  saveMemory(cur ? cur + '\n' + entry : entry);
}

module.exports = { loadMemory, saveMemory, appendMemory };
