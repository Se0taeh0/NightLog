# web

나이트로그 시연 사이트예요. 빌드 없이 이 폴더 그대로 Cloudflare Pages에 배포해요.

| 파일·폴더 | 화면 |
| --- | --- |
| `index.html` | 첫 화면(3D 현장에서 시연 시작) |
| `gu.html` · `3d/` | 구청 3D 관제, CCTV 실영상 판정 |
| `admin.html` | 운영 관제 콘솔, 구청 익명 리포트, 민원 처리 데스크 |
| `owner.html` | 사장님 앱 |
| `live.html` · `yolo-worker.js` | 내 카메라 YOLOv8 실시간 판정 |
| `report.html` | 골목 준수율 리포트 |
| `functions/api/` | 서울 열린데이터 프록시 |
| `models/` · `media/` · `data/` | YOLO 모델, 시연 영상, 열린데이터 저장본 |
