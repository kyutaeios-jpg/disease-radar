# 📡 질병 레이더

내 위치 기반 감염병 현황 + 검색 트렌드 + 주변 의료기관을 한눈에 보여주는 웹 서비스

**[https://disease-radar-production.up.railway.app](https://disease-radar-production.up.railway.app)**

## 주요 기능

### 감염병 현황 (실제 데이터)
- 질병관리청 전수신고 API 기반
- 수두, 백일해, 유행성이하선염 시도별 발생 현황
- 인구 10만명당 발생률 기반 위험도 판정
- 전국 17개 시도 비교 테이블

### 검색 트렌드 기반 유행 추정
- 네이버 DataLab API 일간 검색량
- 감기 (9개 키워드 합산), 독감 (8개 키워드 합산)
- 전일 대비 / 전주 동일 요일 대비 변화량 표시

### 주변 의료기관
- 카카오 로컬 API 기반 3km 반경 검색
- 약국 / 병원 (내과, 이비인후과, 소아청소년과, 가정의학과)
- 진료과목 뱃지, 주소 복사, 전화 걸기, 카카오맵 길찾기

### 지도
- 카카오맵 SDK (시도별 감염병 원형 오버레이)
- 카카오맵 미사용 시 SVG 한국 지도 폴백
- 약국/병원 위치 마커

## 기술 스택

| 구분 | 기술 |
|------|------|
| 백엔드 | Python Flask |
| 프론트엔드 | Vanilla JS + CSS |
| 지도 | Kakao Maps SDK |
| 배포 | Railway |
| 감염병 데이터 | 질병관리청 전수신고 API (공공데이터포털) |
| 검색 트렌드 | 네이버 DataLab API |
| 의료기관 검색 | 카카오 로컬 API |

## 환경변수

```
DATA_GO_KR_API_KEY=     # 공공데이터포털 API 키
KAKAO_JS_KEY=           # 카카오 JavaScript 앱 키
KAKAO_REST_KEY=         # 카카오 REST API 키
NAVER_CLIENT_ID=        # 네이버 Developers Client ID
NAVER_CLIENT_SECRET=    # 네이버 Developers Client Secret
```

## 로컬 실행

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # API 키 설정
python app.py           # http://localhost:5001
```

## 데이터 캐시

- 질병관리청 API 데이터는 `cache_data.json`에 24시간 캐시
- 서버 시작 시 백그라운드에서 자동 캐시 워밍
- 캐시 없으면 데모 데이터 즉시 반환 후 백그라운드 갱신

## 데이터 출처

- [질병관리청 전수신고 감염병 발생현황](https://www.data.go.kr/data/15139178/openapi.do)
- [네이버 DataLab 검색어트렌드](https://developers.naver.com/docs/serviceapi/datalab/search/search.md)
- [카카오 로컬 API](https://developers.kakao.com/docs/latest/ko/local/dev-guide)
