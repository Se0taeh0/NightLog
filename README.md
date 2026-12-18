# NightLog · 나이트로그

2026 서울 야간경제 해커톤(Dopamine Seoul 24) HS3 — **지킨 가게까지 같이 닫히지 않도록, 지켰다는 걸 남겨 드립니다.**

달빛야장 옥외영업의 구역 준수·보행로 확보·철수 시각을 카메라로 판정하고(영상은 저장하지 않음), 고칠 수 없는 기록(해시 체인)으로 남기는 상생협약 이행 기록 서비스입니다.

## 시연 순서 (3D는 시연용 화면)
1. 메인 https://nightlog.donghee.org — 2D 지도, 21:43 구역 이탈 알림
2. 상단 **🛰 3D 시연 · CCTV 판정** → 3D 관제(시연)
3. **CCTV-02** 노드(또는 말풍선 '▶ CCTV 영상 판정 보기') → AI 생성 CCTV 영상에서 브라우저 YOLOv8 판정
4. 3초 지속 → **사장님 폰 알림 보기** → 사장님 화면(21:53 알림 → 21:56 자진 시정)

## 시연 링크 (로그인 없이 접속)
| 화면 | 링크 |
|---|---|
| 메인 (지도·타임라인 시뮬레이션) | https://nightlog.donghee.org |
| 구청 관제실 (CCTV 7대·판정 대기열, 3D) | https://nightlog.donghee.org/gu?t=224&pause=1 |
| 실영상 판정 (3D → CCTV 영상 전환, YOLOv8 허가 구역 판정) | https://nightlog.donghee.org/gu?t=224&pause=1&view=video |
| 관제실 7분할 보기 | https://nightlog.donghee.org/gu?t=224&pause=1&mode=grid |
| 거리 3D (사당로30길) | https://nightlog.donghee.org/3d?t=224&pause=1 |
| 폰 실시간 판정 데모 (YOLOv8, 브라우저 추론) | https://nightlog.donghee.org/live?demo=1 |
| 협의체 화면 (CCTV 1 장면) | https://nightlog.donghee.org/?role=council&t=223&cam=1 |
| 사장님 화면 (푸시 알림) | https://nightlog.donghee.org/?role=owner&t=240 |
| 구청 민원 처리 데스크 | https://nightlog.donghee.org/?desk=1&t=232 |

- 같은 사이트: https://nightlog.pages.dev
- 시각 고정: `t`=18:00부터 지난 분(예: 224 = 21:44), `pause=1`이면 멈춘 상태로 열림. 관제실·3D는 `cam=1~7`로 CCTV를 바로 선택.
- 등장 업소·민원·판정 이벤트는 모두 **시뮬레이션**(가상 업소 A호프~H전집)입니다.

## 1차 체험 페이지 (`web/`)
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
web/                 정적 사이트 (Leaflet, 빌드 없음)
  functions/api/     Cloudflare Pages Function (열린데이터 프록시, 키는 환경변수 SEOUL_KEY)
  media/             샘플 영상(Pexels) + 사전 계산한 의자 박스 JSON
scripts/             박스 사전 계산(YOLOv8m)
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
