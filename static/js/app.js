// 질병 레이더 v2.0 — 카카오맵 전용
const App = {
    diseases: {},
    data: {},
    myRegion: null,
    myLat: null,
    myLng: null,
    activeFilter: "all",
    selectedDisease: "chickenpox",
    activeMapLayer: "disease",
    nearbyType: "pharmacy",
    map: null,
    mapMarkers: [],
    nearbyMarkers: [],
    myMarker: null,

    async init() {
        await this.loadDiseases();
        await this.loadData();

        if (typeof kakao !== "undefined" && kakao.maps && kakao.maps.load) {
            kakao.maps.load(() => {
                console.log("카카오맵 SDK 로드 완료");
                this.mapAvailable = true;
                this.initMap();
                this.getUserLocation();
                this.bindEvents();
                this.renderTrends();
            });
        } else {
            console.warn("카카오맵 SDK 미로드 — SVG 지도로 대체");
            this.mapAvailable = false;
            this.initFallbackMap();
            this.getUserLocation();
            this.bindEvents();
            this.renderTrends();
        }
    },

    // === 데이터 ===
    async loadDiseases() {
        const resp = await fetch("/api/diseases");
        this.diseases = await resp.json();
        this.populateDiseaseSelect();
    },

    async loadData() {
        const resp = await fetch("/api/data");
        const result = await resp.json();
        this.data = result.data;
        this.dataSource = result.source;
        document.getElementById("updateTime").textContent =
            result.updated ? `${result.updated} 기준` : "";
    },

    // === 위치 ===
    getUserLocation() {
        const banner = document.getElementById("locationText");
        banner.textContent = "위치를 확인하는 중...";

        if (!navigator.geolocation) {
            banner.textContent = "위치 서비스를 지원하지 않는 브라우저입니다";
            this.setRegion("서울", 37.5665, 126.978);
            return;
        }

        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const { latitude, longitude } = pos.coords;
                this.myLat = latitude;
                this.myLng = longitude;
                try {
                    const resp = await fetch(`/api/reverse-geocode?lat=${latitude}&lng=${longitude}`);
                    const result = await resp.json();
                    this.setRegion(result.region, latitude, longitude);
                } catch {
                    this.setRegion("서울", latitude, longitude);
                }
            },
            (err) => {
                console.warn("Geolocation error:", err.code, err.message);
                if (err.code === 1) {
                    banner.textContent = "위치 접근이 거부되었습니다 (기본: 서울)";
                } else if (err.code === 2) {
                    banner.textContent = "위치를 확인할 수 없습니다 (기본: 서울)";
                } else {
                    banner.textContent = "위치 확인 시간 초과 (기본: 서울)";
                }
                this.setRegion("서울", 37.5665, 126.978);
            },
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
        );
    },

    setRegion(region, lat, lng) {
        this.myRegion = region;
        this.myLat = lat || this.myLat;
        this.myLng = lng || this.myLng;
        document.getElementById("locationText").textContent =
            `${region} 지역의 감염병 현황`;

        if (this.mapAvailable && this.map && this.myLat) {
            this.map.setCenter(new kakao.maps.LatLng(this.myLat, this.myLng));
            if (this.activeMapLayer === "disease") {
                this.map.setLevel(12);
            } else {
                this.map.setLevel(5);
            }
            this.showMyMarker();
        }

        this.render();
        this.loadNearby();
    },

    // === SVG 폴백 지도 ===
    initFallbackMap() {
        const mapEl = document.getElementById("map");
        this.renderSvgMap(mapEl);
    },

    renderSvgMap(mapEl) {
        if (!this.data || this.mapAvailable) return;

        const width = mapEl.clientWidth || 960;
        const height = mapEl.clientHeight || 450;
        const latMin = 33.0, latMax = 38.6, lngMin = 124.5, lngMax = 130.5;
        const pad = 30;

        const toXY = (lat, lng) => [
            pad + ((lng - lngMin) / (lngMax - lngMin)) * (width - pad * 2),
            pad + ((latMax - lat) / (latMax - latMin)) * (height - pad * 2),
        ];

        const levelColors = { danger: "#ef4444", warning: "#f59e0b", caution: "#3b82f6", safe: "#22c55e" };
        const levelPriority = { danger: 4, warning: 3, caution: 2, safe: 1 };
        const filtered = this.getFilteredDiseases().map(([id]) => id);

        let svg = `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%">
            <rect width="100%" height="100%" fill="#0f1923"/>`;

        for (const [region, rdata] of Object.entries(this.data)) {
            const [x, y] = toXY(rdata.lat, rdata.lng);
            let total = 0, worst = "safe";
            for (const did of filtered) {
                if (rdata.diseases?.[did]) {
                    total += rdata.diseases[did].count;
                    const lv = rdata.diseases[did].level;
                    if (levelPriority[lv] > levelPriority[worst]) worst = lv;
                }
            }
            const color = levelColors[worst];
            const pop = rdata.population || 1000000;
            const ratePer100k = (total / pop) * 100000;
            const r = Math.max(10, Math.min(38, ratePer100k * 1.2));
            const isMe = region === this.myRegion;

            svg += `<circle cx="${x}" cy="${y}" r="${r + 10}" fill="${color}" opacity="0.08"/>`;
            svg += `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="0.5"
                stroke="${isMe ? '#fff' : 'rgba(255,255,255,0.2)'}" stroke-width="${isMe ? 3 : 1}"
                style="cursor:pointer" data-region="${region}"/>`;
            svg += `<text x="${x}" y="${y - r - 5}" text-anchor="middle"
                fill="${isMe ? '#fff' : '#8ba3b5'}" font-size="${isMe ? 12 : 10}"
                font-weight="${isMe ? 700 : 400}" font-family="'Noto Sans KR',sans-serif">${region}</text>`;
            svg += `<text x="${x}" y="${y + 4}" text-anchor="middle"
                fill="#fff" font-size="10" font-weight="600"
                font-family="'Noto Sans KR',sans-serif" pointer-events="none">${total.toLocaleString()}</text>`;
        }
        svg += "</svg>";
        mapEl.innerHTML = svg;

        mapEl.querySelectorAll("circle[data-region]").forEach(c => {
            c.addEventListener("click", () => {
                const r = c.dataset.region;
                const rd = this.data[r];
                if (rd) this.setRegion(r, rd.lat, rd.lng);
            });
        });
    },

    // === 카카오맵 ===
    initMap() {
        const mapEl = document.getElementById("map");
        // 높이 보장
        if (mapEl.clientHeight < 100) {
            mapEl.style.height = "450px";
        }
        console.log("지도 컨테이너 크기:", mapEl.clientWidth, "x", mapEl.clientHeight);
        const center = new kakao.maps.LatLng(36.5, 127.5);
        this.map = new kakao.maps.Map(mapEl, { center, level: 13 });
        console.log("카카오맵 초기화 완료");
    },

    showMyMarker() {
        if (this.myMarker) this.myMarker.setMap(null);
        if (!this.myLat) return;

        const content = `<div style="
            width:14px;height:14px;background:#4285f4;border-radius:50%;
            border:3px solid #fff;box-shadow:0 0 8px rgba(66,133,244,0.6);
        "></div>`;
        this.myMarker = new kakao.maps.CustomOverlay({
            position: new kakao.maps.LatLng(this.myLat, this.myLng),
            content, yAnchor: 0.5, xAnchor: 0.5,
        });
        this.myMarker.setMap(this.map);
    },

    clearMapMarkers() {
        this.mapMarkers.forEach(m => m.setMap(null));
        this.mapMarkers = [];
    },

    clearNearbyMarkers() {
        this.nearbyMarkers.forEach(m => m.setMap(null));
        this.nearbyMarkers = [];
    },

    renderDiseaseOverlay() {
        this.clearMapMarkers();
        this.clearNearbyMarkers();
        if (!this.data) return;

        const levelColors = {
            danger: "#ef4444", warning: "#f59e0b",
            caution: "#3b82f6", safe: "#22c55e",
        };
        const levelPriority = { danger: 4, warning: 3, caution: 2, safe: 1 };
        const filtered = this.getFilteredDiseases().map(([id]) => id);

        for (const [region, rdata] of Object.entries(this.data)) {
            let totalCount = 0;
            let worstLevel = "safe";

            for (const did of filtered) {
                if (rdata.diseases && rdata.diseases[did]) {
                    totalCount += rdata.diseases[did].count;
                    const lv = rdata.diseases[did].level;
                    if (levelPriority[lv] > levelPriority[worstLevel]) worstLevel = lv;
                }
            }

            const color = levelColors[worstLevel];
            // 인구 대비 비율 (10만명당)로 원 크기 결정
            const pop = rdata.population || 1000000;
            const ratePer100k = (totalCount / pop) * 100000;
            const radius = Math.max(12000, Math.min(55000, ratePer100k * 200));
            const isMe = region === this.myRegion;

            // 반투명 원
            const circle = new kakao.maps.Circle({
                center: new kakao.maps.LatLng(rdata.lat, rdata.lng),
                radius,
                strokeWeight: isMe ? 3 : 1,
                strokeColor: isMe ? "#fff" : color,
                strokeOpacity: 0.8,
                fillColor: color,
                fillOpacity: 0.35,
            });
            circle.setMap(this.map);
            this.mapMarkers.push(circle);

            // 라벨
            const content = `<div style="
                padding:4px 8px;background:rgba(15,25,35,0.85);
                border-radius:6px;color:#fff;font-size:11px;
                font-weight:${isMe ? 700 : 400};
                border:1px solid ${isMe ? '#fff' : color};
                white-space:nowrap;font-family:'Noto Sans KR',sans-serif;
                pointer-events:auto;cursor:pointer;
            " data-region="${region}">
                ${region} <b style="color:${color}">${totalCount.toLocaleString()}</b>
            </div>`;
            const overlay = new kakao.maps.CustomOverlay({
                position: new kakao.maps.LatLng(rdata.lat, rdata.lng),
                content, yAnchor: 0.5,
            });
            overlay.setMap(this.map);
            this.mapMarkers.push(overlay);
        }
    },

    // === 주변 약국/병원 ===
    async loadNearby() {
        if (!this.myLat) return;
        document.getElementById("nearbySection").style.display = "block";

        const resp = await fetch(
            `/api/nearby?lat=${this.myLat}&lng=${this.myLng}&type=${this.nearbyType}`
        );
        const result = await resp.json();
        this.renderNearbyList(result.places || []);

        if (this.activeMapLayer !== "disease") {
            this.renderNearbyOnMap(result.places || []);
        }
    },

    isLikelyOpen() {
        const now = new Date();
        const hour = now.getHours();
        const day = now.getDay();
        if (day === 0) return false;
        if (day === 6) return hour >= 9 && hour < 13;
        return hour >= 9 && hour < 18;
    },

    renderNearbyList(places) {
        const list = document.getElementById("nearbyList");
        if (!places.length) {
            list.innerHTML = '<div style="text-align:center;padding:1rem;color:#6b8a9e">주변 정보를 불러올 수 없습니다</div>';
            return;
        }

        const likelyOpen = this.isLikelyOpen();
        const openOnly = document.getElementById("openOnlyFilter")?.checked;

        // 영업중 필터 적용 시 영업종료 추정 항목 제외
        const filtered = openOnly ? (likelyOpen ? places : []) : places;
        if (!filtered.length) {
            list.innerHTML = '<div style="text-align:center;padding:1rem;color:#6b8a9e">현재 영업중으로 추정되는 곳이 없습니다</div>';
            return;
        }

        const showCount = 3;
        list.innerHTML = filtered.slice(0, 10).map((p, idx) => {
            const dist = p.distance < 1000
                ? `${p.distance}m`
                : `${(p.distance / 1000).toFixed(1)}km`;
            const mapUrl = p.url || `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}`;
            const naviUrl = `https://map.kakao.com/link/to/${encodeURIComponent(p.name)},${p.lat},${p.lng}`;
            const specialty = p.specialty ? `<span class="nearby-badge badge-specialty">${p.specialty}</span>` : '';
            const openBadge = likelyOpen
                ? '<span class="nearby-badge badge-open">영업중</span>'
                : '<span class="nearby-badge badge-closed">영업종료 추정</span>';

            const phoneAction = p.phone
                ? `<a class="nearby-action" href="tel:${p.phone}" onclick="event.stopPropagation()">📞 ${p.phone}</a>`
                : '';

            const hidden = idx >= showCount ? 'style="display:none"' : '';
            return `
                <div class="nearby-item ${idx >= showCount ? 'nearby-hidden' : ''}" ${hidden}>
                    <div class="nearby-item-top">
                        <div class="nearby-item-info">
                            <span class="nearby-item-name" onclick="window.open('${mapUrl}','_blank')">${p.name}</span>
                            <div class="nearby-item-badges">
                                ${specialty}${openBadge}
                            </div>
                        </div>
                        <span class="nearby-item-dist">${dist}</span>
                    </div>
                    <div class="nearby-item-actions">
                        <button class="nearby-action" onclick="navigator.clipboard.writeText('${p.address}').then(()=>App.showToast('주소가 복사되었습니다.')).catch(()=>window.open('${mapUrl}','_blank'))">📋 ${p.address}</button>
                        ${phoneAction}
                        <a class="nearby-action" href="${naviUrl}" target="_blank" onclick="event.stopPropagation()">🗺 길찾기</a>
                    </div>
                </div>
            `;
        }).join("");

        // 더보기 버튼
        if (filtered.length > showCount) {
            const remaining = Math.min(10, filtered.length) - showCount;
            list.innerHTML += `<button class="nearby-expand-btn" onclick="document.querySelectorAll('.nearby-hidden').forEach(el=>el.style.display='');this.style.display='none'">
                + ${remaining}곳 더보기
            </button>`;
        }
    },

    renderNearbyOnMap(places) {
        this.clearNearbyMarkers();
        this.clearMapMarkers();

        const icon = this.nearbyType === "pharmacy" ? "💊" : "🏥";

        places.slice(0, 20).forEach(p => {
            const content = `<div style="
                padding:3px 8px;background:#1a2a3a;
                border-radius:6px;color:#fff;font-size:11px;
                border:1px solid #2a4a5f;white-space:nowrap;
                font-family:'Noto Sans KR',sans-serif;
                cursor:pointer;pointer-events:auto;
            " onclick="window.open('${p.url || ''}','_blank')">
                ${icon} ${p.name}
            </div>`;
            const overlay = new kakao.maps.CustomOverlay({
                position: new kakao.maps.LatLng(p.lat, p.lng),
                content, yAnchor: 0.5,
            });
            overlay.setMap(this.map);
            this.nearbyMarkers.push(overlay);
        });
    },

    // === 검색 트렌드 ===
    async renderTrends() {
        const container = document.getElementById("trendCards");
        const section = document.getElementById("trendSection");

        try {
            const resp = await fetch("/api/trends");
            const result = await resp.json();
            const trends = result.trends || [];
            const isReal = result.source === "naver";

            const colors = { "감기": "#4CAF50", "독감": "#FF9800" };

            section.querySelector("p.section-desc").textContent = isReal
                ? "네이버 검색량 기반 최근 30일 유행 추정 (실제 데이터)"
                : "네이버 검색량 기반 유행 추정 (데모 데이터)";

            container.innerHTML = trends.map(t => {
                const color = colors[t.name] || "#3b82f6";
                const bars = t.values || [];
                const maxBar = Math.max(...bars, 1);
                const periods = t.periods || [];

                const barsHtml = bars.map((v, i) => {
                    const h = Math.max(4, (v / maxBar) * 35);
                    // 일자 라벨: "03-25" 형태 또는 period에서 추출
                    let label = "";
                    if (periods[i]) {
                        label = periods[i].substring(5, 10); // "MM-DD"
                    } else {
                        const daysAgo = bars.length - 1 - i;
                        label = daysAgo === 0 ? "어제" : `${daysAgo}일전`;
                    }
                    return `<div class="trend-bar-item">
                        <div class="trend-bar" style="height:${h}px;background:${color}"></div>
                        <span class="trend-bar-label">${label}</span>
                    </div>`;
                }).join("");

                // 어제 대비 변화
                let vsDayStr = "", vsDayClass = "trend-flat";
                if (bars.length >= 2) {
                    const yesterday = bars[bars.length - 1];
                    const dayBefore = bars[bars.length - 2];
                    if (dayBefore > 0) {
                        const pct = ((yesterday - dayBefore) / dayBefore) * 100;
                        vsDayStr = pct > 0 ? `+${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`;
                        vsDayClass = pct > 5 ? "trend-up" : pct < -5 ? "trend-down" : "trend-flat";
                    }
                }
                // 지난주 같은 요일 대비
                let vsWeekStr = "", vsWeekClass = "trend-flat";
                if (bars.length >= 8) {
                    const today = bars[bars.length - 1];
                    const lastWeek = bars[bars.length - 8];
                    if (lastWeek > 0) {
                        const pct = ((today - lastWeek) / lastWeek) * 100;
                        vsWeekStr = pct > 0 ? `+${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`;
                        vsWeekClass = pct > 5 ? "trend-up" : pct < -5 ? "trend-down" : "trend-flat";
                    }
                }

                return `
                    <div class="trend-card">
                        <div class="trend-card-header">
                            <span class="trend-card-title">${t.name}</span>
                        </div>
                        <div class="trend-changes">
                            <span class="trend-change-item">전일 대비 <span class="trend-card-badge ${vsDayClass}">${vsDayStr || '-'}</span></span>
                            <span class="trend-change-item">전주 대비 <span class="trend-card-badge ${vsWeekClass}">${vsWeekStr || '-'}</span></span>
                        </div>
                        <div class="trend-bar-row">${barsHtml}</div>
                    </div>
                `;
            }).join("");
        } catch (e) {
            console.error("트렌드 로드 실패:", e);
        }
    },

    // === 이벤트 ===
    bindEvents() {
        // 지도 토글
        document.getElementById("mapToggle").addEventListener("click", () => {
            const container = document.getElementById("mapContainer");
            const arrow = document.getElementById("mapArrow");
            const isHidden = container.style.display === "none";
            container.style.display = isHidden ? "" : "none";
            arrow.classList.toggle("open", isHidden);
            document.getElementById("mapToggle").querySelector("span").textContent = isHidden ? "🗺 지도 접기" : "🗺 지도 보기";

            // 첫 열기 시 지도 리사이즈 (카카오맵 렌더링 이슈 방지)
            if (isHidden && this.mapAvailable && this.map) {
                setTimeout(() => this.map.relayout(), 100);
            }
        });

        document.getElementById("btnLocate").addEventListener("click", () => this.getUserLocation());
        document.getElementById("btnRefresh").addEventListener("click", async () => {
            await this.loadData();
            this.render();
        });

        document.querySelectorAll(".tab").forEach(tab => {
            tab.addEventListener("click", () => {
                document.querySelectorAll(".tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");
                this.activeFilter = tab.dataset.filter;
                this.render();
            });
        });

        document.querySelectorAll(".map-layer-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                document.querySelectorAll(".map-layer-btn").forEach(b => b.classList.remove("active"));
                btn.classList.add("active");
                this.activeMapLayer = btn.dataset.layer;

                if (btn.dataset.layer === "disease") {
                    if (this.mapAvailable) {
                        this.renderDiseaseOverlay();
                        if (this.myLat) {
                            this.map.setCenter(new kakao.maps.LatLng(this.myLat, this.myLng));
                            this.map.setLevel(12);
                        }
                    } else {
                        this.renderSvgMap(document.getElementById("map"));
                    }
                } else {
                    this.nearbyType = btn.dataset.layer === "pharmacy" ? "pharmacy" : "hospital";
                    document.querySelectorAll(".nearby-tab").forEach(t => t.classList.remove("active"));
                    document.querySelector(`.nearby-tab[data-type="${this.nearbyType}"]`)?.classList.add("active");
                    this.loadNearby();
                    if (this.mapAvailable && this.myLat) {
                        this.map.setCenter(new kakao.maps.LatLng(this.myLat, this.myLng));
                        this.map.setLevel(5);
                    }
                }
                if (this.mapAvailable) this.showMyMarker();
            });
        });

        document.querySelectorAll(".nearby-tab").forEach(tab => {
            tab.addEventListener("click", () => {
                document.querySelectorAll(".nearby-tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");
                this.nearbyType = tab.dataset.type;
                this.loadNearby();
            });
        });

        document.getElementById("openOnlyFilter")?.addEventListener("change", () => {
            this.loadNearby();
        });

        document.getElementById("nationalDiseaseSelect").addEventListener("change", (e) => {
            this.selectedDisease = e.target.value;
            this.renderNationalTable();
        });
    },

    // === 유틸 ===
    populateDiseaseSelect() {
        const select = document.getElementById("nationalDiseaseSelect");
        select.innerHTML = "";
        const ids = Object.keys(this.diseases);
        for (const [id, info] of Object.entries(this.diseases)) {
            const opt = document.createElement("option");
            opt.value = id;
            opt.textContent = `${info.icon} ${info.name}`;
            select.appendChild(opt);
        }
        if (ids.length && !this.diseases[this.selectedDisease]) {
            this.selectedDisease = ids[0];
        }
        select.value = this.selectedDisease;
    },

    getFilteredDiseases() {
        return Object.entries(this.diseases).filter(([_, info]) => {
            if (this.activeFilter === "all") return true;
            if (this.activeFilter === "general") return info.category === "일반";
            if (this.activeFilter === "children") return info.category === "어린이";
            return true;
        });
    },

    // === 렌더링 ===
    render() {
        if (this.mapAvailable && this.activeMapLayer === "disease") {
            this.renderDiseaseOverlay();
        } else if (!this.mapAvailable) {
            this.renderSvgMap(document.getElementById("map"));
        }
        this.renderRiskBanner();
        this.renderSummary();
        this.renderDiseaseCards();
        this.renderNationalTable();
    },

    renderRiskBanner() {
        const banner = document.getElementById("riskBanner");
        if (!this.myRegion || !this.data[this.myRegion]) {
            banner.style.display = "none";
            return;
        }

        const diseases = this.data[this.myRegion].diseases;
        const levels = { danger: 0, warning: 0, caution: 0, safe: 0 };
        let totalCount = 0;

        for (const d of Object.values(diseases)) {
            levels[d.level]++;
            totalCount += d.count;
        }

        let overallLevel, emoji, text;
        if (levels.danger >= 2) {
            overallLevel = "danger"; emoji = "🔴"; text = "감염병 주의 필요";
        } else if (levels.danger >= 1 || levels.warning >= 2) {
            overallLevel = "warning"; emoji = "🟡"; text = "일부 감염병 유행 중";
        } else if (levels.warning >= 1 || levels.caution >= 2) {
            overallLevel = "caution"; emoji = "🔵"; text = "비교적 안전";
        } else {
            overallLevel = "safe"; emoji = "🟢"; text = "감염병 위험 낮음";
        }

        banner.style.display = "flex";
        banner.className = `risk-banner level-${overallLevel}`;
        document.getElementById("riskLevel").textContent = emoji;
        document.getElementById("riskText").textContent = `${this.myRegion} — ${text}`;
        document.getElementById("riskSub").textContent =
            `총 ${totalCount.toLocaleString()}명 발생 (${Object.keys(diseases).length}개 질병 추적 중)`;
    },

    renderSummary() {
        const container = document.getElementById("myRegionSummary");
        const cardsEl = document.getElementById("summaryCards");

        if (!this.myRegion || !this.data[this.myRegion]) {
            container.style.display = "none";
            return;
        }

        container.style.display = "block";
        document.getElementById("myRegionTitle").textContent = `${this.myRegion} 감염병 현황`;

        const regionDiseases = this.data[this.myRegion].diseases;
        const filtered = this.getFilteredDiseases();

        cardsEl.innerHTML = filtered.map(([id, info]) => {
            const d = regionDiseases[id];
            if (!d) return "";
            return `
                <div class="summary-card">
                    <span class="disease-icon">${info.icon}</span>
                    <div class="disease-name">${info.name}</div>
                    <div class="disease-count" style="color:${info.color}">${d.count.toLocaleString()}</div>
                    <span class="disease-level level-${d.level}">${d.level_text}</span>
                </div>
            `;
        }).join("");
    },

    renderDiseaseCards() {
        const container = document.getElementById("diseaseCards");
        if (!this.myRegion || !this.data[this.myRegion]) {
            container.innerHTML = '<p style="color:#6b8a9e;text-align:center;padding:2rem">위치를 확인하면 상세 정보가 표시됩니다</p>';
            return;
        }

        const regionDiseases = this.data[this.myRegion].diseases;
        const filtered = this.getFilteredDiseases();

        container.innerHTML = filtered.map(([id, info]) => {
            const d = regionDiseases[id];
            if (!d) return "";

            const isReal = this.dataSource === "api" && d.count > 0;
            const isTrendBased = ["cold", "flu", "hfmd", "rsv"].includes(id) && !isReal;
            const dataBadge = isReal
                ? '<span class="data-badge">실제 데이터</span>'
                : '<span class="data-badge" style="background:rgba(245,158,11,0.15);color:#f59e0b">검색 트렌드 추정</span>';

            const maxTrend = Math.max(...d.trend.map(t => t.count), 1);
            const trendBars = d.trend.map(t => {
                const h = Math.max(4, (t.count / maxTrend) * 40);
                return `<div class="trend-bar-group">
                    <div class="trend-bar" style="height:${h}px;background:${info.color}"></div>
                    <span class="trend-label">${t.week}</span>
                </div>`;
            }).join("");

            const lastTwo = d.trend.slice(-2);
            let trendDir = "→";
            if (lastTwo.length === 2) {
                if (lastTwo[1].count > lastTwo[0].count * 1.1) trendDir = "↑";
                else if (lastTwo[1].count < lastTwo[0].count * 0.9) trendDir = "↓";
            }

            return `
                <div class="disease-detail-card">
                    <div class="card-header">
                        <div class="card-header-left">
                            <span class="icon">${info.icon}</span>
                            <div class="info">
                                <h3>${info.name}</h3>
                                <span class="category-badge">${info.category}</span>
                                ${dataBadge}
                            </div>
                        </div>
                        <div class="card-count">
                            <span class="number" style="color:${info.color}">${isTrendBased ? '—' : d.count.toLocaleString()}</span>
                            <span class="unit">${isTrendBased ? '검색량 기반' : '명 ' + trendDir}</span>
                        </div>
                    </div>
                    <div class="card-description">${info.description}${isReal ? ' | 10만명당 ' + d.per_100k + '명' : ''}</div>
                    <div class="trend-chart">${trendBars}</div>
                </div>
            `;
        }).join("");
    },

    renderNationalTable() {
        const tbody = document.getElementById("nationalTableBody");
        const diseaseId = this.selectedDisease;
        if (!this.data) { tbody.innerHTML = ""; return; }

        const diseaseInfo = this.diseases[diseaseId];
        // 행정구역 표준 순서 (북→남, 특별시/광역시→도)
        const regionOrder = [
            "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종",
            "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"
        ];
        const rows = regionOrder
            .map(region => {
                const rdata = this.data[region];
                const d = rdata?.diseases?.[diseaseId];
                if (!d) return null;
                return { region, ...d };
            })
            .filter(Boolean);

        tbody.innerHTML = rows.map(row => {
            const isMyRegion = row.region === this.myRegion;
            const maxTrend = Math.max(...row.trend.map(t => t.count), 1);
            const miniTrend = row.trend.map(t => {
                const h = Math.max(3, (t.count / maxTrend) * 18);
                return `<div class="mini-bar" style="height:${h}px;background:${diseaseInfo?.color || '#3b82f6'}"></div>`;
            }).join("");

            return `
                <tr class="${isMyRegion ? 'my-region' : ''}">
                    <td>${isMyRegion ? '📍 ' : ''}${row.region}</td>
                    <td><strong>${row.count.toLocaleString()}</strong></td>
                    <td>${row.per_100k}</td>
                    <td><span class="disease-level level-${row.level}">${row.level_text}</span></td>
                    <td><div class="mini-trend">${miniTrend}</div></td>
                </tr>
            `;
        }).join("");
    },

    showToast(msg) {
        const existing = document.querySelector(".toast-msg");
        if (existing) existing.remove();
        const el = document.createElement("div");
        el.className = "toast-msg";
        el.textContent = msg;
        document.body.appendChild(el);
        requestAnimationFrame(() => el.classList.add("show"));
        setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, 2000);
    },
};

document.addEventListener("DOMContentLoaded", () => App.init());
