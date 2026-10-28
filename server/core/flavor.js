// 服务端版本风味：与前端 webapp/.env 的 VITE_FLAVOR 同源。
// all = 聚合版（全量）；dsh/pi/hermes/openclaw = 独立版本，只保留本运行时相关内容。
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('./paths.js');

const VALID = new Set(['all', 'dsh', 'pi', 'hermes', 'openclaw']);

function detect() {
  try {
    const txt = fs.readFileSync(path.join(ROOT, 'webapp', '.env'), 'utf8');
    const m = /VITE_FLAVOR\s*=\s*(\w+)/.exec(txt);
    if (m && VALID.has(m[1])) return m[1];
  } catch { /* 无 .env = all */ }
  return 'all';
}

const FLAVOR = detect();
const IS_ALL = FLAVOR === 'all';

// 运行时 id 是否属于本版本（all 版全部属于）
function runtimeAllowed(id) {
  return IS_ALL || id === FLAVOR;
}

// agent-* 技能是否属于本版本（通用技能始终属于）
function skillAllowed(name) {
  if (IS_ALL) return true;
  const m = /^agent-(pi|dsh|hermes|openclaw)$/.exec(String(name || ''));
  return !m || name === 'agent-' + FLAVOR;
}

module.exports = { FLAVOR, IS_ALL, runtimeAllowed, skillAllowed };
