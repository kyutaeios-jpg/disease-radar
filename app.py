import os
import random
import logging
from datetime import datetime, timedelta
from flask import Flask, render_template, jsonify, request
from dotenv import load_dotenv
import requests

load_dotenv()

app = Flask(__name__)
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# 공공데이터포털 API
API_BASE = "https://apis.data.go.kr/1790387/EIDAPIService"

# API 감염병명 → 앱 내부 ID 매핑
DISEASE_NAME_MAP = {
    "수두": "chickenpox",
    "백일해": "pertussis",
    "유행성이하선염": "mumps",
    "인플루엔자": "flu",
    "RSV감염증": "rsv",
    "호흡기세포융합바이러스감염증": "rsv",
    "수족구병": "hfmd",
    "엔테로바이러스감염증": "hfmd",
}

# API 지역명 → 앱 내부 지역명 매핑
REGION_NAME_MAP = {
    "서울특별시": "서울", "서울": "서울",
    "부산광역시": "부산", "부산": "부산",
    "대구광역시": "대구", "대구": "대구",
    "인천광역시": "인천", "인천": "인천",
    "광주광역시": "광주", "광주": "광주",
    "대전광역시": "대전", "대전": "대전",
    "울산광역시": "울산", "울산": "울산",
    "세종특별자치시": "세종", "세종": "세종",
    "경기도": "경기", "경기": "경기",
    "강원특별자치도": "강원", "강원도": "강원", "강원": "강원",
    "충청북도": "충북", "충북": "충북",
    "충청남도": "충남", "충남": "충남",
    "전북특별자치도": "전북", "전라북도": "전북", "전북": "전북",
    "전라남도": "전남", "전남": "전남",
    "경상북도": "경북", "경북": "경북",
    "경상남도": "경남", "경남": "경남",
    "제주특별자치도": "제주", "제주": "제주",
}

# 파일 기반 캐시 (하루 1회 갱신)
CACHE_FILE = os.path.join(os.path.dirname(__file__), "cache_data.json")
CACHE_TTL_HOURS = 24  # 24시간 캐시

# 시도별 중심 좌표 + 인구 (2025년 기준, 만 명)
REGION_COORDS = {
    "서울": (37.5665, 126.9780),
    "부산": (35.1796, 129.0756),
    "대구": (35.8714, 128.6014),
    "인천": (37.4563, 126.7052),
    "광주": (35.1595, 126.8526),
    "대전": (36.3504, 127.3845),
    "울산": (35.5384, 129.3114),
    "세종": (36.4800, 127.2890),
    "경기": (37.2750, 127.0095),
    "강원": (37.8228, 128.1555),
    "충북": (36.6357, 127.4912),
    "충남": (36.6588, 126.6728),
    "전북": (35.8200, 127.1088),
    "전남": (34.8161, 126.4629),
    "경북": (36.4919, 128.8889),
    "경남": (35.4606, 128.2132),
    "제주": (33.4996, 126.5312),
}

# 시도별 인구 (2025년 기준)
REGION_POPULATION = {
    "서울": 9411000, "부산": 3293000, "대구": 2370000, "인천": 2980000,
    "광주": 1427000, "대전": 1443000, "울산": 1106000, "세종": 388000,
    "경기": 13620000, "강원": 1534000, "충북": 1593000, "충남": 2119000,
    "전북": 1752000, "전남": 1819000, "경북": 2573000, "경남": 3240000,
    "제주": 676000,
}

# 질병 정보 (실데이터 있는 법정감염병만)
DISEASES = {
    "chickenpox": {
        "name": "수두",
        "icon": "🔴",
        "color": "#9C27B0",
        "category": "어린이",
        "description": "법정 감염병 (제2급)",
        "data_source": "질병관리청",
    },
    "pertussis": {
        "name": "백일해",
        "icon": "😮‍💨",
        "color": "#2196F3",
        "category": "어린이",
        "description": "법정 감염병 (제2급)",
        "data_source": "질병관리청",
    },
    "mumps": {
        "name": "유행성이하선염(볼거리)",
        "icon": "😷",
        "color": "#795548",
        "category": "어린이",
        "description": "법정 감염병 (제2급)",
        "data_source": "질병관리청",
    },
}


