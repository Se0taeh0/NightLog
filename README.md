# NightLog · 나이트로그

2026 서울 야간경제 해커톤(Dopamine Seoul 24) HS3 — **지킨 가게까지 같이 닫히지 않도록, 지켰다는 걸 남겨 드립니다.**

달빛야장 옥외영업의 구역 준수·보행로 확보·철수 시각을 카메라로 판정하고(영상은 저장하지 않음), 고칠 수 없는 기록(해시 체인)으로 남기는 상생협약 이행 기록 서비스입니다.

> 🏆 **2026 서울 야간경제 해커톤 대상 수상** (서울시장상, 2026-12-19)
>
> 본선 최종 제출 기준 커밋: `3c59307` (2026-12-19 06:40 KST, 마감 07:00 전). 이후 변경은 문서와 폴더 정리(scripts·docs)만이고, 배포되는 `web/`은 그대로입니다.

## 시연 순서 (첫 화면 = 3D 현장, 한 방향)
https://nightlog.donghee.org 에 들어가면 3D 현장에서 시작하고, 오른쪽 아래 **시연 진행 바**의 `다음 →`(또는 키보드 → / PageDown)로 넘어갑니다.
1. **현장** — 21:43 사당로30길 3D 관제(시연)
2. **CCTV 판정** — CCTV-02 실영상에서 브라우저 YOLOv8이 허가선 밖 테이블·의자 감지 → 3초 뒤 사장님 폰 알림
3. **사장님** — 사장님 앱: 21:43 알림 → 21:47 정리 완료(전·후 클립), 자진 시정으로 기록
4. **기록** — 30초 실사 CCTV(21:43)의 실시간 판정이 이벤트로 쌓이고, 관리자 페이지에서 고칠 수 없는 기록(SHA-256 해시 체인)을 검증
5. **민원** — 21:50 민원 접수 → 민원 근거로 창동곱창 CCTV-04 영상의 21:43 이탈 기록(영상 → 점선 판정선·YOLOv8s 박스 순서로 표시) 확인 → "21:47 이미 자진 시정"이면 정리된 장면을 보여 주고 출동 없이 종결

## 시연 링크 (로그인 없이 접속)
| 화면 | 링크 |
|---|---|
| 첫 화면 → 3D 현장 (시연 진행 바) | https://nightlog.donghee.org |
| 관리자 페이지 (운영 관제 콘솔) | https://nightlog.donghee.org/admin |
| 관리자 페이지 · 구청 익명 리포트 (업소명 없이 집계) | https://nightlog.donghee.org/admin?role=gu |
| 구청 민원 처리 데스크 | https://nightlog.donghee.org/admin?desk=1&t=232 |
| 사장님 앱 (알림·내 가게 클립·기록 검증, 휴대폰 화면) | https://nightlog.donghee.org/owner?store=B |
| 3D 관제 (시연, CCTV 7대·판정 대기열) | https://nightlog.donghee.org/gu?t=223&pause=1 |
| 실영상 판정 — CCTV-02 (B포차) | https://nightlog.donghee.org/gu?t=223&pause=1&view=video |
| 실영상 판정 — CCTV-01 (A호프) / CCTV-04 (D호프) | https://nightlog.donghee.org/gu?t=223&pause=1&cam=1 · https://nightlog.donghee.org/gu?t=223&pause=1&cam=4 |
| 3D 관제 7분할 | https://nightlog.donghee.org/gu?t=223&pause=1&mode=grid |
| 거리 3D (사당로30길) | https://nightlog.donghee.org/3d?t=223&pause=1 |
| 내 카메라 실시간 판정 (YOLOv8, 브라우저 추론) | https://nightlog.donghee.org/live?demo=1 |

- 같은 사이트: https://nightlog.pages.dev · 예전 링크(`/?role=…`, `/?desk=1` 등)는 자동으로 `/admin`으로 넘어갑니다.
- 주소에 `demo=1`이 있을 때만 시연 진행 바가 보입니다.
- 시각 고정: `t`=18:00부터 지난 분(223 = 21:43), `pause=1`이면 멈춘 상태로 열림. 3D 관제는 `cam=1~7`로 CCTV 바로 선택 — 영상이 있는 CCTV-01·02·04는 바로 실영상 판정.
- 사장님 앱은 `store=B|D|F|G`로 가게 선택(사당포차·황금생맥·저녁꼬치·한밤포차).
- 등장 업소·민원·판정 이벤트와 CCTV 영상은 모두 **시뮬레이션**(가상 업소, AI 생성·합성 영상)입니다. 실제 장소·인물이 아닙니다.

