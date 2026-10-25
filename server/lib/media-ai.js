// 小鸣AI启动器 - 媒体 AI（换脸/语音合成/数字人）
// 整合用户本地已有的媒体 AI 资产：
//   1. faceswap-demo（Desktop）：inswapper_128 + ArcFace + GFPGAN 本地换脸
//   2. MiniMax speech-2.6-hd API：声音克隆 TTS（voice_id fengq-v2）
//   3. edge-tts：微软免费语音合成
//   4. LiveTalking：实时数字人（唇形同步直播）
'use strict';

const { exec, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..', '..');
const OUTPUTS = path.join(ROOT, 'outputs', 'media');
fs.mkdirSync(OUTPUTS, { recursive: true });

// ---------------- 换脸（inswapper_128） ----------------
const FACESWAP_DIR = path.join(os.homedir(), 'Desktop', 'faceswap-demo');
const FACESWAP_SCRIPT = path.join(FACESWAP_DIR, 'faceswap.py');

function faceSwap(args) {
  return new Promise((resolve) => {
    const src = String(args.source || args.src || '').trim();
    const tgt = String(args.target || args.tgt || '').trim();
    if (!src || !tgt) {
      return resolve('错误：需要 source（源脸图片）和 target（目标图片）两个参数');
    }
    if (!fs.existsSync(FACESWAP_SCRIPT)) {
      return resolve('错误：未找到换脸脚本 ' + FACESWAP_SCRIPT + '（请确认 Desktop/faceswap-demo 存在）');
    }

    const outName = String(args.output || 'faceswap_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_') + '.png';
    const outPath = path.join(OUTPUTS, outName);

    // 用 faceswap-demo 自己的 venv 跑
    const venvPython = path.join(FACESWAP_DIR, 'venv', 'Scripts', 'python.exe');
    const py = fs.existsSync(venvPython) ? venvPython : 'python';
    const cmd = `"${py}" "${FACESWAP_SCRIPT}" --source "${src}" --target "${tgt}" --output "${outPath}"`;

    exec(cmd, { timeout: 120000, windowsHide: true, cwd: FACESWAP_DIR }, (err, stdout, stderr) => {
      if (fs.existsSync(outPath)) {
        resolve('换脸完成：' + outPath + '\n（模型：inswapper_128 + GFPGAN 增强）');
      } else {
        resolve('换脸失败：' + (err ? err.message : '') + '\n' + String(stderr || stdout || '').slice(0, 300));
      }
    });
  });
}

// ---------------- 语音合成 ----------------
// 两档：MiniMax 声音克隆（premium） / edge-tts（免费）

// MiniMax TTS（支持克隆音色 fengq-v2 等）
async function ttsMiniMax(args) {
  const text = String(args.text || '').trim();
  if (!text) return '错误：缺少 text 参数';

  const cfg = args._cfg || {};
  const apiKey = cfg.apiKey || process.env.MINIMAX_CN_API_KEY;
  const baseURL = cfg.baseURL || 'https://api.minimax.chat/v1';
  if (!apiKey) return '错误：未配置 MiniMax API Key（设置里填或环境变量 MINIMAX_CN_API_KEY）';

  const voiceId = String(args.voice || 'fengq-v2'); // 用户克隆的音色
  const body = JSON.stringify({
    model: 'speech-2.6-hd',
    text,
    voice_setting: {
      voice_id: voiceId,
      pitch: Number(args.pitch) || 200,
      speed: Number(args.speed) || 1.1,
      vol: 1.0,
    },
    audio_setting: {
      format: 'mp3',
      sample_rate: 32000,
    },
  });

  const res = await fetch(baseURL.replace('/v1', '') + '/v1/t2a_v2', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
    body,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return 'TTS 失败：' + res.status + ' ' + errText.slice(0, 200);
  }

  const data = await res.json();
  // MiniMax 返回 hex 编码的音频
  const audioHex = data?.data?.audio;
  if (!audioHex) return 'TTS 失败：返回无音频数据';

  const outName = String(args.filename || 'tts_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_') + '.mp3';
  const outPath = path.join(OUTPUTS, outName);
  fs.writeFileSync(outPath, Buffer.from(audioHex, 'hex'));
  return '语音已生成（克隆音色 ' + voiceId + '）：' + outPath;
}

// edge-tts（免费，微软语音）
function ttsEdge(args) {
  return new Promise((resolve) => {
    const text = String(args.text || '').trim();
    if (!text) return resolve('错误：缺少 text 参数');

    const voice = String(args.voice || 'zh-CN-XiaoxiaoNeural'); // 晓晓=女声 / YunxiNeural=男声
    const outName = String(args.filename || 'tts_edge_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_') + '.mp3';
    const outPath = path.join(OUTPUTS, outName);

    const tmpTxt = path.join(os.tmpdir(), 'tts_' + Date.now() + '.txt');
    fs.writeFileSync(tmpTxt, text, 'utf8');

    exec(`edge-tts --voice "${voice}" --file "${tmpTxt}" --write-media "${outPath}"`, {
      timeout: 60000,
      windowsHide: true,
    }, (err) => {
      fs.unlinkSync(tmpTxt);
      if (fs.existsSync(outPath)) {
        resolve('语音已生成（edge-tts ' + voice + '）：' + outPath);
      } else {
        resolve('edge-tts 失败：' + (err ? err.message : '未知错误') + '。确认已安装：pip install edge-tts');
      }
    });
  });
}

// 统一入口：默认用克隆音色（MiniMax），可指定 engine
async function ttsSpeak(args, cfg) {
  args._cfg = cfg;
  const engine = String(args.engine || 'minimax'); // minimax | edge
  if (engine === 'edge') return ttsEdge(args);
  return ttsMiniMax(args);
}

// ---------------- 数字人（LiveTalking） ----------------
const LIVETALKING_DIR = path.join(ROOT, '..', 'LiveTalking');

function digitalHuman(args) {
  return new Promise((resolve) => {
    const action = String(args.action || 'status');

    if (action === 'start') {
      if (!fs.existsSync(LIVETALKING_DIR)) {
        return resolve('错误：未找到 LiveTalking 目录（' + LIVETALKING_DIR + '）');
      }
      // 检查是否已在运行
      exec('tasklist /FI "IMAGENAME eq python.exe" /FO CSV | findstr /i "python"', { windowsHide: true }, (err, out) => {
        if (out && out.includes('python')) {
          resolve('LiveTalking 可能已在运行。浏览器打开 http://127.0.0.1:7860 查看数字人');
        } else {
          const avatar = String(args.avatar || 'avator_1');
          exec(`start "LiveTalking" cmd /k "cd /d ${LIVETALKING_DIR} && python app.py --avatar ${avatar}`, {
            windowsHide: false,
          });
          resolve('LiveTalking 数字人启动中（avatar: ' + avatar + '），稍后浏览器打开 http://127.0.0.1:7860');
        }
      });
    } else if (action === 'stop') {
      exec('taskkill /FI "WINDOWTITLE eq LiveTalking*" /F', { windowsHide: true }, () => {
        resolve('LiveTalking 已停止');
      });
    } else {
      // status：探测端口
      const net = require('net');
      const sock = net.connect(7860, '127.0.0.1');
      sock.setTimeout(1500);
      sock.on('connect', () => { sock.destroy(); resolve('LiveTalking 运行中 → http://127.0.0.1:7860'); });
      sock.on('error', () => resolve('LiveTalking 未运行。说"启动数字人"开始')); 
      sock.on('timeout', () => { sock.destroy(); resolve('LiveTalking 未运行。说"启动数字人"开始'); });
    }
  });
}

module.exports = { faceSwap, ttsSpeak, digitalHuman };
