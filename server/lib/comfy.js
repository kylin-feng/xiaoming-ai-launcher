// ComfyUI 客户端（文生图 + 文生视频），CommonJS
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT } = require('../core/paths.js');

const COMFY_URL = process.env.COMFY_URL || 'http://127.0.0.1:8188';
const COMFY_CHECKPOINT = process.env.COMFY_CHECKPOINT || 'sd_xl_base_1.0.safetensors';
const WAN = {
  unet: process.env.COMFY_WAN_UNET || 'wan2.1_t2v_1.3B_fp16.safetensors',
  clip: process.env.COMFY_WAN_CLIP || 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vae: process.env.COMFY_WAN_VAE || 'wan_2.1_vae.safetensors',
};
const OUTPUTS_DIR = path.join(ROOT, 'outputs');

async function comfyUp() {
  try {
    const res = await fetch(COMFY_URL + '/system_stats', { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch { return false; }
}

function textToImageWorkflow(o) {
  var s = o.seed != null ? o.seed : Math.floor(Math.random() * 1e9);
  return {
    '3': { class_type: 'KSampler', inputs: { seed: s, steps: 25, cfg: 6.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: COMFY_CHECKPOINT } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: o.width || 1024, height: o.height || 1024, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: o.negative || 'bad quality', clip: ['4', 1] } },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'codeming', images: ['8', 0] } },
  };
}

async function generateImage(args) {
  if (!(await comfyUp())) {
    return { error: 'ComfyUI 未运行（' + COMFY_URL + '）。请先启动 ComfyUI；检查点名 ' + COMFY_CHECKPOINT };
  }
  var wf = textToImageWorkflow(args);
  var q = await fetch(COMFY_URL + '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf }) }).then(function(r) { return r.json(); });
  if (q.error) return { error: 'ComfyUI 拒绝: ' + JSON.stringify(q.error).slice(0, 200) };
  for (var i = 0; i < 120; i++) {
    await new Promise(function(r) { setTimeout(r, 2500); });
    var hist = await fetch(COMFY_URL + '/history/' + q.prompt_id).then(function(r) { return r.json(); });
    var item = hist[q.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') return { error: 'ComfyUI 执行出错' };
    var imgs = item.outputs && item.outputs['9'] && item.outputs['9'].images;
    if (imgs && imgs.length) {
      var img = imgs[0];
      var bin = await fetch(COMFY_URL + '/view?filename=' + encodeURIComponent(img.filename) + '&subfolder=' + encodeURIComponent(img.subfolder || '') + '&type=' + (img.type || 'output')).then(function(r) { return r.arrayBuffer(); });
      var outDir = path.join(OUTPUTS_DIR, 'images');
      fs.mkdirSync(outDir, { recursive: true });
      var name = (args.filename || 'img_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_');
      var outPath = path.join(outDir, name + '.png');
      fs.writeFileSync(outPath, Buffer.from(bin));
      return { path: outPath, url: '/outputs/images/' + name + '.png' };
    }
  }
  return { error: '生成超时' };
}

function textToVideoWorkflow(o) {
  return {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: WAN.unet, weight_dtype: 'default' } },
    '2': { class_type: 'CLIPLoader', inputs: { clip_name: WAN.clip, type: 'wan' } },
    '3': { class_type: 'VAELoader', inputs: { vae_name: WAN.vae } },
    '4': { class_type: 'ModelSamplingSD3', inputs: { model: ['1', 0], shift: 5.0 } },
    '5': { class_type: 'CLIPTextEncode', inputs: { text: o.prompt, clip: ['2', 0] } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: o.negative || '低质量', clip: ['2', 0] } },
    '7': { class_type: 'EmptyHunyuanLatentVideo', inputs: { width: o.width || 832, height: o.height || 480, length: o.length || 49, batch_size: 1 } },
    '8': { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e9), steps: 20, cfg: 6.0, sampler_name: 'euler', scheduler: 'simple', denoise: 1, model: ['4', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0] } },
    '9': { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    '10': { class_type: 'SaveAnimatedWEBP', inputs: { filename_prefix: 'codeming_video', images: ['9', 0], fps: 12, lossless: false, quality: 90, method: 'default' } },
  };
}

async function generateVideo(args) {
  if (!(await comfyUp())) {
    return { error: 'ComfyUI 未运行。需要 Wan2.1 模型（' + WAN.unet + '）' };
  }
  var wf = textToVideoWorkflow(args);
  var q = await fetch(COMFY_URL + '/prompt', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt: wf }) }).then(function(r) { return r.json(); });
  if (q.error) return { error: 'ComfyUI 拒绝: ' + JSON.stringify(q.error).slice(0, 200) };
  for (var i = 0; i < 180; i++) {
    await new Promise(function(r) { setTimeout(r, 5000); });
    var hist = await fetch(COMFY_URL + '/history/' + q.prompt_id).then(function(r) { return r.json(); });
    var item = hist[q.prompt_id];
    if (!item) continue;
    if (item.status && item.status.status_str === 'error') return { error: '执行出错' };
    var gifs = (item.outputs && item.outputs['10'] && (item.outputs['10'].gifs || item.outputs['10'].images));
    if (gifs && gifs.length) {
      var g = gifs[0];
      var bin = await fetch(COMFY_URL + '/view?filename=' + encodeURIComponent(g.filename) + '&subfolder=' + encodeURIComponent(g.subfolder || '') + '&type=' + (g.type || 'output')).then(function(r) { return r.arrayBuffer(); });
      var outDir = path.join(OUTPUTS_DIR, 'videos');
      fs.mkdirSync(outDir, { recursive: true });
      var name = (args.filename || 'video_' + Date.now()).replace(/[\\/:*?"<>|]/g, '_');
      var ext = path.extname(g.filename) || '.webp';
      var outPath = path.join(outDir, name + ext);
      fs.writeFileSync(outPath, Buffer.from(bin));
      return { path: outPath, url: '/outputs/videos/' + name + ext };
    }
  }
  return { error: '视频生成超时' };
}

module.exports = { comfyUp: comfyUp, generateImage: generateImage, generateVideo: generateVideo };
