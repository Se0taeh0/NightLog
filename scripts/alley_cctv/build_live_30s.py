"""Run real YOLOv8l-worldv2 + ByteTrack+EMA on the 30.79s 24fps MiniMax H3 v2 alley video.

Generates NightLog/web/media/alley_live_30s.{mp4,det.json,json,geo.json} (247 keyframes
at stride=3 of 739 frames -> exact 8fps) and prints a full Geo.judge timeline audit.
"""
import json
import math
import shutil
import time
from pathlib import Path
from statistics import median

import cv2
import numpy as np
from ultralytics import YOLOWorld

ROOT = Path(__file__).resolve().parents[3]
MEDIA = ROOT / "NightLog/web/media"
SRC_DIR = ROOT / "orchestration/reports/전봇대_골목시안/minimax_30s"
SRC_MP4 = SRC_DIR / "minimax_alley_30s_v2.mp4"
RAW_YOLO = SRC_DIR / "minimax_30s_v2_raw_yolo.json"
MODEL_PT = Path(r"C:\Users\hjw11\Downloads\dopamineseoul24\models\yolov8l-worldv2.pt")

REF_GEO = MEDIA / "alley_pocha_out.geo.json"
REF_DET = MEDIA / "alley_pocha_out.det.json"

OUT_MP4 = MEDIA / "alley_live_30s.mp4"
OUT_DET = MEDIA / "alley_live_30s.det.json"
OUT_OLD = MEDIA / "alley_live_30s.json"
OUT_GEO = MEDIA / "alley_live_30s.geo.json"

STRIDE = 3
CLASSES = ["person", "chair", "plastic chair", "stool", "table", "dining table", "folding table"]


def iou(a, b):
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if inter <= 0:
        return 0.0
    ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / ua if ua > 0 else 0.0


def clamp_box(b):
    x1 = round(max(0.0, min(0.999, b[0])), 4)
    y1 = round(max(0.0, min(0.999, b[1])), 4)
    x2 = round(max(x1 + 0.0005, min(1.0, b[2])), 4)
    y2 = round(max(y1 + 0.0005, min(1.0, b[3])), 4)
    return [x1, y1, x2, y2]


def match_dets(active_tracks, dets, used_t):
    pairs = []
    for ti, tr in enumerate(active_tracks):
        if ti in used_t:
            continue
        for di, d in enumerate(dets):
            if d["c"] != tr["c"]:
                continue
            iv = iou(d["b"], tr["b"])
            fc = math.hypot(
                ((d["b"][0] + d["b"][2]) - (tr["b"][0] + tr["b"][2])) / 2.0,
                d["b"][3] - tr["b"][3],
            )
            if iv >= 0.12 or fc <= 0.055:
                score = iv * 2.0 + max(0.0, 0.07 - fc) * 6.0
                pairs.append((score, ti, di))
    pairs.sort(reverse=True)
    matched, used_d = [], set()
    for _, ti, di in pairs:
        if ti in used_t or di in used_d:
            continue
        used_t.add(ti)
        used_d.add(di)
        matched.append((ti, di))
    return matched, used_d


