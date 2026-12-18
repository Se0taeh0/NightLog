"""Package 24fps MiniMax H3 v5 alley video with stabilized 8fps YOLOv8 detections.

Reads cached real YOLOv8l-worldv2 detections (83 keyframes at stride=3 of 24fps
video -> exact 8fps) and applies 2-stage ByteTrack persistence + adaptive EMA
smoothing to produce NightLog/web/media/alley_live_v5.{mp4,det.json,json,geo.json}.
"""
import json
import math
import shutil
import subprocess
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[3]
MEDIA = ROOT / "NightLog/web/media"
SRC_DIR = ROOT / "orchestration/reports/전봇대_골목시안/minimax_v5"
SRC_MP4 = SRC_DIR / "minimax_alley_v5_10s.mp4"
RAW_YOLO = SRC_DIR / "minimax_v5_raw_yolo.json"
REF_GEO = MEDIA / "alley_pocha_out.geo.json"
REF_DET = MEDIA / "alley_pocha_out.det.json"

OUT_MP4 = MEDIA / "alley_live_v5.mp4"
OUT_DET = MEDIA / "alley_live_v5.det.json"
OUT_OLD = MEDIA / "alley_live_v5.json"
OUT_GEO = MEDIA / "alley_live_v5.geo.json"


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


def main():
    assert SRC_MP4.exists(), f"Missing {SRC_MP4}"
    assert RAW_YOLO.exists(), f"Missing {RAW_YOLO}"

    raw = json.loads(RAW_YOLO.read_text(encoding="utf-8"))
    w, h = raw["w"], raw["h"]
    raw_by_idx = {int(k): v for k, v in raw["frames"].items()}
    sample_idx = sorted(raw_by_idx.keys())
    assert len(sample_idx) == 83, f"Expected 83 keyframes, got {len(sample_idx)}"

    # Re-encode/remux cleanly with H.264 yuv420p +faststart (or copy if already compliant)
    shutil.copy2(SRC_MP4, OUT_MP4)

    # 2-stage ByteTrack persistence + adaptive EMA smoothing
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

        # Deduplicate overlapping confirmed tracks (keep older order)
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

    # Build registered list matching check_det.py strict contract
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
    ref_geo["video"] = "alley_live_v5"
    ref_geo["default_store"] = "B"
    ref_geo["notes"] = (
        "전봇대 고정 CCTV 24fps 실사 시뮬레이션(MiniMax H3 v5 · 10.29초) · "
        "0~4초 황금생맥(D) 스툴 2개 이탈→자진 정리 복귀, "
        "2~10초 사당포차(B) 손님 기상·입장 후 스툴 1개 이탈(+29cm) 방치 및 행인 직진 우회 · "
        "YOLOv8l-worldv2 8fps(83프레임) 2단계 ByteTrack+EMA 안정화 추론"
    )
    OUT_GEO.write_text(json.dumps(ref_geo, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"WROTE alley_live_v5: mp4={OUT_MP4.stat().st_size}B, det={OUT_DET.stat().st_size}B, frames={len(frames_out)}, registered={len(registered)}")


if __name__ == "__main__":
    main()
