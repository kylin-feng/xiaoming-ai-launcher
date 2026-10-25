// CodeMing - 验证 delete_to_recycle_bin 的真实执行路径
// 复刻 main.js deleteToRecycleBin 的 execFileSync 调用（Node spawn PowerShell，不经 Bash 工具）
// 在 TEMP 下建测试文件/目录，删到回收站，断言原路径已消失且无异常。
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

function deleteToRecycleBin(target) {
  const abs = path.resolve(target);
  const isDir = fs.existsSync(abs) && fs.statSync(abs).isDirectory();
  const ps =
    'Add-Type -AssemblyName Microsoft.VisualBasic; ' +
    '[Microsoft.VisualBasic.FileIO.FileSystem]::' + (isDir ? 'DeleteDirectory' : 'DeleteFile') +
    '(\'' + abs.replace(/'/g, "''") + '\',' +
    "'OnlyErrorDialogs','SendToRecycleBin')";
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    timeout: 30000,
    windowsHide: true,
  });
  return isDir;
}

function assert(c, m) {
  if (!c) { console.log('  FAIL: ' + m); process.exitCode = 1; }
  else console.log('  ok: ' + m);
}

const dir = path.join(os.tmpdir(), 'codeming-rbtest');
const file = path.join(dir, 'demo.txt');
const sub = path.join(dir, 'demo-dir');

try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
fs.mkdirSync(sub, { recursive: true });
fs.writeFileSync(file, 'hello', 'utf8');
fs.writeFileSync(path.join(sub, 'a.txt'), 'x', 'utf8');

console.log('--- 准备完成，开始删除 ---');
let fileErr = null, dirErr = null;
let fIsDir = null, dIsDir = null;
try { fIsDir = deleteToRecycleBin(file); } catch (e) { fileErr = e; }
try { dIsDir = deleteToRecycleBin(sub); } catch (e) { dirErr = e; }

console.log('--- 断言 ---');
assert(!fileErr, '删除文件无异常' + (fileErr ? '：' + fileErr.message : ''));
assert(!dirErr, '删除目录无异常' + (dirErr ? '：' + dirErr.message : ''));
assert(fIsDir === false, '文件被识别为 file（DeleteFile）');
assert(dIsDir === true, '目录被识别为 dir（DeleteDirectory）');
assert(!fs.existsSync(file), '文件已从原路径移除（进回收站）');
assert(!fs.existsSync(sub), '目录已从原路径移除（进回收站）');

// 含单引号的路径转义测试
const q = path.join(dir, "it's a file.txt");
let qErr = null;
try { fs.writeFileSync(q, 'quote', 'utf8'); deleteToRecycleBin(q); } catch (e) { qErr = e; }
assert(!qErr, '路径含单引号也能正确转义删除' + (qErr ? '：' + qErr.message : ''));
assert(!fs.existsSync(q), "含单引号文件已移除");

try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
console.log(fileErr || dirErr || qErr ? '\n存在失败项' : '\n回收站删除能力验证通过');
