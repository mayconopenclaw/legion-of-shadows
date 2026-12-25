#!/usr/bin/env python3
"""Build a contact sheet of cutouts over a dark background for quick review.
usage: python tools/sheet.py out.jpg class_name  (reads assets/raw/<class>_*.png cut previews or originals)
"""
import sys, pathlib, glob
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).parent.parent
RAW = ROOT / "assets" / "raw"

def load_cut(p):
    """transparent version if a *_cut.png exists, else keyed quickly via green dominance"""
    cut = p.with_name(p.stem + "_cut.png")
    if cut.exists():
        return Image.open(cut).convert("RGBA")
    im = Image.open(p).convert("RGB")
    a = np.asarray(im).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    key = g - np.maximum(r, b)
    alpha = 1.0 - np.clip((key - 12) / 28.0, 0, 1)
    g2 = np.minimum(g, np.maximum(r, b) + 4)
    out = np.clip(np.stack([r, g2, b, alpha * 255], -1), 0, 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")

def main():
    out = pathlib.Path(sys.argv[1])
    cls = sys.argv[2]
    files = sorted(RAW.glob(f"{cls}g_*.png")) + sorted(RAW.glob(f"{cls}_g_*.png"))
    seen = set(); uniq = []
    for f in files:
        if f.stem in seen or f.stem.endswith("_cut") or "preview" in f.stem: continue
        seen.add(f.stem); uniq.append(f)
    if not uniq:
        print("no files"); return
    H = 620
    tiles = []
    for f in uniq:
        im = load_cut(f)
        w = max(1, round(im.width * H / im.height))
        tiles.append((f.name, im.resize((w, H), Image.LANCZOS)))
    gap = 14
    W = sum(t.width for _, t in tiles) + gap * (len(tiles) + 1)
    sheet = Image.new("RGBA", (W, H + gap * 2), (14, 16, 28, 255))
    x = gap
    for name, t in tiles:
        sheet.alpha_composite(t, (x, gap))
        x += t.width + gap
    sheet.convert("RGB").save(out, quality=88)
    print("sheet", out, sheet.size, [n for n, _ in tiles])

main()
