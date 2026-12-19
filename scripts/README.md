# 🧰 scripts

웹 시연(`web/`)에 들어가는 데이터·영상·박스를 미리 만드는 도구 모음이에요.

| 폴더 | 하는 일 | 주요 파일 |
| --- | --- | --- |
| `3d/` | 3D 지도 조각에서 사당로30길 추출, 3D 화면 캡처 | `extract.py`, `shot3d.mjs` |
| `alley_cctv/` | 합성 골목 CCTV 영상 만들기 | `build_alley.py`, `build_live_30s.py` |
| `data/` | 서울 열린데이터 수집·가공 (막차, 야간 매출 등) | `build.mjs`, `last_train.mjs`, `night_sales.mjs` |
| `detect/` | YOLOv8 테이블·의자 검출, 박스 사전 계산 | `run.py`, `precompute_boxes.py` |
| `geometry/` | 허가선·바닥 평면 계산과 확인 | `plane.py`, `infer.py`, `check_geo.py` |
| `sim/` | 가상 업소 시뮬레이션 데이터 | `build_stores_12.py`, `build_stores_34.py` |
| `web_test/` | 웹 판정 로직 테스트 (`node`로 실행) | `test_live_core.js`, `*.test.mjs` |

테스트는 저장소 루트에서 `node scripts/web_test/test_live_core.js`처럼 실행해요.

