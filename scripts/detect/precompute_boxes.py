"""샘플 영상의 의자·테이블 박스를 미리 계산해 web/media/<name>.json 으로 저장.
사용: python scripts/detect/precompute_boxes.py web/media/pocha1.mp4  (ultralytics, ffmpeg 필요)
- 4fps로 프레임 추출 → YOLOv8m(imgsz 1280, conf 0.25) → 정규화 좌표
- 2프레임 이상 반복 검출된 기물을 '등록 기물(registered)'로 묶음(IoU>0.3)
"""
import glob, json, os, subprocess, sys, tempfile
from ultralytics import YOLO

NAMES = {56: 'chair', 60: 'table', 13: 'bench'}  # 사람은 저장하지 않음

def iou(a, b):
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    i = max(0, x2 - x1) * max(0, y2 - y1)
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-6)

def main(video, fps=4, model='yolov8m.pt'):
    tmp = tempfile.mkdtemp()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', video, '-vf', f'fps={fps}', f'{tmp}/%04d.jpg'], check=True)
    m = YOLO(model); frames = []
    for f in sorted(glob.glob(f'{tmp}/*.jpg')):
        r = m.predict(f, imgsz=1280, conf=0.25, classes=list(NAMES), verbose=False)[0]
        frames.append([dict(c=NAMES[int(c)], s=round(s, 2), b=[round(v, 4) for v in b])
                       for b, c, s in zip(r.boxes.xyxyn.tolist(), r.boxes.cls.tolist(), r.boxes.conf.tolist())])
    cl = []
    for fi, fr in enumerate(frames):
        for o in fr:
            if o['c'] == 'person': continue
            for k in cl:
                if k['c'] == o['c'] and iou(k['b'], o['b']) > 0.3: k['hits'].append(fi); break
            else: cl.append(dict(c=o['c'], b=o['b'], hits=[fi]))
    reg = [dict(id=f"{'T' if k['c'] == 'table' else 'C'}{i + 1}", c=k['c'], b=k['b'], hits=k['hits'])
           for i, k in enumerate(sorted([k for k in cl if len(k['hits']) >= 2], key=lambda k: k['b'][0]))]
    out = os.path.splitext(video)[0] + '.json'
    json.dump(dict(fps=fps, frames=frames, registered=reg), open(out, 'w'))
    print(out, len(frames), 'frames', len(reg), 'registered')

if __name__ == '__main__':
    main(sys.argv[1])
