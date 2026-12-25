#!/usr/bin/env python3
"""Rembg + chroma key fusion for sprites generated on green screens.
usage: python tools/cutout2.py src.png [dst.png] [--preview]
"""
import sys, pathlib
import numpy as np
from PIL import Image
from rembg import remove, new_session

ROOT = pathlib.Path(__file__).parent.parent
OUT = ROOT / "assets" / "sprites"
_session = None

def smoothstep(a, b, x):
    t = np.clip((x - a) / max(1e-6, (b - a)), 0, 1)
    return t * t * (3 - 2 * t)

def get_session():
    global _session
    if _session is None:
        _session = new_session("u2net")
    return _session

def cut(src, dst=None, preview=False):
    src = pathlib.Path(src)
    im = Image.open(src).convert("RGB")
    bg = remove(im, session=get_session()).convert("RGBA")   # u2net matte
    a = np.asarray(im).astype(np.float32)
    ra = np.asarray(bg).astype(np.float32)[..., 3] / 255.0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]

    # green dominance key (handles gradient green screens)
    key = g - np.maximum(r, b)
    k_alpha = 1.0 - smoothstep(12.0, 40.0, key)

    alpha = np.clip(ra * np.interp(k_alpha, [0, 1], [0.0, 1.0]) * 1.0, 0, 1)
    # fill semi-transparent interior holes produced by key inside solid silhouette (use rembg alpha as ceiling)
    alpha = np.minimum(alpha, ra)
    # conservative: keep rembg alpha where key is clearly not background (dark pixels)
    dark = (np.maximum(np.maximum(r, g), b) < 40)
    alpha = np.where(dark & (ra > 0.5), ra, alpha)

    # despill: pull green down to neighbours, strongest where alpha is partial
    spill = np.clip(g - np.maximum(r, b), 0, 255)
    w = np.clip(1.15 - alpha, 0, 1) * 0.92 + 0.08
    g2 = g - spill * w
    g2 = np.minimum(g2, np.maximum(r, b) + 4)
    g2 = np.where(spill > 6, g2, g)

    # light edge erode to kill halo
    out = np.stack([r, g2, b, alpha * 255.0], axis=-1)
    out = np.clip(out, 0, 255).astype(np.uint8)
    img = Image.fromarray(out, "RGBA")
    bbox = img.getbbox()
    if bbox:
        pad = 4
        bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad),
                min(img.width, bbox[2] + pad), min(img.height, bbox[3] + pad))
        img = img.crop(bbox)
    if dst:
        dst = pathlib.Path(dst)
        dst.parent.mkdir(parents=True, exist_ok=True)
        img.save(dst, "PNG", optimize=True)
        print(f"saved {dst} {img.width}x{img.height} {dst.stat().st_size/1024:.0f}KB")
    if preview:
        pv = Image.new("RGBA", img.size, (16, 18, 30, 255))
        pv.alpha_composite(img)
        p = pathlib.Path(str(dst) + ".preview.jpg") if dst else src.with_suffix(".preview.jpg")
        pv.convert("RGB").save(p, quality=88)
        print("preview", p)
    return img

if __name__ == "__main__":
    args = [x for x in sys.argv[1:] if not x.startswith("--")]
    preview = "--preview" in sys.argv
    if len(args) == 1:
        cut(args[0], OUT / (pathlib.Path(args[0]).stem + ".png"), preview)
    elif len(args) >= 2:
        cut(args[0], args[1], preview)
