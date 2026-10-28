// sync-skills —— 技能统一分发：启动器技能库 → 各 AI 运行时
//
// 事实源（Source of truth）：
//   1. <repo>/skills/          内置技能（SKILL.md 目录）
//   2. ~/.codeming/skills/     用户技能库
//   同名时用户库覆盖内置（用户改过的是最新意图）。
//
// 分发目标（每个运行时一个 codeming/ 命名空间子目录，避免与其自带技能冲突）：
//   ~/.hermes/skills/codeming/   Hermes（支持子目录递归扫描）
//   ~/.pi/skills/codeming/       pi（标准 SKILL.md 发现机制）
//   ~/.openclaw/workspace/skills/codeming/  OpenClaw（必须实体文件，符号链接会被
//                                           其安全检查拒绝："resolves outside its configured root"）
//
// 幂等：内容一致则跳过；被用户在目标端修改过的文件以事实源覆盖（重新同步即对齐）。
// 用法：node server/sync-skills.js   （或 npm run skills:sync）
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { ROOT } = require('./core/paths.js');

const SOURCES = [
  path.join(ROOT, 'skills'),
  // 用户技能库：~/.codeming/skills（PROJECT.md 约定；Windows 上后端不自动读，但实际存在技能）
  path.join(os.homedir(), '.codeming', 'skills'),
  // 兼容：%APPDATA%/codeming/skills（paths.js 的 Windows 数据目录）
  path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'codeming', 'skills'),
];

// 分发目标（按各运行时的扫描方式选择策略）：
//   flat-add   平铺到目录一层（每技能一个子目录），已存在的同名技能不覆盖（尊重用户自有库）
//   flat-force 平铺并覆盖（目标目录归启动器管理）
//   namespace  放入 codeming/ 命名空间子目录（支持递归扫描的运行时）
// 注意：openclaw 只扫一层且拒绝符号链接，必须 flat 实体拷贝。
const HOME = process.env.HOME || process.env.USERPROFILE || os.homedir();
const TARGETS = [
  { dir: path.join(HOME, '.agents', 'skills'), mode: 'flat-add' },            // 跨 agent 标准目录（openclaw/ZCode 等自动发现）
  { dir: path.join(HOME, '.pi', 'skills'), mode: 'flat-force' },              // pi 全局技能目录
  { dir: path.join(HOME, '.hermes', 'skills', 'codeming'), mode: 'namespace' },
  { dir: path.join(HOME, '.openclaw', 'workspace', 'skills'), mode: 'flat-force' },
];

function isSkillDir(dir) {
  try {
    return fs.statSync(path.join(dir, 'SKILL.md')).isFile();
  } catch {
    return false;
  }
}

// 收集事实源：name → 绝对路径（后一个源覆盖前一个）
function collectSkills() {
  const map = new Map();
  for (const src of SOURCES) {
    if (!fs.existsSync(src)) continue;
    for (const name of fs.readdirSync(src)) {
      const full = path.join(src, name);
      if (isSkillDir(full)) map.set(name, full);
    }
  }
  return map;
}

function copyDir(src, dst) {
  let files = 0;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) files += copyDir(s, d);
    else {
      // 内容一致则跳过（保持幂等，少写盘）
      let same = false;
      try { same = fs.statSync(d).size === fs.statSync(s).size && fs.readFileSync(d).equals(fs.readFileSync(s)); } catch { same = false; }
      if (!same) fs.copyFileSync(s, d);
      files++;
    }
  }
  return files;
}

function main() {
  const skills = collectSkills();
  console.log(`技能事实源：${skills.size} 个（内置 + 用户库去重后）`);
  if (skills.size === 0) return;

  for (const { dir: target, mode } of TARGETS) {
    let count = 0;
    if (mode === 'namespace') {
      // 命名空间目录整体重建，不残留已删除技能
      try { fs.rmSync(target, { recursive: true, force: true }); } catch {}
      for (const [name, src] of skills) {
        try { copyDir(src, path.join(target, name)); count++; } catch (e) { console.error(`  ! ${name}: ${e.message}`); }
      }
    } else {
      // flat：逐技能平铺；flat-add 模式下已存在则跳过（不碰用户自有库）
      for (const [name, src] of skills) {
        const dst = path.join(target, name);
        if (mode === 'flat-add' && fs.existsSync(path.join(dst, 'SKILL.md'))) continue;
        try { copyDir(src, dst); count++; } catch (e) { console.error(`  ! ${name}: ${e.message}`); }
      }
    }
    console.log(`→ ${target}（${mode}，写入 ${count} 个）`);
  }
  console.log('同步完成。各运行时新会话即可使用。');
}

main();
