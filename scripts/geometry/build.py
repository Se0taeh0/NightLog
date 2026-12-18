"""Fit geometry from the cached point clouds, then validate before publication."""

import json
import sys
from pathlib import Path

import numpy as np
from check_geo import validate
from draw import draw
from frames import MEDIA, NAMES
from plane import camera, fit, project, sample, unit, vertical
from scenes import SCENES


def build(name):
    scene = SCENES[name]
    with np.load(Path(sys.prefix) / "clouds" / f"{name}.npz") as cloud:
        K = cloud["K"].astype(float)
        wh = np.array([int(cloud["w"]), int(cloud["h"])])
        t = float(cloud["t"])
        points = sample(cloud, scene.regions)
    n, d = fit(points)
    if scene.stairs:
        # Steps produce a spurious sloping plane and sometimes a horizon below
        # the threshold. For poor-only diagnostics constrain the normal and
        # use one-point RANSAC on plane offset. Never enable this in playback.
        if not scene.poor:
            raise ValueError("staircase requires fallback")
        n = np.array([0.0, 1.0, 0.0])
        heights = np.sort(points @ n)
        counts = np.searchsorted(heights, heights + 0.06) - np.searchsorted(heights, heights - 0.06)
        d = heights[counts.argmax()]
    bottom, top, ref = scene.vertical
    measured = vertical(K, n, d, wh, bottom, top)
    if not np.isfinite(measured) or measured <= 0:
        raise ValueError(f"{name}: reference outside the visible plane")
    scale = ref / measured
    print(
        name,
        "n",
        n.round(3),
        "height",
        round(d, 3),
        "reference",
        round(measured, 3),
        "scale",
        round(scale, 3),
    )
    g = camera(K, n, d * scale)
    h = np.linalg.inv(g)
    domain = (np.array(scene.domain) / wh).round(4)
    a, b = project(h, np.array(scene.front) / wh)
    outward = unit(b - a)[::-1] * [1, -1]
    depth, walk = scene.depth, 2.0
    polygon = np.array([a, b, b + depth * outward, a + depth * outward])
    line = polygon[[3, 2]] + walk * outward
    print(
        "zone pixels",
        np.rint(project(g, polygon) * wh).astype(int).tolist(),
        "walk pixels",
        np.rint(project(g, line) * wh).astype(int).tolist(),
    )
    area = np.vstack((polygon, line))
    extent = np.r_[np.floor(area.min(0) * 2 - 1), np.ceil(area.max(0) * 2 + 1)] / 2
    residuals = points @ n - d
    inliers = residuals[np.abs(residuals) < 0.06]
    ratio = len(inliers) / len(points)
    rms = float(np.sqrt(np.mean(inliers**2)) * 100 * scale)
    quality = "poor" if scene.poor or ratio < 0.45 or rms > 6 else "usable"
    print(
        "support",
        len(points),
        round(ratio, 3),
        "rms",
        round(rms, 3),
        "width",
        round(np.linalg.norm(b - a), 3),
    )
    return {
        "version": 1,
        "video": name,
        "frame": {"w": int(wh[0]), "h": int(wh[1]), "t": t},
        "H_img2ground": h.round(12).tolist(),
        "H_ground2img": g.round(12).tolist(),
        "scale": {
            "method": "reference",
            "reference": scene.reference,
            "uncertainty_pct": 50 if quality == "poor" else 25,
        },
        "ground_fit": {
            "n_points": len(points),
            "inlier_ratio": round(ratio, 4),
            "rms_cm": round(rms, 3),
        },
        "ground_poly": domain.tolist(),
        "zone": {
            "polygon_m": polygon.round(3).tolist(),
            "walk_line_m": line.round(3).tolist(),
            "store_side": ("right" if outward[0] < 0 else "left")
            if abs(outward[0]) > abs(outward[1])
            else "far",
            "source": "manual",
            "basis": f"{scene.basis} 두 점을 수동 지정하고 바깥으로 {depth}m 영업 구역과 추가 2m 보행 폭 가정.",
            "assumed_depth_m": depth,
            "assumed_walk_clear_m": walk,
        },
        "bev_extent_m": extent.tolist(),
        "model": {
            "name": "microsoft/moge-2-vits-normal",
            "license": "CC BY-NC-SA 4.0",
            "url": "https://huggingface.co/microsoft/moge-2-vits-normal",
        },
        "quality": quality,
        "notes": scene.note + " 축척 및 불확실성은 실측 없는 추정.",
    }


if __name__ == "__main__":
    for name in sys.argv[1:] or NAMES:
        data = build(name)
        validate(data, name)
        draw(data)
        (MEDIA / f"{name}.geo.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8"
        )
