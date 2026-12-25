#!/usr/bin/env python3
"""Build LEGION OF SHADOWS into a single offline HTML file."""
import pathlib, re, sys, json

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / "src"
ORDER = ["01_assets.js", "02_render.js", "09_gl.js", "03_world.js", "04_ai.js", "05_audio.js", "06_ui.js", "07_main.js", "08_touch.js"]

def build(out_path):
    tpl = (SRC / "00_head.html").read_text(encoding="utf-8")
    css = (SRC / "style.css").read_text(encoding="utf-8")
    js = "\n".join((SRC / f).read_text(encoding="utf-8") for f in ORDER)
    assets_file = ROOT / "assets" / "assets.js"
    assets = assets_file.read_text(encoding="utf-8") if assets_file.exists() else "{}"
    html = tpl.replace("{{CSS}}", css).replace("{{ASSETS_JS}}", assets).replace("{{JS}}", js)

    # Guard: single-file, offline. Allow no protocol URLs at all.
    bad = re.findall(r'https?://', html)
    if bad:
        sys.exit(f"Referência externa encontrada: {bad[:3]}")
    if re.search(r'<script[^>]+src=', html) or re.search(r'<link[^>]+href=', html):
        sys.exit("Referência externa (script/link) encontrada")
    if "{{" in html:
        sys.exit("Placeholder não substituído")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    kb = len(html.encode("utf-8")) / 1024
    print(f"OK {out_path} {kb:.0f} KB, {html.count(chr(10))} linhas")

if __name__ == "__main__":
    tag = sys.argv[1] if len(sys.argv) > 1 else None
    if tag:
        build(ROOT / "dist" / f"legion-of-shadows-{tag}.html")
    build(ROOT / "dist" / "legion-of-shadows.html")
    build(ROOT / "entrega" / "index.html")
