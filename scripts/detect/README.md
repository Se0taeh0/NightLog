# 야장 기물 검출

NightLog 폴더에서 Python 3.11 가상환경을 활성화한 뒤 실행한다. 가중치는 저장소 밖 가상환경 루트에 둔다.

```powershell
python -m pip install -r scripts/detect/requirements.txt
curl.exe -fL https://github.com/ultralytics/assets/releases/download/v8.3.0/yolov8l-worldv2.pt -o "$env:VIRTUAL_ENV/yolov8l-worldv2.pt"
curl.exe -fL https://github.com/ultralytics/assets/releases/download/v8.3.0/mobile_sam.pt -o "$env:VIRTUAL_ENV/mobile_sam.pt"
python scripts/detect/run.py web/media/pocha1.mp4
python scripts/detect/check_det.py
```

- 첫 추론에서 OpenAI CLIP ViT-B/32를 가상환경에 내려받는다. YOLOv8l-World v2와 기존 YOLOv8m은 Ultralytics AGPL-3.0 배포판이다.
- 여러 mp4 경로를 공백으로 나열하면 모델을 한 번만 읽는다. 같은 이름의 기존 JSON에서 4fps 프레임 수와 기존 후보를 읽고 새 결과만 `*.det.json`에 쓴다.
- 검사 명령은 전체 영상에 대해 기존→새 순서로 평균 의자/테이블 수, 등록 수, 절반 이상 프레임에서 관측된 등록 수를 출력한다. 기존 bench는 기존 chair 평균에서 제외한다.
- 비교 그림은 `python scripts/detect/compare.py ../orchestration/reports/나 web/media/pocha1.mp4`로 만든다. 왼쪽은 기존, 오른쪽은 새 결과다. 녹색은 의자, 노란색은 테이블이며 번호는 해당 프레임의 목록 순서다.
- 프레임별 접지점과 등록 기물의 foot_box는 박스 하단 중앙을 기준으로 한다. 등록 기물의 foot_src가 mask면 foot은 MobileSAM의 추정값이다. 유리 너머 실내, 가려진 다리, 화면 밖으로 잘린 기물, 움직이는 카메라에서 실제 바닥 위치와 다를 수 있다. static은 화면상 안정성만 나타낸다.

## 등록 접지점만 다시 계산

기존 v2 검출 결과가 있으면 YOLO를 다시 실행하지 않아도 된다. 아래 명령은 새 필드를 추가하거나 갱신한다.

```powershell
$videos = (Get-ChildItem web/media/*.mp4).FullName
python scripts/detect/foot.py --report ../orchestration/reports/나 $videos
python scripts/detect/check_det.py
```

기물마다 대표 박스와의 IoU에 검출 신뢰도의 20%를 더한 점수로 세 장을 고른다. 각 박스 주변을 잘라 MobileSAM에 박스를 입력한다. 마스크 높이의 맨 아래 5% 띠에서 좌우 끝의 중점과 마스크 하단을 사용한다. 면적이 박스의 20% 미만이거나 가림, 잘림, 하단 모양 등으로 발을 구분하기 어려운 결과는 제외한다. 화면에서 안정적인 등록 기물에 대해 유효한 후보 두 개 이상이 중앙값 근처에 모이면 좌표별 중앙값을 채택한다. 나머지는 foot_box로 돌아간다.

보고서 그림의 흰색은 검출 박스, 청록색은 마스크, 노란 십자는 기존 등록 점, 자홍색 원은 채택한 중앙값 또는 탈락한 표본 후보이다. mask 이외의 표시는 기존 점을 유지한 이유다. foot.csv의 cm는 두 점의 평면 이동량이다. inside_ground가 False면 적어도 한 점은 바닥 다각형 밖이어서 외삽값이다. geo 파일은 보고서 계산에만 사용한다.
