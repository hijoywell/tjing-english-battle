#!/usr/bin/env python3
"""
《英语大作战》3D 皮克斯级英雄立绘一键 AI 生成 + 自动去白底精抠脚本
用法 1（等本地 127.0.0.1:3425 gptfree-pool 恢复后自动生成并精抠）：
  python3 scripts/generate_3d_heroes.py
用法 2（用即梦/豆包/Midjourney 手动生成白底原图后，一键自动去白底精抠并导入游戏）：
  python3 scripts/generate_3d_heroes.py --matte /path/to/raw_nezha.png nezha
"""
import argparse, base64, json, os, sys, urllib.request
from collections import deque

try:
    import numpy as np
    from PIL import Image, ImageFilter
except ImportError:
    print("请使用含 Pillow/numpy 的 Python 运行（如 DSH 内置 python3 或 pip install pillow numpy）")
    sys.exit(1)

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "assets", "pets")
RAW_DIR = os.path.join(BASE_DIR, "assets", "raw_3d")

HERO_PROMPTS = {
    "nezha": (
        "Full-body 3D stylized game character concept art of a cool heroic sunny Chinese teenage warrior Nezha "
        "in modern guochao streetwear, facing right in a dynamic martial arts ready stance, bright cheerful determined eyes "
        "(NO dark eye circles, NO sharp teeth), wearing sleek crimson-red and white futuristic techwear jacket with golden lotus trim, "
        "modern sneakers standing on glowing solar hover wind-fire wheels, holding a radiant glowing golden universe ring, "
        "flowing red silk ribbon, Pixar and Overwatch stylized 3D render quality, crisp studio rim lighting, "
        "completely isolated on a pure solid flat white #FFFFFF background, NO shadow on floor, NO scenery, NO text"
    ),
    "wukong": (
        "Full-body 3D stylized game character concept art of a cool heroic Monkey King Wukong warrior in modern guochao streetwear style, "
        "facing left in a confident heroic battle pose, charismatic golden-furred monkey hero wearing a sleek royal sapphire-blue and gold "
        "futuristic battle vest, glowing golden headband crown, stylish sneakers, holding a luminous golden cyber energy staff across his shoulder, "
        "Pixar and Overwatch stylized 3D render quality, crisp studio rim lighting, completely isolated on a pure solid flat white #FFFFFF background, "
        "NO shadow on floor, NO scenery, NO text"
    ),
    "bunny": (
        "Full-body 3D stylized game character concept art of a cool heroic cute white Bunny speed-patrol officer in modern futuristic streetwear, "
        "facing right in a confident energetic pose, wearing a sleek mint-green and white futuristic techwear jacket, glowing amber cyber goggles on forehead, "
        "high-tech sneakers standing on a glowing neon mint hoverboard, Pixar and Overwatch stylized 3D render quality, crisp studio rim lighting, "
        "completely isolated on a pure solid flat white #FFFFFF background, NO shadow on floor, NO scenery, NO text"
    ),
}

def matte_character(src_path, dst_path, max_size=320):
    img = Image.open(src_path).convert("RGBA")
    arr = np.array(img, dtype=np.uint8)
    h, w, _ = arr.shape
    r, g, b = arr[:,:,0].astype(np.int16), arr[:,:,1].astype(np.int16), arr[:,:,2].astype(np.int16)
    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    sat = maxc - minc
    is_bg = (minc >= 232) & (sat <= 24)

    vis = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg[0, x]: vis[0, x] = True; q.append((0, x))
        if is_bg[h-1, x]: vis[h-1, x] = True; q.append((h-1, x))
    for y in range(h):
        if is_bg[y, 0] and not vis[y, 0]: vis[y, 0] = True; q.append((y, 0))
        if is_bg[y, w-1] and not vis[y, w-1]: vis[y, w-1] = True; q.append((y, w-1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy-1, cx), (cy+1, cx), (cy, cx-1), (cy, cx+1)):
            if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx] and is_bg[ny, nx]:
                vis[ny, nx] = True
                q.append((ny, nx))

    alpha = np.where(vis, 0, 255).astype(np.uint8)
    alpha_img = Image.fromarray(alpha, mode="L")
    eroded = np.array(alpha_img.filter(ImageFilter.MinFilter(3)))
    boundary = (alpha == 255) & (eroded == 0)
    fringe = np.clip((255 - minc) * 4.5, 0, 255).astype(np.uint8)
    alpha = np.where(boundary & (minc > 205) & (sat < 35), fringe, alpha)
    alpha_smooth = np.array(Image.fromarray(alpha, mode="L").filter(ImageFilter.GaussianBlur(0.6)))
    alpha = np.where(vis, 0, alpha_smooth)

    out = arr.copy()
    out[:, :, 3] = alpha
    res = Image.fromarray(out, mode="RGBA")
    bbox = res.getbbox()
    if bbox:
        pad = 6
        res = res.crop((max(0, bbox[0]-pad), max(0, bbox[1]-pad), min(w, bbox[2]+pad), min(h, bbox[3]+pad)))
    res.thumbnail((max_size, max_size), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    res.save(dst_path, "PNG", optimize=True)
    print(f"✅ 已精抠输出 {dst_path} ({res.size}, {os.path.getsize(dst_path)/1024:.1f} KB)")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--matte", nargs=2, metavar=("SRC_IMG", "HERO_ID"), help="手动导入白底原图并自动精抠，例如 --matte ~/Downloads/nezha.png nezha")
    parser.add_argument("--only", choices=list(HERO_PROMPTS.keys()), help="仅生成指定英雄")
    args = parser.parse_args()

    if args.matte:
        src, hero_id = args.matte
        matte_character(src, os.path.join(OUT_DIR, f"pet_{hero_id}.png"))
        return

    cfg_path = os.path.expanduser("~/.dsh/luozhi/settings.json")
    cfg = json.load(open(cfg_path, encoding="utf-8"))["image"]
    endpoint = cfg["endpoint"].rstrip("/") + "/images/generations"
    os.makedirs(RAW_DIR, exist_ok=True)

    targets = [args.only] if args.only else list(HERO_PROMPTS.keys())
    for hero_id in targets:
        print(f"🎨 正在生成 3D 英雄：{hero_id} ({cfg['model']}) ...")
        body = json.dumps({"model": cfg["model"], "prompt": HERO_PROMPTS[hero_id], "size": "1024x1024", "n": 1}).encode("utf-8")
        req = urllib.request.Request(
            endpoint, data=body,
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {cfg['apiKey']}"},
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=180) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        item0 = data["data"][0]
        raw_path = os.path.join(RAW_DIR, f"{hero_id}.png")
        if item0.get("b64_json"):
            with open(raw_path, "wb") as f:
                f.write(base64.b64decode(item0["b64_json"]))
        elif item0.get("url"):
            urllib.request.urlretrieve(item0["url"], raw_path)
        matte_character(raw_path, os.path.join(OUT_DIR, f"pet_{hero_id}.png"))

if __name__ == "__main__":
    main()
