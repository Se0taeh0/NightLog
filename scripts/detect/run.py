"""CPU YOLO-World detections, augmented by the original COCO results."""
import argparse
import json
import os
from pathlib import Path
import sys
from statistics import median
from time import perf_counter

ROOT = Path(sys.prefix)
os.environ.setdefault("YOLO_CONFIG_DIR", str(ROOT))
os.environ.setdefault("YOLO_AUTOINSTALL", "false")
WEIGHT = "yolov8l-worldv2.pt"
PROMPTS = ["plastic chair", "chair", "plastic stool", "stool", "outdoor table",
           "dining table", "folding table", "person", "sign", "motorcycle", "car", "plant"]


def load_model():
    import clip
    import torch
    from ultralytics import YOLOWorld

    torch.set_num_threads(4)
    model = YOLOWorld(str(ROOT / WEIGHT))
    # openai-clip expects the former public torch.jit.load alias.
    if not hasattr(torch.jit, "load"):
        from torch.jit._serialization import load
        torch.jit.load = load
    encoder, _ = clip.load("ViT-B/32", device="cpu", download_root=str(ROOT))
    with torch.no_grad():
        features = encoder.encode_text(clip.tokenize(PROMPTS))
        model.model.txt_feats = torch.nn.functional.normalize(features).unsqueeze(0)
    model.model.model[-1].nc = len(PROMPTS)
    model.model.names = dict(enumerate(PROMPTS))
    return model


def samples(video, count):
    import cv2
    cap = cv2.VideoCapture(str(video))
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        assert fps >= 4 and abs(cap.get(cv2.CAP_PROP_FRAME_COUNT)*4/fps - count) < 1
        pos = -1
        for i in range(count):
            target = int((i + .5)*fps/4)
            while pos < target:
                if not cap.grab():
                    raise RuntimeError(f"{video}: missing frame {target}")
                pos += 1
            ok, image = cap.retrieve()
            if not ok:
                raise RuntimeError(f"{video}: cannot decode frame {target}")
            yield image
    finally:
        cap.release()


def infer(model, video, count):
    frames = []
    for image in samples(video, count):
        result = model.predict(image, imgsz=1280, conf=.06, iou=.45, agnostic_nms=True,
                               device="cpu", verbose=False)[0]
        boxes = result.boxes
        frame = []
        for b, c, s in zip(boxes.xyxyn.tolist(), boxes.cls.tolist(), boxes.conf.tolist()):
            if c < 7:
                frame.append(dict(c="chair" if c < 4 else "table",
                                  s=round(s, 3), b=[round(x, 4) for x in b]))
        frames.append(frame)
        if len(frames) % 10 == 0:
            print(video.stem, len(frames), flush=True)
    return frames

def iou(a, b):
    overlap = max(0, min(a[2], b[2])-max(a[0], b[0])) * max(0, min(a[3], b[3])-max(a[1], b[1]))
    area = sum((x[2]-x[0])*(x[3]-x[1]) for x in (a, b))
    return overlap / max(1e-9, area-overlap)


def center(values):
    return [round(median(col), 4) for col in zip(*values)]


def track_frames(frames):
    tracks = []
    for i, frame in enumerate(frames):
        matches = []
        for j, obj in enumerate(frame):
            for k, track in enumerate(tracks):
                last_i, last = track[-1]
                if obj["c"] != last["c"]:
                    continue
                score = iou(obj["b"], last["b"])
                # Recover after occlusion, even if the last box was clipped.
                typical = center(o["b"] for _, o in track)
                overlap = iou(obj["b"], typical)
                score = .6*overlap + .4*score if i-last_i <= 3 else overlap
                if score >= (.35 if i-last_i <= 3 else .48):
                    matches.append((score, j, k))
        used = set()
        for _, j, k in sorted(matches, reverse=True):
            if j not in used and tracks[k][-1][0] != i:
                tracks[k].append((i, frame[j]))
                used.add(j)
        tracks.extend([(i, o)] for j, o in enumerate(frame) if j not in used)
    # Join fragments only when they never co-occur and their median boxes agree.
    joined = []
    for track in sorted(tracks, key=len, reverse=True):
        indices = {i for i, _ in track}
        c = track[0][1]["c"]
        box = center(o["b"] for _, o in track)
        best, score = None, .52
        for other in joined:
            if other[0][1]["c"] != c or any(i in indices for i, _ in other):
                continue
            overlap = iou(box, center(o["b"] for _, o in other))
            if overlap > score:
                best, score = other, overlap
        if best is None:
            joined.append(track)
        else:
            best.extend(track)
            best.sort(key=lambda pair: pair[0])
    return joined