def infer_raw_yolo():
    if RAW_YOLO.exists():
        raw = json.loads(RAW_YOLO.read_text(encoding="utf-8"))
        print(f"Loaded cached YOLO: {len(raw['frames'])} keyframes from {RAW_YOLO.name}", flush=True)
        return raw

    assert SRC_MP4.exists(), f"Missing {SRC_MP4}"
    assert MODEL_PT.exists(), f"Missing {MODEL_PT}"

    cap = cv2.VideoCapture(str(SRC_MP4))
    fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
    w, h = int(cap.get(3)), int(cap.get(4))
    frames = []
    while True:
        ok, fr = cap.read()
        if not ok:
            break
        frames.append(fr)
    cap.release()
    total = len(frames)
    sample_idx = list(range(0, total, STRIDE))
    if sample_idx[-1] != total - 1:
        sample_idx.append(total - 1)

    t0 = time.time()
    print(f"Loading YOLOWorld({MODEL_PT.name}) for {len(sample_idx)} keyframes ({total} total @ {fps}fps)...", flush=True)
    model = YOLOWorld(str(MODEL_PT))
    model.set_classes(CLASSES)

    raw_by_idx = {}
    for idx_i, si in enumerate(sample_idx):
        res = model.predict(frames[si], imgsz=1280, conf=0.14, iou=0.45, agnostic_nms=True, verbose=False)[0]
        cur = []
        for box in res.boxes:
            cls = res.names[int(box.cls[0])]
            k = "person" if cls == "person" else ("table" if "table" in cls else "chair")
            if k == "person":
                continue
            x1, y1, x2, y2 = box.xyxy[0].tolist()
            cur.append({
                "c": k,
                "b": [round(x1 / w, 5), round(y1 / h, 5), round(x2 / w, 5), round(y2 / h, 5)],
                "s": round(float(box.conf[0]), 4),
            })
        raw_by_idx[str(si)] = cur
        if (idx_i + 1) % 25 == 0 or idx_i + 1 == len(sample_idx):
            dt = time.time() - t0
            print(f"  YOLO {idx_i + 1}/{len(sample_idx)} (frame {si}) elapsed={dt:.1f}s", flush=True)

    payload = {"fps": fps, "stride": STRIDE, "total_frames": total, "w": w, "h": h, "frames": raw_by_idx}
    RAW_YOLO.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(f"Saved raw YOLO cache -> {RAW_YOLO.name} ({time.time() - t0:.1f}s)", flush=True)
    return payload


def audit_geo(frames_out, ref_geo, w, h):
    H_i2g = np.array(ref_geo["H_img2ground"], dtype=np.float64)
    ground_poly = ref_geo["ground_poly"]

    def project(pt):
        u, v, ww = H_i2g @ np.array([pt[0], pt[1], 1.0], dtype=np.float64)
        return None if abs(ww) < 1e-10 else [float(u / ww), float(v / ww)]

    def dist_seg(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        denom = dx * dx + dy * dy or 1.0
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / denom))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)

    def measure(p, poly):
        inside, meters = False, float("inf")
        n = len(poly)
        for i in range(n):
            x, y = poly[i]
            a, b = poly[(i + 1) % n]
            meters = min(meters, dist_seg(p, [x, y], [a, b]))
            if (y > p[1]) != (b > p[1]) and p[0] < x + (p[1] - y) * (a - x) / (b - y):
                inside = not inside
        return inside or meters < 1e-8, round(meters * 100)

    def pixel_cm(p, q):
        dx, dy = 2.0 / w, 2.0 / h
        mx = 0.0
        for pp in [(p[0] + dx, p[1]), (p[0] - dx, p[1]), (p[0], p[1] + dy), (p[0], p[1] - dy)]:
            r = project(pp)
            if r is None:
                return 999.0
            mx = max(mx, 100.0 * math.hypot(r[0] - q[0], r[1] - q[1]))
        return mx

    zones = []
    for z in ref_geo["zones"]:
        (x, y), (a, b) = z["walk_line_m"]
        dvec = {"far": [0, 1], "near": [0, -1], "left": [-1, 0], "right": [1, 0]}[z["store_side"]]
        normal = [y - b, a - x]
        s = 1.0 if (normal[0] * dvec[0] + normal[1] * dvec[1]) >= 0 else -1.0
        norm = math.hypot(*normal)
        zones.append({**z, "n": [normal[0] * s / norm, normal[1] * s / norm]})

    print("\n=== Geo.judge Timeline Audit (8fps, every 1s + state changes) ===", flush=True)
    prev_summary = None
    for fi, objs in enumerate(frames_out):
        per = {z["id"]: {"out": [], "block": [], "unknown": [], "ok": 0} for z in zones}
        for o in objs:
            p = o["foot"]
            q = project(p)
            if q is None or not measure(p, ground_poly)[0]:
                continue
            matched = next(
                (z for z in zones if z["assign_bounds_m"][0] <= q[0] <= z["assign_bounds_m"][2]
                 and z["assign_bounds_m"][1] <= q[1] <= z["assign_bounds_m"][3]),
                None,
            )
            if matched is None:
                continue
            inside, cm = measure(q, matched["polygon_m"])
            n, w0 = matched["n"], matched["walk_line_m"][0]
            walk_dist = (q[0] * n[0] + q[1] * n[1]) - (w0[0] * n[0] + w0[1] * n[1])
            block = walk_dist < -1e-8
            err = pixel_cm(p, q)
            limit = max(5.0, err) + 1e-8
            poly = matched["polygon_m"]
            near = (
                any(100.0 * dist_seg(q, poly[i], poly[(i + 1) % len(poly)]) <= limit for i in range(len(poly)))
                or abs(walk_dist) * 100.0 <= limit
            )
            st = "unknown" if near else ("block" if block else ("ok" if inside else "out"))
            if st == "ok":
                per[matched["id"]]["ok"] += 1
            else:
                per[matched["id"]][st].append((o["id"], cm))

        summary = tuple(
            (sid, len(per[sid]["out"]), len(per[sid]["block"]))
            for sid in ("B", "D", "F", "G")
        )
        if fi % 8 == 0 or summary != prev_summary or fi == len(frames_out) - 1:
            t_sec = fi / 8.0
            parts = []
            for sid in ("B", "D", "F", "G"):
                d = per[sid]
                if d["block"] or d["out"]:
                    tags = [f"{i}:BLK+{c}cm" for i, c in d["block"]] + [f"{i}:OUT+{c}cm" for i, c in d["out"]]
                    parts.append(f"{sid}[{','.join(tags)}]")
                elif d["unknown"]:
                    parts.append(f"{sid}[UNK:{len(d['unknown'])}]")
                else:
                    parts.append(f"{sid}[OK:{d['ok']}]")
            print(f"f={fi:03d} ({t_sec:5.2f}s) | " + "  ".join(parts), flush=True)
            prev_summary = summary