def generate_demo_data():
    """데모용 지역별 질병 데이터 생성"""
    data = {}
    now = datetime.now()
    # 계절 요인: 겨울(12-2)에 감기/독감 높음, 여름(6-8)에 수족구 높음
    month = now.month
    is_winter = month in [11, 12, 1, 2, 3]
    is_summer = month in [6, 7, 8]

    for region, (lat, lng) in REGION_COORDS.items():
        region_data = {}
        # 인구 밀집 지역 가중치
        pop_weight = 1.0
        if region in ["서울", "경기"]:
            pop_weight = 2.5
        elif region in ["부산", "인천", "대구"]:
            pop_weight = 1.5

        for disease_id, disease_info in DISEASES.items():
            base = random.randint(10, 100)

            # 계절 보정
            if disease_id in ["cold", "flu", "rsv"] and is_winter:
                base = int(base * 2.5)
            elif disease_id == "hfmd" and is_summer:
                base = int(base * 3.0)
            elif disease_id in ["cold", "flu"] and is_summer:
                base = int(base * 0.3)

            count = int(base * pop_weight)
            pop = REGION_POPULATION.get(region, 1000000)
            per_100k = round((count / pop) * 100000, 1)
            level, level_text = _calc_level(count, pop)

            # 주간 추이 (최근 4주)
            trend = []
            for w in range(4):
                week_count = max(0, count + random.randint(-30, 30))
                trend.append({
                    "week": (now - timedelta(weeks=3 - w)).strftime("%m/%d"),
                    "count": week_count,
                })

            region_data[disease_id] = {
                "count": count,
                "level": level,
                "level_text": level_text,
                "trend": trend,
                "per_100k": per_100k,
            }

        data[region] = {
            "lat": lat,
            "lng": lng,
            "population": REGION_POPULATION.get(region, 1000000),
            "diseases": region_data,
        }

    return data


def call_api(endpoint, extra_params=None):
    """공공데이터포털 API 호출"""
    api_key = os.getenv("DATA_GO_KR_API_KEY")
    if not api_key or api_key == "your_api_key_here":
        return None

    params = {
        "serviceKey": api_key,
        "numOfRows": 1000,
        "pageNo": 1,
        "resType": "2",  # 1:xml, 2:json
    }
    if extra_params:
        params.update(extra_params)

    url = f"{API_BASE}/{endpoint}"
    try:
        logger.info(f"API 호출: {url} params={extra_params}")
        resp = requests.get(url, params=params, timeout=10)
        logger.info(f"API 응답 상태: {resp.status_code}, 길이: {len(resp.text)}")
        if resp.status_code == 200:
            try:
                data = resp.json()
                return data
            except Exception:
                logger.warning(f"JSON 파싱 실패, 응답: {resp.text[:300]}")
                return None
        else:
            logger.warning(f"API 에러: {resp.status_code} {resp.text[:200]}")
    except Exception as e:
        logger.error(f"API 호출 실패: {e}")
    return None


