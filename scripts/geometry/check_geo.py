"""Run with plain Python 3.11. Validate files independently of the model and generator."""

import json
import math
import sys
from pathlib import Path

MEDIA = Path(__file__).resolve().parents[2] / "web/media"


def require(test, message):
    if not test:
        raise ValueError(message)


def number(n):
    return type(n) in (float, int) and math.isfinite(n)


def coord(p, count=2):
    return isinstance(p, list) and len(p) == count and all(map(number, p))


def closed(points):
    return list(zip(points, points[1:] + points[:1]))


def cross(a, b, p):
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])


def project(h, p):
    x, y, w = (sum(i * j for i, j in zip(row, (*p, 1))) for row in h)
    require(abs(w) > 1e-10, "point at infinity")
    return x / w, y / w


def validate(data, name):
    # The UI's synthetic projection has no point cloud, weights or surveyed
    # walkway. It must still meet the shape, inverse and containment checks.
    synthetic = name.startswith("_mock")
    require(data["video"] == name and data["version"] == 1, "name/version")
    f = data["frame"]
    require(
        all(type(f[k]) == int and f[k] > 0 for k in ("w", "h")) and number(f["t"]) and f["t"] >= 0,
        "frame",
    )
    require(data["quality"] in ("good", "usable", "poor"), "quality")
    require(isinstance(data["notes"], str), "notes")
    s, fit = data["scale"], data["ground_fit"]
    require(
        s["method"] in ("model-metric", "reference")
        and number(s["uncertainty_pct"])
        and s["uncertainty_pct"] >= 0,
        "scale",
    )
    require(
        all(
            isinstance(field, str) and (field.strip() or synthetic)
            for field in [s["reference"], *(data["model"][k] for k in ("name", "license", "url"))]
        ),
        "source",
    )
    require(
        type(fit["n_points"]) == int
        and fit["n_points"] >= int(not synthetic)
        and number(fit["inlier_ratio"])
        and 0 <= fit["inlier_ratio"] <= 1
        and number(fit["rms_cm"])
        and fit["rms_cm"] >= 0,
        "ground_fit",
    )
    h, g = data["H_img2ground"], data["H_ground2img"]
    for matrix in (h, g):
        require(len(matrix) == 3 and all(coord(row, 3) for row in matrix), "matrix shape")
    for a, b in ((h, g), (g, h)):
        prod = [[sum(i * j for i, j in zip(row, col)) for col in zip(*b)] for row in a]
        scale = prod[2][2]
        require(
            abs(scale) > 1e-10
            and max(abs(prod[i][j] / scale - int(i == j)) for i in range(3) for j in range(3))
            < 1e-7,
            "inverse matrices",
        )
    require(math.dist(project(h, (0.5, 1)), (0, 0)) < 1e-5, "origin")
    z, poly = data["zone"], data["ground_poly"]
    require(
        len(poly) >= 3 and all(coord(p) and all(0 <= v <= 1 for v in p) for p in poly),
        "ground_poly range",
    )
    # Convex ground footprints let vertex checks cover the entire projected zone.
    require(
        all(cross(a, b, p) >= -1e-10 for a, b in closed(poly) for p in poly)
        and sum(cross(a, b, (0, 0)) for a, b in closed(poly)) > 1e-6,
        "ground_poly convexity",
    )
    require(min(sum(i * j for i, j in zip(h[2], (*p, 1))) for p in poly) > 0, "horizon")
    q, l = z["polygon_m"], z["walk_line_m"]
    require(len(q) == 4 and len(l) == 2 and all(map(coord, q + l)), "zone/line")
    require(
        z["source"] in ("scene-edge", "manual")
        and z["store_side"] in ("near", "far", "left", "right")
        and isinstance(z["basis"], str)
        and z["basis"],
        "basis",
    )
    depth, walk = z["assumed_depth_m"], z["assumed_walk_clear_m"]
    require(all(number(v) and v > 0 for v in (depth, walk)), "assumptions")
    require(
        all(cross(a, b, p) <= 0 for a, b in closed(q) for p in q)
        and cross(q[0], q[1], q[2]) < -1e-5,
        "clockwise zone",
    )
    front = math.dist(q[0], q[1])
    dx, dy = (q[1][0] - q[0][0]) / front, (q[1][1] - q[0][1]) / front
    for i in (0, 1):
        for target, offset in [(q[3 - i], depth), (l[i], depth + walk)]:
            if synthetic and offset > depth:
                continue
            expected = (q[i][0] + dy * offset, q[i][1] - dx * offset)
            # Rounding the two frontage points can rotate a short line.
            require(math.dist(target, expected) < 0.002 * (1 + offset / front), "depth/walk")
    ext = data["bev_extent_m"]
    require(
        coord(ext, 4) and all(ext[0] <= x <= ext[2] and ext[1] <= y <= ext[3] for x, y in q + l),
        "BEV extent",
    )
    for v in q:
        p = project(g, v)
        require(all(cross(a, b, p) >= -1e-9 for a, b in closed(poly)), f"zone outside floor at {p}")
    tests = poly + [project(g, v) for v in q]
    err = max(math.dist(p, project(g, project(h, p))) for p in tests)
    require(err < 1e-7, "round trip")
    return err


if __name__ == "__main__":
    failed = False
    names = {p.stem for p in MEDIA.glob("*.mp4")} | {p.name[:-9] for p in MEDIA.glob("*.geo.json")}
    require(names, "no videos or geometry")
    for name in sorted(names):
        try:
            data = json.loads((MEDIA / f"{name}.geo.json").read_text(encoding="utf-8"))
            error = validate(data, name)
            print(f"{name:12} {data['quality']:7} round trip {error:.3g}")
        except (OSError, ValueError, TypeError, KeyError, IndexError) as exc:
            failed = True
            print(f"{name}: FAIL {exc}", file=sys.stderr)
    sys.exit(int(failed))