## 실영상 판정 (`web/3d/videojudge.js`)
- 3D 관제에서 CCTV 노드를 누르면 해당 CCTV 영상으로 전환하고, `yolo-worker.js`(YOLOv8s ONNX, WebGPU/WASM)로 매 프레임 테이블·의자를 인식합니다.
- 판정 기준점 = 박스 중심. 허가 구역(초록 점선)은 CCTV 설치 때 한 번 지정하는 값으로, CCTV별로 `CONF`에 둡니다.
- 허가 구역 밖 기물이 3초(영상 시간) 이어지면 사장님 알림("보행자 통행을 위해 옮겨 주세요"), 정리되면 "협조 감사합니다"로 마무리합니다. 사람 검출은 즉시 버리고 영상은 기기 밖으로 보내지 않습니다(업로드 0바이트).

## 1차 체험 페이지 (`web/`, 초기 버전 설명)
- 사당로30길 실제 지도 위 가상 업소 8곳(A호프~H전집)의 금요일 밤 18:00~04:00 시뮬레이션
- 보행자 점: 사당제1동 금·토 시간대별 생활인구에 비례
- 이벤트(구역 이탈·자진 시정·보행로 막힘·기록 공백·마감 알림·철수/지연) → 누르면 포차 밤 영상에서 의자 판정, 허가선 꼭짓점을 끌면 판정과 사장님 알림이 즉시 바뀜
- 역할 전환: 구청·협의체 / 사장님 / 주민
- 기록 한 줄 고쳐 보기 → 검증 시 변조 적발(SHA-256 체인 + 사장님 폰 앵커)

### 실제 데이터
| 데이터 | 출처 | 쓰는 곳 |
|---|---|---|
| 사당역 실시간 혼잡도·예측 | 서울시 실시간 도시데이터(citydata_ppltn) | `/api/citydata` (Pages Function) |
| 음식점 위치(영업 중 474곳) | 서울시 일반음식점 인허가 정보(동작구, LOCALDATA_072404_DJ), EPSG:5174→WGS84 | `web/data/sadang_restaurants.json` |
| 보행자 수 | 서울 생활인구(행정동, 사당제1동 금·토 평균) | `web/data/sadang_pop.json` |
| 도로 | © OpenStreetMap contributors (Overpass) | `web/data/roads_lite.json` |
| 골목 배경 소음(사당1동 센서 2대) | 서울 열린데이터광장 S-DoT 환경정보(OA-22833) | `/api/sdot`, `web/data/sdot_snapshot.json` |
| 먹자골목 야간 추정매출(2026년 2분기) | 서울시 상권분석서비스 추정매출-상권(OA-15572) | `web/data/night_sales_snapshot.json` |
| 사당역 막차 | 서울교통공사 지하철 호선별 첫차와 막차 정보(OA-15492) | `/api/lasttrain`, `web/data/last_train_snapshot.json` |

## 구조
```
web/                     정적 사이트 (Cloudflare Pages 배포 폴더, 빌드 없음)
  functions/api/         Pages Function (열린데이터 프록시, 키는 환경변수 SEOUL_KEY)
  3d/                    3D 관제(three.js)·실영상 판정(videojudge.js)
  models/                브라우저 추론용 YOLOv8n/s ONNX
  media/                 샘플 영상(Pexels), 합성 CCTV(alley_*, sim_*), AI 생성 CCTV + 사전 계산 박스 JSON
  data/                  열린데이터 저장본(JSON)
  index.html·admin.html·gu.html·owner.html·live.html·report.html  각 화면
scripts/
  3d/                    3D 지도 조각 추출(extract.py), 화면 캡처(shot3d.mjs)
  alley_cctv/            합성 골목 CCTV 영상 생성
  data/                  열린데이터 수집·가공
  detect/                YOLOv8 검출·박스 사전 계산(precompute_boxes.py)
  geometry/              허가선·바닥 평면 계산
  sim/                   가상 업소 시뮬레이션 데이터
  web_test/              웹 로직 테스트 (node로 실행)
docs/dev-log/            개발 작업 지시서(TASK_GPT*)·변경 기록(CHANGES_GPT*)
```

### 테스트
```bash
node scripts/web_test/test_live_core.js
node scripts/web_test/geo_math.test.mjs
node scripts/web_test/owner_app.test.mjs
node scripts/web_test/district_report.test.mjs
```

## 실행·배포
```bash
cd web && python3 -m http.server 8765        # 로컬 (혼잡도는 저장본 사용)
npx wrangler pages deploy web --project-name nightlog --branch main
```
인증키는 저장소에 넣지 않습니다. Cloudflare Pages 환경변수 `SEOUL_KEY`(secret)로 설정합니다.

## 라이선스 메모
- 의자 인식: Ultralytics YOLOv8 (AGPL-3.0) — `scripts/`에서 사용. 공개 배포 시 저장소 공개 + AGPL 표기 필요.
- 영상·지도 출처: `CREDITS.md`
