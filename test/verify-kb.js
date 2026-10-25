// verify-kb.js — 个人文件库模块测试（纯模块，无需 Electron）
const fs = require('fs');
const os = require('os');
const path = require('path');
const kb = require('../server/lib/kb.js');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ok: ' + msg); }
  else { fail++; console.log('  FAIL: ' + msg); }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-test-'));
  kb.configure({ dataDir: path.join(tmp, 'cache') });

  // 造一个迷你 vault：含 .obsidian（应跳过）与两篇笔记
  fs.mkdirSync(path.join(tmp, 'vault', '.obsidian'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'vault', '.obsidian', 'config.json'), '{"should":"skip"}');
  fs.mkdirSync(path.join(tmp, 'vault', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'vault', '代办.md'), '记得买猫粮\n');
  fs.writeFileSync(path.join(tmp, 'vault', 'notes', '周报模板.md'), '本周完成：知识库接入\n关键词：搜索测试标记\n');

  const cfg = { kb: { dirs: [path.join(tmp, 'vault')] } };

  const idx = kb.getIndex(cfg, { force: true });
  ok(idx.count === 2, '索引只收文本文件、跳过 .obsidian（count=' + idx.count + '）');
  ok(idx.files.every((f) => !f.p.includes('.obsidian')), '索引不含 .obsidian 内容');

  const names = kb.searchNames(idx, '周报');
  ok(names.length === 1 && names[0].p.includes('周报模板.md'), '文件名命中周报模板');

  const contents = await kb.rgSearch([path.join(tmp, 'vault')], '猫粮');
  ok(contents.length === 1 && contents[0].t.includes('猫粮'), 'rg 全文命中（行 ' + ((contents[0] || {}).l) + '）');

  const out = await kb.search('搜索测试标记', cfg);
  ok(out.includes('内容命中') && out.includes('周报模板'), 'search 汇总含内容命中与文件路径');
  ok(out.includes('共索引 2 个文件'), '汇总带索引规模');

  const st = kb.status(cfg);
  ok(st.count === 2 && !st.stale, 'status 反映缓存且未过期');

  ok(Array.isArray(kb.resolveDirs({})), '空配置 resolveDirs 不崩（自动探测）');

  const empty = await kb.search('任何词', {});
  ok(typeof empty === 'string', '无库时返回提示文本而非崩溃');

  console.log('\n========== 结果 ==========');
  console.log('通过: ' + pass + '  失败: ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error('verify-kb 异常: ' + (e && e.message));
  process.exit(1);
});