def fetch_real_data():
    """실제 API 데이터를 가져와서 앱 형식으로 변환"""
    now = datetime.now()

    # 파일 캐시 확인
    if os.path.exists(CACHE_FILE):
        try:
            import json as _json
            with open(CACHE_FILE, "r") as f:
                cached = _json.load(f)
            cached_time = datetime.fromisoformat(cached["timestamp"])
            hours_old = (now - cached_time).total_seconds() / 3600
            if hours_old < CACHE_TTL_HOURS:
                logger.info(f"캐시 사용 ({hours_old:.1f}시간 전 데이터)")
                return cached["data"]
            else:
                logger.info(f"캐시 만료 ({hours_old:.1f}시간 경과), 새로 가져옵니다")
        except Exception as e:
            logger.warning(f"캐시 읽기 실패: {e}")

    api_key = os.getenv("DATA_GO_KR_API_KEY")
    if not api_key or api_key == "your_api_key_here":
        return None

    current_year = str(now.year)

    # 시도코드 매핑 (API 정의서 기준)
    SIDO_CODES = {
        "01": "서울", "02": "부산", "03": "대구", "04": "인천",
        "05": "광주", "06": "대전", "07": "울산", "08": "경기",
        "09": "강원", "10": "충북", "11": "충남", "12": "전북",
        "13": "전남", "14": "경북", "15": "경남", "16": "제주",
        "17": "세종",
    }

    # 각 시도별 발생수 데이터 수집
    all_items = []
    for sido_cd, sido_nm in SIDO_CODES.items():
        raw = call_api("Region", {
            "searchType": "1",
            "searchYear": current_year,
            "searchSidoCd": sido_cd,
        })
        if raw:
            items = _extract_items(raw)
            # 해당 시도 데이터만 추출 (전국 데이터 제외)
            for item in items:
                if item.get("sidoCd") == sido_cd:
                    all_items.append(item)

    if not all_items:
        return None

    # 지역별 데이터 구조 초기화
    result = {}
    for region, (lat, lng) in REGION_COORDS.items():
        result[region] = {
            "lat": lat,
            "lng": lng,
            "population": REGION_POPULATION.get(region, 1000000),
            "diseases": {},
        }
        for disease_id in DISEASES:
            result[region]["diseases"][disease_id] = {
                "count": 0,
                "level": "safe",
                "level_text": "낮음",
                "trend": [],
                "per_100k": 0,
            }

    # 수집된 데이터 파싱
    logger.info(f"전체 수집 항목 수: {len(all_items)}")
    for item in all_items:
        disease_name = item.get("icdNm", "")
        region_name = item.get("sidoNm", "")
        count_str = item.get("resultVal", "0")
        # 쉼표 제거 (예: "6,460" → "6460")
        count = _safe_int(count_str.replace(",", "") if isinstance(count_str, str) else count_str)

        disease_id = DISEASE_NAME_MAP.get(disease_name)
        region_short = REGION_NAME_MAP.get(region_name)

        if disease_id and region_short and region_short in result:
            d = result[region_short]["diseases"][disease_id]
            d["count"] += count
            pop = REGION_POPULATION.get(region_short)
            d["per_100k"] = round((d["count"] / pop) * 100000, 1) if pop else 0
            d["level"], d["level_text"] = _calc_level(d["count"], pop)

    # 주간 추이는 아직 단일 시점이므로 더미로 보충
    for region in result:
        for disease_id in result[region]["diseases"]:
            d = result[region]["diseases"][disease_id]
            if not d["trend"]:
                base = d["count"]
                for w in range(4):
                    week_count = max(0, base + random.randint(-int(base * 0.3) - 1, int(base * 0.3) + 1))
                    d["trend"].append({
                        "week": (now - timedelta(weeks=3 - w)).strftime("%m/%d"),
                        "count": week_count if w < 3 else base,
                    })

    # 파일 캐시 저장
    try:
        import json as _json
        with open(CACHE_FILE, "w") as f:
            _json.dump({"timestamp": now.isoformat(), "data": result}, f, ensure_ascii=False)
        logger.info(f"캐시 저장 완료: {CACHE_FILE}")
    except Exception as e:
        logger.warning(f"캐시 저장 실패: {e}")

    return result


def _extract_items(api_response):
    """API 응답에서 items 리스트 추출 (다양한 응답 구조 대응)"""
    if isinstance(api_response, list):
        return api_response
    if isinstance(api_response, dict):
        # 구조 1: {response: {body: {items: {item: [...]}}}}
        body = api_response.get("response", {}).get("body", {})
        items = body.get("items", {})
        if isinstance(items, dict):
            item_list = items.get("item", [])
            return item_list if isinstance(item_list, list) else [item_list]
        if isinstance(items, list):
            return items
        # 구조 2: {data: [...]}
        if "data" in api_response:
            return api_response["data"] if isinstance(api_response["data"], list) else []
        # 구조 3: 최상위가 리스트
        for key in api_response:
            if isinstance(api_response[key], list):
                return api_response[key]
    return []


def _safe_int(val):
    try:
        return int(val) if val else 0
    except (ValueError, TypeError):
        return 0


def _safe_float(val):
    try:
        return float(val) if val else 0.0
    except (ValueError, TypeError):
        return 0.0


def _calc_level(count, population=None):
    """인구 대비 10만명당 발생률 기반 위험도 판정"""
    if population and population > 0:
        rate = (count / population) * 100000
    else:
        rate = count  # 인구 정보 없으면 절대값 폴백

    # 10만명당 기준
    # 30명 초과 → 매우 높음
    # 15명 초과 → 높음
    # 5명 초과 → 보통
    # 5명 이하 → 낮음
    if rate > 30:
        return "danger", "매우 높음"
    elif rate > 15:
        return "warning", "높음"
    elif rate > 5:
        return "caution", "보통"
    return "safe", "낮음"


@app.route("/")
def index():
    kakao_key = os.getenv("KAKAO_JS_KEY", "")
    return render_template("index.html", kakao_key=kakao_key)


@app.route("/api/diseases")
def get_diseases():
    """질병 목록 반환"""
    return jsonify(DISEASES)


@app.route("/api/data")
def get_data():
    """지역별 질병 데이터 반환"""
    # 캐시 파일이 있으면 즉시 반환 (fetch_real_data가 캐시를 읽음)
    if os.path.exists(CACHE_FILE):
        real_data = fetch_real_data()
        if real_data:
            return jsonify({
                "source": "api",
                "updated": datetime.now().strftime("%Y-%m-%d %H:%M"),
                "data": real_data,
            })

    # 캐시 없으면 데모 데이터 즉시 반환 (백그라운드에서 캐시 워밍 중)
    demo = generate_demo_data()
    return jsonify({
        "source": "demo",
        "updated": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "data": demo,
    })


