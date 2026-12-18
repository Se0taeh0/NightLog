# NightLog web/ 개선 (GPT 담당) — 한국어 UI 문구

정적 웹앱: web/index.html, web/app.js, web/style.css (Leaflet 지도, 바닐라 JS). 로컬 확인: `cd web && python3 -m http.server 8790`.
수정 허용 파일: web/index.html, web/app.js, web/style.css 만. web/live.* / web/report.html / functions/ / data/ / media/ 는 건드리지 마.
끝나면 `node --check web/app.js` 통과, 그리고 git commit (메시지 한국어 한 줄). 푸시는 하지 마.

## 할 일 (우선순위 순)
1. 배지 구분: 지도 위 시나리오(가게 8곳·사건)는 화면 상단 시계 옆에 '재생 · 시뮬레이션' 배지(회색 테두리), 실시간 모드(?live 또는 '● 지금')일 때 실제 데이터 부분(사당역 혼잡도)에는 '실시간 · HH:MM 기준' 배지(초록). 사당역 혼잡도 카드 제목 옆에 CITY.time의 HH:MM을 'HH:MM 기준'으로 항상 표시.
2. 첫 화면 30초 이해: 처음 접속 시 지도 위 중앙 하단에 닫을 수 있는 안내 카드 1장(“의자가 허가선을 넘으면 → 사장님 폰에 먼저 알림 → 들이면 '자진 시정'으로 기록 → 이 기록이 민원 때 사장님 방패가 됩니다” + 버튼 [21:43 장면 바로 보기] = 시계를 21:43(T 값은 기존 코드에서 21:43 이벤트 t를 찾아 사용)으로 옮기고 해당 카메라 판정 창 열기, [닫기]). localStorage로 한 번 닫으면 다시 안 뜸. 문구는 위 그대로, 과장어·이모지 금지.
3. 음악 관련 문구가 app.js에 있으면 '확정' 표현을 '음악 의심'으로.
4. 모바일 390x844: 상단 탭/버튼이 넘치지 않게(가로 스크롤 금지), 버튼 터치 영역 최소 32px, 피드 패널은 지도 아래로. 데스크톱 1440x860 레이아웃은 지금과 같게 유지.

## 금지
- 기존 id/class 이름 변경 금지(다른 코드가 참조): #slider #feed #kpis #tamper #tamperAll #verify #report #pop .roles [data-role] .camlink .alertmin details.src
- 새 외부 라이브러리·CDN 추가 금지. 가게 이름에 '이탈' 낙인 문구 추가 금지.
- 데이터 숫자를 지어내지 마. 화면 숫자는 기존 코드가 계산한 값만.

## 끝나면
CHANGES_GPT.md에 바꾼 것 목록 + 직접 확인한 방법을 써.
