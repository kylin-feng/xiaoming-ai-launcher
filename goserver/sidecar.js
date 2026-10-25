// goserver 的 Node sidecar：JS 专属工具（浏览器/飞书/本地应用/删除回收站）委托给现有 server/lib
// 用法：echo '{"tool":"browser_open","args":[{"url":"https://..."}]}' | node goserver/sidecar.js
// 输出：工具结果文本（stdout）
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');

let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', async () => {
  let req = {};
  try { req = JSON.parse(input); } catch {}
  const tool = req.tool || '';
  try {
    // 本地路径导入技能：直连 core/skills
    if (tool === 'import_local_path') {
      const skills = require(path.join(ROOT, 'server', 'core', 'skills.js'));
      console.log(JSON.stringify(skills.importLocalSkillFolder(String(req.arg0 || ''))));
      return;
    }
    const tools = require(path.join(ROOT, 'server', 'lib', 'tools.js'));
    // save_skill 需要 persistSkill 注入（落盘到「我的技能」）
    const opts = { log: () => {} };
    if (tool === 'save_skill') {
      const skills = require(path.join(ROOT, 'server', 'core', 'skills.js'));
      opts.persistSkill = (input2) => skills.persistChatSkill(input2, null);
    }
    const args = Array.isArray(req.args) ? req.args : [];
    if (tool === 'list_local_apps') {
      const localApps = require(path.join(ROOT, 'server', 'lib', 'local-apps.js'));
      console.log(JSON.stringify(localApps.listLocalApps()));
      return;
    }
    const result = await tools.executeTool(tool, args[0] || {}, opts);
    console.log(typeof result === 'string' ? result : JSON.stringify(result));
  } catch (e) {
    console.log('sidecar 执行出错：' + (e && e.message ? e.message : e));
  }
});
