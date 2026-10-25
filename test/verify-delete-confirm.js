// CodeMing - 回归测试：删除必须确认，其余操作不确认（自主执行）
// 直接测 tools.js 的生产实现（非复制品），注入确认桩与删除桩，不依赖弹窗/PowerShell。
// 用法：node test/verify-delete-confirm.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const { executeTool, looksLikeDeleteCommand, DELETE_CANCELLED_MSG } = require('../server/lib/tools.js');

let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

const dir = path.join(os.tmpdir(), 'codeming-confirm-test');
function fresh(name) {
  const f = path.join(dir, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, 'x', 'utf8');
  return f;
}

(async () => {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  fs.mkdirSync(dir, { recursive: true });

  console.log('--- 1. 删除工具：未注入确认回调 -> 安全默认不删 ---');
  {
    const f = fresh('a.txt');
    let deleted = false;
    const r = await executeTool('delete_to_recycle_bin', { path: f }, { deleteImpl: () => { deleted = true; } });
    assert(deleted === false, '没有确认回调时不执行删除');
    assert(fs.existsSync(f), '文件仍存在');
    assert(r === DELETE_CANCELLED_MSG, '返回取消提示');
  }

  console.log('--- 2. 删除工具：用户取消 -> 不删 ---');
  {
    const f = fresh('b.txt');
    let deleted = false;
    let seenItems = null;
    const r = await executeTool(
      'delete_to_recycle_bin',
      { path: f },
      { deleteImpl: () => { deleted = true; }, confirmDelete: async (msg, items) => { seenItems = items; return false; } }
    );
    assert(deleted === false, '取消后不执行删除');
    assert(fs.existsSync(f), '文件仍存在');
    assert(Array.isArray(seenItems) && seenItems.length === 1, '确认框拿到了 1 个待删项');
    assert(seenItems[0].includes(f), '待删项是真实绝对路径');
    assert(seenItems[0].startsWith('[文件]'), '预览标注了文件/目录类型');
    assert(r === DELETE_CANCELLED_MSG, '返回取消提示');
  }

  console.log('--- 3. 删除工具：用户同意 -> 删除 ---');
  {
    const f = fresh('c.txt');
    const sub = path.join(dir, 'subdir');
    fs.mkdirSync(sub, { recursive: true });
    fs.writeFileSync(path.join(sub, 'x.txt'), 'x', 'utf8');
    const deleted = [];
    const r = await executeTool(
      'delete_to_recycle_bin',
      { paths: [f, sub] },
      { deleteImpl: (t) => { deleted.push(t); }, confirmDelete: async () => true }
    );
    assert(deleted.length === 2, '同意后删除 2 项');
    assert(deleted.includes(f) && deleted.includes(sub), '文件与目录都被删');
    assert(/已移到回收站 2 项/.test(r), '结果报告删除 2 项');
    assert(/回收站右键「还原」/.test(r), '结果提示可恢复');
  }

  console.log('--- 4. 删除工具：不存在的路径不触发确认 ---');
  {
    let asked = false;
    const r = await executeTool(
      'delete_to_recycle_bin',
      { path: path.join(dir, 'nope.txt') },
      { deleteImpl: () => {}, confirmDelete: async () => { asked = true; return true; } }
    );
    assert(asked === false, '无有效目标时不弹确认');
    assert(/不存在/.test(r), '结果说明路径不存在');
  }

  console.log('--- 5. 删除工具：系统/用户根目录被硬拒 ---');
  {
    let asked = false, deleted = false;
    const r = await executeTool(
      'delete_to_recycle_bin',
      { path: 'C:\\' },
      { deleteImpl: () => { deleted = true; }, confirmDelete: async () => { asked = true; return true; } }
    );
    assert(deleted === false, 'C:\\ 未被删除');
    assert(asked === false, '危险路径连确认都不弹');
    assert(/禁止删除系统或用户根目录/.test(r), '返回禁止提示');
  }

  console.log('--- 6. run_command：含删除动词且未确认 -> 拦截 ---');
  {
    const f = fresh('d.txt');
    const r = await executeTool('run_command', { command: 'del "' + f + '"' }, {});
    assert(/用户取消了该删除命令/.test(r), 'del 命令被拦截');
    assert(fs.existsSync(f), '文件仍存在');
  }

  console.log('--- 7. run_command：含删除动词，用户同意 -> 放行 ---');
  {
    let allowed = false;
    const r = await executeTool(
      'run_command',
      { command: 'echo rm-safe-probe' },
      { confirmDeleteCommand: async () => { allowed = true; return true; } }
    );
    assert(allowed === true, '触发了删除命令确认');
    assert(/rm-safe-probe/.test(r), '同意后命令被执行');
  }

  console.log('--- 8. run_command：含删除动词，用户取消 -> 不执行 ---');
  {
    const r = await executeTool(
      'run_command',
      { command: 'rm -rf C:/something' },
      { confirmDeleteCommand: async () => false }
    );
    assert(/用户取消了该删除命令/.test(r), '取消后命令不执行');
  }

  console.log('--- 9. 自主执行：非删除操作不需确认 ---');
  {
    let asked = false;
    const guard = { confirmDelete: async () => { asked = true; return true; }, confirmDeleteCommand: async () => { asked = true; return true; } };
    const f = fresh('e.txt');
    const r1 = await executeTool('write_file', { path: path.join(dir, 'new.txt'), content: 'hello' }, guard);
    assert(/已写入/.test(r1), '写文件直接完成');
    const r2 = await executeTool('read_file', { path: f }, guard);
    assert(r2 === 'x', '读文件直接完成');
    const r3 = await executeTool('list_directory', { path: dir }, guard);
    assert(/e\.txt/.test(r3), '列目录直接完成');
    const r4 = await executeTool('run_command', { command: 'echo autonomy-probe' }, guard);
    assert(/autonomy-probe/.test(r4), '普通命令直接执行，未被拦');
    assert(asked === false, '以上操作全程没有请求确认');
  }

  console.log('--- 10. mv/move 不算删除，不触发确认 ---');
  {
    assert(looksLikeDeleteCommand('move a.txt b.txt') === false, 'move 不判为删除');
    assert(looksLikeDeleteCommand('mv a b') === false, 'mv 不判为删除');
    assert(looksLikeDeleteCommand('ren a.txt b.txt') === false, 'ren 不判为删除');
    let asked = false;
    const r = await executeTool('run_command', { command: 'echo move-probe' }, { confirmDeleteCommand: async () => { asked = true; return false; } });
    assert(/move-probe/.test(r), 'echo 命令正常执行');
    assert(asked === false, '未触发删除确认');
  }

  console.log('--- 11. 删除动词识别覆盖常见写法 ---');
  for (const [cmd, expect] of [
    ['del /q C:\\a', true],
    ['rm -rf /tmp/x', true],
    ['rmdir /s /q C:\\a', true],
    ['rd C:\\a', true],
    ['Remove-Item C:\\a -Recurse', true],
    ['erase C:\\a', true],
    ['unlink C:\\a', true],
    ['format C:', true],
    ['echo hello', false],
    ['dir C:\\', false],
    ['copy a b', false],
    ['npm install', false],
  ]) {
    assert(looksLikeDeleteCommand(cmd) === expect, '识别「' + cmd + '」= ' + expect);
  }

  console.log('--- 12. open_url ---');
  {
    let opened = null;
    const r = await executeTool('open_url', { url: 'baidu.com' }, { openExternal: (u) => { opened = u; } });
    assert(opened === 'https://baidu.com', '无协议自动补 https://');
    assert(/已在默认浏览器打开/.test(r), '返回成功文本');
    const r2 = await executeTool('open_url', {}, { openExternal: () => {} });
    assert(/缺少 url 参数/.test(r2), '缺参数报错');
  }

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  if (fail) process.exitCode = 1;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
})();
