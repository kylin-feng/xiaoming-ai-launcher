// Skill酒馆 - 本地工具执行（纯模块，无 Electron 依赖，可独立测试）
//
// 核心准则：除「删除」外一律自主执行、不要审批。
// 删除是唯一需要用户确认的操作，且必须在代码层硬拦——不能只靠系统提示词自觉，
// 否则模型可以用 run_command 拼 del/rm 绕过。因此：
//   - delete_to_recycle_bin：执行前必须 opts.confirmDelete 返回 true
//   - run_command：命令命中删除动词时，必须 opts.confirmDeleteCommand 返回 true
// 确认回调由宿主注入（Electron main.js 注入真实弹窗），测试注入桩函数。
// 未注入确认回调时一律视为「不确认」，安全优先。
const { exec, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const browserAutomation = require('./browser-automation.js');
const localApps = require('./local-apps.js');
const feishu = require('./feishu.js');

// 删除/格式化语义动词。注意不含 mv/move——移动文件不是删除，不该拦。
const DELETE_CMD_RE = /\b(del|erase|rmdir|rd|rm|unlink|shred|trash|remove-item|ri|format|diskpart)\b/i;

function looksLikeDeleteCommand(cmd) {
  return DELETE_CMD_RE.test(String(cmd || ''));
}

function runShell(command) {
  return new Promise((resolve) => {
    exec(command, { timeout: 60000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) resolve('命令出错：' + (stderr || err.message || ''));
      else resolve(stdout ? String(stdout) : '(执行成功，无输出)');
    });
  });
}

// 删除到回收站（可恢复）。返回 true 表示删的是目录。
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

// 判断路径是否为系统/用户根目录（禁止删除，防误删整盘）
function isDangerousRoot(abs) {
  const norm = (s) => String(s || '').replace(/[\\/]+$/, '').toLowerCase();
  const target = norm(abs);
  if (!target) return false;
  return [
    'C:\\',
    'C:/',
    process.env.USERPROFILE,
    process.env.SystemRoot,
    process.env.SystemDrive,
    process.env.ProgramFiles,
    process.env.ProgramData,
  ]
    .filter(Boolean)
    .some((d) => norm(d) === target);
}

const DELETE_CANCELLED_MSG =
  '用户取消了删除操作，未删除任何文件。不要重复尝试删除，请向用户说明并询问其他处理方式。';

/**
 * 执行一个内置工具。
 * @param {string} name 工具名
 * @param {object} args 模型给的参数
 * @param {object} [opts]
 * @param {(message:string, items:string[]) => Promise<boolean>} [opts.confirmDelete] 删除确认回调（必须注入，否则不删）
 * @param {(cmd:string) => Promise<boolean>} [opts.confirmDeleteCommand] 删除命令确认回调
 * @param {(target:string) => boolean} [opts.deleteImpl] 实际删除实现，默认走回收站
 * @param {(url:string) => void} [opts.openExternal] 打开网址实现
 * @param {(line:string) => void} [opts.log] 日志
 * @returns {Promise<string>} 给模型看的执行结果文本
 */
