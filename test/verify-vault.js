// verify-vault.js — 个人密码库安全测试（9 项红线，纯模块，无需 Electron）
const fs = require('fs');
const os = require('os');
const path = require('path');
const vault = require('../server/lib/vault.js');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-test-'));
  vault.configure({ file: path.join(tmp, 'vault.json') });

  // 1. 初始状态
  ok(vault.status().exists === false && vault.status().unlocked === false, '1 初始：未创建未解锁');

  // 2. 创建 + 弱密码拒绝
  let weakRejected = false;
  try { vault.createVault('123'); } catch (e) { weakRejected = true; }
  ok(weakRejected, '2 弱主密码被拒绝（至少 6 位）');
  vault.createVault('test-master-123');
  ok(vault.status().exists && vault.status().unlocked, '3 创建后：存在且已解锁');

  // 4. 添加条目 + 落盘密文
  const added = vault.addEntry({ site: 'github.com', username: 'fengqiming', password: 's3cretPASS!x9', notes: 'PAT' });
  const disk = fs.readFileSync(path.join(tmp, 'vault.json'), 'utf8');
  ok(!disk.includes('s3cretPASS'), '4 落盘文件不含明文密码（AES-256-GCM 密文）');

  // 5. 元数据无密码 + getSecret 有
  const list = JSON.stringify(vault.listEntries());
  ok(!list.includes('s3cretPASS') && list.includes('github.com'), '5 listEntries 只含元数据');
  ok(vault.getSecret(added.id) === 's3cretPASS!x9', '6 getSecret 返回明文（唯一出口）');

  // 6. 中央脱敏
  ok(vault.redact('token=s3cretPASS!x9 结束') === 'token=*** 结束', '7 redact 把已知密码替换成 ***');

  // 7. 锁定后拒绝访问
  vault.lock();
  let lockedDenied = false;
  try { vault.listEntries(); } catch (e) { lockedDenied = true; }
  ok(lockedDenied, '8 锁定后访问被拒');

  // 8. 错误主密码
  let wrongDenied = false;
  try { vault.unlock('wrong-password'); } catch (e) { wrongDenied = true; }
  ok(wrongDenied, '9 错误主密码被拒绝');

  // 正确密码能解锁（回归）
  vault.unlock('test-master-123');
  ok(vault.status().unlocked, '10 正确主密码重新解锁');

  // use_secret 占位符硬拦（直接测 tools.js）
  const tools = require('../server/lib/tools.js');
  const noPlaceholder = await tools.executeTool('use_secret', { entry_id: added.id, command: 'echo pw' }, { log: () => {} });
  ok(String(noPlaceholder).includes('{{secret}}'), '11 use_secret 无占位符被拦截');
  const injected = await tools.executeTool(
    'use_secret',
    { entry_id: added.id, command: 'echo "token={{secret}} ok"' },
    { log: () => {} }
  );
  ok(!String(injected).includes('s3cretPASS') && String(injected).includes('token='), '12 use_secret 注入执行且输出脱敏');
  const listOut = await tools.executeTool('list_passwords', {}, { log: () => {} });
  ok(!String(listOut).includes('s3cretPASS'), '13 list_passwords 工具输出无密码');

  vault.lock(); // 清理：不留解锁状态
  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('verify-vault 异常: ' + (e && e.message));
  process.exit(1);
});
