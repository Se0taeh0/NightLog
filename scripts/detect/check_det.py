"""Validate v2 detections and print old/new counts. Run from NightLog."""
import json
from pathlib import Path
from statistics import median


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check_box(obj):
    x, y, r, b = obj["b"]
    assert 0 <= x < r <= 1 and 0 <= y < b <= 1, obj
    u, v = obj["foot"]
    assert 0 <= u <= 1 and 0 <= v <= 1, obj
    assert isinstance(obj["id"], str) and obj["id"]
    assert obj["c"] in ("chair", "table", "person")


ALLEY = {"alley_" + event for event in (
    "pocha_out", "pocha_fix", "hof_block", "hof_fix", "iza_out",
    "iza_fix", "tent_out", "tent_fix", "late")}
ALLEY_LIVE = {"alley_live_v5": (8, 83), "alley_live_30s": (8, 247)}


def check(old, new, video_name=None):
    fps = ALLEY_LIVE[video_name][0] if video_name in ALLEY_LIVE else (2 if video_name in ALLEY else 4)
    assert new["version"] == 2 and new["fps"] == old["fps"] == fps
    if video_name in ALLEY_LIVE:
        assert len(new["frames"]) == ALLEY_LIVE[video_name][1]
    elif video_name in ALLEY:
        assert len(new["frames"]) == (8 if video_name == "alley_late" else 12)
    assert all(new["model"][k] for k in ("name", "url", "license", "prompt"))
    frames = new["frames"]
    assert len(frames) == len(old["frames"]) > 0
    tracks = {}
    for i, frame in enumerate(frames):
        for obj in frame:
            check_box(obj)
            x, _, r, b = obj["b"]
            assert obj["foot"] == [round((x+r)/2, 4), b]
            assert 0 <= obj["s"] <= 1
            track = tracks.setdefault(obj["id"], {})
            assert i not in track
            track[i] = obj
    seen = set()
    for reg in new["registered"]:
        check_box(reg)
        assert reg["id"] not in seen and reg["c"] != "person"
        seen.add(reg["id"])
        track = tracks[reg["id"]]
        assert isinstance(reg["static"], bool)
        assert all(type(i) is int and 0 <= i < len(frames) for i in reg["hits"])
        assert list(track) == reg["hits"] and len(track) >= 2
        assert all(o["c"] == reg["c"] for o in track.values())
        assert reg["foot_src"] in ("mask", "box")
        assert len(reg["foot_box"]) == 2 and all(0 <= v <= 1 for v in reg["foot_box"])
        if reg["foot_src"] == "box":
            assert reg["foot"] == reg["foot_box"]
        for key in ("b", "foot"):
            field = "foot_box" if key == "foot" else key
            for j, value in enumerate(reg[field]):
                assert abs(value - median(o[key][j] for o in track.values())) <= .000051


def stats(data):
    n = len(data["frames"])
    reg = data["registered"]
    avg = [sum(o["c"] == c for f in data["frames"] for o in f) / n for c in ("chair", "table")]
    return f"{avg[0]:.2f}/{avg[1]:.2f} {len(reg)} {sum(len(set(o['hits']))*2 >= n for o in reg)}"


if __name__ == "__main__":
    media = Path(__file__).resolve().parents[2] / "web/media"
    videos = sorted(media.glob("*.mp4"))
    dets = {p for p in media.glob("*.det.json") if not p.name.startswith("_mock")}
    # det.json 은 영상이 있는 것만 허용. 영상만 있고 det.json 이 없는 것은 "기존 방식 표시"로 알리고 넘어간다(팀원이 영상을 추가해도 검사가 깨지지 않게).
    assert videos and dets and dets <= {v.with_suffix(".det.json") for v in videos}
    for video in videos:
        if video.with_suffix(".det.json") not in dets:
            print(video.stem, "det.json 없음 - 기존 방식으로 표시", flush=True)
            continue
        old, new = (read(video.with_suffix(s)) for s in (".json", ".det.json"))
        print(video.stem, len(old["frames"]), stats(old), "->", stats(new), flush=True)
        check(old, new, video.stem)
