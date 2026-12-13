#!/usr/bin/env python3
"""
色键抠图（Chroma Key）—— 专为「纯绿/纯洋红摄影棚背景」的 AI 立绘设计
用法：
  python3 scripts/chroma_key.py /tmp/hero_nezha_g.png assets/pets/pet_nezha.png green
  python3 scripts/chroma_key.py /tmp/hero_bunny_m.png assets/pets/pet_bunny.png magenta
"""
import sys, os
import numpy as np
from PIL import Image, ImageFilter

KEYS = {"green": (120.0, 0.30), "magenta": (300.0, 0.30), "blue": (220.0, 0.30)}

def chroma_key(src, dst, key="green", max_size=520, hue_tol=28.0, sat_min=0.22, val_min=0.12):
    img = Image.open(src).convert("RGB")
    arr = np.asarray(img, dtype=np.float32) / 255.0
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    diff = mx - mn
    sat = np.where(mx > 1e-6, diff / np.maximum(mx, 1e-6), 0.0)
    val = mx

    # Hue (0-360)
    hue = np.zeros_like(mx)
    mask = diff > 1e-6
    idx = mask & (mx == r)
    hue[idx] = (60.0 * ((g[idx] - b[idx]) / diff[idx])) % 360.0
    idx = mask & (mx == g) & (mx != r)
    hue[idx] = 60.0 * ((b[idx] - r[idx]) / diff[idx]) + 120.0
    idx = mask & (mx == b) & (mx != r) & (mx != g)
    hue[idx] = 60.0 * ((r[idx] - g[idx]) / diff[idx]) + 240.0

    key_hue, key_sat = KEYS.get(key, (120.0, 0.30))

    # 自动检测背景主色相（取四周 5% 边缘像素的中位数），避免提示词色偏导致抠不干净
    m = max(4, int(min(h, w) * 0.05))
    ring = np.concatenate([
        arr[:m].reshape(-1, 3), arr[-m:].reshape(-1, 3),
        arr[:, :m].reshape(-1, 3), arr[:, -m:].reshape(-1, 3)
    ])
    rm, gm, bm = ring[:, 0], ring[:, 1], ring[:, 2]
    rmx = np.maximum(np.maximum(rm, gm), bm)
    rmn = np.minimum(np.minimum(rm, gm), bm)
    rdiff = rmx - rmn
    rsat = np.where(rmx > 1e-6, rdiff / np.maximum(rmx, 1e-6), 0)
    rhue = np.zeros_like(rmx)
    rr = rmx == rm
    rhue[rr] = (60.0 * ((gm[rr] - bm[rr]) / np.maximum(rdiff[rr], 1e-6))) % 360.0
    gg = (rmx == gm) & ~rr
    rhue[gg] = 60.0 * ((bm[gg] - rm[gg]) / np.maximum(rdiff[gg], 1e-6)) + 120.0
    bb = (rmx == bm) & ~rr & ~gg
    rhue[bb] = 60.0 * ((rm[bb] - gm[bb]) / np.maximum(rdiff[bb], 1e-6)) + 240.0
    valid = rsat > 0.15
    if valid.sum() > 50:
        detected = float(np.median(rhue[valid]))
        d = abs(detected - key_hue)
        d = min(d, 360.0 - d)
        if d > 35:
            print(f"ℹ️ 检测到背景色相 {detected:.0f}°（与 {key}={key_hue:.0f}° 偏差较大），自动采用检测值")
            key_hue = detected

    dh = np.abs(hue - key_hue)
    dh = np.minimum(dh, 360.0 - dh)

    # 背景主色（RGB 中位数），用于「颜色距离」二次判定，保护被背景染色影响的白色毛发/衣服
    key_rgb = np.median(ring, axis=0)
    dist = np.sqrt(((arr - key_rgb) ** 2).sum(axis=2))

    # 背景判定：色相接近 key + 饱和度足够 + 颜色距离接近背景主色（阴影/渐变也覆盖）
    alpha = np.ones_like(mx, dtype=np.float32)
    bg_hard = (dh < hue_tol) & (sat > sat_min) & (val > val_min) & (dist < 0.42)
    alpha[bg_hard] = 0.0

    # 边缘过渡带：色相仍接近 key 但颜色距离偏远 → 半透明
    edge = (dh < hue_tol + 14) & (sat > sat_min * 0.7) & (val > val_min) & ~bg_hard
    alpha[edge] = np.clip((dist[edge] - 0.30) / 0.18, 0, 1)

    # 地面阴影带：图片底部 18% 区域内，色相仍接近 key 的低饱和像素一律判为背景
    bottom = np.zeros_like(alpha, dtype=bool)
    bottom[int(h * 0.82):, :] = True
    floor_bg = bottom & (dh < hue_tol + 20) & (dist < 0.62)
    alpha[floor_bg] = 0.0

    # 去除小噪点 + 轻微羽化
    a_img = Image.fromarray((alpha * 255).astype(np.uint8), mode="L")
    a_img = a_img.filter(ImageFilter.MedianFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    alpha = np.asarray(a_img, dtype=np.float32) / 255.0

    # 去溢色（despill）
    if key == "green":
        g2 = np.minimum(g, np.maximum(r, b))
        arr[..., 1] = np.where(alpha > 0, g2, g)
    elif key == "magenta":
        r2 = np.minimum(r, np.maximum(g, b))
        b2 = np.minimum(b, np.maximum(g, r))
        arr[..., 0] = np.where(alpha > 0, r2, r)
        arr[..., 2] = np.where(alpha > 0, b2, b)

    out = np.dstack([np.clip(arr, 0, 1), alpha])
    res = Image.fromarray((out * 255).astype(np.uint8), mode="RGBA")
    bbox = res.getbbox()
    if bbox:
        pad = 6
        res = res.crop((max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(w, bbox[2] + pad), min(h, bbox[3] + pad)))
    res.thumbnail((max_size, max_size), Image.LANCZOS)
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    res.save(dst, "PNG", optimize=True)
    print(f"✅ 色键抠图完成 {dst} {res.size} {os.path.getsize(dst)/1024:.1f} KB")

if __name__ == "__main__":
    chroma_key(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "green")
