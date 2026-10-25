# -*- coding: utf-8 -*-
# 一次性：导出关键 sheet 全量数据到 JSON，供分析与翻译方案决策
import openpyxl, os, sys, json
sys.stdout.reconfigure(encoding="utf-8")

def cell(v):
    if v is None: return ""
    return str(v).replace("\n", " ").strip()

def dump(fp, sheet, out):
    wb = openpyxl.load_workbook(fp, data_only=True)
    ws = wb[sheet]
    rows = list(ws.iter_rows(values_only=True))
    header = [cell(c) for c in rows[0]]
    data = []
    for r in rows[1:]:
        rec = {header[i]: cell(r[i]) for i in range(min(len(header), len(r)))}
        data.append(rec)
    wb.close()
    with open(out, "w", encoding="utf-8") as f:
        json.dump({"header": header, "rows": data}, f, ensure_ascii=False, indent=1)
    return header, data

base = "C:/Users/Administrator/Downloads"
tmp = "C:/Users/Administrator/WorkBuddy/2026-09-07-20-38-52/xiaoming-tv/test"

# 1. 精选库完整清单（184）
h1, d1 = dump(f"{base}/github-skills-plugins-2026.xlsx", "精选库完整清单", f"{tmp}/tmp_curated.json")
print("精选库完整清单: %d 行, 表头 %s" % (len(d1), h1))
# 分类分布
from collections import Counter
cat = Counter(r.get("分类","") for r in d1)
print("  分类分布:", dict(cat))
# 看 anthropics/skills 行
for r in d1:
    if "anthropics/skills" in r.get("仓库(Owner/Repo)",""):
        print("  ★anthropics/skills 行:", json.dumps(r, ensure_ascii=False))

# 2. 高质量(≥3源推荐)（45）
h2, d2 = dump(f"{base}/待筛选_本轮.xlsx", "高质量(≥3源推荐)", f"{tmp}/tmp_highq.json")
print("\n高质量(≥3源推荐): %d 行, 表头 %s" % (len(d2), h2))
cat2 = Counter(r.get("分类","") for r in d2)
print("  分类分布:", dict(cat2))

# 3. 打印精选清单前 30 行核心列，看中文描述质量
print("\n=== 精选库完整清单 前30行（分类|仓库|Star|中文描述）===")
for r in d1[:30]:
    print("  %-10s | %-32s | %-7s | %s" % (
        r.get("分类","")[:10], r.get("仓库(Owner/Repo)","")[:32],
        r.get("Star(约)","")[:7], r.get("一句话介绍","")[:46]))
