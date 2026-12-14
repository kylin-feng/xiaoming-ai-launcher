# -*- coding: utf-8 -*-
# 合成作品广场封面 1200x900：上部应用首屏截图 + 底部品牌条
from PIL import Image, ImageDraw, ImageFont

BASE = r"C:/Users/FengQ/.zcode/workspace/default/xiaoming-family/codeming-dsh"
shot = Image.open(BASE + "/docs/screenshot-chat.png").convert("RGB")
print("src:", shot.size)

# 截图缩到 1200 宽
scale = 1200 / shot.width
shot = shot.resize((1200, int(shot.height * scale)), Image.LANCZOS)
sh = shot.height  # ~675

W, H = 1200, 900
BH = H - sh  # 品牌条高度 ~225

img = Image.new("RGB", (W, H), (255, 255, 255))
img.paste(shot, (0, 0))

d = ImageDraw.Draw(img)
# 品牌条底色：深墨蓝（与截图发送按钮蓝呼应）
bar_c = (13, 17, 38)
d.rectangle([0, sh, W, H], fill=bar_c)
# 顶部细渐变线
for i in range(3):
    y = sh + i
    alpha = 1 - i / 3
    c = (int(59 * alpha + bar_c[0]), int(130 * alpha + bar_c[1]), int(246 * alpha + bar_c[2]))
    d.line([(0, y), (W, y)], fill=c)

msyh = "C:/Windows/Fonts/msyh.ttc"
msyhbd = "C:/Windows/Fonts/msyhbd.ttc"
f_title = ImageFont.truetype(msyhbd, 46)
f_sub = ImageFont.truetype(msyh, 21)
f_badge = ImageFont.truetype(msyhbd, 24)
f_badge_sub = ImageFont.truetype(msyh, 14)

x = 48
# 标题
d.text((x, sh + 34), "小鸣AI启动器", font=f_title, fill=(255, 255, 255))
tw = d.textlength("小鸣AI启动器", font=f_title)
# 定位语紧跟标题
d.text((x + tw + 24, sh + 52), "本地 AI 军团 · 一体化工作台", font=f_sub, fill=(168, 182, 214))
d.text((x, sh + 104), "一键安装 4 大 Agent 运行时 · 42 个内置工具 · MCP 插件生态",
       font=f_sub, fill=(140, 152, 184))

# 右侧三个数字徽章
badges = [("42", "内置工具"), ("4", "Agent 运行时"), ("7+", "MCP 插件")]
bx = W - 48
for num, label in reversed(badges):
    bw = 108
    # 徽章底
    d.rounded_rectangle([bx - bw, sh + 60, bx, H - 40], radius=14,
                        fill=(28, 34, 62), outline=(59, 130, 246), width=2)
    d.text((bx - bw / 2, sh + 68), num, font=f_badge, fill=(96, 165, 250), anchor="ma")
    d.text((bx - bw / 2, sh + 108), label, font=f_badge_sub, fill=(150, 160, 190), anchor="ma")
    bx -= bw + 16

out = BASE + "/docs/cover.jpg"
img.save(out, "JPEG", quality=90)
print("saved:", out, img.size)
