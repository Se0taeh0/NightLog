"""Refine registered feet only. Run after detection or on existing v2 JSON."""
from collections import defaultdict
import csv
import json
from pathlib import Path
import sys
from time import perf_counter

import cv2
import numpy as np

from run import ROOT, iou, samples


def load_sam():
    import torch
    from ultralytics import SAM
    torch.set_num_threads(4)
    return SAM(str(ROOT / "mobile_sam.pt"))


def representatives(data):
    # Prefer the frame closest to the track median, breaking near ties by confidence.
    selected = defaultdict(list)
    for reg in data["registered"]:
        choices = []
        for i in reg["hits"]:
            obj = next(o for o in data["frames"][i] if o["id"] == reg["id"])
            choices.append((iou(reg["b"], obj["b"]) + .2*obj["s"], i, obj))
        for _, i, obj in sorted(choices, reverse=True)[:3]:
            selected[i].append((reg, obj))
    return selected


def crops(video, data):
    selected = representatives(data)
    for i, image in enumerate(samples(video, len(data["frames"]))):
        h, w = image.shape[:2]
        for reg, obj in selected.get(i, []):
            x, y, r, b = np.rint(np.array(obj["b"])*[w,h,w,h]).astype(int)
            pad = max(8, round(max(r-x, b-y)*.35))
            left, top = max(0, x-pad), max(0, y-pad)
            crop = image[top:b+pad, left:r+pad].copy()
            box = [int(x-left), int(y-top), int(r-left), int(b-top)]
            yield reg, i, crop, box, np.array([left, top]), np.array([w, h])


def segment(model, image, box):
    try:
        result = model.predict(image, bboxes=[box], device="cpu", verbose=False)[0]
        if result.masks is not None and len(result.masks):
            mask = result.masks.data[0].cpu().numpy().astype(bool)
            if mask.shape == image.shape[:2]:
                return mask
    except (RuntimeError, ValueError, cv2.error) as exc:
        print("Mask unavailable", exc, file=sys.stderr)
    return np.zeros(image.shape[:2], dtype=bool)

def candidate(mask, box, offset, size, reg):
    x, y, r, b = box
    inside = mask[y:b, x:r].sum()
    coverage = inside / ((b-y)*(r-x))
    if not mask.any():
        return None, coverage, "empty"
    ys, xs = np.where(mask)
    bottom = ys.max()+1
    band = xs[ys >= bottom - np.ceil(.05*(bottom-ys.min()))]
    point = np.array([(band.min()+band.max()+1)/2, bottom])
    foot = [round(float(v), 4) for v in (point+offset)/size]
    if coverage < .20:
        return foot, coverage, "small"
    if inside < .80*mask.sum():
        return foot, coverage, "spill"
    if not -.10 <= (bottom-b)/(b-y) <= .06:
        return foot, coverage, "height"
    if bottom >= mask.shape[0] or reg["b"][3] > .995:
        return foot, coverage, "clipped"
    if not x <= point[0] <= r:
        return foot, coverage, "side"
    # A solid block at the base often includes another object or background.
    base = mask[max(0, bottom-round(.15*(b-y))):bottom, x:r]
    if reg["c"] == "table" and r-x > 3*(b-y):
        return foot, coverage, "top"
    if coverage >= .70 and base.mean() > .30:
        return foot, coverage, "solid"
    if not .05 <= base.mean() <= (.33 if reg["c"] == "table" else .55):
        return foot, coverage, "base"
    return foot, coverage, "mask"


def panel(reg, i, crop, mask, box, offset, size, foot, coverage, reason):
    # Cyan overlay, white box, yellow cross = box, magenta circle = candidate.
    view = crop.copy()
    view[mask] = .6*view[mask] + .4*np.array([255,210,0])
    scale = 230/max(view.shape[:2])
    view = cv2.resize(view, None, fx=scale, fy=scale)
    def pixel(p):
        return tuple(np.rint((np.array(p)*size-offset)*scale).astype(int))
    a, b, c, d = np.rint(np.array(box)*scale).astype(int)
    cv2.rectangle(view,(a,b),(c,d),(230,230,230),1)
    cv2.drawMarker(view, pixel(reg["foot_box"]), (0,230,255), cv2.MARKER_CROSS, 16, 2)
    if foot is not None:
        cv2.circle(view,pixel(foot),6,(240,45,255),2)
    cell = np.full((264,244,3), 22, np.uint8)
    h,w = view.shape[:2]
    x, y = (244-w)//2, 29+(230-h)//2
    cell[y:y+h,x:x+w] = view
    label = f"{reg['id']} f{i} {coverage:.0%} {reason}"
    cv2.putText(cell,label,(6,19),0,.47,(255,255,255),1,cv2.LINE_AA)
    return cell