def main():
    raw = infer_raw_yolo()
    w, h = raw["w"], raw["h"]
    raw_by_idx = {int(k): v for k, v in raw["frames"].items()}
    sample_idx = sorted(raw_by_idx.keys())
    print(f"Stabilizing {len(sample_idx)} keyframes...", flush=True)

    shutil.copy2(SRC_MP4, OUT_MP4)

    CONF_HIGH = 0.28
    CONF_LOW = 0.14
    MIN_HITS = 2
    MAX_MISSED = 6

    tracks = []
    counters = {"chair": 0, "table": 0}
    frames_out = []

    for step_i, si in enumerate(sample_idx):
        dets = raw_by_idx[si]
        hi_dets = [d for d in dets if d["s"] >= CONF_HIGH]
        lo_dets = [d for d in dets if CONF_LOW <= d["s"] < CONF_HIGH]

        used_t = set()
        m_hi, used_hi = match_dets(tracks, hi_dets, used_t)
        m_lo, _ = match_dets(tracks, lo_dets, used_t)

        def update_track(tr, det):
            old_b, new_b = tr["b"], det["b"]
            dx = abs(((new_b[0] + new_b[2]) - (old_b[0] + old_b[2])) * 0.5 * w)
            dy = abs((new_b[3] - old_b[3]) * h)
            disp = math.hypot(dx, dy)
            alpha = 0.18 if disp < 6.0 else (0.45 if disp < 18.0 else 0.80)
            tr["b"] = [old_b[k] * (1.0 - alpha) + new_b[k] * alpha for k in range(4)]
            tr["s"] = det["s"]
            tr["hits"] += 1
            tr["missed"] = 0
            if tr["hits"] >= MIN_HITS:
                tr["confirmed"] = True

        for ti, di in m_hi:
            update_track(tracks[ti], hi_dets[di])
        for ti, di in m_lo:
            if tracks[ti]["confirmed"]:
                update_track(tracks[ti], lo_dets[di])
            else:
                used_t.discard(ti)

        for ti, tr in enumerate(tracks):
            if ti not in used_t:
                tr["missed"] += 1

        for di, d in enumerate(hi_dets):
            if di in used_hi:
                continue
            if any(tr["c"] == d["c"] and iou(tr["b"], d["b"]) > 0.50 for tr in tracks if tr["confirmed"]):
                continue
            prefix = "T" if d["c"] == "table" else "C"
            counters[d["c"]] += 1
            tracks.append({
                "id": f"{prefix}{counters[d['c']]}",
                "c": d["c"],
                "b": list(d["b"]),
                "s": d["s"],
                "hits": 1,
                "missed": 0,
                "confirmed": (step_i == 0 and d["s"] >= 0.30),
                "order": counters["chair"] + counters["table"],
            })

        tracks = [tr for tr in tracks if (tr["missed"] <= MAX_MISSED if tr["confirmed"] else tr["missed"] == 0)]

        tracks.sort(key=lambda t: (-int(t["confirmed"]), t["order"]))
        kept = []
        for tr in tracks:
            if tr["confirmed"] and any(k["confirmed"] and k["c"] == tr["c"] and iou(k["b"], tr["b"]) > 0.55 for k in kept):
                continue
            kept.append(tr)
        tracks = kept

        frame_objs = []
        for tr in tracks:
            if not tr["confirmed"]:
                continue
            b = clamp_box(tr["b"])
            foot = [round((b[0] + b[2]) / 2.0, 4), b[3]]
            frame_objs.append({
                "c": tr["c"],
                "b": b,
                "s": round(max(0.0, min(1.0, float(tr["s"]))), 4),
                "foot": foot,
                "id": tr["id"],
            })
        frames_out.append(frame_objs)

    by_id = {}
    for fi, fr in enumerate(frames_out):
        for o in fr:
            by_id.setdefault(o["id"], []).append((fi, o))

    registered = []
    for tid, seq in by_id.items():
        if len(seq) < 2:
            continue
        c = seq[0][1]["c"]
        if c == "person":
            continue
        hits = [fi for fi, _ in seq]
        b_med = [round(median(o["b"][j] for _, o in seq), 4) for j in range(4)]
        foot_med = [round(median(o["foot"][j] for _, o in seq), 4) for j in range(2)]
        xs = [o["foot"][0] for _, o in seq]
        ys = [o["foot"][1] for _, o in seq]
        move_px = math.hypot((max(xs) - min(xs)) * w, (max(ys) - min(ys)) * h)
        registered.append({
            "id": tid,
            "c": c,
            "b": b_med,
            "foot": foot_med,
            "foot_box": foot_med,
            "foot_src": "box",
            "hits": hits,
            "static": bool(move_px < 12.0),
        })

    ref_det = json.loads(REF_DET.read_text(encoding="utf-8"))
    det_payload = {
        "version": 2,
        "fps": 8,
        "frames": frames_out,
        "registered": registered,
        "model": ref_det["model"],
    }
    det_text = json.dumps(det_payload, ensure_ascii=False, indent=2)
    OUT_DET.write_text(det_text, encoding="utf-8")
    OUT_OLD.write_text(det_text, encoding="utf-8")

    ref_geo = json.loads(REF_GEO.read_text(encoding="utf-8"))
    ref_geo["video"] = "alley_live_30s"
    ref_geo["default_store"] = "B"
    ref_geo["notes"] = (
        "전봇대 고정 CCTV 24fps 실사 시뮬레이션(MiniMax H3 30.79초 6클립 연속) · "
        "0~5초 황금생맥(D) 자진 정리 + 사당포차(B) 이탈, 5~10초 B 방치·행인 우회, "
        "10~15초 B 직원 수거→전체 정상, 15~20초 D 재이탈, 20~25초 B 새 손님 이탈→B+D 동시 경보, "
        "25~31초 D 손님 복귀·직접 회수→D 정상·B 경보 유지 · "
        "YOLOv8l-worldv2 8fps(247프레임) 2단계 ByteTrack+EMA 안정화 추론"
    )
    OUT_GEO.write_text(json.dumps(ref_geo, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"WROTE alley_live_30s: mp4={OUT_MP4.stat().st_size}B, det={OUT_DET.stat().st_size}B, "
        f"frames={len(frames_out)}, registered={len(registered)}",
        flush=True,
    )
    audit_geo(frames_out, ref_geo, w, h)


if __name__ == "__main__":
    main()
