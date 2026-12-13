#!/usr/bin/env python3
"""
《英语大作战》小学看图卡 —— 用 doubao CLI 批量生成「儿童绘本贴纸卡片合集」图
每张图最多 16 个单词（4×4），生成后由 slice_ai_cards.py 自动检测卡片并切图。

用法：python3 scripts/gen_pic_grids.py            # 生成全部 12 张网格图到 /tmp/picgrids
      python3 scripts/gen_pic_grids.py animals    # 只生成某一类
"""
import json, os, subprocess, sys, time

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATS = json.load(open(os.path.join(BASE_DIR, "utils", "categories.json"), encoding="utf-8"))
OUT = "/tmp/picgrids"
WORK = "/tmp/doubao_pics"
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)

STYLE = (
    "儿童英语单词卡片贴纸合集，3D 皮克斯风格可爱插画。"
    "每张卡片是圆角方形，带柔和的马卡龙色背景（浅黄、浅粉、浅蓝、浅绿交替）和白色描边，"
    "卡片内只有一个主体对象的全身插画，居中、完整、可爱、色彩鲜艳。"
    "卡片之间留有明显的纯白色间隙，整张图背景为纯白色。无文字、无字母、无水印。"
)

def layout(n):
    if n >= 13: return 4, 4
    if n >= 9: return 4, (n + 3) // 4
    if n >= 5: return 3, (n + 2) // 3
    return n, 1

def build_jobs(cat_filter=None):
    jobs = []
    for cat in CATS:
        if cat_filter and cat["id"] != cat_filter:
            continue
        words = cat["words"]
        for i in range(0, len(words), 16):
            chunk = words[i:i + 16]
            cols, rows = layout(len(chunk))
            name = f"{cat['id']}_{i // 16}"
            jobs.append({
                "name": name,
                "cols": cols, "rows": rows,
                "words": chunk,
                "out": os.path.join(OUT, f"{name}.png"),
            })
    return jobs

def prompt_for(job):
    order = "、".join(job["words"])
    return (
        f"【全新图片生成任务，与任何已有文件无关】请直接调用图片生成工具生成一张 1024x1024 的图片："
        f"{STYLE}"
        f"画面按 {job['cols']} 列 {job['rows']} 行整齐排列，共 {len(job['words'])} 张卡片，"
        f"从左到右、从上到下的顺序依次是：{order}。"
        f"生成后把图片保存为 {job['out']}，完成后只回复文件路径。"
    )

def main():
    cat = sys.argv[1] if len(sys.argv) > 1 else None
    jobs = build_jobs(cat)
    print(f"共 {len(jobs)} 张网格图待生成", flush=True)
    for j in jobs:
        if os.path.exists(j["out"]) and os.path.getsize(j["out"]) > 20000:
            print(f"⏭ 已存在，跳过 {j['name']}", flush=True)
            continue
        print(f"🎨 生成 {j['name']}（{j['cols']}×{j['rows']}，{len(j['words'])} 词）…", flush=True)
        try:
            subprocess.run(
                ["doubao", "-C", WORK, "-p", prompt_for(j), "--permission-mode", "always_allow"],
                timeout=200, capture_output=True, text=True
            )
        except subprocess.TimeoutExpired:
            print(f"⚠️ 超时 {j['name']}", flush=True)
        ok = os.path.exists(j["out"]) and os.path.getsize(j["out"]) > 20000
        print(("✅ " if ok else "❌ ") + j["name"], flush=True)
        time.sleep(2)

if __name__ == "__main__":
    main()
