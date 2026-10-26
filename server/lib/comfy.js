// 生图/生视频：火山引擎 Seedream API（云端，无需本地 GPU）
// 用户已有 VOLCANO_ARK_API_KEY，直接调用
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('../core/paths.js');

const ARK_BASE = process.env.ARK_BASE_URL || 'https://ark.cn-beijing.volces.com/api/v3';
const ARK_KEY = process.env.VOLCANO_ARK_API_KEY || process.env.VOLCANO_API_TOKEN || '';
const OUTPUTS_DIR = path.join(ROOT, 'outputs');

// Seedream 3.0 文生图
async function generateImage(args) {
  if (!ARK_KEY) {
    return { error: '未配置 VOLCANO_ARK_API_KEY 环境变量（火山引擎 API Key）' };
  }

  const model = process.env.SEEDREAM_MODEL || 'doubao-seedream-5-0-flash-260915';
  const size = `${args.width || 1024}x${args.height || 1024}`;

  const res = await fetch(`${ARK_BASE}/images/generations`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${ARK_KEY}`,
    },
    body: JSON.stringify({
      model,
      prompt: args.prompt,
      negative_prompt: args.negative || '',
      size,
      response_format: 'url',
      watermark: false,
    }),
    signal: AbortSignal.timeout(120000),
  });

  if (!res.ok) {
    const err = await res.text().catch(() => '');
    return { error: `Seedream API ${res.status}: ${err.slice(0, 200)}` };
  }

  const data = await res.json();
  const url = data?.data?.[0]?.url;
  if (!url) return { error: 'API 返回无图片 URL: ' + JSON.stringify(data).slice(0, 200) };

  // 下载到本地
  const bin = await fetch(url).then((r) => r.arrayBuffer());
  const outDir = path.join(OUTPUTS_DIR, 'images');
  fs.mkdirSync(outDir, { recursive: true });
  const name = (args.filename || `img_${Date.now()}`).replace(/[\\/:*?"<>|]/g, '_');
  const ext = path.extname(url.split('?')[0]) || '.png';
  const outPath = path.join(outDir, `${name}${ext}`);
  fs.writeFileSync(outPath, Buffer.from(bin));

  return { path: outPath, url: `/outputs/images/${name}${ext}`, model };
}

// Wan 2.1 文生视频（火山引擎 API，如果支持；否则返回提示）
async function generateVideo(args) {
  if (!ARK_KEY) {
    return { error: '未配置 VOLCANO_ARK_API_KEY 环境变量' };
  }

  // 火山引擎视频生成（内容生成任务 API）
  // POST /api/v3/contents/generations/tasks
  const model = process.env.WAN_MODEL || 'doubao-seedance-1-0-lite-t2v-250428';

  // 创建任务
  const createRes = await fetch(`${ARK_BASE}/contents/generations/tasks`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${ARK_KEY}`,
    },
    body: JSON.stringify({
      model,
      content: [
        { type: 'text', text: args.prompt + ' --ratio 16:9 --duration 5' },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!createRes.ok) {
    const err = await createRes.text().catch(() => '');
    return { error: `视频 API ${createRes.status}: ${err.slice(0, 200)}` };
  }

  const taskData = await createRes.json();
  const taskId = taskData?.id;
  if (!taskId) return { error: '创建任务失败: ' + JSON.stringify(taskData).slice(0, 200) };

  // 轮询任务状态
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const statusRes = await fetch(`${ARK_BASE}/contents/generations/tasks/${taskId}`, {
      headers: { 'authorization': `Bearer ${ARK_KEY}` },
    });
    const status = await statusRes.json();
    if (status.status === 'succeeded') {
      const videoUrl = status?.content?.video_url;
      if (!videoUrl) return { error: '任务完成但无视频 URL' };
      // 下载
      const bin = await fetch(videoUrl).then((r) => r.arrayBuffer());
      const outDir = path.join(OUTPUTS_DIR, 'videos');
      fs.mkdirSync(outDir, { recursive: true });
      const name = (args.filename || `video_${Date.now()}`).replace(/[\\/:*?"<>|]/g, '_');
      const ext = path.extname(videoUrl.split('?')[0]) || '.mp4';
      const outPath = path.join(outDir, `${name}${ext}`);
      fs.writeFileSync(outPath, Buffer.from(bin));
      return { path: outPath, url: `/outputs/videos/${name}${ext}`, model };
    }
    if (status.status === 'failed') {
      return { error: '视频生成失败: ' + (status?.error?.message || JSON.stringify(status).slice(0, 200)) };
    }
  }
  return { error: '视频生成超时（10 分钟）' };
}

module.exports = { generateImage, generateVideo };
