---
name: 媒体AI全家桶
description: 换脸(inswapper)+声音克隆(MiniMax)+免费TTS(edge-tts)+数字人(LiveTalking)+生图(ComfyUI)+生视频(Wan2.1)，一站式媒体生成
when_to_use: 用户说"换脸""克隆声音""配音""TTS""数字人""直播""生图""生视频"时
category: 营销增长
---

# 媒体 AI 全家桶

整合本地已部署的媒体 AI 工具链，一条龙从文字到成品。

## 工具速查

| 工具 | 用途 | 底层 | 说话方式 |
|---|---|---|---|
| `face_swap` | 图片换脸 | inswapper_128 + GFPGAN（本地 ONNX） | "把 A 的脸换到 B 上" |
| `tts_speak` | 文字转语音 | MiniMax 声音克隆（fengq-v2）/ edge-tts（免费） | "用我的声音说：你好" |
| `digital_human` | 实时数字人 | LiveTalking（唇形同步） | "启动数字人" |
| `generate_image` | AI 生图 | ComfyUI（SDXL/Flux） | "画一张赛博朋克城市" |
| `generate_video` | AI 生视频 | ComfyUI + Wan 2.1 | "生成一段5秒的日落视频" |

## 换脸

```
face_swap(source: "C:/path/to/face.jpg", target: "C:/path/to/photo.jpg")
```
- 源图 = 要用的脸；目标图 = 要被换的图片
- 模型：inswapper_128（身份迁移）+ GFPGAN v1.4（高清修复）
- 输出：outputs/media/faceswap_*.png

## 声音合成（两档）

**克隆音色（MiniMax speech-2.6-hd）**：
```
tts_speak(text: "你好，我是小鸣", voice: "fengq-v2")
```
- `voice: "fengq-v2"` = 用户已克隆的音色
- 支持自定义 pitch/speed

**免费（edge-tts）**：
```
tts_speak(text: "你好", engine: "edge", voice: "zh-CN-XiaoxiaoNeural")
```
- 常用音色：晓晓（女）/ 云希（男）/ 云扬（新闻男）
- 零成本，适合批量生成

## 数字人直播

```
digital_human(action: "start", avatar: "avator_1")  // 启动
digital_human(action: "status")                      // 状态
digital_human(action: "stop")                        // 停止
```
- LiveTalking：实时唇形同步，接 TTS 后可语音对话
- 默认端口 7860，浏览器打开即见数字人

## 典型组合流程

### 短视频制作
```
1. generate_image("产品概念图") → 生图
2. generate_video("产品展示动画") → 生视频
3. tts_speak("产品介绍文案") → 配音
4. run_command("ffmpeg 合成音视频") → 成片
```

### 数字人直播
```
1. tts_speak("欢迎语", voice: "fengq-v2") → 克隆语音
2. digital_human("start") → 启动数字人
3. LiveTalking 自动口型同步 → 开播
```

### 换脸内容
```
1. generate_image("场景图") → AI 生成底图
2. face_swap(source: 用户照片, target: AI 生成图) → 换脸
3. convert_document(输出 → PDF/交付) → 成品
```

## 注意

- 换脸需要 Desktop/faceswap-demo 存在（已有 venv + 模型）
- MiniMax TTS 需要配置 API Key（设置里填 MiniMax）
- edge-tts 需 `pip install edge-tts`（已装）
- LiveTalking 在 workspace/LiveTalking（已有 avatars）
- 数字人直播需 GPU 推理（4060 Ti 可跑）
