#!/usr/bin/env python3
"""
4×4 AI 儿童绘本网格图一键自动切图工具（1 张 AI 图 = 16 张全身可爱绘本图卡！）
用法示例：
  在即梦 AI / 豆包 / Midjourney 用 4×4 网格提示词生成一张 1024×1024 的 16 只全身动物图，
  运行下面命令即可自动精准裁切、优化压缩并导入 assets/pics/<word>.png（零改代码直接生效！）：

  python3 scripts/slice_ai_grid.py --img ~/Downloads/animals_4x4.png \
    --words cat,dog,rabbit,tiger,elephant,giraffe,monkey,cow,pig,sheep,horse,rooster,duck,penguin,owl,flamingo
"""
import argparse, os
from PIL import Image

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "assets", "pics")

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--img", required=True, help="4x4 网格原图路径")
    p.add_argument("--words", required=True, help="按从左到右、从上到下顺序的 16 个英文单词（逗号分隔）")
    p.add_argument("--cols", type=int, default=4)
    p.add_argument("--rows", type=int, default=4)
    p.add_argument("--trim", type=int, default=8, help="每格四周裁掉的边缘像素，去除网格缝隙")
    args = p.parse_args()

    words = [w.strip().lower() for w in args.words.split(",") if w.strip()]
    img = Image.open(args.img).convert("RGBA")
    W, H = img.size
    cw, ch = W // args.cols, H // args.rows
    os.makedirs(OUT_DIR, exist_ok=True)

    for idx, word in enumerate(words):
        if idx >= args.cols * args.rows:
            break
        r, c = divmod(idx, args.cols)
        box = (c * cw + args.trim, r * ch + args.trim, (c + 1) * cw - args.trim, (r + 1) * ch - args.trim)
        tile = img.crop(box).resize((200, 200), Image.LANCZOS)
        tile_q = tile.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        dst = os.path.join(OUT_DIR, f"{word}.png")
        tile_q.save(dst, "PNG", optimize=True)
        print(f"✅ 切图完成: {word}.png ({os.path.getsize(dst)/1024:.1f} KB)")

if __name__ == "__main__":
    main()