@app.route("/api/region/<region_name>")
def get_region_detail(region_name):
    """특정 지역 상세 데이터"""
    data = generate_demo_data()
    if region_name in data:
        return jsonify({
            "region": region_name,
            "source": "demo",
            **data[region_name],
        })
    return jsonify({"error": "지역을 찾을 수 없습니다"}), 404


@app.route("/api/reverse-geocode")
def reverse_geocode():
    """좌표 → 지역명 변환"""
    lat = float(request.args.get("lat", 37.5665))
    lng = float(request.args.get("lng", 126.9780))

    # 카카오 역지오코딩 시도
    kakao_rest_key = os.getenv("KAKAO_REST_KEY")
    if kakao_rest_key:
        try:
            resp = requests.get(
                "https://dapi.kakao.com/v2/local/geo/coord2regioncode.json",
                params={"x": lng, "y": lat},
                headers={"Authorization": f"KakaoAK {kakao_rest_key}"},
                timeout=3,
            )
            if resp.status_code == 200:
                docs = resp.json().get("documents", [])
                if docs:
                    region_1 = docs[0].get("region_1depth_name", "")
                    region_short = REGION_NAME_MAP.get(region_1, region_1)
                    return jsonify({
                        "region": region_short,
                        "address": docs[0].get("address_name", ""),
                        "lat": lat, "lng": lng,
                    })
        except Exception:
            pass

    # 폴백: 가장 가까운 지역 찾기
    min_dist = float("inf")
    closest = "서울"
    for region, (rlat, rlng) in REGION_COORDS.items():
        dist = (lat - rlat) ** 2 + (lng - rlng) ** 2
        if dist < min_dist:
            min_dist = dist
            closest = region

    return jsonify({"region": closest, "lat": lat, "lng": lng})


@app.route("/api/nearby")
def nearby():
    """주변 약국/병원 검색 (카카오 로컬 API)"""
    lat = float(request.args.get("lat", 37.5665))
    lng = float(request.args.get("lng", 126.9780))
    place_type = request.args.get("type", "pharmacy")  # pharmacy or hospital

    kakao_rest_key = os.getenv("KAKAO_REST_KEY")
    if not kakao_rest_key:
        return jsonify({"places": [], "error": "카카오 REST API 키가 설정되지 않았습니다"})

    if place_type == "pharmacy":
        # 약국은 카테고리 검색
        try:
            resp = requests.get(
                "https://dapi.kakao.com/v2/local/search/category.json",
                params={
                    "category_group_code": "PM9",
                    "x": lng, "y": lat,
                    "radius": 3000, "size": 15, "sort": "distance",
                },
                headers={"Authorization": f"KakaoAK {kakao_rest_key}"},
                timeout=5,
            )
            if resp.status_code == 200:
                places = _parse_kakao_places(resp.json())
                return jsonify({"places": places})
        except Exception as e:
            logger.error(f"카카오 로컬 API 호출 실패: {e}")
    else:
        # 병원은 키워드 검색으로 내과/이비인후과/소아과/가정의학과 필터
        all_places = []
        for keyword in ["내과", "이비인후과", "소아청소년과", "가정의학과"]:
            try:
                resp = requests.get(
                    "https://dapi.kakao.com/v2/local/search/keyword.json",
                    params={
                        "query": keyword,
                        "x": lng, "y": lat,
                        "radius": 3000, "size": 5, "sort": "distance",
                        "category_group_code": "HP8",
                    },
                    headers={"Authorization": f"KakaoAK {kakao_rest_key}"},
                    timeout=5,
                )
                if resp.status_code == 200:
                    all_places.extend(_parse_kakao_places(resp.json()))
            except Exception as e:
                logger.error(f"병원 검색 실패 ({keyword}): {e}")

        # 중복 제거 (이름+주소 기준) 및 거리순 정렬
        seen = set()
        unique = []
        for p in sorted(all_places, key=lambda x: x["distance"]):
            key = f"{p['name']}_{p['address']}"
            if key not in seen:
                seen.add(key)
                unique.append(p)
        return jsonify({"places": unique[:15]})

    return jsonify({"places": [], "error": "검색 실패"})


