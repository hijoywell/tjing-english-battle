#!/usr/bin/env python3
"""
AI 卡片合集图 → 自动检测每张圆角卡片 → 按「从左到右、从上到下」顺序切图并导入游戏

用法：
  python3 scripts/slice_ai_cards.py --img /tmp/picgrids/animals_0.png --words cat,dog,rabbit,...
输出：subpackages/pics/<word>.png（同时写入 assets/pics/ 供浏览器预览使用）
"""
import argparse, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = [os.path.join(BASE_DIR, "subpackages", "pics"), os.path.join(BASE_DIR, "assets", "pics")]

def find_cards(img, cols, rows):
    """按「先整体定位内容外框，再按 cols×rows 等分并吸附到真实空隙」的方式定位每张卡片。
    AI 生成的卡片合集网格非常规整，等分 + 吸附比连通域更稳。"""
    arr = np.asarray(img.convert("RGB"), dtype=np.float32) / 255.0
    mx = arr.max(axis=2)
    mn = arr.min(axis=2)
    sat = np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0.0)
    mask = (sat > 0.045) | (mx < 0.80)

    ys, xs = np.where(mask)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    col_prof = mask.sum(axis=0)
    row_prof = mask.sum(axis=1)

    def snap(profile, start, end, n):
        """在等分预测边界附近寻找真实空隙，返回 n 个区间的切分点"""
        cell = (end - start) / n
        cuts = [start]
        for i in range(1, n):
            pred = start + cell * i
            win = int(cell * 0.12)
            lo, hi = max(1, int(pred) - win), min(len(profile) - 1, int(pred) + win)
            seg = profile[lo:hi]
            if len(seg) and seg.min() <= max(1, int(profile.max() * 0.02)):
                cut = lo + int(np.argmin(seg))
            else:
                cut = int(pred)
            cuts.append(cut)
        cuts.append(end)
        return cuts

    xcuts = snap(col_prof, x0, x1, cols)
    ycuts = snap(row_prof, y0, y1, rows)

    boxes = []
    for r in range(rows):
        for c in range(cols):
            bx0, bx1, by0, by1 = xcuts[c], xcuts[c + 1], ycuts[r], ycuts[r + 1]
            sub = mask[by0:by1, bx0:bx1]
            if sub.sum() < 0.004 * (by1 - by0) * (bx1 - bx0):
                continue  # 该格是空的（最后一排没排满）
            sy, sx = np.where(sub)
            pad = max(2, int((bx1 - bx0) * 0.03))
            boxes.append((
                max(0, bx0 + int(sx.min()) - pad),
                max(0, by0 + int(sy.min()) - pad),
                min(img.width, bx0 + int(sx.max()) + 1 + pad),
                min(img.height, by0 + int(sy.max()) + 1 + pad)
            ))
    return boxes

def rounded_card(tile, size=132, radius_ratio=0.16):
    """居中裁成正方形（不补白，避免出现多余白底），再套圆角透明蒙版"""
    tile = tile.convert("RGBA")
    w, h = tile.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    sq = tile.crop((left, top, left + side, top + side)).resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    r = int(size * radius_ratio)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(0.6))
    sq.putalpha(mask)
    return sq

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--img", required=True)
    p.add_argument("--words", required=True)
    p.add_argument("--cols", type=int, required=True)
    p.add_argument("--rows", type=int, required=True)
    p.add_argument("--size", type=int, default=132)
    p.add_argument("--dry", action="store_true", help="只输出检测到的卡片数量，不写文件")
    args = p.parse_args()

    words = [w.strip().lower() for w in args.words.split(",") if w.strip()]
    img = Image.open(args.img).convert("RGB")
    boxes = find_cards(img, args.cols, args.rows)
    print(f"检测到 {len(boxes)} 张卡片，需要 {len(words)} 个单词")
    if len(boxes) != len(words):
        print("⚠️ 数量不一致，请人工核对网格顺序后再切图（可用 --dry 预览）")

    if args.dry:
        return

    n = min(len(boxes), len(words))
    for d in DIRS:
        os.makedirs(d, exist_ok=True)
    for i in range(n):
        box = boxes[i]
        pad = max(2, int((box[2] - box[0]) * 0.02))
        crop = img.crop((max(0, box[0] - pad), max(0, box[1] - pad), min(img.width, box[2] + pad), min(img.height, box[3] + pad)))
        card = rounded_card(crop, args.size)
        card_q = card.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        for d in DIRS:
            card_q.save(os.path.join(d, f"{words[i]}.png"), "PNG", optimize=True)
    print(f"✅ 已切出 {n} 张卡片 -> {DIRS[0]}")

if __name__ == "__main__":
    main()
