<div align="center">

# 🌙 나이트로그 NightLog

**지킨 가게까지 같이 닫히지 않도록, 지켰다는 걸 남겨 드립니다.**

🏆 **2026 서울 야간경제 해커톤 대상 (서울시장상 · 본선 40팀 중 1위)**

주제 02 「공공 상생」 · 팀 HS3 · 서울 성수 KT&G 상상플래닛 · 2026.12.18–19

**[▶ 라이브 데모](https://nightlog.donghee.org)** · [관제 콘솔](https://nightlog.donghee.org/admin) · [사장님 앱](https://nightlog.donghee.org/owner?store=B) · [CCTV 실영상 판정](https://nightlog.donghee.org/gu?t=223&pause=1&view=video)

🌐 [English](#-english)

`YOLOv8 (브라우저 추론)` · `ONNX Runtime Web` · `three.js 3D 관제` · `Leaflet` · `SHA-256 해시 체인` · `서울 열린데이터` · `Cloudflare Pages`

</div>

<p align="center">
  <img src="docs/screenshots/control.jpg" width="100%">
</p>
<p align="center"><sub>구청 관제 화면 · 브라우저 YOLOv8 판정 (시연용 CCTV 영상은 AI 생성)</sub></p>
<p align="center">
  <img src="docs/screenshots/complaint.jpg" width="100%">
</p>
<p align="center"><sub>민원 처리 데스크 · 민원이 들어온 시각의 판정 기록으로 바로 종결</sub></p>

---

## ⚡ 30초 요약

| | |
| --- | --- |
| **무엇이 문제인가** | 달빛야장 옥외영업 민원은 대부분 **구역 이탈·심야영업**. 그런데 가게별로 지켰는지 남는 기록이 없어서, 규칙을 지킨 가게도 골목 전체와 같이 제한을 받음 |
| **무엇을 하나** | CCTV 화면에서 테이블·의자가 **허가선 밖으로 나갔는지, 보행로가 막혔는지, 제때 철수했는지** 판정 |
| **누구에게 먼저 알리나** | 단속보다 **사장님 폰 알림이 먼저**. 정리하면 "자진 시정"으로 기록 |
| **기록은 어떻게** | 영상은 저장하지 않고 판정 결과만 **고칠 수 없는 기록(SHA-256 해시 체인)** 으로 남김. 한 줄만 고쳐도 검증에서 걸림 |
| **구청은 뭘 얻나** | 업소명 없는 **골목 준수율**과, 민원이 오면 출동 전에 바로 확인할 근거 |

> 시연용 MVP예요. 등장 업소·민원·판정 이벤트와 CCTV 영상은 모두 **시뮬레이션**(가상 업소, AI 생성·합성 영상)이고, 실제 장소·인물이 아니에요.

---

## 🎬 시연 흐름 (5단계)

[라이브 데모](https://nightlog.donghee.org)를 열면 3D 현장에서 시작해요. 오른쪽 아래 **시연 진행 바**의 `다음 →`(또는 키보드 → / PageDown)로 넘어가요.

1. **🛰 현장**: 21:43 사당로30길, 3D 관제
2. **📹 CCTV 판정**: CCTV-02 실영상에서 브라우저 YOLOv8이 허가선 밖 테이블·의자를 감지하고, 3초 뒤 사장님 폰으로 알림
3. **📱 사장님**: 21:43 알림 → 21:47 정리 완료(전·후 클립), 자진 시정으로 기록
4. **🔗 기록**: 30초 실사 CCTV의 실시간 판정이 이벤트로 쌓이고, 관리자 페이지에서 해시 체인을 검증
5. **📮 민원**: 21:50 민원 접수 → 창동곱창 CCTV-04의 21:43 이탈 기록 확인 → "21:47 이미 자진 시정"이면 정리된 장면을 보여 주고 **출동 없이 종결**

---

## 👥 누가, 어떤 화면을 쓰나요

| 화면 | 쓰는 사람 | 하는 일 | 링크 |
| --- | --- | --- | --- |
| 🛰 3D 관제 | 구청 관제실 | CCTV 7대 · 판정 대기열 · 7분할 보기 | [열기](https://nightlog.donghee.org/gu?t=223&pause=1) · [7분할](https://nightlog.donghee.org/gu?t=223&pause=1&mode=grid) · [거리 3D](https://nightlog.donghee.org/3d?t=223&pause=1) |
| 📹 실영상 판정 | 구청 관제실 | CCTV 영상 위 허가선·YOLO 박스로 이탈 판정 | [CCTV-02](https://nightlog.donghee.org/gu?t=223&pause=1&view=video) · [CCTV-01](https://nightlog.donghee.org/gu?t=223&pause=1&cam=1) · [CCTV-04](https://nightlog.donghee.org/gu?t=223&pause=1&cam=4) |
| 🖥 운영 관제 콘솔 | 상생협의체·구청 | 지도 · 점포 현황 · 실시간 이벤트 · 기록 검증 | [열기](https://nightlog.donghee.org/admin) |
| 📊 구청 익명 리포트 | 구청 | 업소명 없이 골목 준수율만 집계 | [열기](https://nightlog.donghee.org/admin?role=gu) |
| 📮 민원 처리 데스크 | 구청 민원 담당 | 민원 → 판정 기록 → 출동 여부 결정 | [열기](https://nightlog.donghee.org/admin?desk=1&t=232) |
| 📱 사장님 앱 | 업소 사장님 | 알림 · 내 가게 클립 · 기록 검증 | [열기](https://nightlog.donghee.org/owner?store=B) |
| 🎥 내 카메라 판정 | 누구나 | 내 카메라로 YOLOv8 실시간 판정 (브라우저 추론) | [열기](https://nightlog.donghee.org/live?demo=1) |

- 모든 화면은 **로그인 없이** 열려요. 백업 주소: https://nightlog.pages.dev (예전 링크 `/?role=…`, `/?desk=1`은 `/admin`으로 자동 이동)
- 주소 옵션: `t`는 18:00부터 지난 분(223 = 21:43), `pause=1`은 멈춘 상태, `cam=1~7`은 CCTV 바로 선택, `demo=1`일 때만 시연 진행 바 표시
- 사장님 앱 `store=B|D|F|G`: 사당포차 · 황금생맥 · 저녁꼬치 · 한밤포차

---

## 🧠 판정은 이렇게 해요

1. **허가 구역**: CCTV 설치 때 화면 위에 허가선(초록 점선)을 **한 번** 지정 (CCTV별 `CONF`)
2. **인식**: `yolo-worker.js`가 YOLOv8s ONNX(WebGPU/WASM)로 매 프레임 테이블·의자를 인식
3. **판정**: 박스 중심이 허가 구역 밖에 **3초 이상** 머무르면 이탈 (`web/3d/videojudge.js`)
4. **알림**: 사장님 폰에 "보행자 통행을 위해 옮겨 주세요" → 정리되면 "협조 감사합니다"
5. **개인정보**: 사람 검출은 즉시 버리고, 영상은 기기 밖으로 보내지 않음 (**업로드 0바이트**)
6. **기록**: 판정 이벤트를 SHA-256 해시 체인으로 잇고 사장님 폰에 앵커를 남겨, 한 줄만 고쳐도 변조로 적발

---

## 📡 쓴 공공데이터

| 데이터 | 출처 | 쓰는 곳 |
| --- | --- | --- |
| 사당역 실시간 혼잡도·예측 | 서울시 실시간 도시데이터 (citydata_ppltn) | `/api/citydata` |
| 음식점 위치 (영업 중 474곳) | 서울시 일반음식점 인허가 정보 (동작구, LOCALDATA_072404_DJ) | `web/data/sadang_restaurants.json` |
| 보행자 수 | 서울 생활인구 (사당제1동 금·토 평균) | `web/data/sadang_pop.json` |
| 골목 배경 소음 (센서 2대) | 서울 열린데이터광장 S-DoT 환경정보 (OA-22833) | `/api/sdot`, `web/data/sdot_snapshot.json` |
| 먹자골목 야간 추정매출 (2026년 2분기) | 서울시 상권분석서비스 추정매출-상권 (OA-15572) | `web/data/night_sales_snapshot.json` |
| 사당역 막차 | 서울교통공사 지하철 첫차·막차 정보 (OA-15492) | `/api/lasttrain`, `web/data/last_train_snapshot.json` |
| 도로 | © OpenStreetMap contributors (Overpass) | `web/data/roads_lite.json` |

---

## 🚀 바로 실행

```bash
cd web
python3 -m http.server 8765      # http://localhost:8765 (혼잡도 등은 저장본 사용)
```

배포 (Cloudflare Pages):

```bash
npx wrangler pages deploy web --project-name nightlog --branch main
```

> 인증키는 저장소에 넣지 않아요. Cloudflare Pages 환경변수 `SEOUL_KEY`(secret)로 설정해요.

테스트:

```bash
node scripts/web_test/test_live_core.js
node scripts/web_test/geo_math.test.mjs
node scripts/web_test/owner_app.test.mjs
node scripts/web_test/district_report.test.mjs
```

---

## 📂 폴더 안내

| 폴더 | 무엇 |
| --- | --- |
| [`web/`](web) | **최종 제출물.** 정적 사이트 (빌드 없음, Cloudflare Pages 배포 폴더) |
| [`web/3d/`](web/3d) | 3D 관제(three.js) · 실영상 판정(`videojudge.js`) |
| [`web/functions/api/`](web/functions/api) | 열린데이터 프록시 (Pages Function) |
| [`web/models/`](web/models) | 브라우저 추론용 YOLOv8n/s ONNX |
| [`web/media/`](web/media) | 샘플·합성·AI 생성 CCTV 영상과 사전 계산 박스 |
| [`scripts/`](scripts) | 데이터 가공 · 검출 · 기하 계산 · 시뮬레이션 · 테스트 (`3d/` `alley_cctv/` `data/` `detect/` `geometry/` `sim/` `web_test/`) |
| [`docs/dev-log/`](docs/dev-log) | 개발 작업 지시서 · 변경 기록 |
| [`docs/screenshots/`](docs/screenshots) | README용 화면 캡처 |

> 본선 최종 제출 커밋은 [`3c59307`](https://github.com/Se0taeh0/NightLog/commit/3c59307) (2026-12-19 06:40 KST, 마감 07:00 전)이에요. 이후 변경은 문서와 폴더 정리뿐이고, `web/`은 안내 문서(`web/README.md`) 하나만 더했어요.

---

## 🚧 아직 안 된 것

- 실제 골목 CCTV로 현장 실증 (지금은 가상 업소·합성 영상)
- 야간·중간 거리에서 겹친 의자 인식률 높이기
- 실증 전 개인정보보호법 적용 범위 법률 자문

---

## 📜 사용한 오픈소스와 라이선스

| 이름 | 용도 | 라이선스 |
| --- | --- | --- |
| Ultralytics YOLOv8 | 테이블·의자 인식 | AGPL-3.0 |
| ONNX Runtime Web | 브라우저 추론 | MIT |
| three.js | 3D 관제 | MIT |
| Leaflet | 지도 | BSD-2-Clause |
| OpenStreetMap | 도로 데이터 | ODbL |

YOLOv8(AGPL-3.0)을 쓰기 때문에 이 저장소도 [AGPL-3.0](LICENSE)로 공개해요. 영상·지도·3D 모델 출처는 [`CREDITS.md`](CREDITS.md)에 있어요.

---

## 🌐 English

**NightLog**: *so that shops that followed the rules don't get shut down with the rest, we keep proof that they did.*

🏆 **Grand Prize, 2026 Seoul Night Economy Hackathon (Seoul Mayor's Award · 1st of 40 finalist teams)** · Theme 02 "Public Coexistence" · Team HS3 · KT&G Sangsang Planet, Seongsu, Seoul · Dec 18–19, 2026

**[▶ Live demo](https://nightlog.donghee.org)** · [Ops console](https://nightlog.donghee.org/admin) · [Owner app](https://nightlog.donghee.org/owner?store=B) · [CCTV judging](https://nightlog.donghee.org/gu?t=223&pause=1&view=video)

**Summary**

- **Problem**: Most complaints about Seoul's outdoor night-market seating (*Dalbit Yajang*) are about tables spilling outside the permitted zone or operating too late. There is no per-shop record, so shops that follow the rules get restricted together with the whole alley.
- **Solution**: From CCTV footage, NightLog judges whether tables and chairs left the permitted zone, whether the walkway is blocked, and whether the shop cleared up on time.
- **Owner first**: The shop owner gets a phone alert before any enforcement. Fixing it is logged as a voluntary correction.
- **Tamper-proof log**: Video is never stored. Only the judgments are kept in a SHA-256 hash chain, so editing a single line fails verification.
- **For the district office**: An anonymous compliance rate per alley, and evidence to check a complaint before dispatching staff.

> This is a demo MVP. All shops, complaints, events and CCTV footage are simulated (fictional shops, AI-generated or composited video).

**How judging works**: the permitted zone is drawn once per camera at install time → YOLOv8s (ONNX, WebGPU/WASM) detects tables and chairs in the browser every frame → an object whose box center stays outside the zone for 3 seconds triggers an owner alert → people detections are dropped immediately and no video leaves the device (0-byte upload).

**Run locally**

```bash
cd web && python3 -m http.server 8765
```

**Open data used**: Seoul real-time city data (crowding), restaurant licenses (Dongjak-gu), living population, S-DoT noise sensors, commercial-district night sales, last-train times, OpenStreetMap roads.

**License**: AGPL-3.0 (uses Ultralytics YOLOv8). Media and map credits are in [`CREDITS.md`](CREDITS.md).
