#!/usr/bin/env python3
"""Chromakey green screen sprites -> RGBA cutouts with despill + trim."""
import pathlib, sys
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).parent.parent
RAW = ROOT / "assets" / "raw"
OUT = ROOT / "assets" / "sprites"

def smoothstep(a, b, x):
    t = np.clip((x - a) / max(1e-6, (b - a)), 0, 1)
    return t * t * (3 - 2 * t)

def cut(src, dst, lo=14.0, hi=58.0):
    im = Image.open(src).convert("RGB")
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    key = g - np.maximum(r, b)                      # how much greener than everything else
    alpha = 1.0 - smoothstep(lo, hi, key)
    # despill: clamp green to neighbors on semi-transparent & edge areas
    spill = np.clip(g - np.maximum(r, b), 0, 255)
    g2 = g - spill * np.clip(1.4 - alpha, 0, 1) * 0.95
    # also reduce green tint softly everywhere on edges
    edge = (alpha > 0.02) & (alpha < 0.98)
    g2 = np.where(edge, np.minimum(g2, np.maximum(r, b) + 8), g2)
    out = np.stack([r, g2, b, alpha * 255.0], axis=-1)
    out = np.clip(out, 0, 255).astype(np.uint8)
    img = Image.fromarray(out, "RGBA")
    # trim transparent margins
    bbox = img.getbbox()
    if bbox:
        pad = 2
        bbox = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(img.width, bbox[2] + pad), min(img.height, bbox[3] + pad))
        img = img.crop(bbox)
    # kill tiny islands (noise) via alpha threshold + morphological cleanup
    arr = np.asarray(img).copy()
    al = arr[..., 3].astype(np.float32) / 255.0
    arr[..., 3] = (np.clip((al - 0.06) / 0.94, 0, 1) * 255).astype(np.uint8)
    img = Image.fromarray(arr, "RGBA")
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(dst, "PNG", optimize=True)
    cov = (arr[..., 3] > 30).mean()
    print(f"  {dst.name}: {img.width}x{img.height} alpha_cover={cov*100:.1f}% size={dst.stat().st_size/1024:.0f}KB")
    return img

if __name__ == "__main__":
    if len(sys.argv) > 1:
        for p in sys.argv[1:]:
            cut(pathlib.Path(p), OUT / (pathlib.Path(p).stem + ".png"))
    else:
        for p in sorted(RAW.glob("*.png")):
            cut(p, OUT / p.name)
