# 야장 기물 검출

NightLog 폴더에서 Python 3.11 가상환경을 활성화한 뒤 실행한다. 가중치는 저장소 밖 가상환경 루트에 둔다.

```powershell
python -m pip install -r scripts/detect/requirements.txt
curl.exe -fL https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8l-worldv2.pt -o "$env:VIRTUAL_ENV/yolov8l-worldv2.pt"
python scripts/detect/run.py web/media/pocha1.mp4
python scripts/detect/check_det.py
```

- 첫 추론에서 OpenAI CLIP ViT-B/32를 가상환경에 내려받는다. YOLOv8l-World v2와 기존 YOLOv8m은 Ultralytics AGPL-3.0 배포판이다.
- 여러 mp4 경로를 공백으로 나열하면 모델을 한 번만 읽는다. 같은 이름의 기존 JSON에서 4fps 프레임 수와 기존 후보를 읽고 새 결과만 `*.det.json`에 쓴다.
- 검사 명령은 전체 영상에 대해 기존→새 순서로 평균 의자/테이블 수, 등록 수, 절반 이상 프레임에서 관측된 등록 수를 출력한다. 기존 bench는 기존 chair 평균에서 제외한다.
- 비교 그림은 `python scripts/detect/compare.py ../orchestration/reports/나 web/media/pocha1.mp4`로 만든다. 왼쪽은 기존, 오른쪽은 새 결과다. 녹색은 의자, 노란색은 테이블이며 번호는 해당 프레임의 목록 순서다.
- 접지점은 박스 하단 중앙의 추정값이다. 유리 너머 실내, 가려진 다리, 화면 밖으로 잘린 기물, 움직이는 카메라에서 실제 바닥 위치와 다를 수 있다. static은 화면상 안정성만 나타낸다.
