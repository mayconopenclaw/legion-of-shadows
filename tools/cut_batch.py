import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from cutout2 import cut, get_session
RAW = pathlib.Path(__file__).parent.parent / "assets" / "raw"
get_session()
for p in sorted(RAW.glob("*g_*.png")):
    if p.stem.endswith("_cut"): continue
    dst = p.with_name(p.stem + "_cut.png")
    cut(p, dst)