def stationary(track, box):
    # Limit drift relative to the object size along both image axes.
    foot = center(o["foot"] for _, o in track)
    stable = sum(all(abs(o["foot"][axis]-foot[axis]) <= .23*(box[axis+2]-box[axis])
                     for axis in (0, 1)) for _, o in track)
    return stable >= .85*len(track)


def contained(a, b):
    overlap = max(0, min(a[2], b[2])-max(a[0], b[0])) * max(0, min(a[3], b[3])-max(a[1], b[1]))
    return overlap > .75 * (a[2]-a[0]) * (a[3]-a[1])


def candidates(old, extra):
    merged = []
    for obj in sorted(old + extra, key=lambda o: -o["s"]):
        x, y, r, b = obj["b"]
        c = "chair" if obj["c"] == "bench" else obj["c"]
        if c != "person":
            if obj["s"] < .10 or r-x < .011 or b-y < .022 or (r-x)*(b-y) > .32:
                continue
            if any(other["c"] != "person" and (iou(obj["b"], other["b"]) > (.33 if other["c"] == c else .55)
                    or (other["c"] == c and contained(obj["b"], other["b"])))
                   for other in merged):
                continue
            if any(p["c"] == "person" and iou(obj["b"], p["b"]) > .72
                   for p in old):
                continue
        merged.append(dict(c=c, b=obj["b"], s=obj["s"], foot=[round((x+r)/2, 4), b]))
    return merged


def combine(old, raw):
    frames = [[] for _ in raw]
    registered = []
    merged = [candidates(a, b) for a, b in zip(old["frames"], raw, strict=True)]
    for k, track in enumerate(track_frames(merged), 1):
        c = track[0][1]["c"]
        key = c[0].upper() + str(k)
        peak = max(o["s"] for _, o in track)
        if c != "person":
            # Counters and ledges resemble tables at low confidence.
            if peak < (.50 if c == "table" else .45):
                continue
            if len(track) >= 3:
                box = center(o["b"] for _, o in track)
                registered.append(dict(id=key, c=c, b=box, hits=[i for i, _ in track],
                                       foot=center(o["foot"] for _, o in track),
                                       static=track[-1][0]-track[0][0] >= 4 and stationary(track, box)))
        for i, obj in track:
            frames[i].append(dict(obj, id=key))
    return dict(version=2, fps=4, frames=frames, registered=registered,
                model=dict(name="YOLOv8l-worldv2 + YOLOv8m", license="AGPL-3.0",
                           url="https://github.com/ultralytics/ultralytics",
                           prompt=", ".join(PROMPTS)))


def save(video, raw, sam):
    from foot import refine
    old = json.loads(video.with_suffix(".json").read_text(encoding="utf-8"))
    result = combine(old, raw)
    refine(video, result, sam)
    video.with_suffix(".det.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("videos", nargs="+", type=Path)
    args = parser.parse_args()
    from foot import load_sam
    model = load_model()
    sam = load_sam()
    for video in args.videos:
        start = perf_counter()
        baseline = json.loads(video.with_suffix(".json").read_text(encoding="utf-8"))
        assert baseline["fps"] == 4
        save(video, infer(model, video, len(baseline["frames"])), sam)
        print(video.stem, round(perf_counter()-start, 2), "seconds")
