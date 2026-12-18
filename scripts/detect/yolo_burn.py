"""브라우저와 같은 YOLOv8s ONNX(타일 방식)로 영상 전체를 검출해
1) YOLO 박스만 입힌 영상(media/<out>.mp4)과 2) 민원 화면용 det.json(4fps, v2)을 만든다.
사용: python yolo_burn.py <in.mp4> <out_name>
"""
import json, subprocess, sys
from pathlib import Path
import cv2, numpy as np, onnxruntime as ort

ROOT = Path(__file__).resolve().parents[2]
MEDIA = ROOT / 'web/media'
src, name = sys.argv[1], sys.argv[2]
sess = ort.InferenceSession(str(ROOT / 'web/models/yolov8s_640_fp16.onnx'))
KEEP = {0: 'person', 56: 'chair', 60: 'table'}
S = 640
# videojudge.js CCTV-04와 같은 타일(x, y, w, h, 최소 점수)
TILES = [(0, .45, .5, .55, .25), (.2, .45, .45, .55, .25), (0, .2, .5, .6, .3), (.3, .2, .5, .6, .3), (500/1280, 130/720, 360/1280, 210/720, .22), (300/1280, 230/720, 400/1280, 230/720, .25)]


def iou(a, b):
    x0, y0, x1, y1 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    i = max(0, x1 - x0) * max(0, y1 - y0)
    return i / ((a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - i + 1e-9)


def run(img, ms):
    h, w = img.shape[:2]; r = min(S / w, S / h); nw, nh = round(w * r), round(h * r); px, py = (S - nw) // 2, (S - nh) // 2
    can = np.full((S, S, 3), 114, np.uint8); can[py:py+nh, px:px+nw] = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
    x = cv2.cvtColor(can, cv2.COLOR_BGR2RGB).astype(np.float32).transpose(2, 0, 1)[None] / 255
    o = sess.run(None, {'images': x})[0][0]  # 84 x A
    sc = o[4:][list(KEEP)]; best = sc.max(0); bc = sc.argmax(0)
    out = []
    for j in np.where(best >= ms)[0]:
        cx, cy, bw, bh = o[:4, j]
        out.append((KEEP[list(KEEP)[bc[j]]], float(best[j]), [float(v) for v in ((cx-bw/2-px)/r, (cy-bh/2-py)/r, (cx+bw/2-px)/r, (cy+bh/2-py)/r)]))
    return out


def detect(frame):
    H, W = frame.shape[:2]; found = []
    for x, y, w, h, ms in TILES:
        x0, y0, x1, y1 = int(x*W), int(y*H), int((x+w)*W), int((y+h)*H)
        tile = frame[y0:y1, x0:x1]; k = min(1, 720 / max(tile.shape[:2]))
        if k < 1: tile = cv2.resize(tile, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
        for c, s, b in run(tile, ms):
            found.append((c, s, [(x0 + b[0]/k)/W, (y0 + b[1]/k)/H, (x0 + b[2]/k)/W, (y0 + b[3]/k)/H]))
    found.sort(key=lambda f: -f[1]); keep = []
    for f in found:
        if all(k[0] != f[0] or iou(k[2], f[2]) < .4 for k in keep): keep.append(f)
    return keep


cap = cv2.VideoCapture(src); fps = cap.get(5); W, H = int(cap.get(3)), int(cap.get(4))
frames = []
while True:
    ok, f = cap.read()
    if not ok: break
    frames.append(f)
print('frames', len(frames), 'fps', fps, flush=True)
dets = [detect(f) for f in frames]
print('detected', flush=True)

# 1) 박스만 입힌 영상(사람은 그리지 않음 — 기물만 판정)
p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
                      '-c:v', 'libx264', '-crf', '23', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(MEDIA / f'{name}.mp4')], stdin=subprocess.PIPE)
COL = {'chair': (255, 200, 40), 'table': (80, 220, 255)}
for f, d in zip(frames, dets):
    g = f.copy()
    for c, s, b in d:
        if c == 'person': continue
        x0, y0, x1, y1 = int(b[0]*W), int(b[1]*H), int(b[2]*W), int(b[3]*H)
        cv2.rectangle(g, (x0, y0), (x1, y1), COL[c], 2)
        lab = f"{c} {s:.2f}"; (tw, th), _ = cv2.getTextSize(lab, cv2.FONT_HERSHEY_SIMPLEX, .42, 1)
        cv2.rectangle(g, (x0, y0 - th - 6), (x0 + tw + 6, y0), COL[c], -1)
        cv2.putText(g, lab, (x0 + 3, y0 - 4), cv2.FONT_HERSHEY_SIMPLEX, .42, (20, 20, 20), 1, cv2.LINE_AA)
    p.stdin.write(g.tobytes())
p.stdin.close(); p.wait()

# 2) det.json v2 (4fps, 간단한 IoU 추적)
step = fps / 4; idx = [round(i * step) for i in range(int(len(frames) / step))]
tracks, nid, out = [], 0, []
for fi, i in enumerate(idx):
    row = []
    for c, s, b in dets[i]:
        best = max((t for t in tracks if t['c'] == c), key=lambda t: iou(t['b'], b), default=None)
        if best is None or iou(best['b'], b) < .3:
            nid += 1; best = {'id': ('P' if c == 'person' else 'T' if c == 'table' else 'C') + str(nid), 'c': c, 'hits': [], 'boxes': []}; tracks.append(best)
        best['b'] = b; best['hits'].append(fi); best['boxes'].append(b)
        rb = [round(v, 4) for v in b]
        row.append({'c': c, 'b': rb, 's': round(s, 2), 'foot': [round((b[0]+b[2])/2, 4), rb[3]], 'id': best['id']})
    out.append(row)
reg = []
for t in tracks:
    if t['c'] == 'person': continue
    b = [round(float(np.median([x[k] for x in t['boxes']])), 4) for k in range(4)]
    reg.append({'id': t['id'], 'c': t['c'], 'b': b, 'hits': t['hits'], 'foot': [round((b[0]+b[2])/2, 4), b[3]], 'static': len(t['hits']) >= 8})
json.dump({'version': 2, 'fps': 4, 'frames': out, 'registered': reg,
           'model': {'name': 'YOLOv8s (COCO, ONNX)', 'license': 'AGPL-3.0', 'url': 'https://github.com/ultralytics/ultralytics', 'prompt': 'chair, dining table, person'}},
          open(MEDIA / f'{name}.det.json', 'w'), ensure_ascii=False)
print('det frames', len(out), 'registered', len(reg), 'kept(>=1/4)', sum(len(r['hits']) >= len(out)//4 for r in reg))