async function executeTool(name, args = {}, opts = {}) {
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const deleteImpl = opts.deleteImpl || deleteToRecycleBin;
  try {
    const p = args && args.path ? String(args.path).trim() : '';
    switch (name) {
      case 'list_directory': {
        if (!p) return '错误：缺少 path 参数';
        const entries = fs.readdirSync(p, { withFileTypes: true });
        return (
          entries.map((d) => (d.isDirectory() ? '[目录] ' : '[文件] ') + path.join(p, d.name)).join('\n') ||
          '(空目录)'
        );
      }
      case 'read_file': {
        if (!p) return '错误：缺少 path 参数';
        const content = fs.readFileSync(p, 'utf8');
        return content.length > 8000 ? content.slice(0, 8000) + '\n…(已截断)' : content;
      }
      case 'write_file': {
        const content = args && args.content ? String(args.content) : '';
        if (!p) return '错误：缺少 path 参数';
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, content, 'utf8');
        return '已写入 ' + p;
      }
      case 'edit_file': {
        const oldStr = args && args.old_string ? String(args.old_string) : '';
        const newStr = args && args.new_string ? String(args.new_string) : '';
        if (!p || !oldStr) return '错误：缺少 path 或 old_string 参数';
        const content = fs.readFileSync(p, 'utf8');
        if (!content.includes(oldStr)) return '错误：文件中未找到要替换的原文';
        fs.writeFileSync(p, content.split(oldStr).join(newStr), 'utf8');
        return '已修改 ' + p;
      }
      case 'run_command': {
        const cmd = args && args.command ? String(args.command).trim() : '';
        if (!cmd) return '错误：缺少 command 参数';
        // 硬拦：含删除语义的命令必须经用户确认，防止绕过删除确认
        if (looksLikeDeleteCommand(cmd)) {
          const ok = opts.confirmDeleteCommand ? await opts.confirmDeleteCommand(cmd) : false;
          if (!ok) {
            log('删除命令被取消: ' + cmd);
            return (
              '用户取消了该删除命令，未执行。请改用 delete_to_recycle_bin 工具删除文件（可恢复），' +
              '或向用户说明为何需要该命令。'
            );
          }
        }
        log('执行命令: ' + cmd);
        return await runShell(cmd);
      }
      case 'delete_to_recycle_bin': {
        const items = Array.isArray(args && args.paths)
          ? args.paths
          : args && args.path
            ? [args.path]
            : [];
        if (!items.length) return '错误：缺少 path 或 paths 参数';

        // 先归一化 + 校验，确认框里展示真实将要删除的项
        const targets = [];
        const failed = [];
        for (const raw of items.slice(0, 200)) {
          const rawStr = String(raw || '').trim();
          if (!rawStr) continue;
          const abs = path.resolve(rawStr);
          if (!fs.existsSync(abs)) {
            failed.push(rawStr + '（不存在）');
            continue;
          }
          if (isDangerousRoot(abs)) {
            failed.push(rawStr + '（禁止删除系统或用户根目录）');
            continue;
          }
          targets.push({ abs, isDir: fs.statSync(abs).isDirectory() });
        }

        // 删除必须经用户确认（唯一需要审批的操作）
        if (targets.length) {
          const preview = targets.map((t) => (t.isDir ? '[目录] ' : '[文件] ') + t.abs);
          const ok = opts.confirmDelete
            ? await opts.confirmDelete('将删除以下 ' + targets.length + ' 项，确认吗？', preview)
            : false;
          if (!ok) {
            log('删除被取消: ' + preview.join(', '));
            return DELETE_CANCELLED_MSG;
          }
        }

        const done = [];
        for (const t of targets) {
          try {
            deleteImpl(t.abs);
            done.push((t.isDir ? '[目录] ' : '[文件] ') + t.abs);
            log('删除到回收站: ' + t.abs);
          } catch (e) {
            failed.push(t.abs + '（' + (e && e.message ? e.message : e) + '）');
          }
        }
        const lines = [];
        if (done.length) lines.push('已移到回收站 ' + done.length + ' 项：\n' + done.join('\n'));
        if (failed.length) lines.push('失败 ' + failed.length + ' 项：\n' + failed.join('\n'));
        if (!lines.length) lines.push('(没有可删除的项)');
        if (done.length) lines.push('提示：如需恢复，可在桌面回收站右键「还原」。');
        return lines.join('\n');
      }
      case 'open_url': {
        let url = args && args.url ? String(args.url).trim() : '';
        if (!url) return '错误：缺少 url 参数';
        // 容错：没带协议时补 https://
        if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
        if (!/^https?:\/\//i.test(url)) return '错误：无效的网址 ' + url;
        log('打开网址: ' + url);
        if (typeof opts.openExternal !== 'function') return '错误：当前环境不支持打开网址';
        opts.openExternal(url);
        return '已在默认浏览器打开：' + url;
      }

      // ---- 浏览器自动化（browser_*）----
      case 'browser_open':
      case 'browser_click':
      case 'browser_type':
      case 'browser_extract':
      case 'browser_screenshot':
      case 'browser_evaluate':
      case 'browser_close': {
        log('浏览器工具: ' + name);
        return await browserAutomation.executeBrowserTool(name, args);
      }

      // ---- 本地软件控制 ----
      case 'list_local_apps': {
        const list = localApps.listLocalApps();
        const agents = list.filter((a) => a.kind === 'agent');
        const apps = list.filter((a) => a.kind === 'app');
        const fmt = (a) => (a.available ? '[可用] ' : '[未安装] ') + a.id + ' — ' + a.zh;
        return 'AI 编程工具：\n' + agents.map(fmt).join('\n') + '\n\n应用：\n' + apps.map(fmt).join('\n');
      }
      case 'run_agent': {
        const app = String(args && args.app || '').trim();
        const prompt = String(args && args.prompt || '');
        if (!app) return '错误：缺少 app 参数（opencode/claude/codex/gemini/qwen）';
        if (!prompt) return '错误：缺少 prompt 参数';
        const det = localApps.findEntry(app);
        if (!det) return '错误：未注册的 agent「' + app + '」，可用：' + localApps.AGENTS.map((a) => a.id).join('、');
        if (!localApps.detectEntry(det).available) {
          return '错误：本机未检测到 ' + det.id + '，请先安装并加入 PATH（可先用 list_local_apps 查看）';
        }
        log('调用本地 agent: ' + app + ' | prompt ' + prompt.length + ' 字');
        const r = await localApps.runAgent(app, prompt, { workingDir: args.working_dir, ...opts.runAgentOpts });
        return (r.ok ? '' : '错误：') + '[' + app + ' 输出]\n' + r.output;
      }
      case 'launch_app': {
        const appName = String(args && args.name || '').trim();
        if (!appName) return '错误：缺少 name 参数';
        log('启动应用: ' + appName);
        const r = localApps.launchApp(appName, { args: args.args, ...opts.launchAppOpts });
        return r.message;
      }

      // ---- 飞书 ----
      case 'send_feishu_message': {
        const creds = opts.feishu || {};
        if (!creds.appId || !creds.appSecret) {
          return '错误：尚未绑定飞书应用。请转告用户：打开 Skill酒馆 设置 → 飞书连接器，填入自建应用的 App ID 和 App Secret 并保存。';
        }
        const to = String(args && args.to || '').trim();
        const text = String(args && args.text || '');
        if (!to) return '错误：缺少 to 参数';
        if (!text) return '错误：缺少 text 参数';
        log('发飞书消息: ' + to);
        const r = await feishu.sendText(creds.appId, creds.appSecret, to, text);
        return r.ok ? '飞书消息已发送给 ' + to : '错误：' + r.message;
      }
      case 'list_feishu_chats': {
        const creds = opts.feishu || {};
        if (!creds.appId || !creds.appSecret) {
          return '错误：尚未绑定飞书应用。请转告用户去设置 → 飞书连接器绑定 App ID / App Secret。';
        }
        const r = await feishu.listChats(creds.appId, creds.appSecret);
        if (!r.ok) return '错误：' + r.message;
        if (!r.chats.length) return '机器人当前不在任何群里。请在飞书中把机器人拉进群后再试。';
        return '机器人所在群：\n' + r.chats.map((c) => '- ' + c.name + '（chat_id: ' + c.chatId + '）').join('\n');
      }

      case 'save_skill': {
        // 对话中沉淀技能：落盘到「我的技能」+ 左侧实时刷新（能力由 main.js 注入 persistSkill）
        if (typeof opts.persistSkill !== 'function') {
          return '错误：当前运行环境不支持保存技能（未注入持久化能力）。';
        }
        const sName = String((args && args.name) || '').trim();
        const sDesc = String((args && args.description) || '').trim();
        const sBody = String((args && args.body) || '');
        if (!sName) return '错误：缺少 name 参数（技能名）';
        if (!sDesc) return '错误：缺少 description 参数（一句话说明做什么）';
        if (!sBody) return '错误：缺少 body 参数（执行手册正文）';
        const sInput = {
          name: sName,
          description: sDesc,
          whenToUse: String((args && (args.when_to_use || args.whenToUse)) || '').trim(),
          body: sBody,
          category: String((args && args.category) || '').trim(),
        };
        log('保存技能: ' + sName + '（分类 ' + (sInput.category || '未分类') + '）');
        const sr = await opts.persistSkill(sInput);
        if (!sr || !sr.ok) return '错误：' + ((sr && sr.message) || '保存失败');
        const saved = sr.skill || {};
        return '已保存为技能「' + (saved.zhName || saved.name) + '」，归入「我的技能 · ' +
          (saved.category || '未分类') + '」。用户可在左侧点击激活复用。';
      }

      case 'convert_document': {
        const src = p || String((args && args.file) || '').trim();
        if (!src) return '错误：缺少 path 参数';
        if (!fs.existsSync(src)) return '错误：文件不存在：' + src;
        const to = String((args && args.to) || '').trim().toLowerCase().replace(/^\./, '');
        if (!to) return '错误：缺少 to 参数（目标格式，如 pdf）';
        const ALLOWED = new Set(['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'csv', 'txt', 'html', 'rtf']);
        if (!ALLOWED.has(to)) return '错误：不支持的目标格式 ' + to + '（支持：' + [...ALLOWED].join('/') + '）';

        // 定位本机 LibreOffice：环境变量 → 常见安装位置 → PATH
        const candidates = [
          process.env.LIBREOFFICE_PATH,
          'C:\\Users\\' + (process.env.USERNAME || '') + '\\LibreOffice-26\\program\\soffice.exe',
          'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
          'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
        ].filter(Boolean);
        let soffice = candidates.find((c) => fs.existsSync(c));
        if (!soffice) {
          soffice = await new Promise((resolve) => {
            exec('where soffice', { windowsHide: true }, (err, stdout) =>
              resolve(!err && stdout ? String(stdout).split(/\r?\n/)[0].trim() : null)
            );
          });
          if (!soffice) {
            return '错误：未找到 LibreOffice。请安装 LibreOffice，或设置环境变量 LIBREOFFICE_PATH 指向 soffice.exe';
          }
        }

        const outdir = String((args && args.outdir) || '').trim() || path.dirname(src);
        fs.mkdirSync(outdir, { recursive: true });

        const r = await new Promise((resolve) => {
          const cmd = `"${soffice}" --headless --norestore --convert-to ${to} --outdir "${outdir}" "${src}"`;
          exec(cmd, { windowsHide: true, timeout: 120000 }, (err, stdout, stderr) =>
            resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') })
          );
        });

        const expectPath = path.join(outdir, path.basename(src, path.extname(src)) + '.' + to);
        if (fs.existsSync(expectPath)) {
          log('文档转换: ' + path.basename(src) + ' -> ' + to);
          return '转换成功：' + expectPath;
        }
        return (
          '转换失败：LibreOffice 未产出 ' + expectPath +
          (r.stderr || r.stdout ? '；输出：' + (r.stderr || r.stdout).slice(0, 300) : '') +
          (r.err ? '；错误：' + r.err.message : '')
        );
      }

      case 'search_knowledge': {
        const kb = require('./kb.js');
        const q = String((args && args.query) || '').trim();
        if (!q) return '错误：缺少 query 参数';
        return await kb.search(q, (opts && opts.kbCfg) || {});
      }

      case 'list_passwords': {
        const vault = require('./vault.js');
        return '密码库条目：\n' + JSON.stringify(vault.listEntries(), null, 1);
      }
      case 'use_secret': {
        const vault = require('./vault.js');
        const id = String((args && args.entry_id) || '').trim();
        const cmd = String((args && args.command) || '');
        if (!cmd.includes('{{secret}}')) {
          return '错误：command 里没有 {{secret}} 占位符——密码只允许通过占位符注入，不能明文出现在命令里';
        }
        const secret = vault.getSecret(id); // 未解锁/不存在会抛错，走下方 catch
        const out = await runShell(cmd.split('{{secret}}').join(secret));
        return vault.redact(out) + '\n（密码已本地注入执行，输出已脱敏）';
      }

      // ---- Midscene 视觉 GUI Agent（自然语言驱动浏览器） ----
      case 'ai_navigate':
      case 'ai_act':
      case 'ai_query':
      case 'ai_assert':
      case 'ai_screenshot':
      case 'ai_close': {
        const midscene = require('./midscene.js');
        // 注入模型配置（从应用 config 复用 baseURL/apiKey/model）
        if (opts.llmCfg) midscene.injectModelEnv(opts.llmCfg);
        switch (name) {
          case 'ai_navigate': return await midscene.aiNavigate(args);
          case 'ai_act': return await midscene.aiAct(args);
          case 'ai_query': return await midscene.aiQuery(args);
          case 'ai_assert': return await midscene.aiAssert(args);
          case 'ai_screenshot': return await midscene.aiScreenshot(args);
          case 'ai_close': return await midscene.aiClose();
        }
      }

      // ---- 自动化：定时任务 + 行为日志 ----
      case 'list_cron': {
        const auto = require('./automation.js');
        return JSON.stringify(auto.listCron(), null, 1);
      }
      case 'add_cron': {
        const auto = require('./automation.js');
        const t = auto.addCron(args);
        return '定时任务已创建：' + t.name + '（' + t.schedule + '）\n到时间自动执行：' + t.prompt.slice(0, 80);
      }
      case 'toggle_cron': {
        const auto = require('./automation.js');
        const t = auto.toggleCron(String(args.id || ''));
        return t ? '任务「' + t.name + '」已' + (t.enabled ? '恢复' : '暂停') : '未找到该任务';
      }
      case 'delete_cron': {
        const auto = require('./automation.js');
        auto.deleteCron(String(args.id || ''));
        return '已删除';
      }
      case 'read_actions': {
        const auto = require('./automation.js');
        const list = auto.readActions(Number(args.limit) || 30);
        if (!list.length) return '（暂无操作日志）';
        return list.map((l) => '[' + l.time.slice(11, 19) + '] ' + l.action + (l.target ? ' → ' + l.target : '') + (l.ok ? '' : ' (失败)')).join('\n');
      }

      // ---- 媒体 AI：换脸 / 声音合成 / 数字人 ----
      case 'face_swap':
      case 'tts_speak':
      case 'digital_human': {
        const media = require('./media-ai.js');
        const cfg = opts.llmCfg || {};
        if (name === 'face_swap') return await media.faceSwap(args);
        if (name === 'tts_speak') return await media.ttsSpeak(args, cfg);
        if (name === 'digital_human') return await media.digitalHuman(args);
      }

      // ---- ComfyUI 生图/生视频 ----
      case 'generate_image': {
        const comfy = require('./comfy.js');
        const r = await comfy.generateImage(args);
        return r.error ? ('错误：' + r.error) : ('图片已生成：' + r.path);
      }
      case 'generate_video': {
        const comfy = require('./comfy.js');
        const r = await comfy.generateVideo(args);
        return r.error ? ('错误：' + r.error) : ('视频已生成：' + r.path);
      }

      default: {
        // 插件工具兜底：p_<插件>__<工具> 交给外部 MCP server 执行
        const pluginResult = await require('./mcp-plugins.js').callTool(name, args);
        if (pluginResult !== null) return pluginResult;
        return '未知工具：' + name;
      }
    }
  } catch (e) {
    return '执行出错：' + (e && e.message ? e.message : e);
  }
}

module.exports = {
  DELETE_CMD_RE,
  DELETE_CANCELLED_MSG,
  looksLikeDeleteCommand,
  runShell,
  deleteToRecycleBin,
  isDangerousRoot,
  executeTool,
};