def _parse_kakao_places(data):
    """카카오 로컬 API 응답을 파싱"""
    now = datetime.now()
    places = []
    for doc in data.get("documents", []):
        category = doc.get("category_name", "")
        # 진료과목 추출
        specialty = ""
        if "내과" in category or "내과" in doc.get("place_name", ""):
            specialty = "내과"
        elif "이비인후과" in category or "이비인후과" in doc.get("place_name", ""):
            specialty = "이비인후과"
        elif "소아" in category or "소아" in doc.get("place_name", ""):
            specialty = "소아청소년과"
        elif "가정의학" in category or "가정의학" in doc.get("place_name", ""):
            specialty = "가정의학과"

        places.append({
            "name": doc.get("place_name", ""),
            "address": doc.get("road_address_name", "") or doc.get("address_name", ""),
            "phone": doc.get("phone", ""),
            "distance": int(doc.get("distance", 0)),
            "lat": float(doc.get("y", 0)),
            "lng": float(doc.get("x", 0)),
            "url": doc.get("place_url", ""),
            "category": category,
            "specialty": specialty,
        })
    return places


@app.route("/api/trends")
def trends():
    """네이버 DataLab 검색 트렌드 (감기/독감)"""
    naver_id = os.getenv("NAVER_CLIENT_ID")
    naver_secret = os.getenv("NAVER_CLIENT_SECRET")

    if not naver_id or not naver_secret:
        return jsonify({"source": "demo", "trends": _demo_trends()})

    # 최근 14일 트렌드 (오늘 제외)
    end_date = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
    start_date = (datetime.now() - timedelta(days=15)).strftime("%Y-%m-%d")

    keywords = [
        {"name": "감기", "keywords": [
            "감기", "감기 증상", "감기약", "콧물", "기침",
            "목감기", "코감기", "감기 빨리 낫는법", "감기 병원",
        ]},
        {"name": "독감", "keywords": [
            "독감", "인플루엔자", "독감 증상", "독감 검사",
            "독감 예방접종", "독감약", "타미플루", "독감 열",
        ]},
    ]

    try:
        resp = requests.post(
            "https://openapi.naver.com/v1/datalab/search",
            headers={
                "X-Naver-Client-Id": naver_id,
                "X-Naver-Client-Secret": naver_secret,
                "Content-Type": "application/json",
            },
            json={
                "startDate": start_date,
                "endDate": end_date,
                "timeUnit": "date",
                "keywordGroups": [
                    {"groupName": kw["name"], "keywords": kw["keywords"]}
                    for kw in keywords
                ],
            },
            timeout=5,
        )

        if resp.status_code == 200:
            data = resp.json()
            results = []
            for group in data.get("results", []):
                name = group.get("title", "")
                periods = group.get("data", [])
                values = [p.get("ratio", 0) for p in periods]

                # 추이 방향 계산
                if len(values) >= 2:
                    last = values[-1]
                    prev = values[-2]
                    if prev > 0:
                        change_pct = ((last - prev) / prev) * 100
                    else:
                        change_pct = 0
                else:
                    change_pct = 0

                if change_pct > 5:
                    direction = "up"
                    change_str = f"+{change_pct:.0f}%"
                elif change_pct < -5:
                    direction = "down"
                    change_str = f"{change_pct:.0f}%"
                else:
                    direction = "flat"
                    change_str = f"{change_pct:+.0f}%"

                results.append({
                    "name": name,
                    "direction": direction,
                    "change": change_str,
                    "values": values,
                    "periods": [p.get("period", "") for p in periods],
                })

            return jsonify({"source": "naver", "trends": results})
        else:
            logger.warning(f"네이버 DataLab API 에러: {resp.status_code} {resp.text[:200]}")
    except Exception as e:
        logger.error(f"네이버 DataLab API 호출 실패: {e}")

    return jsonify({"source": "demo", "trends": _demo_trends()})


def _demo_trends():
    return [
        {"name": "감기", "direction": "up", "change": "+12%", "values": [30, 35, 28, 40, 55, 62, 70], "periods": []},
        {"name": "독감", "direction": "down", "change": "-8%", "values": [80, 75, 60, 50, 45, 40, 35], "periods": []},
    ]


def _warm_cache():
    """서버 시작 시 백그라운드에서 캐시 워밍"""
    import threading
    def _do():
        logger.info("캐시 워밍 시작...")
        fetch_real_data()
        logger.info("캐시 워밍 완료")
    t = threading.Thread(target=_do, daemon=True)
    t.start()


# 서버 시작 시 캐시 워밍 (캐시 없을 때만)
if not os.path.exists(CACHE_FILE):
    _warm_cache()


if __name__ == "__main__":
    app.run(debug=True, port=5001)
