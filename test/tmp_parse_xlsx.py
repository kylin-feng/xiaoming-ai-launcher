# -*- coding: utf-8 -*-
# 一次性：解析三个 xlsx，输出 sheet/表头/行数 + 中英文对照列探测
import openpyxl, os, sys
sys.stdout.reconfigure(encoding="utf-8")

FILES = [
    r"C:/Users/Administrator/Downloads/待筛选_本轮.xlsx",
    r"C:/Users/Administrator/Downloads/待筛选_第一轮.xlsx",
    r"C:/Users/Administrator/Downloads/github-skills-plugins-2026.xlsx",
]

def cell(v):
    if v is None: return ""
    return str(v).replace("\n", " ").strip()

for fp in FILES:
    print("=" * 70)
    print("文件:", os.path.basename(fp), "(%d 字节)" % os.path.getsize(fp))
    try:
        wb = openpyxl.load_workbook(fp, data_only=True)
    except Exception as e:
        print("  打开失败:", e); continue
    for ws in wb.worksheets:
        rows = list(ws.iter_rows(values_only=True))
        print("-" * 60)
        print("  sheet: %s | 行数(含表头): %d | 列数: %d" % (ws.title, len(rows), ws.max_column))
        if not rows:
            print("    (空 sheet)"); continue
        header = [cell(c) for c in rows[0]]
        print("  表头(%d 列): %s" % (len(header), " | ".join(header)))
        if len(rows) > 1:
            sample = [cell(c) for c in rows[1]]
            print("  首行数据: %s" % " | ".join(s[:30] for s in sample))
        print("  数据行数(不含表头): %d" % (len(rows) - 1))
    wb.close()
print("=" * 70)
print("解析完成")
