#!/usr/bin/env python3
"""Pack sprite PNGs + key art into assets/assets.js (base64 data URIs)."""
import base64, io, json, pathlib, sys
from PIL import Image

ROOT = pathlib.Path(__file__).parent.parent
SPR = ROOT / "assets" / "sprites"
OUT = ROOT / "assets" / "assets.js"

def png_uri(im, max_h, q=84):
    if im.height > max_h:
        w = max(1, round(im.width * max_h / im.height))
        im = im.resize((w, max_h), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "WebP", quality=q, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode(), len(buf.getvalue())

def jpg_uri(im, max_w, q=76):
    if im.width > max_w:
        h = round(im.height * max_w / im.width)
        im = im.resize((max_w, h), Image.LANCZOS)
    im = im.convert("RGB")
    buf = io.BytesIO()
    im.save(buf, "WebP", quality=q, method=6)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode(), len(buf.getvalue())

def main():
    sprites = {}
    total = 0
    for p in sorted(SPR.glob("*.png")):
        im = Image.open(p).convert("RGBA")
        uh = 640 if p.stem == "boss" else 500
        uri, n = png_uri(im, uh)
        sprites[p.stem] = {"src": uri}
        total += n
        print(f"  sprite {p.stem}: {im.width}x{im.height} -> {n/1024:.0f} KB")
    pack = {"sprites": sprites}
    ka = ROOT / "assets" / "keyart.jpg"
    if ka.exists():
        im = Image.open(ka).convert("RGB")
        uri, n = jpg_uri(im, 1280, 74)
        pack["keyart"] = uri
        total += n
        print(f"  keyart: {n/1024:.0f} KB")
    OUT.write_text("window.__LS_ASSETS__ = " + json.dumps(pack) + ";\n", encoding="utf-8")
    print(f"assets.js: {OUT.stat().st_size/1024:.0f} KB (raw {total/1024:.0f} KB)")

if __name__ == "__main__":
    main()
