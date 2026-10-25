// CodeMing - 共享日志（写到 %APPDATA%/codeming/log.txt）
const fs = require('fs');
const path = require('path');

let logFile = null;
function getLogFile() {
  if (logFile) return logFile;
  try {
    if (process.platform === 'win32') {
      const appData = process.env.APPDATA || path.join(process.env.HOME || process.env.USERPROFILE || '', 'AppData', 'Roaming');
      logFile = path.join(appData, 'codeming', 'log.txt');
    }
  } catch {}
  return logFile;
}

function log(line) {
  try {
    const file = getLogFile();
    if (file) {
      fs.appendFileSync(file, '[' + new Date().toISOString() + '] ' + line + '\n');
    }
  } catch {}
}

module.exports = { log };
