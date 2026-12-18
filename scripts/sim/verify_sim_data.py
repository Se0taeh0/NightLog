"""Validate rendered simulation assets with Python + Pillow (no Blender required)."""
import json
import math
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / "web/sim"
IDS = ["wet_night", "night_clear", "day_high", "late_mono", "close_edge",
       "scenario_ok", "scenario_block", "scenario_occluded"]


def transform(matrix, point):
    x, y = point
    a, b, w = (p*x + q*y + r for p,q,r in matrix)
    return a/w, b/w


def verify(scene):
    name = scene["id"]
    scenario = name.startswith("scenario_")
    assert scene["group"] == ("scenario" if scenario else "view")
    assert scene["image"] == f"assets/{name}.jpg"
    assert scene["grayscale"] == (name == "late_mono")
    path = ROOT / scene["image"]
    with Image.open(path) as im:
        im.load()
        assert im.format == "JPEG" and im.size == (scene["width"], scene["height"])
        assert im.mode == ("L" if scene["grayscale"] else "RGB")
    assert scene["default_permit_m"] == 1.5 and scene["default_walk_m"] == 2.32
    assert scene["eval_bounds_m"] == dict(xmin=-2.8,xmax=2.8,ymin=0,ymax=3)
    forward, inverse = scene["H_ground2img"], scene["H_img2ground"]
    corners = [(-2.8,0),(2.8,0),(2.8,3),(-2.8,3)]
    polygon = scene["ground_poly_img"]
    assert 3 <= len(polygon) <= 8
    for u,v in polygon:
        assert 0 <= u <= 1 and 0 <= v <= 1
        x,y = transform(inverse,(u,v))
        assert -2.80001 <= x <= 2.80001 and -.00001 <= y <= 3.00001
        assert min(u,1-u,v,1-v,abs(abs(x)-2.8),abs(y),abs(3-y)) < 1e-5
    for xy in corners:
        uv = transform(forward, xy)
        if all(0 <= value <= 1 for value in uv):
            assert min(math.dist(uv, p) for p in polygon) < 1e-5
    grid = [(i*.7,j*.5) for i in range(-4,5) for j in range(7)]
    errors = [math.dist(p, transform(inverse,transform(forward,p))) for p in grid]
    assert all(e < 1e-5 for e in errors)
    items = scene["items"]
    assert [it["id"] for it in items] == list(range(1,9))
    feet = []
    for it in items:
        assert it["kind"] == ("table" if it["id"] in (2,6) else "chair")
        x,y = it["x_m"], it["y_m"]
        assert -2.8 <= x <= 2.8 and 0 <= y <= 3
        assert math.isfinite(it["angle_rad"])
        assert it["occluded"] is (name == "scenario_occluded" and it["id"] in (1,3))
        u,v = it["gt_foot"]
        left,top,right,bottom = it["gt_box"]
        assert 0 <= left < u < right <= 1 and 0 <= top < v < bottom <= 1
        feet.append(math.dist(transform(inverse,(u,v)),(x,y)))
        assert feet[-1] < .002 and math.dist(transform(forward,(x,y)),(u,v)) < 1e-5
    if name == "scenario_ok":
        assert max(it["y_m"] for it in items) <= 1.28
    if name == "scenario_block":
        ys = [it["y_m"] for it in items if it["kind"] == "chair"]
        assert sum(2.40 <= y <= 2.62 for y in ys) == 2
        assert sum(1.75 <= y <= 1.95 for y in ys) == 2
    print(f"{name:20} {path.stat().st_size} B  roundtrip={100*max(errors):.4e} cm  foot={100*max(feet):.4e} cm")


def main():
    data = json.loads((ROOT / "scenes.json").read_text(encoding="utf8"))
    assert data["version"] == 1 and data["default_scene"] == IDS[0]
    scenes = data["scenes"]
    assert [s["id"] for s in scenes] == IDS
    assert {p.name for p in (ROOT / "assets").iterdir()} == {n+".jpg" for n in IDS}
    base = scenes[0]
    assert base["camera"] == dict(pos_m=[-4.3,6.22,5.7], height_m=5.7, lens_mm=32)
    for s in scenes:
        if s["id"].startswith("scenario_"):
            for key in ("camera","width","height","H_ground2img","H_img2ground"):
                assert s[key] == base[key]
        if s["id"] not in ("scenario_ok","scenario_block"):
            for a,b in zip(s["items"], base["items"]):
                assert all(a[k] == b[k] for k in ("x_m","y_m","angle_rad"))
        verify(s)
    print("PASS: 8 scenes, 504 grid points, 64 items")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O to enable assertions")
    main()

