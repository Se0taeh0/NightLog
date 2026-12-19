# TASK_GPT3 — 구청 관제실을 'Urbis' 레퍼런스 스타일로 다시 입히기

## 레퍼런스 (먼저 이미지를 직접 볼 것)
- `ref/urbis_4.png`, `ref/urbis_5.png`: 전체 화면(모니터 목업). `ref/urbis_1.png`~`urbis_3.png`, `ref/urbis.png`: 카드·마커 클로즈업. `ref/urbis_6.png`: Location 카드.
- 출처: Dribbble "Urbis Dashboard - City Task Management SaaS"(RonDesignLab). **이미지·로고·아이콘을 복사하지 말고 레이아웃·분위기만 참고**. ref 파일은 web/에 넣지 않는다.

## 레퍼런스 디자인 요약
- **화면 전체가 지도/장면(full-bleed)**, 그 위에 떠 있는 **어두운 유리 카드**(반투명 #0e1412 약 60~70%, backdrop-filter blur 20px, 1px 흰 테두리 8~12% 투명, 큰 라운드 24~28px).
- 왼쪽 위: 작은 원형 로고 + 서비스명, 그 아래 **큰 제목**(예 `Task #241639` → 우리: `CCTV-02 · B포차`), 얇고 큰 글씨(weight 300, 숫자 강조).
- 위 가운데: 알약(pill) 모양 탭 하나(`Work` → 우리: `관제` / `거리 3D`), 오른쪽 위: 알약 버튼 묶음(Create/Reports → 우리: `기록 내보내기`, `출처`).
- 왼쪽 중간: 유리 패널 = 검색창("주소·가게 검색") + 2열 알약 버튼 그리드(Measure/Locate/Print/Edit → 우리: `허가선`, `보행 구역`, `판정 박스`, `전체 보기`; 토글형).
- 지도 위 마커: **무지갯빛(iridescent) 유리 알약 라벨**(`Park-13` → 우리 가게명), 흰 점선 원(관심 반경 → 판정 구역), 주황 빛나는 점(→ 알림 중 이벤트 위치). 흰 알약 라벨 `241639 · Mow`(→ `21:43 · 의자 4개 허가선 밖`) + 작은 흰 카드 버튼(`시정 기한 21:53`).
- **아래쪽 카드 한 줄**(가로 스크롤 가능): LOCATION(미니 지도+주소: 사당로30길 / 전봇대 #3), TASK STATUS(→ 판정 상태 단계 표시), TASK COST(→ 오늘 운영 현황 숫자), 작은 숫자 카드(`18 hrs` → 알림 중/확인 필요/공백 수), TASK DETAILS(동심원 레이더 + 필드: TASK ID → 기록 번호, INSTALLED → 설치일, REPLACED, OPEN TASK COUNT → 미처리 건수), INITIATIVES/Files(→ Isaac 고품질 렌더 썸네일 겹친 파일 아이콘).
- 카드 라벨: 아주 작은 대문자/자간 넓은 회색 라벨(11px, letter-spacing .12em, #9aa39f) + 아래 큰 흰 값. 오른쪽 위 작은 ↗ 아이콘.
- 색: 배경 장면 + 검정 유리, 강조는 흰색, 상태색은 최소(정상 #3ddc84, 알림 주황 #ff9a3c 빛 번짐, 확인 필요 #ff4d4f, 공백 회색). 폰트 시스템 산세리프(Pretendard/Apple SD Gothic Neo/Segoe UI), 숫자 tabular, weight 300~500.

## 할 일 (`web/gu.html`, `web/gu.js`, `web/gu.css`, 필요하면 `web/3d/ui.css`)
1. 관제실 기본 화면 = **선택된 CCTV 영상이 화면 전체 배경**(full-bleed, 기본 CCTV-02, 시각 t=224). 그 위에 위 구성대로 유리 카드 배치. 기존 판정 오버레이(허가선·보행 구역·기물 박스)는 배경 영상 위에 레퍼런스 마커 스타일(무지갯빛 알약, 점선 원, 주황 빛점)로 다시 그린다.
2. **CCTV 7대 선택**: 오른쪽 세로 줄에 작은 유리 썸네일 7개(라이브 렌더, 상태 테두리/점, `CCTV-0n`, 가게명). 누르면 배경 전환. "7분할 보기" 알약 버튼으로 기존 그리드 모드도 유지(그리드도 같은 유리 스타일).
3. 판정 대기열은 오른쪽 위 유리 카드(접기 가능), 줄마다 상태 칩·시정 남은 시간 막대·'이 CCTV 보기'.
4. 하단 카드 줄은 위 매핑대로. 숫자는 기존 시뮬레이션 계산 재사용, '시뮬레이션' 작은 배지 유지. 개인정보 문구 유지("판정은 테이블·의자만 · 사람·얼굴 미처리 …").
5. Isaac 렌더 카드: `3d/isaac/list.json`을 읽어 파일 아이콘처럼 겹친 썸네일, 누르면 크게(라이트박스).
6. 하단 타임라인/재생은 레퍼런스 톤의 얇은 알약 바로.
7. 모바일(390px): 배경 영상 위쪽 55%, 제목+상태 칩, 아래로 카드 세로 스택, CCTV 썸네일 가로 스크롤.
8. `3d.html` 상단 탭/버튼도 같은 유리·알약 톤으로 맞춘다(구조 변경은 최소).

## 하지 말 것
- 수정 허용: `web/gu.*`, `web/3d.html`, `web/3d.js`, `web/3d/**`(장면 로직은 필요한 만큼만), `CHANGES_GPT3.md`. 그 외 수정 금지(`web/app.js`, `index.html`, `live*`, `report.html`, `functions/**`, `3d_export*`).
- EVENTS·가게·시나리오 숫자 변경 금지. 외부 CDN·웹폰트 금지. 레퍼런스 이미지 사용 금지. 푸시 금지(커밋만).

## 검사
- `node --check`; `cd web && python3 -m http.server 8797 &`;
- `node scripts/3d/shot3d.mjs "http://127.0.0.1:8797/gu.html?t=224&pause=1" shots/u_gu.png`, `?cam=5&t=390&pause=1`, 7분할 모드, `3d.html?view=overview&t=224&pause=1`, 390×844 모바일. logs 오류 0, fps 30 이상.
- 스크린샷을 `ref/urbis_4.png`와 나란히 보고 차이(유리감, 여백, 글씨 크기, 겹침)를 고치기 최소 3회.
- `CHANGES_GPT3.md` 작성 후 한국어 메시지로 커밋.