def sheet(cells, path):
    cols = min(5, len(cells)) if len(cells)>8 else min(4,len(cells))
    cells.extend(np.zeros_like(cells[0]) for _ in range((-len(cells))%cols))
    image = np.vstack([np.hstack(cells[i:i+cols]) for i in range(0,len(cells),cols)])
    cv2.imencode(".jpg", image)[1].tofile(str(path))

def decide(reg, records, data):
    if not reg["static"]:
        # Overlapping chairs can change box width while the bottom stays level.
        feet = [o["foot"] for i in reg["hits"] for o in data["frames"][i] if o["id"] == reg["id"]]
        span = np.ptp(feet, axis=0) / np.subtract(reg["b"][2:], reg["b"][:2])
        if span[0] > .5 or span[1] > .10:
            return None, "moving"
    if reg["b"][0] < .005 or reg["b"][2] > .995:
        return None, "clipped"
    valid = [entry[0] for entry in records if entry[2] == "mask"]
    if len(valid) < 2:
        return None, next(row[2] for row in records if row[2] != "mask")
    # Use a consensus of at least two samples. Reject camera motion or occlusion.
    points = np.array(valid)
    extent = np.subtract(reg["b"][2:], reg["b"][:2])
    med = np.median(points, axis=0)
    close = (np.abs(points-med) <= extent*[.15, .07]).all(axis=1)
    if close.sum() < 2:
        return None, "jitter"
    if np.any(np.abs(med-reg["foot_box"]) > extent*[.45, .12]):
        return None, "drift"
    return [round(float(v), 4) for v in med], "mask"


def movement(reg, size, geo):
    a, b = np.array(reg["foot_box"]), np.array(reg["foot"])
    px = np.linalg.norm((a-b)*size)
    if geo.get("quality") not in ("usable", "good"):
        return px, "", ""
    def ground(p):
        q = np.array(geo["H_img2ground"]) @ np.append(p, 1.)
        if abs(q[2]) < 1e-9:
            raise ValueError("Point on projective horizon")
        return q[:2]/q[2]
    poly = np.array(geo["ground_poly"], dtype=np.float32)
    inside = all(cv2.pointPolygonTest(poly, tuple(p), False) >= 0 for p in (a,b))
    return px, round(float(100*np.linalg.norm(ground(a)-ground(b))), 3), inside


def refine(video, data, model, report=None):
    rows = defaultdict(list)
    for reg, i, crop, box, offset, size in crops(video, data):
        mask = segment(model, crop, box)
        f, coverage, reason = candidate(mask, box, offset, size, reg)
        rows[reg["id"]].append((f, coverage, reason, i, crop, mask, box, offset, size))
    cells, metrics = [], []
    geo_path = video.with_suffix(".geo.json")
    geo = json.loads(geo_path.read_text(encoding="utf-8-sig")) if report and geo_path.exists() else {}
    for reg in data["registered"]:
        records = rows[reg["id"]]
        reg.setdefault("foot_box", reg["foot"])
        foot, reason = decide(reg, records, data)
        reg["foot_src"] = "mask" if foot else "box"
        reg["foot"] = foot or reg["foot_box"]
        if report:
            # Show the candidate closest to the median, or a rejected sample.
            ref = foot or reg["foot_box"]
            f, coverage, _, i, crop, mask, box, offset, size = min(
                records, key=lambda r: (r[2] != reason, np.linalg.norm(np.subtract(r[0] or ref, ref))))
            cells.append(panel(reg, i, crop, mask, box, offset, size, foot or f, coverage, reason))
            px, cm, inside = movement(reg, size, geo)
            metrics.append([video.stem, reg["id"], reg["c"], reg["foot_src"], reason,
                            *reg["foot_box"], *reg["foot"], round(float(px), 3), cm, inside, i])
    if cells:
        sheet(cells, report / (video.stem+"_foot.jpg"))
    return metrics

def write_metrics(report, metrics):
    with (report / "foot.csv").open("w", newline="", encoding="utf-8-sig") as out:
        writer = csv.writer(out)
        writer.writerow(["video", "id", "class", "source", "reason", "box_x", "box_y",
                         "foot_x", "foot_y", "px", "cm", "inside_ground", "preview_frame"])
        writer.writerows(metrics)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", type=Path)
    parser.add_argument("videos", nargs="+", type=Path)
    args = parser.parse_args()
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
    model = load_sam()
    metrics = []
    for video in args.videos:
        start = perf_counter()
        path = video.with_suffix(".det.json")
        data = json.loads(path.read_text(encoding="utf-8"))
        metrics.extend(refine(video, data, model, args.report))
        path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        print(video.stem, round(perf_counter()-start, 2), "seconds", flush=True)
    if args.report:
        write_metrics(args.report, metrics)

