/* ============================================================
   weather.js — 진주 날씨 & 드론 비행 대시보드 (V2)
   데이터: Open-Meteo(ECMWF/GFS/JMA · 대기질) · RainViewer · NOAA SWPC
   V2: PWA · 30분 SWR 캐시 · 한 줄 합의 · 단위 전환 · 내풍 부하율 ·
       상공 돌풍 추정 · 윈드시어 · CAPE · LCL · Kp 지연 로딩 · 테마
   V2.2: ECMWF 9km(ecmwf_ifs)·JMA seamless, 모델별 실패 격리,
         3모델 보수적 병합, 실시간 일몰 판정·일몰 30분 경고,
         상공 돌풍 고도 감쇠(0.45·상한 1.4), 부하율=판정 일치,
         요청 시퀀스(reqSeq) 레이스 제거, 대기질 분리 캐시, 레이더 중복 호출 방지
   V3:   기상청(KMA) 동네예보 BYOK — ⚙️ 설정에서 입력한 키는 localStorage에만 저장(코드/저장소 하드코딩 없음).
         초단기실황·초단기예보·단기예보, 위경도→5km 격자(LCC DFS), 4대 모델 비교(KMA 행), 실황 비교 칩
   V3.1: WMO 68(비/눈) 반영, KMA 03 NO_DATA 직전 발표 폴백·비-JSON 일시 장애 구분·격자 캐시(실황 10분/예보 20분),
         합의 4모델(실황 반영), 드론 판정 KMA 실황 안전망·착빙 경고·일몰 슬롯 경고·타임라인 동기화,
         BYOK 키를 클로저에만 보관(state 비노출), HTTP 4xx 재시도 제외, 현재 카드 우선 배치, Leaflet SRI
   V3.2: 현재 카드 메인 기준을 기상청 초단기실황(KMA) 우선으로 + 체감온도 기상청 공식 직접 계산,
         동네 바로가기 칩 5곳(하대동·생비량면·시천면·산청읍·신안면), KMA 키 연결 상태 배지·저장소 분리 안내
   V3.3: 체감온도 여름(5~9월)/겨울(10~4월) 월 기준 전환·역클램프 제거·결측 null 처리, 실황 무강수 시
         ECMWF 강수코드 폴백 차단, kmaMapEntryNow ±2시간 상한, 메인 카드 관측 시각·실패 폴백 배지·상태 칩,
         부분 실패(warn)·대기(idle) 상태, 즐겨찾기 빈 배열 [] 보존, 숫자·마이그레이션·캐시 v2·오류 마스킹 방어
   V3.4: js/sun-calc.js(태양 고도각 NOAA 2-Pass)로 골든아워·시민박명 시간대 표시(#dc-light) +
         DJI Air 3·RC 2 비행 전 체크리스트(기본 접힘·3시간·자정 TTL·localStorage 메모리 폴백). judge() 판정은 그대로
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- 상수 ---------------- */

  var KT = 1.94384; // 1 m/s = 1.94384 kt
  var API = 'https://api.open-meteo.com/v1/forecast';
  var AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  var GEO = 'https://geocoding-api.open-meteo.com/v1/search';
  var KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
  var RV_URL = 'https://api.rainviewer.com/public/weather-maps.json';
  var REVERSE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  var KMA_BASE = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/';
  /* BYOK — 기상청 인증키는 오직 이 localStorage 키에만 저장한다.
     (코드·저장소 파일에는 키를 절대 쓰지 않는다. 비어 있으면 기상청 UI는 숨긴다) */
  var KMA_KEY = 'wx_kma_key';
  /* V3.1 — BYOK 키는 이 클로저 변수에만 둔다. window.__wx.state 등 노출 객체에는 절대 넣지 않는다. */
  var kmaApiKey = '';
  /* 기상청 응답 캐시 — 격자(nx_ny) 기준, 키가 아니라 데이터만 저장한다
     V3.3: sky/pty 원본 필드가 추가된 포맷 — 구 v1 캐시와 충돌하지 않게 접두사를 v2로 올렸다 */
  var KMA_CACHE_ROOT = 'wx_kma_cache_';
  var KMA_CACHE_PREFIX = 'wx_kma_cache_v2_';
  var KMA_OBS_TTL = 10 * 60 * 1000;    // 초단기실황 10분
  var KMA_FCST_TTL = 20 * 60 * 1000;   // 초단기예보·단기예보 20분

  /* 지도 타일 — 키가 필요 없는 공개 타일만 쓴다.
     CARTO(basemaps.cartocdn.com)는 2026-09-25부터 키 없이는 'API KEY REQUIRED' 워터마크
     타일을 돌려주므로 걷어냈다. 아래 Esri 타일은 브라우저에서 실제 PNG/JPEG 로딩을 확인했다. */
  var TILES = {
    dark: {
      base: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      ref:  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      attr: '지도 © Esri · HERE, Garmin, © OpenStreetMap contributors'
    },
    light: {
      base: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      ref:  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
      attr: '지도 © Esri · HERE, Garmin, © OpenStreetMap contributors'
    }
  };

  var FAV_KEY = 'wx.favs.v2';
  var FAV_KEY_LEGACY = 'wx.favs.v1';
  var LAST_KEY = 'wx.lastLoc.v1';
  var AUTO_KEY = 'wx.autoGps.v1';
  var UNIT_KEY = 'wx.windUnit.v2';
  var THEME_KEY = 'wx.theme.v2';
  var CACHE_PREFIX = 'wx_cache_v2_';
  var CACHE_LRU = 'wx_cache_v2_lru';
  var CACHE_MAX = 8;
  var FRESH_MS = 30 * 60 * 1000;        // 30분 신선
  var STALE_MS = 12 * 60 * 60 * 1000;   // 12시간까지만 쓰는 stale
  var NET_TIMEOUT = 10000;              // 10초 타임아웃
  var NET_TIMEOUT_LONG = 15000;         // 3모델 한 번에 받을 때
  var KP_TTL = 30 * 60 * 1000;          // Kp 메모리 캐시 30분
  var AIR3_LIMIT = 12;                  // DJI Air 3 내풍 한계 m/s

  /* V3.2: 기본 즐겨찾기 = 사용자 실제 생활 동네 5곳 (행정복지센터 좌표, maps/Google·Kakao 검증 2026-12-27) */
  var DEFAULT_FAVS = [
    { name: '하대동', lat: 35.1894, lon: 128.1274 },
    { name: '생비량면', lat: 35.3449, lon: 128.0451 },
    { name: '시천면', lat: 35.2784, lon: 127.8406 },
    { name: '산청읍', lat: 35.4141, lon: 127.8776 },
    { name: '신안면', lat: 35.3035, lon: 127.9734 }
  ];
  /* V3.1 이하 기본 즐겨찾기(옛 저장값 마이그레이션 판별용) */
  var LEGACY_DEFAULT_FAVS = ['진주(초전·하대동)', '사천/삼천포', '남해'];

  var VARS = [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'dew_point_2m',
    'precipitation', 'precipitation_probability', 'weather_code',
    'cloud_cover', 'cloud_cover_low', 'visibility', 'cape',
    'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
    'wind_speed_80m', 'wind_speed_120m', 'wind_direction_80m', 'wind_direction_120m'
  ];

  /* V3.2: 동네 5곳은 각 행정복지센터(면사무소) 좌표로 검증한 값(2026-12-27, Google/Kakao Maps).
     기상청 LCC 5km 격자: 하대동 81,75 · 생비량면 79,79 · 시천면 76,77 · 산청읍 76,80 · 신안면 78,78 */
  var PRESETS = {
    hadae:         { name: '하대동', lat: 35.1894, lon: 128.1274 },
    saengbiryang:  { name: '생비량면', lat: 35.3449, lon: 128.0451 },
    sicheon:       { name: '시천면', lat: 35.2784, lon: 127.8406 },
    sancheongeup:  { name: '산청읍', lat: 35.4141, lon: 127.8776 },
    sinan:         { name: '신안면', lat: 35.3035, lon: 127.9734 },
    /* 아래는 위치 선택 모달의 '빠른 지역'·검색·호환용 기존 프리셋 */
    jinju:   { name: '진주(초전·하대동)', lat: 35.1802, lon: 128.1076 },
    sacheon: { name: '사천/삼천포', lat: 34.9370, lon: 128.0710 },
    namhae:  { name: '남해', lat: 34.8375, lon: 127.8925 },
    sancheon:{ name: '산청', lat: 35.4150, lon: 127.8730 },
    seoul:   { name: '서울', lat: 37.5665, lon: 126.9780 }
  };
  var QUICK_IDS = ['hadae', 'saengbiryang', 'sicheon', 'sancheongeup', 'sinan'];

  /* 모델 슬러그 — 2026-12-18 curl 실측:
     · ecmwf_ifs  → 격자 35.1845/128.1122(0.09°≈9km), 96시간 전부 채워짐 (ecmwf_ifs025는 0.25°≈25km)
     · jma_seamless → 96시간 전부 채워짐 (jma_msm은 2026-12-21T03:00에서 끊겨 72시간 뒤가 빔)
     · 돌풍·고도풍·시정·CAPE는 JMA 미제공 → ECMWF/GFS로 채운다 */
  var MODELS = [
    { key: 'ecmwf', api: 'ecmwf_ifs',     label: 'ECMWF', sub: '유럽 9km' },
    { key: 'gfs',   api: 'gfs_seamless',  label: 'GFS',   sub: '미국 NOAA' },
    { key: 'jma',   api: 'jma_seamless',  label: 'JMA',   sub: '일본 5+20km' }
  ];

  var WMO = {
    0: ['맑음', '☀️', '🌙'], 1: ['대체로 맑음', '🌤️', '🌙'], 2: ['부분 흐림', '⛅', '☁️'], 3: ['흐림', '☁️', '☁️'],
    45: ['안개', '🌫️', '🌫️'], 48: ['짙은 안개', '🌫️', '🌫️'],
    51: ['약한 이슬비', '🌦️', '🌦️'], 53: ['이슬비', '🌦️', '🌦️'], 55: ['강한 이슬비', '🌧️', '🌧️'],
    56: ['어는 이슬비', '🌧️', '🌧️'], 57: ['강한 어는 이슬비', '🌧️', '🌧️'],
    61: ['약한 비', '🌦️', '🌧️'], 63: ['비', '🌧️', '🌧️'], 65: ['강한 비', '🌧️', '🌧️'],
    66: ['어는 비', '🌧️', '🌧️'], 67: ['강한 어는 비', '🌧️', '🌧️'], 68: ['비/눈', '🌧️', '🌧️'],
    71: ['약한 눈', '🌨️', '🌨️'], 73: ['눈', '🌨️', '🌨️'], 75: ['강한 눈', '❄️', '❄️'],
    77: ['눈알갱이', '🌨️', '🌨️'],
    80: ['약한 소나기', '🌦️', '🌦️'], 81: ['소나기', '🌧️', '🌧️'], 82: ['강한 소나기', '🌧️', '🌧️'],
    85: ['소낙눈', '🌨️', '🌨️'], 86: ['강한 소낙눈', '❄️', '❄️'],
    95: ['뇌우', '⛈️', '⛈️'], 96: ['뇌우·우박', '⛈️', '⛈️'], 99: ['강한 뇌우·우박', '⛈️', '⛈️']
  };
  var THUNDER = [95, 96, 99];
  /* 표 셀 전용 짧은 이름 — 좁은 칸에서 '대체로 맑음'이 잘리지 않게 */
  function shortWx(name) {
    return String(name || '—')
      .replace('대체로 ', '대체')
      .replace('부분 흐림', '부분흐림')
      .replace('짙은 안개', '짙은안개')
      .replace('약한 ', '약')
      .replace('강한 ', '강');
  }
  var DIR16 = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동',
               '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------------- 상태 ---------------- */

  var state = {
    locId: 'hadae',
    name: PRESETS.hadae.name,
    lat: PRESETS.hadae.lat,
    lon: PRESETS.hadae.lon,
    maps: null,          // 모델 원본(ecmwf/gfs/jma) — 시각이 바뀌면 여기서 시계열을 다시 만든다
    series: [],          // 72시간 병합 시계열
    current: null,       // current + daily
    air: null,           // 대기질 current(pm10, pm2_5, uv_index)
    // V3.1: 기상청 API 키는 여기 두지 않는다 — IIFE 클로저 변수 kmaApiKey에만 보관(BYOK)
    kmaGrid: null,       // {nx, ny} — 현재 지역의 기상청 5km 격자
    kmaObs: null,        // 초단기실황(관측) {t1h, reh, rn1, pty, wsd, vec, kst}
    kmaMap: null,        // 시각별 KMA 예보(초단기 6h 우선 + 단기예보) — 모델과 같은 필드명
    kmaMeta: null,       // {ncstBase, ultraBase, vilageBase, ...}
    kmaError: null,      // 키 오류·응답 없음 안내
    kmaLoading: false,
    kp: null,            // {value, timeTag}
    kpError: false,
    kpAt: 0,             // Kp 받은 시각(메모리 30분 캐시)
    kpLoading: false,
    dayFilter: null,     // 'YYYY-MM-DD' or 'all'
    cmpMetric: 'temp',   // temp | rain | wind | wx  (비교표 세그먼트)
    selIdx: 0,
    selTime: null,       // 선택 시각(시계열을 다시 만들 때 같은 시각을 찾기 위해)
    tab: 'daily',
    radar: null,         // {host, frames[]}
    radarIdx: 0,
    radarTimer: null,
    map: null,
    marker: null,
    radarLayer: null,
    radarBase: null,
    radarRef: null,
    tileTheme: null,     // 지도에 지금 깔린 타일 테마
    favs: [],
    favEdit: false,
    failures: [],
    loading: false,
    reqSeq: 0,           // 지역 전환 레이스 컨디션 — 마지막 요청만 UI에 반영
    radarAt: 0,          // RainViewer 프레임을 받은 시각(중복 호출 방지)
    unit: 'ms',          // both | ms | kt  (V3.1 기본 m/s, 저장값이 있으면 유지)
    theme: 'dark',       // dark | light
    dataAt: 0,           // 데이터를 받은 시각
    cacheAge: 0,
    offline: false,
    slow: false,          // 마지막 갱신이 타임아웃이었는지(‘응답 지연’ 표시)
    wantTab: null
  };

  /* ---------------- 작은 도우미 ---------------- */

  function q(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* V3.3: 숫자 입력 검증 — ''·null·undefined·NaN·Infinity 를 한 번에 막는다 */
  function isFiniteNum(x) {
    return x !== '' && x !== null && x !== undefined && Number.isFinite(Number(x));
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v, d) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toFixed(d == null ? 1 : d);
  }
  function ktOf(v) { return num(v * KT, 1); }

  /* ---- 바람 단위(동시 / m/s / kt) ---- */

  function windText(v) {
    if (v == null) return '—';
    if (state.unit === 'kt') return ktOf(v) + ' kt';
    if (state.unit === 'ms') return num(v, 1) + ' m/s';
    return num(v, 1) + ' m/s (' + ktOf(v) + ' kt)';
  }
  function windNum(v) {
    if (v == null) return '—';
    return state.unit === 'kt' ? ktOf(v) : num(v, 1);
  }
  function windUnitLabel() { return state.unit === 'kt' ? 'kt' : 'm/s'; }
  function windSub(v) {
    if (v == null) return '';
    if (state.unit === 'kt') return 'kt';
    if (state.unit === 'ms') return 'm/s';
    return ktOf(v) + ' kt';
  }
  function windUnitWord() {
    if (state.unit === 'kt') return 'kt';
    if (state.unit === 'ms') return 'm/s';
    return 'm/s · kt';
  }
  function windDiffText(v) {
    if (v == null) return '—';
    if (state.unit === 'kt') return ktOf(Math.abs(v)) + ' kt';
    return num(Math.abs(v), 1) + ' m/s';
  }
  function windLv(v) {
    if (v == null) return 'wx-dimv';
    if (v < 3) return 'wx-wind-lv-0';
    if (v < 6) return 'wx-wind-lv-1';
    if (v < 8) return 'wx-wind-lv-2';
    if (v < 11) return 'wx-wind-lv-3';
    return 'wx-wind-lv-4';
  }
  /* V3.3: 불어오는 방향 기준임을 명확히 — '남서 216°' → '남서풍 (216°에서)' */
  function dirText(deg) {
    if (deg == null || !isFiniteNum(deg)) return '—';
    var i = Math.round(((deg % 360) / 22.5)) % 16;
    return DIR16[i] + '풍 (' + Math.round(deg) + '°에서)';
  }
  function parseHour(s) {
    var parts = String(s).split('T');
    var d = parts[0].split('-');
    return { time: s, date: parts[0], hh: parseInt(parts[1].slice(0, 2), 10) };
  }
  function weekday(dateStr) {
    var p = dateStr.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return WD[d.getUTCDay()];
  }
  function dateShort(dateStr) {
    var p = dateStr.split('-');
    return (+p[1]) + '/' + (+p[2]) + ' (' + weekday(dateStr) + ')';
  }
  function dateMini(dateStr) {
    var p = dateStr.split('-');
    return (+p[1]) + '/' + (+p[2]);
  }
  function nextDate(dateStr) {
    var p = dateStr.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function hourRangeLabel(item) {
    var endH = (item.hh + 1) % 24;
    var endDate = item.hh === 23 ? nextDate(item.date) : item.date;
    return pad2(item.hh) + ':00 ~ ' + (endDate !== item.date ? dateMini(endDate) + ' ' : '') + pad2(endH) + ':00';
  }
  function angDiff(a, b) {
    if (a == null || b == null) return null;
    var d = Math.abs((((a - b) % 360) + 360) % 360);
    return d > 180 ? 360 - d : d;
  }
  function median(arr) {
    var a = arr.filter(function (v) { return v != null && !isNaN(v); })
      .slice().sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var m = Math.floor(a.length / 2);
    return (a.length % 2) ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function agoText(mins) {
    if (mins < 1) return '방금';
    if (mins < 60) return mins + '분';
    var h = Math.floor(mins / 60);
    return h + '시간' + (mins % 60 ? ' ' + (mins % 60) + '분' : '');
  }

  function kstNow() {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date());
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    return {
      date: o.year + '-' + o.month + '-' + o.day,
      hh: Number(o.hour) % 24,
      mm: Number(o.minute)
    };
  }

  /* Safari는 'YYYY-MM-DD HH:MM:SS'(공백)를 UTC로 읽지 못한다 → 공백을 T로 바꾸고 Z를 붙인다. */
  function parseUtcMs(tag) {
    if (!tag) return NaN;
    var iso = String(tag).trim().replace(' ', 'T');
    if (iso.indexOf('Z') < 0 && !/[+-]\d\d:?\d\d$/.test(iso)) iso += 'Z';
    return Date.parse(iso);
  }

  function kstStamp(utcIso) {
    try {
      var ms = parseUtcMs(utcIso);
      if (isNaN(ms)) return String(utcIso);
      var p = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(new Date(ms));
      var o = {};
      p.forEach(function (x) { o[x.type] = x.value; });
      return o.month + '/' + o.day + ' ' + o.hour + ':' + o.minute + ' KST';
    } catch (e) { return String(utcIso); }
  }

  /* ---------------- 데이터 요청 (8초 타임아웃) ---------------- */

  function fetchJSON(url, ms) {
    var ctrl = null, timer = null;
    var opts = { cache: 'no-store' };
    if (typeof AbortController === 'function') {
      ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* noop */ } }, ms || NET_TIMEOUT);
    }
    function done() { if (timer) { clearTimeout(timer); timer = null; } }
    return fetch(url, opts).then(function (res) {
      done();
      if (!res.ok) {
        var he = new Error('HTTP ' + res.status);
        he.status = res.status;
        // V3.1: HTTP 4xx(400/401/403/404/429 등)는 기다렸다 다시 해도 같으니 재시도하지 않는다
        if (res.status >= 400 && res.status < 500) he.noRetry = true;
        throw he;
      }
      return res.json();
    }, function (err) {
      done();
      throw err;
    });
  }

  function normalize(json, apiKey) {
    var H = json && json.hourly;
    var map = Object.create(null);
    if (!H || !H.time) return map;
    var n = H.time.length;
    for (var i = 0; i < n; i++) {
      var o = { time: H.time[i] };
      var any = false;
      for (var k = 0; k < VARS.length; k++) {
        var v = VARS[k];
        // 모델을 하나만 요청하면 변수명에 접미사가 붙지 않고, 여러 모델을 한 번에 요청하면 _모델명이 붙는다.
        var arr = H[v + '_' + apiKey] || H[v];
        var val = arr ? arr[i] : null;
        o[v] = (val === undefined) ? null : val;
        if (o[v] != null) any = true;
      }
      if (any) map[o.time] = o;
    }
    return map;
  }

  /* 세 모델을 한 번에 받는다 — 요청 1회로 줄여 응답 지연·레이트리밋에 덜 걸린다.
     (여러 모델을 한 번에 요청하면 변수명에 _모델명 접미사가 붙고, normalize가 그걸 읽는다) */
  function fetchModelsCombined() {
    var params = new URLSearchParams();
    params.set('latitude', state.lat);
    params.set('longitude', state.lon);
    params.set('hourly', VARS.join(','));
    params.set('models', MODELS.map(function (m) { return m.api; }).join(','));
    params.set('timezone', 'Asia/Seoul');
    params.set('wind_speed_unit', 'ms');
    params.set('forecast_days', '4');
    return fetchJSONRetry(API + '?' + params.toString(), NET_TIMEOUT_LONG, 2).then(function (json) {
      var out = {};
      MODELS.forEach(function (md) {
        var map = normalize(json, md.api);
        if (Object.keys(map).length) out[md.key] = map;
      });
      if (!Object.keys(out).length) throw new Error('empty');
      return out;
    });
  }

  function fetchAllModels() {
    return fetchModelsCombined().catch(function (e) {
      if (window.__wx) window.__wx.dbg.push('combined: ' + (e && e.name ? e.name : '?'));
      // 개별 폴백: 모델 1개가 죽어도 나머지 2개는 살린다(전부 버려지지 않게).
      return Promise.all(MODELS.map(function (md) {
        return fetchModel(md)
          .then(function (map) { return { key: md.key, map: map }; })
          .catch(function (err) {
            if (window.__wx) window.__wx.dbg.push(md.key + ': ' + (err && err.name ? err.name : '?'));
            return { key: md.key, map: null };
          });
      })).then(function (arr) {
        var out = {};
        arr.forEach(function (r) { if (r && r.map && Object.keys(r.map).length) out[r.key] = r.map; });
        if (!Object.keys(out).length) throw new Error('model data empty');
        return out;
      });
    });
  }

  function fetchModel(model) {
    var params = new URLSearchParams();
    params.set('latitude', state.lat);
    params.set('longitude', state.lon);
    params.set('hourly', VARS.join(','));
    params.set('models', model.api);
    params.set('timezone', 'Asia/Seoul');
    params.set('wind_speed_unit', 'ms');
    params.set('forecast_days', '4');
    return fetchJSONRetry(API + '?' + params.toString(), NET_TIMEOUT, 2).then(function (json) {
      return normalize(json, model.api);
    });
  }

  function fetchCurrent() {
    var params = new URLSearchParams();
    params.set('latitude', state.lat);
    params.set('longitude', state.lon);
    params.set('current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,' +
      'weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day');
    params.set('daily', 'sunrise,sunset,weather_code,temperature_2m_max,temperature_2m_min');
    params.set('models', 'ecmwf_ifs');   // 시계열과 같은 모델(9km)로 맞춘다
    params.set('timezone', 'Asia/Seoul');
    params.set('wind_speed_unit', 'ms');
    params.set('forecast_days', '4');
    return fetchJSONRetry(API + '?' + params.toString(), NET_TIMEOUT, 2);
  }

  function fetchJSONRetry(url, ms, tries) {
    var left = (tries == null ? 2 : tries);
    function attempt() {
      left--;
      return fetchJSON(url, ms).catch(function (err) {
        if (err && err.noRetry) throw err;   // 4xx는 즉시 실패
        if (left <= 0) throw err;
        return new Promise(function (res) { setTimeout(res, 900); }).then(attempt);
      });
    }
    return attempt();
  }

  function fetchAir() {
    var params = new URLSearchParams();
    params.set('latitude', state.lat);
    params.set('longitude', state.lon);
    params.set('timezone', 'Asia/Seoul');
    params.set('current', 'pm10,pm2_5,uv_index');
    return fetchJSONRetry(AIR_URL + '?' + params.toString(), NET_TIMEOUT, 2);
  }

  /* ---------------- 기상청(KMA) — BYOK 연동 ----------------
     공공데이터포털 기상청_단기예보(VilageFcstInfoService_2.0) 3개 엔드포인트
       getUltraSrtNcst(초단기실황) · getUltraSrtFcst(초단기예보) · getVilageFcst(단기예보) */

  function readKmaKey() {
    try { return String(localStorage.getItem(KMA_KEY) || '').trim(); } catch (e) { return ''; }
  }
  function writeKmaKey(v) {
    try {
      if (v) localStorage.setItem(KMA_KEY, v);
      else localStorage.removeItem(KMA_KEY);
    } catch (e) { /* 저장 불가 시 무시 */ }
  }
  function kmaHasForecast() {
    return !!(kmaApiKey && state.kmaMap && Object.keys(state.kmaMap).length);
  }
  function clearKma() {
    state.kmaObs = null;
    state.kmaMap = null;
    state.kmaMeta = null;
    state.kmaGrid = null;
    state.kmaError = null;
  }

  /* V3.2: 메인 현재 카드를 기상청 초단기실황 기준으로 보여 줄 수 있는 상태인가
     V3.3: t1h는 유한한 숫자일 때만 인정(''·NaN·Infinity 차단) */
  function hasKmaMain() {
    return !!(kmaApiKey && state.kmaObs && isFiniteNum(state.kmaObs.t1h));
  }

  /* Stull(2011) 습구온도 추정식 — 기상청 여름철 체감온도 산출에 사용 (기온 ℃ · 상대습도 %) */
  function twbStull(t, rh) {
    var r = Math.max(0, Math.min(100, Number(rh)));
    return t * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) +
      Math.atan(t + r) - Math.atan(r - 1.676331) +
      0.00391838 * Math.pow(r, 1.5) * Math.atan(0.023101 * r) - 4.686035;
  }

  /* V3.3: 기상청 체감온도 직접 계산 — 기상청 공식 '월' 기준으로 전환
     · 5~9월(여름철 공식): Stull 습구온도 기반 여름철 체감온도식. 습도 결측·비유효면 null → ECMWF 보완.
     · 10~4월(겨울철 공식): 기온 10℃ 이하일 때만 풍속냉각식(풍속 4.8km/h 미만이면 기온 그대로).
       기온 10℃ 초과는 기상청 겨울철 풍속냉각 미적용 구간 → 기온 그대로 + 명확한 라벨(10℃ 경계 급점프 제거).
     · 겨울철 풍속 결측·비유효는 0m/s(무풍)로 둔갑시키지 않고 null → ECMWF 보완.
     · V3.2의 역클램프(if (at < ta) at = ta) 제거 — 건조한 날 체감이 기온보다 낮은 게 공식상 정상.
     · month(선택, 1~12): 미전달 시 현재 KST 월(kstNow().date)을 사용. */
  function kmaFeelsLike(t, wsdMs, rh, month) {
    if (!isFiniteNum(t)) return null;
    var ta = Number(t);
    var mo;
    if (month !== undefined && month !== null && isFiniteNum(month)) {
      mo = Number(month);
      // 1~12 범위로 보정(13→1 등)
      mo = ((Math.floor(mo) - 1) % 12 + 12) % 12 + 1;
    } else {
      var nowD = kstNow().date;   // 'YYYY-MM-DD'
      mo = Number(nowD.slice(5, 7));
    }
    var isSummer = (mo >= 5 && mo <= 9);
    if (!isSummer) {
      // 겨울철(10~4월): 풍속이 결측·비유효면 계산 불가 → null (ECMWF 보완)
      if (!isFiniteNum(wsdMs)) return null;
      var wsd = Number(wsdMs);
      if (wsd < 0) return null;
      if (ta > 10) {
        return { value: ta, mode: 'off',
          label: '기상청 기준(10~4월·10℃ 초과): 풍속냉각 미적용 → 기온 그대로' };
      }
      var vKmh = wsd * 3.6;
      if (vKmh < 4.8) {
        return { value: ta, mode: 'calm', label: '기상청 기준: 기온 ' + num(ta, 1) + '℃·풍속 4.8km/h 미만 → 기온 그대로' };
      }
      var p = Math.pow(vKmh, 0.16);
      var wct = 13.12 + 0.6215 * ta - 11.37 * p + 0.3965 * p * ta;
      if (wct > ta) wct = ta;
      return { value: wct, mode: 'winter', label: '기상청 겨울철 체감온도 공식 (기온 ' + num(ta, 1) + '℃ · 풍속 ' + num(vKmh, 1) + 'km/h)' };
    }
    // 여름철(5~9월): 습도 결측·비유효면 null (ECMWF 보완)
    if (!isFiniteNum(rh)) return null;
    var rhN = Math.max(0, Math.min(100, Number(rh)));
    var tw = twbStull(ta, rhN);
    var at = -0.2442 + 0.55399 * tw + 0.45535 * ta - 0.0022 * tw * tw + 0.00278 * tw * ta + 3.0;
    return { value: at, mode: 'summer', label: '기상청 여름철 체감온도 공식 (5~9월 · Stull 습구온도 · 습도 ' + Math.round(rhN) + '%)' };
  }

  /* V3.3: 예보 맵 키('YYYY-MM-DDTHH:MM') → UTC 밀리초 */
  function kmaKeyMs(key) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) return NaN;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  }

  /* 직전/현재 시각에 해당하는 KMA 예보 맵 항목 (실황 발표 시각 기준, 없으면 가장 가까운 시각)
     V3.3: 후보 키와 기준 시각(kstNow)의 차이가 ±2시간(120분)을 넘으면 null — 오래된/먼 예보가 실황을 덮지 않게 */
  function kmaMapEntryNow() {
    var m = state.kmaMap;
    if (!m) return null;
    var n = kstNow();
    var refMs = Date.UTC(Number(n.date.slice(0, 4)), Number(n.date.slice(5, 7)) - 1, Number(n.date.slice(8, 10)), n.hh, n.mm);
    var MAX_DIFF = 120 * 60 * 1000;
    function within(key) {
      var ms = kmaKeyMs(key);
      return Number.isFinite(ms) && Math.abs(ms - refMs) <= MAX_DIFF;
    }
    var key = n.date + 'T' + pad2(n.hh) + ':00';
    if (m[key] && within(key)) return m[key];
    var o = state.kmaObs;
    if (o && o.kst) {
      var mt = String(o.kst).match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
      if (mt) {
        var yNow = Number(n.date.slice(0, 4));
        for (var dy = 0; dy <= 1; dy++) {
          var yy = String(yNow - dy);
          var k2 = yy + '-' + pad2(Number(mt[1])) + '-' + pad2(Number(mt[2])) + 'T' + pad2(Number(mt[3])) + ':00';
          if (m[k2] && within(k2)) return m[k2];
        }
      }
    }
    // 남은 후보 중 기준 시각과 가장 가까운 키(동거리면 미래 쪽) — ±2시간 밖이면 null
    var keys = Object.keys(m).filter(function (k) { return Number.isFinite(kmaKeyMs(k)); });
    if (!keys.length) return null;
    var best = null, bestAbs = Infinity, bestMs = -Infinity;
    for (var i = 0; i < keys.length; i++) {
      var ms = kmaKeyMs(keys[i]);
      var ab = Math.abs(ms - refMs);
      if (ab < bestAbs - 1 || (Math.abs(ab - bestAbs) <= 1 && ms > bestMs)) {
        best = keys[i]; bestAbs = ab; bestMs = ms;
      }
    }
    return (best && within(best)) ? m[best] : null;
  }

  /* V3.3: 실황 '강수 없음(pty=0)'일 때 ECMWF 강수 코드(비·눈·뇌우)는 모순이므로 거르고 구름량 기반으로 안전 폴백 */
  function cloudSkyCode(cloud) {
    if (!isFiniteNum(cloud)) return null;
    var c = Number(cloud);
    if (c < 25) return 0;    // 맑음
    if (c < 75) return 2;    // 부분 흐림
    return 3;                // 흐림
  }
  function kmaDryFallbackCode(cur, series0) {
    if (cur && cur.weather_code != null && !isPrecipCode(cur.weather_code)) return cur.weather_code;
    if (series0 && series0.merged && series0.merged.code != null && !isPrecipCode(series0.merged.code)) return series0.merged.code;
    var c1 = (cur && cur.cloud_cover != null) ? cloudSkyCode(cur.cloud_cover) : null;
    if (c1 != null) return c1;
    var c2 = (series0 && series0.merged && series0.merged.cloud != null) ? cloudSkyCode(series0.merged.cloud) : null;
    if (c2 != null) return c2;
    return 0;
  }

  /* V3.2: 현재 날씨 코드 — 실황 강수형태(pty) 우선 → 실황이 '강수 없음(0)'이면 같은 시각 KMA 예보의 SKY
     → KMA 예보 코드 → ECMWF 코드 순 폴백. 못 찾으면 null(호출부가 ECMWF 코드로 마무리).
     V3.3: pty === 0이면 ECMWF·병합 코드에서도 강수 코드를 거른다(강수량 0.0mm에 비/눈 아이콘 모순 방지). */
  function kmaNowWxCode(o, cur, series0) {
    var e = kmaMapEntryNow();
    if (o && o.pty != null) {
      if (o.pty > 0) return kmaWxCode(null, o.pty);
      if (e) {
        if (e.sky != null) {
          var cSky = kmaWxCode(e.sky, 0);
          if (cSky != null) return cSky;
        }
        if (e.weather_code != null && !isPrecipCode(e.weather_code)) return e.weather_code;
      }
      return kmaDryFallbackCode(cur, series0);
    }
    if (e && e.weather_code != null) return e.weather_code;
    if (cur && cur.weather_code != null) return cur.weather_code;
    if (series0 && series0.merged && series0.merged.code != null) return series0.merged.code;
    return null;
  }

  /* V3.2: 기상청 키 연결 상태 — 미연결(off) · 로딩(loading) · 정상(on) · 오류(err)
     V3.3: 부분 실패(warn) · 대기(idle) 추가 — 로딩 고착·조용한 부분 실패를 없앤다 */
  function kmaStatusInfo() {
    if (!kmaApiKey) {
      return { state: 'off', text: '🇰🇷 KMA 미연결 · 설정', short: 'KMA 미연결',
        title: '기상청 키 미연결 — 눌러서 설정에서 키를 넣으세요 (현재 ECMWF 기준으로 표시 중)' };
    }
    var loaded = !!(state.kmaObs || kmaHasForecast());
    if (loaded) {
      if (state.kmaError) {
        return { state: 'warn', text: '🇰🇷 KMA 일부', short: 'KMA 일부',
          title: '기상청 연결됨(일부만 수신: ' + state.kmaError + ') — 눌러서 설정에서 키를 확인하세요' };
      }
      return { state: 'on', text: '🇰🇷 KMA ✓', short: 'KMA ✓',
        title: '기상청 연결됨' + (state.kmaObs && state.kmaObs.kst ? ' · 실황 ' + state.kmaObs.kst + ' 발표' : '') +
          (state.kmaGrid ? ' · 격자 ' + state.kmaGrid.nx + ',' + state.kmaGrid.ny : '') };
    }
    if (state.kmaLoading) {
      return { state: 'loading', text: '🇰🇷 KMA …', short: 'KMA …',
        title: '기상청 실황·예보를 불러오는 중…' };
    }
    if (state.kmaError) {
      if (state.kmaError === '국내 지역만 지원') {
        return { state: 'err', text: '🇰🇷 KMA 국내만 지원', short: 'KMA 국내만',
          title: '기상청 격자는 국내 지역만 지원합니다 — 해외 지역은 ECMWF·GFS·JMA로 표시' };
      }
      return { state: 'err', text: '🇰🇷 KMA 확인 필요', short: 'KMA 확인 필요',
        title: '기상청 연결 오류: ' + state.kmaError + ' — 눌러서 설정에서 키를 확인하세요' };
    }
    // 키는 있는데 데이터도 없고 로딩도 오류도 아닌 상태 — 영구 '불러오는 중' 고착 대신 대기로 표시
    return { state: 'idle', text: '🇰🇷 KMA 대기', short: 'KMA 대기',
      title: '기상청 키 등록됨 — 아직 받은 실황·예보가 없습니다. ↻ 새로고침을 눌러 주세요' };
  }

  /* 위경도 → 기상청 동네예보 5km 격자(nx, ny). 기상청 공식 Lambert Conformal Conic(DFS) 변환.
     진주(35.1802, 128.1076) → (81, 75), 서울(37.5665, 126.9780) → (60, 127). */
  function kmaGrid(lat, lon) {
    var RE = 6371.00877, GRID = 5.0;
    var SLAT1 = 30.0, SLAT2 = 60.0, OLON = 126.0, OLAT = 38.0;
    var XO = 43, YO = 136;
    var DEGRAD = Math.PI / 180.0;
    var re = RE / GRID;
    var slat1 = SLAT1 * DEGRAD, slat2 = SLAT2 * DEGRAD;
    var olon = OLON * DEGRAD, olat = OLAT * DEGRAD;
    var sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
    var sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
    sf = Math.pow(sf, sn) * Math.cos(slat1) / sn;
    var ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
    ro = re * sf / Math.pow(ro, sn);
    var ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
    ra = re * sf / Math.pow(ra, sn);
    var theta = lon * DEGRAD - olon;
    if (theta > Math.PI) theta -= 2 * Math.PI;
    if (theta < -Math.PI) theta += 2 * Math.PI;
    theta *= sn;
    return {
      nx: Math.floor(ra * Math.sin(theta) + XO + 0.5),
      ny: Math.floor(ro - ra * Math.cos(theta) + YO + 0.5)
    };
  }

  function addDaysKst(dateStr, delta) {
    var p = dateStr.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function kmaBaseObj(dateStr, hh) {
    return {
      date: dateStr.replace(/-/g, ''),
      time: pad2(hh) + '00',
      kst: dateMini(dateStr) + ' ' + pad2(hh) + ':00'
    };
  }
  /* 초단기실황: 매시 정시 발표, 매시 10분 이후 조회 가능(이전이면 1시간 전) */
  function kmaBaseNcst(now) {
    var hh = now.hh, date = now.date;
    if (now.mm < 10) { hh -= 1; if (hh < 0) { hh = 23; date = addDaysKst(date, -1); } }
    return kmaBaseObj(date, hh);
  }
  /* 초단기예보: 매시 30분 발표, 매시 45분 이후 조회 가능 */
  function kmaBaseUltraFcst(now) {
    var hh = now.hh, date = now.date;
    if (now.mm < 45) { hh -= 1; if (hh < 0) { hh = 23; date = addDaysKst(date, -1); } }
    return { date: date.replace(/-/g, ''), time: pad2(hh) + '30', kst: dateMini(date) + ' ' + pad2(hh) + ':30' };
  }
  /* 단기예보: 02·05·08·11·14·17·20·23시 발표, 매 발표 10분 뒤 조회 가능 */
  var KMA_VILAGE_HOURS = [2, 5, 8, 11, 14, 17, 20, 23];
  function kmaBaseVilage(now) {
    var cur = now.hh * 60 + now.mm, date = now.date, pick = null;
    for (var i = KMA_VILAGE_HOURS.length - 1; i >= 0; i--) {
      if (cur >= KMA_VILAGE_HOURS[i] * 60 + 10) { pick = KMA_VILAGE_HOURS[i]; break; }
    }
    if (pick == null) { pick = 23; date = addDaysKst(date, -1); }
    return kmaBaseObj(date, pick);
  }

  function kmaUrl(ep, base, grid) {
    var key = kmaApiKey || '';
    // 포털에서 받은 키가 이미 URL 인코딩(% 포함)이면 그대로, 아니면 인코딩한다.
    var k = key.indexOf('%') >= 0 ? key : encodeURIComponent(key);
    var rows = (ep === 'getVilageFcst') ? 1500 : 100;   // V3.1: 단기예보 3일치가 잘리지 않게 1500행
    return KMA_BASE + ep + '?serviceKey=' + k +
      '&pageNo=1&numOfRows=' + rows + '&dataType=JSON' +
      '&base_date=' + base.date + '&base_time=' + base.time +
      '&nx=' + grid.nx + '&ny=' + grid.ny;
  }

  /* data.go.kr은 키 오류를 XML/HTML 본문 또는 403 JSON(OpenAPI_ServiceResponse)으로 돌려주기도 해서
     text로 받아 직접 판별·JSON 파싱한다. */
  function kmaErrFlag(text) {
    return /SERVICE_KEY|DEADLINE_HAS_EXPIRED|UNREGISTERED_IP|UNSIGNED_CALL/i.test(text) ||
      /returnReasonCode\D{0,6}3[0-3]/.test(text);
  }
  /* V3.3: 오류 문구·안내 노트에 serviceKey·쿼리스트링·URL·긴 토큰이 절대 섞이지 않게 가린다 */
  function maskKmaText(s) {
    var t = String(s == null ? '' : s);
    t = t.replace(/https?:\/\/[^\s'"<>]+/gi, '[주소 가림]');
    t = t.replace(/(serviceKey|ServiceKey)(\s*(?:=|%3D|:)\s*)[^\s&'"]+/gi, '$1$2[가림]');
    t = t.replace(/[A-Za-z0-9%+\/_=-]{32,}/g, '[가림]');
    return t;
  }
  function fetchKmaJson(url) {
    var ctrl = null, timer = null;
    var opts = { cache: 'no-store' };
    if (typeof AbortController === 'function') {
      ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* noop */ } }, NET_TIMEOUT);
    }
    function done() { if (timer) { clearTimeout(timer); timer = null; } }
    return fetch(url, opts).then(function (res) {
      done();
      return res.text().then(function (text) {
        if (!res.ok) {
          var he = new Error('HTTP ' + res.status);
          if (kmaErrFlag(text)) { he.kmaKeyError = true; he.message = '인증키 확인 필요(HTTP ' + res.status + ')'; }
          else if (res.status >= 500) { he.kmaTransient = true; he.message = '기상청 서버 응답 지연·오류(일시 장애)'; }
          throw he;
        }
        try { return JSON.parse(text); }
        catch (e) {
          // V3.1: 비-JSON 응답이 모두 키 오류는 아니다. kmaErrFlag에 걸릴 때만 키 오류,
          // 그 외(HTML/XML 502·점검·트래픽 초과 페이지 등)는 일시 장애로 구분한다.
          if (kmaErrFlag(text)) {
            var ke = new Error('인증키 확인 필요(JSON 아님)');
            ke.kmaKeyError = true;
            throw ke;
          }
          var te = new Error('기상청 서버 응답 지연·오류(일시 장애)');
          te.kmaTransient = true;
          throw te;
        }
      });
    }, function (err) { done(); throw err; });
  }

  function kmaItems(json) {
    var r = json && json.response;
    if (!r || !r.header) throw new Error('기상청 응답 형식 오류');
    var code = String(r.header.resultCode || '');
    if (code !== '00') {
      var msg = maskKmaText(String(r.header.resultMsg || ''));
      var e = new Error(code + ' ' + msg);
      if (code === '03') e.kmaNoData = true;   // NO_DATA — 직전 발표 시각으로 1회 폴백
      // 30~33: 인증키 미등록·기간만료·IP·서명 오류 / 03: 데이터 없음
      if (code === '30' || code === '31' || code === '32' || code === '33' || kmaErrFlag(code + ' ' + msg)) {
        e.kmaKeyError = true;
      }
      throw e;
    }
    var item = r.body && r.body.items && r.body.items.item;
    if (!item) return [];
    return Array.isArray(item) ? item : [item];
  }

  /* 결측값(±900 이상)은 null 로 */
  function kmaNum(v) {
    if (v == null) return null;
    var s = String(v).trim();
    if (!s) return null;
    var n = Number(s);
    if (isNaN(n)) return null;
    if (Math.abs(n) >= 900) return null;
    return n;
  }
  /* 강수량 문자열: '강수없음'·'0' → 0, '1mm 미만' → 0.5, '1.0~4.9mm' → 구간 중간값 */
  function kmaPcp(v) {
    if (v == null) return null;
    var s = String(v).trim();
    if (!s || s === '강수없음' || s === '적설없음') return 0;
    if (s.indexOf('미만') >= 0) return 0.5;
    var m = s.match(/(\d+(?:\.\d+)?)\s*~\s*(\d+(?:\.\d+)?)/);
    if (m) return Math.round(((+m[1]) + (+m[2])) / 2 * 10) / 10;
    var n = parseFloat(s);
    if (isNaN(n)) return null;
    if (Math.abs(n) >= 900) return null;
    return n;
  }
  /* SKY(1 맑음·3 구름많음·4 흐림) + PTY(강수형태) → 앱의 WMO 날씨코드 */
  function kmaWxCode(sky, pty) {
    var p = kmaNum(pty);
    if (p === 1) return 61;   // 비
    if (p === 2) return 68;   // 비/눈
    if (p === 3) return 71;   // 눈
    if (p === 4) return 80;   // 소나기
    if (p === 5) return 51;   // 빗방울
    if (p === 6) return 68;   // 빗방울 눈날림
    if (p === 7) return 71;   // 눈날림
    var s = kmaNum(sky);
    if (s === 1) return 0;    // 맑음
    if (s === 3) return 2;    // 구름많음
    if (s === 4) return 3;    // 흐림
    return null;
  }

  function parseKmaNcst(items, base) {
    var o = { kst: base.kst };
    items.forEach(function (it) {
      var v = it.obsrValue;
      switch (it.category) {
        case 'T1H': o.t1h = kmaNum(v); break;
        case 'REH': o.reh = kmaNum(v); break;
        case 'RN1': o.rn1 = kmaPcp(v); break;
        case 'PTY': o.pty = kmaNum(v); break;
        case 'WSD': o.wsd = kmaNum(v); break;
        case 'VEC': o.vec = kmaNum(v); break;
      }
    });
    return o;
  }

  function kmaTimeKey(fcstDate, fcstTime) {
    var d = String(fcstDate), t = String(fcstTime);
    return d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) + 'T' + t.slice(0, 2) + ':00';
  }
  /* 초단기예보·단기예보 항목을 Open-Meteo 모델과 같은 필드명의 시각별 맵으로.
     돌풍·고도풍·구름량(%)·시정·CAPE는 기상청 단기예보에 없어 null(표는 —)로 둔다. */
  function kmaFcstMap(items) {
    var rawBy = Object.create(null);
    items.forEach(function (it) {
      var t = kmaTimeKey(it.fcstDate, it.fcstTime);
      var raw = rawBy[t] || (rawBy[t] = {});
      raw[it.category] = it.fcstValue;
    });
    var out = Object.create(null);
    Object.keys(rawBy).forEach(function (t) {
      var r = rawBy[t], o = { time: t };
      var temp = kmaNum(r.T1H != null ? r.T1H : r.TMP);
      if (temp != null) o.temperature_2m = temp;
      var reh = kmaNum(r.REH);
      if (reh != null) o.relative_humidity_2m = reh;
      var pcp = kmaPcp(r.RN1 != null ? r.RN1 : r.PCP);
      if (pcp != null) o.precipitation = pcp;
      var pop = kmaNum(r.POP);
      if (pop != null) o.precipitation_probability = pop;
      var code = kmaWxCode(r.SKY, r.PTY);
      if (code != null) o.weather_code = code;
      // V3.2: 실황 강수형태(pty=0)일 때 하늘상태(SKY)만 따로 쓰기 위해 원본도 보관
      var skyN = kmaNum(r.SKY);
      if (skyN != null) o.sky = skyN;
      var ptyN = kmaNum(r.PTY);
      if (ptyN != null) o.pty = ptyN;
      var wsd = kmaNum(r.WSD);
      if (wsd != null) o.wind_speed_10m = wsd;
      var vec = kmaNum(r.VEC);
      if (vec != null) o.wind_direction_10m = vec;
      out[t] = o;
    });
    return out;
  }

  /* 초단기예보(앞 6시간)가 단기예보보다 우선하고 그 뒤는 단기예보로 채운다 */
  function mergeKmaMaps(ultra, vilage) {
    var out = Object.create(null);
    var fields = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'precipitation_probability',
      'weather_code', 'wind_speed_10m', 'wind_direction_10m', 'sky', 'pty'];
    Object.keys(vilage || {}).forEach(function (t) { out[t] = vilage[t]; });
    Object.keys(ultra || {}).forEach(function (t) {
      var u = ultra[t], b = out[t] || {}, m = { time: t };
      fields.forEach(function (k) {
        if (u[k] != null) m[k] = u[k];
        else if (b[k] != null) m[k] = b[k];
      });
      out[t] = m;
    });
    return out;
  }

  /* 직전 발표 시각 — NO_DATA(03) 폴백용. 실황·초단기예보는 -1시간, 단기예보는 이전 발표 주기 */
  function kmaYmdKst(ymd, time) {
    return Number(ymd.slice(4, 6)) + '/' + Number(ymd.slice(6, 8)) + ' ' + time.slice(0, 2) + ':' + time.slice(2, 4);
  }
  function kmaShiftYmd(ymd, delta) {
    var d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8) + delta));
    return String(d.getUTCFullYear()) + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
  }
  function kmaPrevBase(base, kind) {
    var date = base.date, hh = parseInt(base.time.slice(0, 2), 10), time;
    if (kind === 'vilage') {
      var idx = KMA_VILAGE_HOURS.indexOf(hh);
      if (idx < 0) idx = KMA_VILAGE_HOURS.length;
      idx -= 1;
      if (idx < 0) { idx = KMA_VILAGE_HOURS.length - 1; date = kmaShiftYmd(date, -1); }
      time = pad2(KMA_VILAGE_HOURS[idx]) + '00';
    } else {
      hh -= 1;
      if (hh < 0) { hh = 23; date = kmaShiftYmd(date, -1); }
      time = pad2(hh) + base.time.slice(2);
    }
    return { date: date, time: time, kst: kmaYmdKst(date, time) };
  }

  /* 한 엔드포인트 호출. 결과코드 03(NO_DATA)이면 직전 발표 시각으로 1회만 폴백 재조회한다. */
  function fetchKmaOne(ep, base, kind, grid) {
    function run(b) {
      return fetchKmaJson(kmaUrl(ep, b, grid)).then(function (j) {
        return { items: kmaItems(j), base: b };
      });
    }
    return run(base).catch(function (e) {
      if (!e || !e.kmaNoData) throw e;
      var pb = kmaPrevBase(base, kind);
      if (window.__wx) window.__wx.dbg.push('kma ' + ep + ': 03 NO_DATA(' + base.kst + ') → 직전 발표 ' + pb.kst + ' 재조회');
      return run(pb).then(function (r) { r.fallbackFrom = base.kst; return r; });
    });
  }

  function fetchKmaObs(grid) {
    var b = kmaBaseNcst(kstNow());
    return fetchKmaOne('getUltraSrtNcst', b, 'ncst', grid).then(function (r) {
      return { obs: parseKmaNcst(r.items, r.base), meta: { ncstBase: r.base.kst, ncstFallback: r.fallbackFrom || null } };
    });
  }

  function fetchKmaFcst(grid) {
    var now = kstNow();
    var bUltra = kmaBaseUltraFcst(now), bVil = kmaBaseVilage(now);
    var jobs = [
      fetchKmaOne('getUltraSrtFcst', bUltra, 'ultra', grid).then(function (r) { return { kind: 'ultra', r: r }; }),
      fetchKmaOne('getVilageFcst', bVil, 'vilage', grid).then(function (r) { return { kind: 'vilage', r: r }; })
    ];
    return Promise.all(jobs.map(function (p) {
      return p.catch(function (e) { return { kind: 'error', error: e }; });
    })).then(function (res) {
      var out = { ultra: null, vilage: null, meta: {}, errors: [], keyError: false, transient: false };
      res.forEach(function (x) {
        if (x.kind === 'ultra' || x.kind === 'vilage') {
          var m = kmaFcstMap(x.r.items);
          if (!Object.keys(m).length) {
            out.errors.push((x.kind === 'ultra' ? '초단기예보' : '단기예보') + ' 데이터 없음');
          } else {
            out[x.kind] = m;
            out.meta[x.kind + 'Base'] = x.r.base.kst;
            if (x.r.fallbackFrom) out.meta[x.kind + 'Fallback'] = x.r.fallbackFrom;
          }
        } else {
          var er = x.error || new Error('기상청 응답 오류');
          if (er.kmaKeyError) out.keyError = true;
          if (er.kmaTransient) out.transient = true;
          out.errors.push(maskKmaText(er.message ? er.message : '기상청 응답 오류'));
        }
      });
      return out;
    });
  }

  /* ---- 기상청 캐시 — 격자(nx_ny) 기준, 메모리 1칸 + localStorage (키는 저장하지 않는다) ---- */
  var kmaMemCache = { gk: null };
  var kmaLoadSeq = 0;

  function kmaGridKey(g) { return g.nx + '_' + g.ny; }
  function readKmaCache(gk) {
    try {
      var raw = localStorage.getItem(KMA_CACHE_PREFIX + gk);
      if (!raw) return null;
      var o = JSON.parse(raw);
      return (o && typeof o === 'object') ? o : null;
    } catch (e) { return null; }
  }
  function writeKmaCache(gk, entry) {
    try { localStorage.setItem(KMA_CACHE_PREFIX + gk, JSON.stringify(entry)); } catch (e) { /* noop */ }
  }
  function kmaCacheEntry(g) {
    var gk = kmaGridKey(g);
    if (kmaMemCache && kmaMemCache.gk === gk) return kmaMemCache;
    var o = readKmaCache(gk) || {};
    o.gk = gk;
    kmaMemCache = o;
    return o;
  }
  function clearKmaCaches() {
    kmaMemCache = { gk: null };
    try {
      // V3.3: 버전 접두사(v1·v2)를 모두 포함해 wx_kma_cache_ 로 시작하는 키 전부 정리
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && k.indexOf(KMA_CACHE_ROOT) === 0) localStorage.removeItem(k);
      }
    } catch (e) { /* noop */ }
  }

  /* 키가 있을 때만 호출. 지역이 바뀌거나 키가 지워지면 늦게 온 응답은 버린다.
     force=true(새로고침·키 저장)면 캐시를 무시하고 다시 받는다.
     캐시 TTL: 초단기실황 10분, 초단기·단기예보 20분 — loadAll()마다 3회씩 무조건 재호출하지 않는다. */
  function loadKma(force, done) {
    var key = readKmaKey();
    kmaApiKey = key;
    var seq = ++kmaLoadSeq;
    function finish(res) {
      if (typeof done === 'function') { try { done(res || {}); } catch (e) { /* noop */ } }
    }
    if (!key) { clearKma(); state.kmaLoading = false; finish({ ok: false, noKey: true }); return; }
    var lat = state.lat, lon = state.lon;
    // 기상청 동네예보 격자는 한반도 주변(nx 1~149, ny 1~253)만 제공한다
    var g = kmaGrid(lat, lon);
    if (g.nx < 1 || g.nx > 149 || g.ny < 1 || g.ny > 253) {
      clearKma();
      state.kmaGrid = g;
      state.kmaLoading = false;
      state.kmaError = '국내 지역만 지원';
      rebuildFromData();
      renderAll();
      finish({ ok: false, outOfRange: true, message: '국내 지역만 지원', grid: g });
      return;
    }
    var gk = kmaGridKey(g);
    var c = kmaCacheEntry(g);
    var nowMs = Date.now();
    var obsAge = c.obsAt ? (nowMs - c.obsAt) : Infinity;
    var fcstAge = c.fcstAt ? (nowMs - c.fcstAt) : Infinity;
    if (obsAge >= KMA_OBS_TTL) { c.obs = null; c.obsAt = 0; c.ncstBase = ''; }
    if (fcstAge >= KMA_FCST_TTL) { c.ultra = null; c.vilage = null; c.fcstAt = 0; c.ultraBase = ''; c.vilageBase = ''; }
    var hasObs = !force && !!c.obs;
    var hasFcst = !force && !!(c.ultra || c.vilage);
    if (!force && hasObs && hasFcst) {
      state.kmaObs = c.obs;
      state.kmaMap = mergeKmaMaps(c.ultra, c.vilage);
      state.kmaMeta = { ncstBase: c.ncstBase || '', ultraBase: c.ultraBase || '', vilageBase: c.vilageBase || '' };
      state.kmaGrid = g;
      state.kmaError = null;
      state.kmaLoading = false;
      if (window.__wx) window.__wx.dbg.push('kma: cache grid=' + gk + ' obs=' + (obsAge / 60000).toFixed(1) + 'm fcst=' + (fcstAge / 60000).toFixed(1) + 'm');
      rebuildFromData();
      renderAll();
      finish({ ok: true, cached: true, grid: g, obs: true, fcst: Object.keys(state.kmaMap).length, errors: [] });
      return;
    }
    state.kmaLoading = true;
    state.kmaError = null;
    renderKmaStatus();
    renderKmaObs();
    renderKmaSettings(false);

    var pObs = hasObs ? Promise.resolve({ cached: true })
      : fetchKmaObs(g).then(function (r) { return { ok: true, r: r }; }, function (e) { return { ok: false, e: e }; });
    var pFcst = hasFcst ? Promise.resolve({ cached: true })
      : fetchKmaFcst(g).then(function (r) { return r; }, function (e) {
        return { errors: [e && e.message ? e.message : '기상청 응답 오류'], keyError: !!(e && e.kmaKeyError), transient: !!(e && e.kmaTransient) };
      });

    Promise.all([pObs, pFcst]).then(function (arr) {
      if (seq !== kmaLoadSeq || readKmaKey() !== key || state.lat !== lat || state.lon !== lon) {
        finish({ ok: false, superseded: true });
        return;
      }
      var obsRes = arr[0], fcstRes = arr[1];
      var errors = [], keyErr = false, transErr = false;
      if (!hasObs) {
        if (obsRes && obsRes.ok) {
          c.obs = obsRes.r.obs;
          c.obsAt = Date.now();
          c.ncstBase = obsRes.r.meta.ncstBase || '';
        } else {
          var oe = (obsRes && obsRes.e) || new Error('기상청 응답 오류');
          if (oe.kmaKeyError) keyErr = true;
          if (oe.kmaTransient) transErr = true;
          errors.push(maskKmaText(oe.message || '기상청 응답 오류'));
        }
      }
      if (!hasFcst && fcstRes && !fcstRes.cached) {
        if (fcstRes.ultra) c.ultra = fcstRes.ultra;
        if (fcstRes.vilage) c.vilage = fcstRes.vilage;
        if (fcstRes.meta) {
          if (fcstRes.meta.ultraBase) c.ultraBase = fcstRes.meta.ultraBase;
          if (fcstRes.meta.vilageBase) c.vilageBase = fcstRes.meta.vilageBase;
        }
        if (fcstRes.errors && fcstRes.errors.length) errors = errors.concat(fcstRes.errors.map(maskKmaText));
        if (fcstRes.keyError) keyErr = true;
        if (fcstRes.transient) transErr = true;
        if (fcstRes.ultra || fcstRes.vilage) c.fcstAt = Date.now();
      } else if (hasObs && fcstRes && fcstRes.cached && fcstRes.errors) {
        errors = errors.concat(fcstRes.errors.map(maskKmaText));
        if (fcstRes.keyError) keyErr = true;
        if (fcstRes.transient) transErr = true;
      }
      // 실황이 전체 실패 + 예보는 남아 있는 경우 등 — 남은 데이터가 있는지 재확인
      var haveObs = !!c.obs;
      var haveFcst = !!(c.ultra || c.vilage);
      if (!haveObs && !haveFcst) {
        state.kmaLoading = false;
        state.kmaObs = null; state.kmaMap = null; state.kmaMeta = null; state.kmaGrid = g;
        state.kmaError = keyErr ? '인증키 확인 필요' : (transErr ? '기상청 서버 지연(일시 장애)' : '응답 없음');
        if (window.__wx) window.__wx.dbg.push('kma: fail ' + errors.map(maskKmaText).join(' | '));
        rebuildFromData();
        renderAll();
        finish({ ok: false, keyError: keyErr, transient: transErr, message: maskKmaText(errors[0] || state.kmaError), grid: g });
        return;
      }
      writeKmaCache(gk, c);
      state.kmaObs = c.obs || null;
      state.kmaMap = mergeKmaMaps(c.ultra, c.vilage);
      state.kmaMeta = { ncstBase: c.ncstBase || '', ultraBase: c.ultraBase || '', vilageBase: c.vilageBase || '' };
      state.kmaGrid = g;
      state.kmaLoading = false;
      state.kmaError = errors.length ? errors.map(maskKmaText).join(' · ') : null;
      if (window.__wx) window.__wx.dbg.push('kma: ok obs=' + (c.obs ? 1 : 0) + ' fcst=' + Object.keys(state.kmaMap).length + ' grid=' + gk +
        (hasObs ? ' (obs cache)' : '') + (hasFcst ? ' (fcst cache)' : ''));
      rebuildFromData();
      renderAll();
      finish({ ok: true, cached: !!(hasObs && hasFcst), grid: g, obs: !!c.obs, fcst: Object.keys(state.kmaMap).length,
        errors: errors, keyError: keyErr, transient: transErr, meta: state.kmaMeta });
    });
  }

  /* V3.2: 기상청 키 연결 상태 표시 — 헤더 ⚙️ 위 점(kma-dot) + 비교 카드 배지(kma-badge)
     V3.3: 메인 카드 상단 컴팩트 상태 칩(now-kma-chip)을 같은 상태로 동기화(미연결·오류·부분실패·대기 때 노출) */
  function renderKmaStatus() {
    var info = kmaStatusInfo();
    var badge = q('kma-badge');
    if (badge) {
      badge.textContent = info.text;
      badge.setAttribute('data-state', info.state);
      badge.title = info.title;
      badge.setAttribute('aria-label', info.short + ' — 눌러서 기상청 키 설정 열기');
    }
    var chip = q('now-kma-chip');
    if (chip) {
      var showChip = (info.state !== 'on' && info.state !== 'loading');
      chip.hidden = !showChip;
      chip.textContent = '🇰🇷 ' + info.short;
      chip.setAttribute('data-state', info.state);
      chip.title = info.title + ' — 눌러서 설정에서 키를 확인하세요';
      chip.setAttribute('aria-label', info.short + ' — 눌러서 기상청 키 설정 열기');
    }
    var dot = q('kma-dot');
    if (dot) {
      dot.setAttribute('data-state', info.state);
      dot.title = info.title;
    }
    var setBtn = q('btn-settings');
    if (setBtn) {
      setBtn.title = info.state === 'off' ? '설정 — 기상청 키 미연결' :
        (info.state === 'on' ? '설정 — 기상청 연결됨' :
          (info.state === 'warn' ? '설정 — 기상청 일부만 수신' :
            (info.state === 'idle' ? '설정 — 기상청 대기' :
              (info.state === 'err' ? '설정 — 기상청 확인 필요' : '설정 — 기상청 확인 중'))));
    }
    return info;
  }

  /* V3.3: 두 수의 차이를 0.1℃ 단위로 반올림한 뒤 부호 판정 — +0.0℃ / −0.0℃ 버그 제거 */
  function kmaDiffTxt(d) {
    var r = Math.round(Number(d) * 10) / 10;
    if (r === 0) return '±0.0℃';
    return (r > 0 ? '+' : '−') + num(Math.abs(r), 1) + '℃';
  }

  /* 현재 날씨 카드의 🇰🇷 기상청 실황 비교 칩 */
  function renderKmaObs() {
    var el = q('cur-kma');
    if (!el) return;
    if (!kmaApiKey) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'now-kma';
      return;
    }
    /* V3.2: 기상청 실황이 메인 기준일 때는 칩을 ECMWF 예보와의 참고 비교로 뒤집는다 */
    if (hasKmaMain()) {
      var oM = state.kmaObs;
      var curM = state.current && state.current.current;
      var curTM = (curM && isFiniteNum(curM.temperature_2m)) ? Number(curM.temperature_2m) : null;
      if (curTM == null) {
        el.hidden = true;
        el.textContent = '';
        el.className = 'now-kma is-ref';
        return;
      }
      var dM = Math.round((curTM - Number(oM.t1h)) * 10) / 10;
      el.hidden = false;
      el.className = 'now-kma is-ref';
      el.innerHTML = '🇪🇺 ECMWF 예보 <b>' + num(curTM, 1) + '℃</b> <span class="kma-diff">(기상청 실황 대비 ' +
        kmaDiffTxt(dM) + ')</span>';
      el.title = '메인 기준은 기상청 초단기실황 ' + (oM.kst || '') + ' 발표 — ECMWF 예보 현재값(' +
        num(curTM, 1) + '℃)과 비교' + (state.kmaGrid ? ' · 격자 ' + state.kmaGrid.nx + ',' + state.kmaGrid.ny : '');
      return;
    }
    el.hidden = false;
    if (state.kmaError && !state.kmaObs && !kmaHasForecast()) {
      el.className = 'now-kma is-error';
      var hint = (state.kmaError === '인증키 확인 필요' || state.kmaError === '응답 없음') ? ' · ⚙️ 설정에서 키를 확인하세요' : '';
      el.textContent = '🇰🇷 기상청 — ' + state.kmaError + hint;
      return;
    }
    var o = state.kmaObs;
    if (!o) {
      el.className = 'now-kma';
      el.textContent = '🇰🇷 기상청 실황 불러오는 중…';
      return;
    }
    var cur = state.current && state.current.current;
    var curT = (cur && isFiniteNum(cur.temperature_2m)) ? Number(cur.temperature_2m) : null;
    var bits = [];
    if (isFiniteNum(o.t1h)) {
      var diffTxt = '';
      if (curT != null) {
        var dT = Math.round((Number(o.t1h) - curT) * 10) / 10;
        diffTxt = ' <span class="kma-diff">(ECMWF 예보 ' + num(curT, 1) + '℃ 대비 ' + kmaDiffTxt(dT) + ')</span>';
      }
      bits.push('<b>' + num(o.t1h, 1) + '℃</b>' + diffTxt);
    }
    if (o.reh != null) bits.push('습도 <b>' + Math.round(o.reh) + '%</b>');
    if (o.wsd != null) bits.push('바람 <b>' + windNum(o.wsd) + ' ' + windUnitLabel() + '</b>');
    if (o.rn1 != null && o.rn1 > 0) bits.push('강수 <b>' + num(o.rn1, 1) + ' mm</b>');
    if (o.pty != null && o.pty > 0) bits.push('강수형태 <b>있음</b>');
    if (!bits.length) { el.hidden = true; return; }
    el.className = 'now-kma';
    var stamp = o.kst ? '<span class="kma-time">' + esc(o.kst) + ' 발표</span> · ' : '';
    el.innerHTML = '🇰🇷 기상청 실황 ' + stamp + bits.join(' · ');
    el.title = '기상청 초단기실황 ' + (o.kst || '') + ' 발표 — ECMWF 예보가 아닌 실측 관측값' +
      (state.kmaGrid ? ' · 격자 ' + state.kmaGrid.nx + ',' + state.kmaGrid.ny : '');
  }

  /* KMA 예보가 있으면 3대 → 4대 모델 제목·범례·부제 전환 */
  function renderKmaChrome() {
    var on = kmaHasForecast();
    setText('cmp-title', on ? '4대 기상 모델 1시간 비교' : '3대 기상 모델 1시간 비교');
    var sub = q('cmp-sub');
    if (sub) sub.innerHTML = on
      ? '항목을 고르면 <b>같은 시각의 네 모델</b>이 바로 위아래로 붙어 비교됩니다 (🇰🇷 KMA 포함)'
      : '항목을 고르면 <b>같은 시각의 세 모델</b>이 바로 위아래로 붙어 비교됩니다';
    var tabSub = q('tab-sub-daily');
    if (tabSub) tabSub.textContent = on ? '4모델 비교' : '3모델 비교';
    var conT = q('con-title');
    if (conT) conT.innerHTML = (on ? '4모델' : '3모델') + ' 한 줄 합의 <span class="con-range">앞으로 12시간</span>';
    var chip = q('chip-kma');
    if (chip) chip.hidden = !on;
  }

  var KMA_NOTE = '공공데이터포털 기상청_단기예보 Decoding 키 입력 시 기상청 실황과 예보가 추가됩니다';
  function setKmaNote(txt) { var n = q('kma-note'); if (n) n.textContent = maskKmaText(txt); }
  function renderKmaSettings(resetNote) {
    var st = q('kma-state');
    var inp = q('kma-key');
    var has = !!kmaApiKey;
    if (st) {
      if (!has) { st.textContent = '미등록'; st.className = 'wx-kma-state'; }
      else if (state.kmaError && !state.kmaObs && !kmaHasForecast()) {
        var onlyKr = state.kmaError === '국내 지역만 지원';
        var keyErr = state.kmaError === '인증키 확인 필요';
        st.textContent = onlyKr ? '국내만 지원' : (keyErr ? '키 확인 필요' : '서버 지연');
        st.className = 'wx-kma-state' + ((onlyKr || !keyErr) ? '' : ' is-err');
      }
      else if (state.kmaLoading && !state.kmaObs && !kmaHasForecast()) { st.textContent = '불러오는 중…'; st.className = 'wx-kma-state'; }
      else if (!state.kmaObs && !kmaHasForecast()) { st.textContent = '대기 중'; st.className = 'wx-kma-state'; }
      else { st.textContent = state.kmaError ? '일부만 수신' : '등록됨 ✓ 내 브라우저에만'; st.className = 'wx-kma-state is-on'; }
    }
    if (inp) inp.placeholder = has ? '저장됨 — 바꾸려면 새 키를 붙여넣으세요' : '공공데이터포털 인증키(Decoding) 붙여넣기';
    if (resetNote) setKmaNote(KMA_NOTE);
  }

  /* V3.1: 저장 후 400ms 만에 모달을 닫지 않는다 — 연결 확인 중→성공/실패 안내를 모달 안에서 보여 주고,
     사용자가 닫기 버튼으로 직접 닫게 한다. loadKma(true)는 캐시를 무시하고 새 키로 다시 받는다. */
  function saveKmaFromModal() {
    var inp = q('kma-key');
    var v = inp ? String(inp.value || '').trim() : '';
    if (!v) {
      setKmaNote('키를 입력해 주세요 — 공공데이터포털에서 복사한 Decoding 인증키를 붙여넣으세요.');
      if (inp) inp.focus();
      return;
    }
    writeKmaKey(v);
    kmaApiKey = v;
    clearKma();
    clearKmaCaches();
    if (inp) inp.value = '';
    rebuildFromData();
    renderAll();
    setKmaNote('연결 확인 중… 기상청에 응답을 요청하고 있어요. (이 브라우저에만 저장)');
    var st = q('kma-state');
    if (st) { st.textContent = '확인 중…'; st.className = 'wx-kma-state'; }
    loadKma(true, function (res) {
      if (!res || res.superseded) return;
      if (res.ok) {
        var gridTxt = res.grid ? (res.grid.nx + ',' + res.grid.ny) : '—';
        var partial = (res.errors && res.errors.length) ? ' · 일부: ' + res.errors.join(' · ') : '';
        setKmaNote('연결됨 ✓ 기상청 실황 ' + (res.obs ? '수신' : '없음') + ' · 예보 ' + (res.fcst || 0) + '시간 수신 (격자 ' + gridTxt + ')' + partial +
          ' — 이 브라우저에만 저장됐어요.');
      } else if (res.keyError) {
        setKmaNote('인증키 오류 — 공공데이터포털에서 받은 Decoding 키가 맞는지 확인해 주세요. 새로 발급·활용신청한 키라면 승인이 반영되기까지 1~2시간 걸릴 수 있어요.');
      } else if (res.transient) {
        setKmaNote('기상청 서버가 지금 응답하지 않아요(일시 장애). 키는 저장됐으니 잠시 뒤 ↻ 새로고침이나 설정에서 다시 확인해 주세요. (새 키라면 승인까지 1~2시간 걸릴 수 있어요)');
      } else {
        setKmaNote('연결 실패 — ' + (res.message || '응답 없음') + '. 잠시 뒤 다시 시도하거나 키를 확인해 주세요. (새 키라면 승인까지 1~2시간 걸릴 수 있어요)');
      }
    });
  }

  function deleteKmaFromModal() {
    writeKmaKey('');
    kmaApiKey = '';
    clearKma();
    clearKmaCaches();
    kmaLoadSeq++;
    state.kmaLoading = false;
    var inp = q('kma-key');
    if (inp) inp.value = '';
    rebuildFromData();
    renderAll();
    setKmaNote('삭제됨 — 기상청 표시를 끄고 3대 모델로 돌아갑니다. (저장해 둔 기상청 캐시도 비웠어요)');
  }

  /* ---------------- 30분 SWR 캐시 (좌표 2자리 · 최대 8곳 LRU) ---------------- */

  function round2(v) { return Math.round(Number(v) * 100) / 100; }
  function cacheKey(lat, lon) { return CACHE_PREFIX + round2(lat).toFixed(2) + '_' + round2(lon).toFixed(2); }

  function lruList() {
    try {
      var a = JSON.parse(localStorage.getItem(CACHE_LRU) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function saveLru(list) {
    try { localStorage.setItem(CACHE_LRU, JSON.stringify(list.slice(0, CACHE_MAX))); } catch (e) { /* noop */ }
  }
  function touchLru(key) {
    var list = lruList().filter(function (k) { return k !== key; });
    list.unshift(key);
    while (list.length > CACHE_MAX) {
      var dead = list.pop();
      try { localStorage.removeItem(dead); } catch (e) { /* noop */ }
    }
    saveLru(list);
  }

  function readCache(lat, lon) {
    try {
      var raw = localStorage.getItem(cacheKey(lat, lon));
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || typeof o.t !== 'number' || !o.models) return null;
      var age = Date.now() - o.t;
      if (age > STALE_MS || age < 0) return null;
      return { data: o, age: age };
    } catch (e) { return null; }
  }

  function writeCache(lat, lon, payload, keepT) {
    var key = cacheKey(lat, lon);
    // keepT: 날씨 데이터는 그대로 두고 일부(대기질)만 보충한 경우, 캐시 시각을 앞당기지 않는다.
    if (!keepT) payload.t = Date.now();
    var text = JSON.stringify(payload);
    try {
      localStorage.setItem(key, text);
      touchLru(key);
    } catch (e) {
      // 용량 초과 → 오래된 캐시를 비우고 한 번만 재시도
      var list = lruList();
      for (var i = list.length - 1; i >= 0; i--) {
        if (list[i] === key) continue;
        try { localStorage.removeItem(list[i]); } catch (e2) { /* noop */ }
        list.splice(i, 1);
        break;
      }
      saveLru(list);
      try { localStorage.setItem(key, text); touchLru(key); } catch (e3) { /* noop */ }
    }
  }

  function payloadFrom(maps, current, air) {
    return {
      t: Date.now(),
      name: state.name,
      lat: round2(state.lat),
      lon: round2(state.lon),
      models: maps,
      current: current || null,
      air: air || null
    };
  }

  /* ---------------- 시계열 병합 ---------------- */

  function daySun(dateStr) {
    var d = state.current && state.current.daily;
    if (!d || !d.time) return null;
    var i = d.time.indexOf(dateStr);
    if (i < 0) return null;
    var sr = (d.sunrise[i] || '').slice(11, 16);
    var ss = (d.sunset[i] || '').slice(11, 16);
    if (!sr || !ss) return null;
    return { sunrise: sr, sunset: ss };
  }

  function firstNonNull() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] != null) return arguments[i];
    }
    return null;
  }

  /* null·NaN을 건너뛰는 최댓값 (보수적 병합용) */
  function maxValid() {
    var best = null;
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v != null && !isNaN(v) && (best == null || v > best)) best = v;
    }
    return best;
  }

  /* 여러 모델의 날씨 코드 중 가장 심각한(WMO) 코드 */
  function worstWeatherCode() {
    var best = null, bestSev = -1;
    for (var i = 0; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || isNaN(c)) continue;
      var s = severity(c);
      if (s > bestSev) { bestSev = s; best = c; }
    }
    return best;
  }

  function hhmmToMin(hhmm) {
    if (!hhmm || String(hhmm).indexOf(':') < 0) return null;
    var p = String(hhmm).split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }

  /* 저운고(LCL<=300m) 경고는 구름이 실제로 깔렸거나 안개·저시정일 때만 (맑은 새벽 오탐 방지) */
  function lowCloudFlag(m) {
    if (m.lcl == null || m.lcl > 300) return false;
    return (m.cloudLow != null && m.cloudLow >= 50) ||
      m.code === 45 || m.code === 48 || (m.vis != null && m.vis < 5000);
  }

  /* V3.1: 프로펠러 착빙(Icing) 위험 조합 — 기온 -5~+3℃ AND 이슬점차 < 2.5℃ AND 구름/안개/강수/저시정 */
  function icingRisk(m) {
    if (m.temp == null || m.dewDiff == null) return false;
    if (m.temp < -5 || m.temp > 3) return false;
    if (m.dewDiff >= 2.5) return false;
    return (m.cloudLow != null && m.cloudLow >= 50) || m.code === 45 || m.code === 48 ||
      (m.precip != null && m.precip > 0) || (m.vis != null && m.vis < 5000);
  }

  /* 3모델 병합 — 안전에 쓰는 값은 '가장 위험한 쪽'을 골라 판정이 낙관적으로 기울지 않게 한다.
     기온·습도·이슬점·시정은 ECMWF 기준(없으면 GFS→JMA)으로 두고, 화면에 출처를 표기한다. */
  function merge(hourItem) {
    var e = hourItem.ecmwf || {};
    var g = hourItem.gfs || {};
    var j = hourItem.jma || {};

    var gustE = (e.wind_gusts_10m != null) ? e.wind_gusts_10m : null;
    var gustG = (g.wind_gusts_10m != null) ? g.wind_gusts_10m : null;
    var gustMax = maxValid(gustE, gustG);

    // 지속풍·강수·CAPE·저층운·날씨코드는 3모델 중 보수적 최댓값/최고 심각도
    var windVal = maxValid(e.wind_speed_10m, g.wind_speed_10m, j.wind_speed_10m);
    var wdirVal = firstNonNull(e.wind_direction_10m, g.wind_direction_10m, j.wind_direction_10m);

    // 돌풍비는 같은 모델의 돌풍÷지속풍으로만 계산한다(모델 혼용 금지) → 둘 중 큰 비율 채택
    var ratioE = (gustE != null && e.wind_speed_10m != null && e.wind_speed_10m >= 0.5)
      ? Math.min(2.2, Math.max(1, gustE / e.wind_speed_10m)) : null;
    var ratioG = (gustG != null && g.wind_speed_10m != null && g.wind_speed_10m >= 0.5)
      ? Math.min(2.2, Math.max(1, gustG / g.wind_speed_10m)) : null;
    var gustRatio = maxValid(ratioE, ratioG);

    // 상공(80~120m)은 지표 마찰이 적어 돌풍비가 약해진다(1.15~1.35 수준).
    // 지상 돌풍비 초과분의 45%만 반영하고 상한 1.4, 무풍이면 기본 1.15로 계산을 끄지 않는다.
    var aloftGustFactor = (gustRatio != null)
      ? Math.min(1.4, 1 + (gustRatio - 1) * 0.45)
      : 1.15;

    // 고도풍도 ECMWF·GFS 중 더 강한 쪽을 쓰고, 풍향은 그 모델 것을 함께 쓴다.
    var w80 = null, w80src = '—', wdir80 = null;
    if (e.wind_speed_80m != null && (g.wind_speed_80m == null || e.wind_speed_80m >= g.wind_speed_80m)) {
      w80 = e.wind_speed_80m; w80src = 'ECMWF'; wdir80 = e.wind_direction_80m;
    } else if (g.wind_speed_80m != null) {
      w80 = g.wind_speed_80m; w80src = 'GFS'; wdir80 = g.wind_direction_80m;
    }

    var w120 = null, w120src = '—', wdir120 = null;
    if (e.wind_speed_120m != null && (g.wind_speed_120m == null || e.wind_speed_120m >= g.wind_speed_120m)) {
      w120 = e.wind_speed_120m; w120src = 'ECMWF'; wdir120 = e.wind_direction_120m;
    } else if (g.wind_speed_120m != null) {
      w120 = g.wind_speed_120m; w120src = 'GFS'; wdir120 = g.wind_direction_120m;
    }

    // 상공 돌풍 추정 = 고도풍 × 고도 감쇠 계수
    var est80 = (w80 != null) ? w80 * aloftGustFactor : null;
    var est120 = (w120 != null) ? w120 * aloftGustFactor : null;

    // 윈드시어 — 지상 10m 대비 상공(120m, 없으면 80m)
    var aloft = (w120 != null) ? w120 : w80;
    var aloftDir = (w120 != null) ? wdir120 : wdir80;
    var aloftLabel = (w120 != null) ? '120m' : (w80 != null ? '80m' : '—');
    var shearSpd = (aloft != null && windVal != null) ? (aloft - windVal) : null;
    var shearDir = angDiff(wdirVal, aloftDir);

    var vis = (e.visibility != null) ? e.visibility : (g.visibility != null ? g.visibility : null); // m
    var visSrc = vis == null ? '—' : (e.visibility != null ? 'ECMWF' : 'GFS');

    var temp = firstNonNull(e.temperature_2m, g.temperature_2m, j.temperature_2m);
    var dew = firstNonNull(e.dew_point_2m, g.dew_point_2m, j.dew_point_2m);
    var dewDiff = (temp != null && dew != null) ? (temp - dew) : null;

    // 추정 운고(LCL) ≈ 125 × (기온 − 이슬점) m
    var lcl = (dewDiff != null) ? Math.max(0, Math.round(125 * dewDiff)) : null;

    var sun = daySun(hourItem.date) || { sunrise: '07:30', sunset: '17:20' };
    // 현재 슬롯은 정각(hh:00)이 아니라 실제 지금 HH:MM으로 일출·일몰과 비교한다(최대 59분 오차 제거).
    var checkHhmm = pad2(hourItem.hh) + ':00';
    if (hourItem.isNow) {
      var nowRef = kstNow();
      checkHhmm = pad2(nowRef.hh) + ':' + pad2(nowRef.mm);
    }
    var isDay = checkHhmm >= sun.sunrise && checkHhmm < sun.sunset;
    var nowMin = hhmmToMin(checkHhmm);
    var setMin = hhmmToMin(sun.sunset);
    var minsToSunset = (isDay && nowMin != null && setMin != null) ? (setMin - nowMin) : null;

    return {
      temp: temp,
      feels: firstNonNull(e.apparent_temperature, g.apparent_temperature),
      dew: dew,
      dewDiff: dewDiff,
      rh: firstNonNull(e.relative_humidity_2m, g.relative_humidity_2m, j.relative_humidity_2m),
      precip: maxValid(e.precipitation, g.precipitation, j.precipitation),
      pop: maxValid(e.precipitation_probability, g.precipitation_probability),
      code: worstWeatherCode(e.weather_code, g.weather_code, j.weather_code),
      cloud: firstNonNull(e.cloud_cover, g.cloud_cover, j.cloud_cover),
      cloudLow: maxValid(e.cloud_cover_low, g.cloud_cover_low, j.cloud_cover_low),
      cape: maxValid(e.cape, g.cape),
      lcl: lcl,
      vis: vis,
      visSrc: visSrc,
      wind: windVal,
      wdir: wdirVal,
      gustE: gustE,
      gustG: gustG,
      gustMax: gustMax,
      gustRatio: gustRatio,
      aloftGustFactor: aloftGustFactor,
      w80: w80, w80src: w80src,
      w120: w120, w120src: w120src,
      wdir80: wdir80,
      wdir120: wdir120,
      est80: est80,
      est120: est120,
      aloft: aloft,
      shearSpd: shearSpd,
      shearDir: shearDir,
      aloftLabel: aloftLabel,
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      isDay: isDay,
      minsToSunset: minsToSunset
    };
  }

  function buildSeries(maps) {
    var base = maps.ecmwf || maps.gfs || maps.jma;
    var times = Object.keys(base || {}).sort();
    if (!times.length) return [];

    var now = kstNow();
    var nowKey = now.date + 'T' + pad2(now.hh) + ':00';
    var startIdx = times.indexOf(nowKey);
    if (startIdx < 0) {
      // API 격자 시각이 조금 어긋날 때: 현재 시각 이후 첫 지점
      startIdx = 0;
      for (var i = 0; i < times.length; i++) {
        if (times[i] >= nowKey) { startIdx = i; break; }
      }
    }

    var out = [];
    for (var k = startIdx; k < Math.min(times.length, startIdx + 72); k++) {
      var t = times[k];
      var p = parseHour(t);
      var item = {
        time: t, date: p.date, hh: p.hh,
        isNow: (t === nowKey) || (out.length === 0 && times.indexOf(nowKey) < 0),
        ecmwf: (maps.ecmwf || {})[t] || null,
        gfs: (maps.gfs || {})[t] || null,
        jma: (maps.jma || {})[t] || null,
        kma: (state.kmaMap || {})[t] || null
      };
      item.merged = merge(item);
      out.push(item);
    }
    return out;
  }

  /* 현재 시각 기준으로 시계열을 다시 만든다.
     캐시를 보여주거나 탭을 오래 열어 둬도 '지나간 시각'이 첫 칸에 남지 않고,
     표·타임라인의 첫 칸은 항상 지금 시 정각이 된다. */
  function rebuildFromData() {
    if (!state.maps) return false;
    var keepTime = state.selTime || (state.series[state.selIdx] && state.series[state.selIdx].time) || null;
    var keepDay = state.dayFilter;
    var series = buildSeries(state.maps);
    if (!series.length) return false;
    state.series = series;
    state.series.forEach(function (it) { it.verdict = judge(it, it.isNow); });

    var idx = 0;
    if (keepTime) {
      for (var i = 0; i < series.length; i++) {
        if (series[i].time === keepTime) { idx = i; break; }
      }
    }
    var maxIdx = Math.max(0, Math.min(48, state.series.length) - 1);
    state.selIdx = Math.max(0, Math.min(idx, maxIdx));
    state.selTime = state.series[state.selIdx] ? state.series[state.selIdx].time : null;

    if (keepDay !== 'all' && keepDay && !state.series.some(function (s) { return s.date === keepDay; })) {
      state.dayFilter = null;
    }
    return true;
  }

  /* 시계가 한 시간 넘어가면 표·타임라인을 지금 기준으로 다시 그린다(30초마다 검사) */
  var lastHourKey = null;
  var lastNowDay = null;   // V3.1: 현재 슬롯의 주·야간 전환 감지(타임라인 재렌더용)
  function hourTick() {
    var now = kstNow();
    var key = now.date + 'T' + pad2(now.hh);
    if (lastHourKey === key) {
      // 같은 시간 안에서도 일몰·일출을 넘기면 현재 시각 판정(야간/일몰 임박)이 바로 바뀌어야 한다.
      if (state.tab === 'drone' && state.series.length) {
        var nowIt = state.series[0];
        if (nowIt && nowIt.isNow) nowIt.verdict = judge(nowIt, true);
        var cur = selectedItem();
        if (cur && cur.isNow) {
          cur.verdict = judge(cur, true);
          renderVerdict(cur);
          renderCards(cur);
        }
        // V3.1: 일몰·일출 통과로 주야간이 바뀌면 하단 타임라인 첫 줄도 함께 갱신
        var nowDay = nowIt && nowIt.verdict ? nowIt.verdict.isDay : null;
        if (lastNowDay !== nowDay) {
          lastNowDay = nowDay;
          renderTimeline();
        }
      }
      updateStamp();
      return;
    }
    var firstRun = (lastHourKey === null);
    lastHourKey = key;
    if (firstRun) return;
    if (!state.maps) { updateStamp(); return; }
    if (rebuildFromData()) {
      renderNow();
      renderConsensus();
      renderDayFilter();
      renderTable();
      if (state.tab === 'drone') renderDrone();
    }
    updateStamp();
  }

  /* ---------------- 비행 판정 ---------------- */

  /* 바람 관련 판정 컷오프 — judge()와 renderLoad()가 같은 함수를 쓰므로
     🔴 판정과 부하율 게이지(%)·색이 모순되지 않는다. */
  function windRiskLevel(m) {
    var lvl = 'good';
    function up(l) {
      if (l === 'bad') lvl = 'bad';
      else if (l === 'warn' && lvl !== 'bad') lvl = 'warn';
    }
    if (m.wind != null && m.wind >= 9) up('bad');
    else if (m.wind != null && m.wind >= 6) up('warn');
    if (m.gustMax != null && m.gustMax >= 11) up('bad');
    else if (m.gustMax != null && m.gustMax >= 8) up('warn');
    if (m.w120 != null && m.w120 >= 11.5) up('bad');
    else if (m.w120 != null && m.w120 >= 9) up('warn');
    var est = (m.est120 != null) ? m.est120 : m.est80;
    if (est != null) {
      if (est >= 11.5) up('bad');
      else if (est >= 9) up('warn');
    }
    return lvl;
  }

  function judge(item, isNow) {
    var m = item.merged;
    var reasons = [];
    var level = 'good';
    var add = function (lvl, ico, txt) {
      reasons.push({ lvl: lvl, ico: ico, txt: txt });
      if (lvl === 'bad') level = 'bad';
      else if (lvl === 'warn' && level !== 'bad') level = 'warn';
    };

    // 탭을 켜 둔 채 일몰을 넘겨도 즉시 야간으로 바뀌게 현재 슬롯은 지금 HH:MM으로 다시 판정한다.
    if (isNow) {
      var nowRef = kstNow();
      var nowHhmm = pad2(nowRef.hh) + ':' + pad2(nowRef.mm);
      m.isDay = nowHhmm >= m.sunrise && nowHhmm < m.sunset;
      var nmNow = hhmmToMin(nowHhmm), smNow = hhmmToMin(m.sunset);
      m.minsToSunset = (m.isDay && nmNow != null && smNow != null) ? (smNow - nmNow) : null;
    }

    if (!m.isDay) {
      add('bad', '🌙', '야간 (' + m.sunset + '~' + m.sunrise + ') — 육안 시야 확보 불가. 야간 비행은 사전 승인·조명 장치가 필요합니다.');
    } else if (m.minsToSunset != null && m.minsToSunset <= 30) {
      add('warn', '🌇', '일몰 ' + m.minsToSunset + '분 전 (' + m.sunset + ') — 복귀 준비하세요.');
    }
    // V3.1: 미래 1시간 슬롯 안에 일몰이 걸쳐 있으면 그 슬롯도 주의로 표시
    if (!isNow && m.isDay && item && item.hh != null) {
      var slotSetMin = hhmmToMin(m.sunset);
      if (slotSetMin != null && slotSetMin > item.hh * 60 && slotSetMin < (item.hh + 1) * 60) {
        add('warn', '🌇', '이 시간대 중 ' + m.sunset + ' 일몰 — 일몰 전 착륙 필수');
      }
    }

    /* --- 바람 (지상 지속풍 · 지상 돌풍 · 상공 120m · 상공 추정 돌풍) --- */
    if (m.wind != null && m.wind >= 9) {
      add('bad', '💨', '지상 10m 지속풍 ' + windText(m.wind) + ' — 강풍으로 이착륙·복귀가 위험합니다.');
    } else if (m.wind != null && m.wind >= 6) {
      add('warn', '💨', '지상 10m 지속풍 ' + windText(m.wind) + ' — 바람이 강해 배터리 소모가 빨라집니다.');
    }
    if (m.gustMax != null && m.gustMax >= 11) {
      add('bad', '💨', '돌풍 ' + windText(m.gustMax) + ' — DJI Air 3 내풍 한계 12 m/s에 너무 가깝습니다.');
    } else if (m.gustMax != null && m.gustMax >= 8) {
      add('warn', '💨', '돌풍 ' + windText(m.gustMax) + ' — 8 m/s 이상이면서 기체가 밀리고 짐벌이 흔들립니다.');
    }
    if (m.w120 != null && m.w120 >= 11.5) {
      add('bad', '📈', '고도 120m 지속풍 ' + windText(m.w120) + ' — 상공 강풍으로 자동복귀(RTH)도 밀립니다.');
    } else if (m.w120 != null && m.w120 >= 9) {
      add('warn', '📈', '고도 120m 풍속 ' + windText(m.w120) + ' — 상층 바람이 더 강합니다. 고도를 낮추세요.');
    }
    var estTop = (m.est120 != null) ? m.est120 : m.est80;
    if (estTop != null) {
      var estLab = (m.est120 != null) ? '120m' : '80m';
      if (estTop >= 11.5) {
        add('bad', '💨', '상공 ' + estLab + ' 추정 돌풍 ' + windText(estTop) + ' — 고도 감쇠를 넣은 추정값도 내풍 한계 근처입니다.');
      } else if (estTop >= 9) {
        add('warn', '💨', '상공 ' + estLab + ' 추정 돌풍 ' + windText(estTop) + ' — 고도가 높을수록 기체가 밀립니다(추정값).');
      }
    }

    /* --- 강수 · 뇌우 · CAPE --- */
    if (m.code != null && THUNDER.indexOf(m.code) >= 0) {
      add('bad', '⛈️', '뇌우 코드(' + m.code + ') — 즉시 비행 중단 대상입니다.');
    }
    if (m.precip != null && m.precip > 0) {
      add('bad', '🌧️', '강수 ' + num(m.precip, 1) + 'mm — 소비자용 드론은 방수가 되지 않습니다.');
    } else if (m.pop != null && m.pop >= 60) {
      add('warn', '🌧️', '강수확률 ' + Math.round(m.pop) + '% — 비를 만날 위험이 높습니다.');
    }
    if (m.cape != null && m.cape >= 500) {
      add('warn', '⛈️', 'CAPE ' + Math.round(m.cape) + ' J/kg — 소나기·뇌우 잠재력이 있습니다(돌풍 급변 주의).');
    }

    /* --- 윈드시어 (풍향차는 상공 바람이 실제로 있을 때만) --- */
    var speedShear = (m.shearSpd != null && Math.abs(m.shearSpd) >= 5);
    var dirShear = (m.aloft != null && m.shearDir != null && m.shearDir >= 60 &&
      (m.aloft >= 5 || (m.wind != null && m.wind >= 4)));
    if (speedShear || dirShear) {
      var shearBits = [];
      if (m.shearSpd != null) shearBits.push('풍속차 ' + windDiffText(m.shearSpd));
      if (m.shearDir != null) shearBits.push('풍향차 ' + Math.round(m.shearDir) + '°');
      add('warn', '🌬️', '상공 윈드시어 — 지상 10m ↔ ' + m.aloftLabel + ' ' + shearBits.join(' · ') +
        ' (급상승·하강 시 기체 자세가 흔들릴 수 있습니다).');
    }

    /* --- 시정 · 결로 · 저운고 --- */
    if (m.vis != null && m.vis < 1500) {
      add('bad', '🌫️', '가시거리 ' + num(m.vis / 1000, 1) + 'km — 짙은 안개·저시정으로 시계 비행이 불가합니다.');
    } else if (m.vis != null && m.vis < 5000) {
      add('warn', '👁️', '가시거리 ' + num(m.vis / 1000, 1) + 'km — 육안 가시권(VLOS) 5km 미만입니다.');
    }
    if (m.dewDiff != null && m.dewDiff < 3) {
      add('warn', '🌫️', '기온-이슬점 차 ' + num(m.dewDiff, 1) + '℃ — 안개·렌즈 결로 주의.');
    }
    // 맑은 새벽의 결로·시정 경고와 겹치지 않게, 구름이 실제로 깔릴 때만 저운고 경고
    if (lowCloudFlag(m)) {
      add('warn', '☁️', '추정 운고(LCL) ' + Math.round(m.lcl) + 'm (저층운 ' +
        (m.cloudLow == null ? '—' : Math.round(m.cloudLow) + '%') + ') — 구름이 낮게 깔립니다.');
    }

    /* --- 기온 · 배터리 (Air 3 공식 작동온도 -10~40℃) --- */
    if (m.temp != null && (m.temp < -10 || m.temp > 40)) {
      add('bad', '🌡️', '기온 ' + num(m.temp, 1) + '℃ — Air 3 작동 온도(-10~40℃)를 벗어납니다.');
    } else if (m.temp != null && m.temp <= 0) {
      add('warn', '❄️', '기온 ' + num(m.temp, 1) + '℃ 영하 — 배터리 20℃ 이상 예열하고 1분 호버링 점검 후 출발하세요.');
    } else if (m.temp != null && m.temp <= 5) {
      add('warn', '🔋', '기온 ' + num(m.temp, 1) + '℃ — 배터리 20℃ 이상 예열 권장.');
    }

    // V3.1: 프로펠러 착빙(Icing) 위험 조합
    if (icingRisk(m)) {
      add('warn', '🧊', '프로펠러 착빙(Icing) 위험 — 기온 ' + num(m.temp, 1) + '℃ · 이슬점차 ' + num(m.dewDiff, 1) +
        '℃에 구름·안개 조건. 프로펠러에 얼음이 맺혀 양력이 떨어질 수 있으니 비행을 짧게 하고 수시로 착륙해 확인하세요.');
    }

    /* --- V3.1: 기상청 초단기실황(실측) 안전망 — 현재 시각 판정에만 반영 --- */
    if (isNow && state.kmaObs) {
      var ko = state.kmaObs;
      var koStamp = ko.kst ? ' (' + ko.kst + ' 발표)' : '';
      if ((ko.rn1 != null && ko.rn1 > 0) || (ko.pty != null && ko.pty > 0)) {
        add('bad', '🌧️', '기상청 실황 강수 관측' + koStamp + ' — 비행 자제' +
          (ko.rn1 != null && ko.rn1 > 0 ? ' (강수 ' + num(ko.rn1, 1) + ' mm)' : '') + '.');
      }
      if (ko.wsd != null && ko.wsd >= 9) {
        add('bad', '💨', '기상청 실황 풍속 ' + windText(ko.wsd) + koStamp + ' — 강풍으로 이착륙·복귀가 위험합니다.');
      } else if (ko.wsd != null && ko.wsd >= 6) {
        add('warn', '💨', '기상청 실황 풍속 ' + windText(ko.wsd) + koStamp + ' — 바람이 강해 배터리 소모가 빨라집니다.');
      }
      if (ko.t1h != null && (ko.t1h < -10 || ko.t1h > 40)) {
        add('bad', '🌡️', '기상청 실황 기온 ' + num(ko.t1h, 1) + '℃' + koStamp + ' — Air 3 작동 온도(-10~40℃)를 벗어납니다.');
      } else if (ko.t1h != null && ko.t1h <= 0) {
        add('warn', '❄️', '기상청 실황 기온 ' + num(ko.t1h, 1) + '℃' + koStamp + ' — 영하입니다. 배터리 20℃ 이상 예열하고 1분 호버링 점검 후 출발하세요.');
      } else if (ko.t1h != null && ko.t1h <= 5) {
        add('warn', '🔋', '기상청 실황 기온 ' + num(ko.t1h, 1) + '℃' + koStamp + ' — 배터리 20℃ 이상 예열 권장.');
      }
    }

    // Kp는 실시간 값이라 '현재 시각' 판정에만, 9시간 이내 데이터일 때만 반영한다.
    if (isNow && state.kp && !state.kp.stale && state.kp.value >= 5) {
      add('warn', '🧭', 'Kp ' + num(state.kp.value, 1) + ' — 지자기 활동 주의(GPS 오차·컴퍼스 흔들림 가능).');
    }

    if (!reasons.length) add('ok', '✅', '제한 요소가 없습니다. 이륙 전 프로펠러·배터리만 확인하세요.');

    return { level: level, reasons: reasons, isDay: m.isDay, minsToSunset: m.minsToSunset };
  }

  function verdictLabel(level) {
    if (level === 'bad') return '비행 자제';
    if (level === 'warn') return '주의 비행';
    return '비행 양호';
  }
  function verdictEmoji(level) {
    if (level === 'bad') return '🔴';
    if (level === 'warn') return '🟡';
    return '🟢';
  }

  function flagIcons(m) {
    var f = [];
    var estTop = (m.est120 != null) ? m.est120 : m.est80;
    // V3.1: judge()의 경고 기준과 동기화 (w120·est80/est120·pop·cape·저운고·착빙)
    if ((m.gustMax != null && m.gustMax >= 8) || (m.wind != null && m.wind >= 6) ||
        (m.w120 != null && m.w120 >= 9) || (estTop != null && estTop >= 9)) f.push({ ico: '💨', t: '바람' });
    if ((m.precip != null && m.precip > 0) || (m.code != null && THUNDER.indexOf(m.code) >= 0) ||
        (m.pop != null && m.pop >= 60) || (m.cape != null && m.cape >= 500)) {
      f.push({ ico: '🌧️', t: '비·뇌우' });
    }
    if ((m.vis != null && m.vis < 5000) || (m.dewDiff != null && m.dewDiff < 3) ||
        m.code === 45 || m.code === 48 || lowCloudFlag(m)) f.push({ ico: '🌫️', t: '시정·결로' });
    if (!m.isDay) f.push({ ico: '🌙', t: '야간' });
    if (m.temp != null && m.temp <= 5) f.push({ ico: '❄️', t: '저온' });
    if (icingRisk(m)) f.push({ ico: '🧊', t: '착빙' });
    return f;
  }

  function findBestWindow(limit) {
    var n = Math.min(limit || 48, state.series.length);
    var runs = [];
    var cur = null;
    for (var i = 0; i < n; i++) {
      var it = state.series[i];
      var v = it.verdict ? it.verdict.level : judge(it, it.isNow).level;
      if (v === 'good') {
        if (!cur) cur = { start: i, end: i };
        else cur.end = i;
      } else if (cur) {
        runs.push(cur); cur = null;
      }
    }
    if (cur) runs.push(cur);

    var best = null;
    runs.forEach(function (r) {
      var len = r.end - r.start + 1;
      if (!best || len > best.end - best.start + 1) best = r;
    });
    if (best) return { start: best.start, end: best.end };

    // 양호 구간이 없으면 주간 중 돌풍이 가장 약한 때
    var pick = -1, min = Infinity;
    for (var k = 0; k < n; k++) {
      var s = state.series[k];
      if (!s.merged.isDay) continue;
      var gm = s.merged.gustMax;
      if (gm != null && gm < min) { min = gm; pick = k; }
    }
    return pick >= 0 ? { start: pick, end: pick, fallback: true } : null;
  }

  /* ---------------- 3모델 합의 / 이견 ---------------- */

  function severity(code) {
    if (code == null) return -1;
    if (THUNDER.indexOf(code) >= 0) return 5;
    // V3.1: 68(비/눈·빗방울 눈날림)은 눈과 같은 심각도 4로 본다
    if ((code >= 71 && code <= 77) || code === 85 || code === 86 || code === 68) return 4;
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 3;   // 소나기 80~82 포함
    if (code === 45 || code === 48) return 2;
    if (code >= 51 && code <= 57) return 2;
    if (code === 3 || code === 2) return 1;
    return 0;
  }

  function isPrecipCode(code) {
    if (code == null) return false;
    return (code >= 51 && code <= 68) || (code >= 71 && code <= 77) ||
      (code >= 80 && code <= 86) || THUNDER.indexOf(code) >= 0;
  }

  function majorityWeather(codes) {
    var counts = {};
    codes.forEach(function (c) {
      if (c.code == null) return;
      counts[c.code] = (counts[c.code] || 0) + 1;
    });
    var best = null, bestN = 0;
    Object.keys(counts).forEach(function (k) {
      var code = Number(k), n = counts[k];
      if (n > bestN || (n === bestN && severity(code) > severity(best))) { best = code; bestN = n; }
    });
    return best == null ? null : { code: best, n: bestN, total: codes.length };
  }

  function computeConsensus(limit) {
    var n = Math.min(limit || 12, state.series.length);
    if (!n) return null;

    // V3.1: KMA 예보가 연결돼 있으면 합의 계산에도 포함(4모델)
    var list = [];
    if (kmaHasForecast()) list.push({ key: 'kma', label: 'KMA' });
    MODELS.forEach(function (md) { list.push({ key: md.key, label: md.label }); });

    var tMeds = [], wMeds = [], codeVotes = {};
    var diffTemp = null, diffWind = null;
    var diffPrecip = { n: 0, first: null };
    var diffWx = { n: 0, first: null };

    for (var i = 0; i < n; i++) {
      var it = state.series[i];
      var temps = [], winds = [], codes = [], pres = [];
      list.forEach(function (md) {
        var h = it[md.key];
        if (!h) return;
        if (h.temperature_2m != null) temps.push(h.temperature_2m);
        if (h.wind_speed_10m != null) winds.push(h.wind_speed_10m);
        if (h.weather_code != null) codes.push({ code: h.weather_code, model: md.label });
        if (h.precipitation != null) pres.push({ v: h.precipitation, model: md.label });
      });
      var mt = median(temps), mw = median(winds);
      if (mt != null) tMeds.push(mt);
      if (mw != null) wMeds.push(mw);

      var mj = majorityWeather(codes);
      if (mj) codeVotes[mj.code] = (codeVotes[mj.code] || 0) + 1;

      var tSpread = temps.length >= 2 ? (Math.max.apply(null, temps) - Math.min.apply(null, temps)) : 0;
      var wSpread = winds.length >= 2 ? (Math.max.apply(null, winds) - Math.min.apply(null, winds)) : 0;

      if (tSpread >= 3 && (!diffTemp || tSpread > diffTemp.spread)) {
        diffTemp = { spread: tSpread, when: it, vals: temps.slice() };
      }
      if (wSpread >= 3.5 && (!diffWind || wSpread > diffWind.spread)) {
        diffWind = { spread: wSpread, when: it, vals: winds.slice() };
      }

      // 강수량 갈림 (한쪽 0.1mm 미만 vs 다른쪽 1.0mm 이상) — 실제 모델 수치를 그대로 보관
      var splitRain = pres.length >= 2 &&
        pres.some(function (p) { return p.v < 0.1; }) &&
        pres.some(function (p) { return p.v >= 1.0; });
      if (splitRain) {
        diffPrecip.n++;
        if (!diffPrecip.first) {
          diffPrecip.first = {
            when: it,
            dry: pres.filter(function (p) { return p.v < 0.1; }).map(function (p) { return p.model + ' ' + num(p.v, 1) + 'mm'; }),
            wet: pres.filter(function (p) { return p.v >= 1.0; }).map(function (p) { return p.model + ' ' + num(p.v, 1) + 'mm'; })
          };
        }
      }

      // 날씨 코드 갈림 (비·소나기·눈·뇌우 vs 맑음·흐림)
      if (codes.length >= 2) {
        var hasWetCode = codes.some(function (c) { return isPrecipCode(c.code); });
        var hasDryCode = codes.some(function (c) { return !isPrecipCode(c.code); });
        if (hasWetCode && hasDryCode) {
          diffWx.n++;
          if (!diffWx.first) {
            diffWx.first = {
              when: it,
              wet: codes.filter(function (c) { return isPrecipCode(c.code); })
                .map(function (c) { return c.model + ' ' + shortWx((WMO[c.code] || ['강수'])[0]); }),
              dry: codes.filter(function (c) { return !isPrecipCode(c.code); })
                .map(function (c) { return c.model + ' ' + shortWx((WMO[c.code] || ['—'])[0]); })
            };
          }
        }
      }
    }

    var codeBest = null, codeBestN = 0;
    Object.keys(codeVotes).forEach(function (k) {
      var code = Number(k), v = codeVotes[k];
      if (v > codeBestN || (v === codeBestN && severity(code) > severity(codeBest))) { codeBest = code; codeBestN = v; }
    });

    return {
      code: codeBest,
      tempMin: tMeds.length ? Math.min.apply(null, tMeds) : null,
      tempMax: tMeds.length ? Math.max.apply(null, tMeds) : null,
      windMax: wMeds.length ? Math.max.apply(null, wMeds) : null,
      diffTemp: diffTemp,
      diffWind: diffWind,
      diffPrecip: diffPrecip.n ? diffPrecip : null,
      diffWx: diffWx.n ? diffWx : null,
      modelCount: list.length,
      hours: n
    };
  }

  /* ---------------- 렌더: 현재 요약 ---------------- */

  function setFeelsTitle(txt) {
    var el = q('cur-feels-wrap');
    if (el) el.title = txt || '';
  }

  /* V3.3: 메인 카드 상단 기준 배지 문구
     · KMA 실황 메인 → '🇰🇷 기상청 실황 · HH:00 관측' (1시간 전 관측을 '현재'로 오해하지 않게)
     · 키 있음 + KMA 메인 아님 + 오류/로딩 → 실패·로딩 사유를 밝힌 ECMWF 폴백 배지
     · 키 없음 → 'ECMWF 기준 · 현재' */
  function kmaModelLabel() {
    if (kmaApiKey && hasKmaMain()) {
      var o = state.kmaObs;
      var m = (o && o.kst) ? String(o.kst).match(/(\d{1,2}):(\d{2})/) : null;
      if (m) return '🇰🇷 기상청 실황 · ' + pad2(Number(m[1])) + ':' + m[2] + ' 관측';
      return '🇰🇷 기상청 실황';
    }
    if (kmaApiKey && !hasKmaMain()) {
      if (state.kmaError) {
        if (state.kmaError === '국내 지역만 지원') return 'ECMWF 예보 (해외 · KMA 미지원)';
        return 'ECMWF 예보 (기상청 연결 실패)';
      }
      if (state.kmaLoading) return 'ECMWF 예보 (기상청 불러오는 중…)';
    }
    return 'ECMWF 기준 · 현재';
  }

  /* V3.3: 대표지점 기준 안내 — '하대동 대표지점 · 격자 81,75' (국내 격자 범위 밖이면 이름만) */
  function repPointText() {
    var nm = state.name || '';
    var g = null;
    try { g = state.kmaGrid || kmaGrid(state.lat, state.lon); } catch (e) { g = null; }
    var inKr = !!(g && g.nx >= 1 && g.nx <= 149 && g.ny >= 1 && g.ny <= 253);
    return (nm ? nm + ' 대표지점' : '대표지점') + (inKr ? ' · 격자 ' + g.nx + ',' + g.ny : '');
  }

  /* V3.3: 지표 라벨 — KMA 실황 메인이면 돌풍·구름은 ECMWF 보완이고 강수는 지난 1시간 누적 */
  function setNowStatLabels(isKmaMain) {
    setText('lbl-gust', isKmaMain ? '돌풍 (ECMWF)' : '돌풍');
    setText('lbl-precip', isKmaMain ? '지난 1시간 강수' : '강수');
    setText('lbl-cloud', isKmaMain ? '구름 (ECMWF)' : '구름');
  }

  function renderNow() {
    var cur = state.current && state.current.current;
    var now = kstNow();
    var today = (state.current && state.current.daily && state.current.daily.time) ? state.current.daily.time[0] : now.date;
    var sunrise = (state.current && state.current.daily && state.current.daily.sunrise[0]) ?
      state.current.daily.sunrise[0].slice(11, 16) : '07:30';
    var sunset = (state.current && state.current.daily && state.current.daily.sunset[0]) ?
      state.current.daily.sunset[0].slice(11, 16) : '17:20';
    var nowHhmm = pad2(now.hh) + ':' + pad2(now.mm);
    var dayBySun = nowHhmm >= sunrise && nowHhmm < sunset;
    var riseTxt = dayBySun ? ('일몰 ' + sunset) : ('일출 ' + sunrise);
    var series0 = state.series[0] || null;

    /* ---- V3.2: 기상청 초단기실황이 있으면 메인 기준 ---- */
    if (hasKmaMain()) {
      var o = state.kmaObs;
      // V3.3: 코드 결정은 kmaNowWxCode 한 곳으로(중복 분기 제거). pty=0이면 ECMWF 강수 코드를 거른다
      var codeK = kmaNowWxCode(o, cur, series0);
      if (codeK == null) codeK = 0;
      var wK = WMO[codeK] || ['—', '❔', '❔'];
      setText('now-model', kmaModelLabel());
      setNowStatLabels(true);
      setText('cur-temp', num(o.t1h, 1) + '°');
      setText('cur-weather', wK[0]);
      setText('cur-icon', dayBySun ? wK[1] : wK[2]);

      // 체감온도: 기상청 공식 직접 계산(월 기준 여름/겨울) — 계산 불가 시 ECMWF 현재값 → 병합값으로 보완
      var fk = kmaFeelsLike(o.t1h, o.wsd, o.reh);
      var fv = null, ftitle = '';
      if (fk) { fv = fk.value; ftitle = fk.label; }
      else if (cur && isFiniteNum(cur.apparent_temperature)) {
        fv = Number(cur.apparent_temperature);
        ftitle = 'ECMWF 체감온도 보완 (기상청 실황 계산 불가 — 습도·풍속 결측 또는 범위 밖)';
      } else if (series0 && series0.merged && isFiniteNum(series0.merged.feels)) {
        fv = Number(series0.merged.feels);
        ftitle = 'ECMWF 체감온도 보완 (현재값 없음 · 시간별 병합값)';
      }
      setText('cur-feels', fv != null ? num(fv, 1) + '℃' : '—');
      setFeelsTitle(ftitle);

      // 기상청 초단기실황 값 — 기온·풍속·풍향·습도·강수(지난 1시간 누적)
      setWindStat('cur-wind', o.wsd);
      setText('cur-dir', dirText(o.vec));
      setText('cur-hum', isFiniteNum(o.reh) ? Math.round(Number(o.reh)) + '%' : '—');
      setText('cur-precip', isFiniteNum(o.rn1) ? num(o.rn1, 1) + ' mm' : '—');

      // 기상청 실황에 없는 돌풍·구름은 ECMWF 현재값(없으면 3모델 병합)으로 보완 — 라벨에 (ECMWF) 표시
      var gustK = (cur && isFiniteNum(cur.wind_gusts_10m)) ? Number(cur.wind_gusts_10m)
        : (series0 && series0.merged && isFiniteNum(series0.merged.gustMax) ? series0.merged.gustMax : null);
      setWindStat('cur-gust', gustK);
      var cloudK = (cur && isFiniteNum(cur.cloud_cover)) ? Number(cur.cloud_cover)
        : (series0 && series0.merged && isFiniteNum(series0.merged.cloud) ? series0.merged.cloud : null);
      setText('cur-cloud', cloudK != null ? Math.round(cloudK) + '%' : '—');

      setText('cur-rise', riseTxt);
      var stampK;
      var kstMatch = o.kst ? String(o.kst).match(/^(\d{1,2})\/(\d{1,2})\s+(\d{1,2}:\d{2})/) : null;
      if (kstMatch && dateMini(today) === (Number(kstMatch[1]) + '/' + Number(kstMatch[2]))) {
        stampK = dateShort(today) + ' ' + kstMatch[3];
      } else {
        stampK = o.kst || (dateMini(today) + ' ' + pad2(now.hh) + ':' + pad2(now.mm));
      }
      setText('cur-time', stampK + ' KST · KMA 실황 · ' + repPointText());
      renderAir();
      return;
    }

    setText('now-model', kmaModelLabel());
    setNowStatLabels(false);

    if (!cur) {
      // 폴백: ECMWF 시간별 첫 지점
      var first = series0;
      if (first) {
        var m = first.merged;
        // V3.1: 정각(:00)이 아니라 지금 HH:MM으로 주·야간을 판정(최대 59분 오차 제거)
        var code0 = m.code != null ? m.code : 0;
        var w0 = WMO[code0] || ['—', '❔', '❔'];
        setText('cur-temp', num(m.temp, 1) + '°');
        setText('cur-weather', w0[0]);
        setText('cur-icon', dayBySun ? w0[1] : w0[2]);
        setText('cur-feels', m.feels != null ? num(m.feels, 1) + '℃' : '—');
        setFeelsTitle('ECMWF 체감온도(apparent_temperature)');
        setWindStat('cur-wind', m.wind);
        setWindStat('cur-gust', m.gustMax);
        setText('cur-dir', dirText(m.wdir));
        setText('cur-hum', m.rh != null ? Math.round(m.rh) + '%' : '—');
        setText('cur-precip', m.precip != null ? num(m.precip, 1) + ' mm' : '—');
        setText('cur-cloud', m.cloud != null ? Math.round(m.cloud) + '%' : '—');
        setText('cur-time', dateShort(today) + ' ' + pad2(now.hh) + ':' + pad2(now.mm) + ' KST · 모델 시간값 · ' + repPointText());
        setText('cur-rise', '일출 ' + sunrise + ' · 일몰 ' + sunset);
        renderAir();
        return;
      }
      // 지역 전환 직후처럼 아직 보여 줄 값이 없을 때는 이전 지역 숫자를 남기지 않는다
      ['cur-temp', 'cur-weather', 'cur-feels', 'cur-dir', 'cur-hum', 'cur-precip', 'cur-cloud', 'cur-time', 'cur-rise'].forEach(function (id) { setText(id, '—'); });
      setText('cur-icon', '❔');
      setText('cur-wind', '—');
      setText('cur-gust', '—');
      setFeelsTitle('');
      renderAir();
      return;
    }

    var isDay = Number(cur.is_day) === 1;
    var code = cur.weather_code != null ? cur.weather_code : 0;
    var w = WMO[code] || ['—', '❔', '❔'];
    setText('cur-temp', num(cur.temperature_2m, 1) + '°');
    setText('cur-weather', w[0]);
    setText('cur-icon', isDay ? w[1] : w[2]);
    setText('cur-feels', cur.apparent_temperature != null ? num(cur.apparent_temperature, 1) + '℃' : '—');
    setFeelsTitle('ECMWF 체감온도(apparent_temperature)');
    setText('cur-hum', cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) + '%' : '—');
    setText('cur-precip', cur.precipitation == null ? '—' : num(cur.precipitation, 1) + ' mm');
    setWindStat('cur-wind', cur.wind_speed_10m);
    setWindStat('cur-gust', cur.wind_gusts_10m);
    setText('cur-dir', dirText(cur.wind_direction_10m));
    setText('cur-cloud', cur.cloud_cover != null ? Math.round(cur.cloud_cover) + '%' : '—');

    var riseTxt2 = isDay ? ('일몰 ' + sunset) : ('일출 ' + sunrise);
    setText('cur-rise', riseTxt2);
    setText('cur-time', dateShort(today) + ' ' + (cur.time || '').slice(11, 16) + ' KST · ECMWF · ' + repPointText() + ' · ' + riseTxt2);
    renderAir();
  }

  function setText(id, txt) {
    var el = q(id);
    if (el) el.textContent = txt;
  }
  function setWindStat(id, v) {
    var el = q(id);
    if (!el) return;
    if (v == null) { el.textContent = '—'; return; }
    el.innerHTML = '<span class="' + windLv(v) + '">' + windNum(v) + ' ' + windUnitLabel() + '</span>' +
      (state.unit === 'both' ? '<span class="kt">' + ktOf(v) + ' kt</span>' : '');
  }

  /* ---------------- 렌더: 대기질 · UV ---------------- */

  function pm10Grade(v) {
    if (v == null) return null;
    if (v <= 30) return { t: '좋음', c: 'ok' };
    if (v <= 80) return { t: '보통', c: 'mid' };
    if (v <= 150) return { t: '나쁨', c: 'bad' };
    return { t: '매우나쁨', c: 'vbad' };
  }
  function pm25Grade(v) {
    if (v == null) return null;
    if (v <= 15) return { t: '좋음', c: 'ok' };
    if (v <= 35) return { t: '보통', c: 'mid' };
    if (v <= 75) return { t: '나쁨', c: 'bad' };
    return { t: '매우나쁨', c: 'vbad' };
  }
  function uvGrade(v) {
    if (v == null) return null;
    if (v < 3) return { t: '낮음', c: 'ok' };
    if (v < 6) return { t: '보통', c: 'mid' };
    if (v < 8) return { t: '높음', c: 'bad' };
    if (v < 11) return { t: '매우높음', c: 'vbad' };
    return { t: '위험', c: 'vbad' };
  }

  function statGrade(id, v, unit, fn, dec) {
    var el = q(id);
    if (!el) return;
    if (v == null || isNaN(v)) { el.textContent = '—'; return; }
    var g = fn(v);
    el.innerHTML = num(v, dec == null ? 0 : dec) + (unit ? ' ' + unit : '') +
      (g ? '<span class="g g-' + g.c + '">' + g.t + '</span>' : '');
  }

  function renderAir() {
    var cur = state.air && state.air.current;
    if (!cur) {
      ['cur-pm10', 'cur-pm25', 'cur-uv'].forEach(function (id) { setText(id, '—'); });
      return;
    }
    statGrade('cur-pm10', cur.pm10, '㎍/㎥', pm10Grade, 0);
    statGrade('cur-pm25', cur.pm2_5, '㎍/㎥', pm25Grade, 0);
    statGrade('cur-uv', cur.uv_index, '', uvGrade, 1);
  }

  /* ---------------- 렌더: 한 줄 합의 배너 ---------------- */

  function renderConsensus() {
    var badge = q('con-badge');
    var mainEl = q('con-main');
    var diffEl = q('con-diff');
    var c = computeConsensus(12);

    if (!c) {
      if (mainEl) mainEl.textContent = '모델 데이터를 불러오는 중…';
      if (diffEl) { diffEl.textContent = ''; diffEl.classList.remove('is-diff'); }
      if (badge) { badge.textContent = '—'; badge.className = 'con-badge wait'; }
      return;
    }

    var w = (c.code != null ? WMO[c.code] : null) || ['—'];
    var bits = [];
    if (c.tempMin != null) bits.push('기온 범위 <b>' + num(c.tempMin, 1) + '~' + num(c.tempMax, 1) + '℃</b>');
    if (c.windMax != null) bits.push('풍속 최대 <b>' + esc(windText(c.windMax)) + '</b>');
    bits.push('날씨 <b>' + esc(w[0]) + '</b>');
    if (mainEl) mainEl.innerHTML = bits.join(' · ');

    var diffs = [];
    if (c.diffPrecip) {
      var d1 = c.diffPrecip.first;
      diffs.push('강수 갈림 ' + c.diffPrecip.n + '시간 (' + dateMini(d1.when.date) + ' ' + pad2(d1.when.hh) + ':00 · ' +
        d1.wet.join(', ') + ' vs ' + d1.dry.join(', ') + ')');
    }
    if (c.diffWx) {
      var dw = c.diffWx.first;
      diffs.push('날씨 이견 ' + c.diffWx.n + '시간 (' + dateMini(dw.when.date) + ' ' + pad2(dw.when.hh) + ':00 · ' +
        dw.wet.join(', ') + ' vs ' + dw.dry.join(', ') + ')');
    }
    if (c.diffWind) {
      diffs.push('풍속 편차 최대 ' + windDiffText(c.diffWind.spread) + ' (' + dateMini(c.diffWind.when.date) + ' ' +
        pad2(c.diffWind.when.hh) + ':00)');
    }
    if (c.diffTemp) {
      diffs.push('기온 편차 최대 ' + num(c.diffTemp.spread, 1) + '℃ (' + dateMini(c.diffTemp.when.date) + ' ' +
        pad2(c.diffTemp.when.hh) + ':00)');
    }
    // 배너는 두 줄까지만 보이므로 앞의 3개만 (나머지는 개수로 알린다)
    var diffNote = '';
    if (diffs.length > 3) { diffNote = ' 외 ' + (diffs.length - 3) + '건'; diffs = diffs.slice(0, 3); }

    if (badge) {
      badge.textContent = diffs.length ? '⚠️ 모델 이견' : '✓ 합의';
      badge.className = 'con-badge ' + (diffs.length ? 'diff' : 'ok');
    }
    if (diffEl) {
      if (diffs.length) {
        diffEl.textContent = '⚠️ ' + diffs.join(' · ') + diffNote;
        diffEl.classList.add('is-diff');
      } else {
        diffEl.textContent = '✓ ' + (c.modelCount >= 4 ? '네 모델이' : '세 모델이') + ' 기온·풍속·강수·날씨에서 크게 어긋나지 않습니다.';
        diffEl.classList.remove('is-diff');
      }
    }
  }

  /* ---------------- 렌더: 3모델 비교 표 ---------------- */

  /* 세그먼트 하나를 고르면 그 항목의 세 모델 줄이 바로 붙어서 비교된다
     (ECMWF 5줄 → GFS 5줄 → JMA 5줄로 15줄 점프하던 구조를 없앴다). */
  var CMP_METRICS = [
    { key: 'temp', label: '🌡️ 기온',
      note: '기온 — 같은 시각을 세 모델이 몇 도로 보는지 위아래로 붙여 비교합니다(1시간 간격).' },
    { key: 'rain', label: '🌧️ 강수',
      note: '강수 — 위 숫자가 시간당 강수량(mm), 아래가 강수확률(%).' },
    { key: 'wind', label: '💨 바람',
      note: '바람 — 위 숫자가 10m 지속풍, 아래 작은 글씨가 돌풍입니다. 돌풍 8 m/s부터 기체가 밀립니다.' },
    { key: 'wx', label: '☁️ 날씨',
      note: '날씨 — 각 모델이 본 하늘 상태(WMO 코드). 비·뇌우 코드가 갈리면 위 합의 배너에 이견으로 나옵니다.' }
  ];

  function renderCmpMetrics() {
    var el = q('cmp-metrics');
    if (!el) return;
    el.innerHTML = CMP_METRICS.map(function (m) {
      return '<button type="button" data-metric="' + m.key + '"' +
        (state.cmpMetric === m.key ? ' class="is-active" aria-pressed="true"' : ' aria-pressed="false"') + '>' +
        m.label + '</button>';
    }).join('');
    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        state.cmpMetric = b.getAttribute('data-metric') || 'temp';
        renderCmpMetrics();
        renderTable();
      });
    });
    var met = null;
    CMP_METRICS.forEach(function (m) { if (m.key === state.cmpMetric) met = m; });
    var note = q('cmp-note');
    var miss = 'JMA: 돌풍·고도풍·강수확률·시정·CAPE 없음';
    if (kmaHasForecast()) miss += ' · KMA: 돌풍·고도풍 없음';
    if (note) note.innerHTML = (met ? met.note + ' ' : '') +
      '일부 모델이 주지 않는 항목은 <b>—</b>로 표시합니다 (' + miss + ').';
  }

  function renderDayFilter() {
    var el = q('cmp-days');
    if (!el) return;
    var dates = [];
    state.series.forEach(function (s) { if (dates.indexOf(s.date) < 0) dates.push(s.date); });
    if (!dates.length) return;
    dates = dates.slice(0, 3);   // 오늘·내일·모레 세 칸 + 전체 72h (한 줄에 들어가게)

    if (!state.dayFilter) {
      var todayCount = state.series.filter(function (s) { return s.date === dates[0]; }).length;
      state.dayFilter = (todayCount < 4 && dates[1]) ? dates[1] : dates[0];
    }
    if (state.dayFilter !== 'all' && dates.indexOf(state.dayFilter) < 0) {
      state.dayFilter = dates[0];
    }

    var names = ['오늘', '내일', '모레'];
    var html = '';
    dates.forEach(function (d, i) {
      var nm = names[i] || dateMini(d);
      html += '<button type="button" data-day="' + d + '"' +
        (state.dayFilter === d ? ' class="is-active"' : '') + '>' + nm + '<em>' + dateMini(d) + '</em></button>';
    });
    html += '<button type="button" data-day="all"' +
      (state.dayFilter === 'all' ? ' class="is-active"' : '') + '>전체<em>72h</em></button>';
    el.innerHTML = html;

    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        state.dayFilter = b.getAttribute('data-day');
        renderDayFilter();
        renderTable();
      });
    });
  }

  function cmpCell(metric, h) {
    if (!h) return null;
    if (metric === 'temp') {
      if (h.temperature_2m == null) return null;
      return {
        title: num(h.temperature_2m, 1) + ' °C',
        html: '<span class="v">' + num(h.temperature_2m, 1) + '</span><span class="u">°C</span>'
      };
    }
    if (metric === 'rain') {
      if (h.precipitation == null && h.precipitation_probability == null) return null;
      var mm = (h.precipitation == null) ? '—' : num(h.precipitation, 1);
      var pp = (h.precipitation_probability == null || isNaN(h.precipitation_probability))
        ? '—' : Math.round(h.precipitation_probability) + '%';
      var cls = (h.precipitation != null && h.precipitation > 0) ? 'wx-rain' : 'wx-dimv';
      return {
        title: mm + ' mm · ' + pp,
        html: '<span class="v ' + cls + '">' + mm + '</span><span class="u">' + pp + '</span>'
      };
    }
    if (metric === 'wind') {
      if (h.wind_speed_10m == null && h.wind_gusts_10m == null) return null;
      return {
        title: windText(h.wind_speed_10m) + ' · 돌풍 ' + windText(h.wind_gusts_10m),
        html: '<span class="v ' + windLv(h.wind_speed_10m) + '">' + windNum(h.wind_speed_10m) + '</span>' +
          '<span class="u">돌풍 ' + (h.wind_gusts_10m == null ? '—' : windNum(h.wind_gusts_10m)) + '</span>'
      };
    }
    if (h.weather_code == null) return null;
    var w = WMO[h.weather_code] || ['—', '❔', '❔'];
    return {
      title: w[0] + ' (' + h.weather_code + ')',
      html: '<span class="v wx-wxcode">' + w[1] + '</span>' +
        '<span class="u wx-wxtext">' + esc(shortWx(w[0])) + '</span>'
    };
  }

  function renderTable() {
    var table = q('cmp-table');
    if (!table) return;
    var thead = table.querySelector('thead');
    var tbody = table.querySelector('tbody');

    renderCmpMetrics();

    var rows = state.series.filter(function (s) {
      return state.dayFilter === 'all' || s.date === state.dayFilter;
    });
    if (!rows.length) {
      thead.innerHTML = '';
      tbody.innerHTML = '<tr><td class="empty" style="padding:14px;text-align:left;min-width:240px">표시할 시간대가 없습니다.</td></tr>';
      return;
    }

    var now = kstNow();
    var nowKey = now.date + 'T' + pad2(now.hh) + ':00';

    /* --- 헤더 --- */
    var dayGroups = [];
    rows.forEach(function (r) {
      var g = dayGroups[dayGroups.length - 1];
      if (!g || g.date !== r.date) dayGroups.push({ date: r.date, count: 1 });
      else g.count++;
    });
    var head = '<tr class="dayrow"><th class="sticky" scope="col">모델</th>';
    dayGroups.forEach(function (g) {
      head += '<th class="day-start" colspan="' + g.count + '">' + dateShort(g.date) + '</th>';
    });
    head += '</tr><tr class="hourrow"><th class="sticky" scope="col">시각</th>';
    rows.forEach(function (r, i) {
      var cls = [];
      if (i > 0 && rows[i - 1].date !== r.date) cls.push('day-start');
      if (r.time === nowKey) cls.push('nowcol');
      head += '<th class="hourcol ' + cls.join(' ') + '">' + pad2(r.hh) + '</th>';
    });
    head += '</tr>';
    thead.innerHTML = head;

    /* --- 본문: 고른 항목 × 모델 줄 (KMA가 있으면 맨 위에) --- */
    var body = '';
    var tableModels = [];
    if (kmaHasForecast()) tableModels.push({ key: 'kma', label: '🇰🇷 KMA', sub: '기상청 5km' });
    MODELS.forEach(function (m) { tableModels.push(m); });
    tableModels.forEach(function (model) {
      body += '<tr class="m-' + model.key + ' group-start"><th class="rowhead" scope="row">' +
        '<span class="dot"></span>' + model.label + '<span class="u">' + model.sub + '</span></th>';
      rows.forEach(function (r, i) {
        var extra = [];
        if (i > 0 && rows[i - 1].date !== r.date) extra.push('day-start');
        if (r.time === nowKey) extra.push('now-cell');
        var res = cmpCell(state.cmpMetric, model.key === 'kma' ? (r.kma || null) : r[model.key]);
        if (!res) {
          extra.push('empty');
          body += '<td class="' + extra.join(' ') + '">—</td>';
        } else {
          body += '<td class="' + extra.join(' ') + '" title="' + esc(res.title || '') + '">' + res.html + '</td>';
        }
      });
      body += '</tr>';
    });

    tbody.innerHTML = body;

    var cnt = rows.length;
    var wu = (state.cmpMetric === 'wind') ? (' · 단위 ' + windUnitWord()) : '';
    setText('cmp-status', dateShort(rows[0].date) + (rows[0].date === rows[cnt - 1].date ? '' : ' ~ ' + dateMini(rows[cnt - 1].date)) +
      ' · ' + cnt + '시간' + wu);
  }

  /* ---------------- 렌더: 드론 탭 ---------------- */

  function selectedItem() {
    if (!state.series.length) return null;
    var i = Math.max(0, Math.min(state.selIdx, state.series.length - 1));
    return state.series[i];
  }

  function renderLoad(m) {
    // 게이지도 판정과 같은 값(지상 돌풍·상공 120m·상공 추정 돌풍 포함)을 기준으로 계산한다.
    var upper = maxValid(m.w120, m.est120, m.w80, m.est80);
    var base = maxValid(m.wind, m.gustMax, upper);
    var pct = (base == null) ? null : (base / AIR3_LIMIT) * 100;
    var risk = windRiskLevel(m);
    var fill = q('load-fill');
    setText('load-pct', pct == null ? '—' : Math.round(pct) + '%');
    if (fill) {
      fill.style.width = (pct == null ? 0 : Math.min(100, pct)).toFixed(1) + '%';
      fill.className = pct == null ? 'is-ok' : (risk === 'bad' ? 'is-bad' : risk === 'warn' ? 'is-warn' : 'is-ok');
    }
    var noteParts = [];
    if (m.wind != null) noteParts.push('지속풍 ' + windText(m.wind));
    if (m.gustMax != null) noteParts.push('돌풍 ' + windText(m.gustMax));
    if (m.est120 != null) noteParts.push('120m 추정 돌풍 ' + windText(m.est120));
    else if (m.w120 != null) noteParts.push('120m ' + windText(m.w120));
    setText('load-note', pct == null ? '바람 값을 받지 못했습니다.' :
      '최대 부하 기준 ' + windText(base) + ' / ' + AIR3_LIMIT + ' m/s — ' + noteParts.join(' · ') +
      (risk === 'bad' ? ' · 한계 근접(비행 자제).' : risk === 'warn' ? ' · 여유가 줄고 있습니다 — 역풍 자동복귀(RTH) 시 배터리 급감 주의.' : ' · 여유 있음.') +
      (pct != null && pct >= 65 && pct < 75 && risk !== 'warn' ? ' 부하율 65~75% 구간 — 역풍 자동복귀(RTH) 배터리 급감 주의.' : ''));
  }

  function formatBestWindowText(best) {
    if (!best) return '';
    var s = state.series[best.start];
    if (!s) return '';
    if (best.fallback) {
      return '🟢 양호 구간이 없어요. 그래도 가장 나은 때는 ' +
        dateShort(s.date) + ' ' + pad2(s.hh) + ':00 (돌풍 ' + windText(s.merged.gustMax) + ')';
    }
    var e = state.series[best.end];
    var span = best.end - best.start + 1;
    // 구간 전체의 최대 돌풍 (시작 1시간 값이 아니라)
    var maxGustInWin = null;
    for (var i = best.start; i <= best.end; i++) {
      maxGustInWin = maxValid(maxGustInWin, state.series[i].merged.gustMax);
    }
    // 23시 종료는 24:00이 아니라 익일 00:00으로 표기
    var endH = (e.hh + 1) % 24;
    var endDate = (e.hh === 23) ? nextDate(e.date) : e.date;
    var endTxt = (endDate !== e.date ? dateShort(endDate) + ' ' : '') + pad2(endH) + ':00';
    return '🌤 가장 잔잔한 비행 창: ' + dateShort(s.date) + ' ' + pad2(s.hh) + ':00 ~ ' + endTxt +
      ' (' + span + '시간, 구간 최대 돌풍 ' + windText(maxGustInWin) + ')';
  }

  function renderVerdict(item) {
    var v = judge(item, item.isNow);
    item.verdict = v;
    var card = q('verdict-card');
    if (card) card.setAttribute('data-level', v.level);
    setText('verdict-badge', verdictEmoji(v.level));
    setText('verdict-level', verdictLabel(v.level));
    setText('verdict-when', dateShort(item.date) + ' ' + hourRangeLabel(item) + ' · ' +
      (item.merged.isDay ? '주간' : '야간') + (item.isNow ? ' · 현재 시각' : ''));

    var wEl = q('verdict-wind');
    var m = item.merged;
    if (wEl) {
      if (m.wind == null && m.gustMax == null) {
        wEl.innerHTML = '—';
      } else {
        wEl.innerHTML =
          '<b>10m ' + windText(m.wind) + '</b>' +
          '<b>돌풍 ' + windText(m.gustMax) + '</b>';
      }
    }

    renderLoad(m);

    var reasonsHtml = '';
    v.reasons.forEach(function (r) {
      reasonsHtml += '<li class="is-' + r.lvl + '"><span class="r-ico">' + r.ico + '</span><span>' + esc(r.txt) + '</span></li>';
    });
    q('verdict-reasons').innerHTML = reasonsHtml;

    var best = findBestWindow(48);
    var bestEl = q('verdict-best');
    if (bestEl) bestEl.textContent = formatBestWindowText(best);
  }

  function setCard(id, html) {
    var card = q(id);
    if (!card) return;
    var body = card.querySelector('.d-body');
    if (body) body.innerHTML = html;
  }

  function estText(v) {
    return v == null ? '—' : windText(v);
  }

  /* V3.4 — #dc-space 하단 빛 시간대 렌더 (드론 슬라이더 이동 시 renderCards에서 함께 호출)
     · 태양 고도각 계산은 js/sun-calc.js(WxSunCalc), 일출·일몰 표시는 Open-Meteo(daySun) 우선
     · judge() 판정은 건드리지 않는다 — 이 블록은 보조 태그만 표시 */
  function renderSolarLight(dateStr, checkHhmm, sunOm, cloudPct) {
    var box = q('dc-light');
    if (!box) return;
    var SC = window.WxSunCalc;
    if (!SC || typeof SC.calcSolarEvents !== 'function') { box.hidden = true; return; }
    // Open-Meteo 응답에 utc_offset_seconds가 저장돼 있다면 사용, 없으면 KST(540)
    var tzSec = (state.current && typeof state.current.utc_offset_seconds === 'number')
      ? state.current.utc_offset_seconds : null;
    var tzMin = tzSec != null ? Math.round(tzSec / 60) : 540;
    var solar = SC.calcSolarEvents(dateStr, state.lat, state.lon, tzMin);
    if (!solar) { box.hidden = true; return; }

    var srTxt = (sunOm && sunOm.sunrise) ? sunOm.sunrise : solar.sunrise;
    var ssTxt = (sunOm && sunOm.sunset) ? sunOm.sunset : solar.sunset;
    var srMin = hhmmToMin(srTxt);
    var ssMin = hhmmToMin(ssTxt);

    var dawnEl = q('dc-dawn');
    var amEl = q('dc-gold-am');
    var pmEl = q('dc-gold-pm');
    var duskEl = q('dc-dusk');
    var tagEl = q('dc-light-tag');

    if (dawnEl) dawnEl.textContent = (solar.dawn && srTxt) ? (solar.dawn + ' ~ ' + srTxt) : '—';
    if (amEl) {
      amEl.textContent = (srTxt && solar.goldAmEnd && srMin != null &&
        solar.goldAmEndMin != null && Math.round(solar.goldAmEndMin) > srMin)
        ? (srTxt + ' ~ ' + solar.goldAmEnd) : '—';
    }
    if (pmEl) {
      pmEl.textContent = (solar.goldPmStart && ssTxt && ssMin != null &&
        solar.goldPmStartMin != null && Math.round(solar.goldPmStartMin) < ssMin)
        ? (solar.goldPmStart + ' ~ ' + ssTxt) : '—';
    }
    if (duskEl) duskEl.textContent = (ssTxt && solar.dusk) ? (ssTxt + ' ~ ' + solar.dusk) : '—';

    if (tagEl) {
      var badge = SC.getLightBadge(checkHhmm, sunOm, solar, cloudPct);
      if (badge) {
        tagEl.hidden = false;
        tagEl.className = 'dc-light-tag ' + badge.cls;
        tagEl.textContent = badge.text;
      } else {
        tagEl.hidden = true;
        tagEl.className = 'dc-light-tag';
        tagEl.textContent = '';
      }
    }
    box.hidden = false;
  }

  function renderCards(item) {
    var m = item.merged;

    /* 1. 지상 10m 바람 */
    var windHtml =
      '<div class="d-main"><span class="num ' + windLv(m.wind) + '">' + windNum(m.wind) + '</span>' +
      '<span class="msr">' + windUnitLabel() + (state.unit === 'both' && m.wind != null ? ' · ' + ktOf(m.wind) + ' kt' : '') + '</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">돌풍 (ECMWF·GFS 최대)</span><span class="v">' + windText(m.gustMax) + '</span></div>' +
      '<div class="d-row"><span class="k">풍향</span><span class="v">' + esc(dirText(m.wdir)) + '</span></div>' +
      (m.gustE != null && m.gustG != null ? '<div class="d-row"><span class="k">모델별 돌풍</span><span class="v">ECMWF ' +
        num(m.gustE, 1) + ' · GFS ' + num(m.gustG, 1) + ' <span class="u">m/s</span></span></div>' : '') +
      (m.gustRatio != null ? '<div class="d-row"><span class="k">돌풍비(같은 모델 돌풍÷지속풍)</span><span class="v">' +
        num(m.gustRatio, 2) + ' × → 상공 ×' + num(m.aloftGustFactor, 2) + '</span></div>' : '') +
      '</div>' +
      '<span class="d-tag ' + (m.wind != null && m.wind >= 9 ? 'bad' : m.wind != null && m.wind >= 6 ? 'warn' : 'ok') + '">' +
      '지속풍 ' + windText(m.wind) + '</span>';
    setCard('dc-wind', windHtml);

    /* 2. 고도별 바람 + 상공 추정 돌풍 + 윈드시어 */
    var altItems = [
      { label: '10m', v: m.wind, est: m.gustMax, estLab: '돌풍(모델)', src: 'ECMWF' },
      { label: '80m', v: m.w80, est: m.est80, estLab: '추정 돌풍', src: m.w80src },
      { label: '120m', v: m.w120, est: m.est120, estLab: '추정 돌풍', src: m.w120src }
    ];
    var altHtml = '';
    var maxV = 15;
    altItems.forEach(function (a) {
      var pct = a.v == null ? 0 : Math.max(3, Math.min(100, (a.v / maxV) * 100));
      altHtml += '<div class="d-alt-row">' +
        '<span class="h">' + a.label + '</span>' +
        '<span class="bar"><i style="width:' + pct.toFixed(0) + '%"></i></span>' +
        '<span class="val ' + windLv(a.v) + '">' + windNum(a.v) + '<em>' + windUnitLabel() + '</em>' +
        (a.est != null ? '<span class="d-alt-sub est">' + a.estLab + ' ' + esc(windText(a.est)) + '</span>' : '') +
        '</span>' +
        '</div>';
    });
    var shearTag = '';
    if (m.shearSpd != null || m.shearDir != null) {
      var bits = [];
      if (m.shearSpd != null) bits.push('풍속차 ' + windDiffText(m.shearSpd));
      if (m.shearDir != null) bits.push('풍향차 ' + Math.round(m.shearDir) + '°');
      var sheer = (m.shearSpd != null && Math.abs(m.shearSpd) >= 5) ||
        (m.aloft != null && m.shearDir != null && m.shearDir >= 60 && (m.aloft >= 5 || (m.wind != null && m.wind >= 4)));
      shearTag = '<span class="d-tag ' + (sheer ? 'warn' : 'ok') + '">상공 윈드시어 ' + bits.join(' · ') + '</span>';
    }
    altHtml += (shearTag ? shearTag + '<br>' : '') +
      '<p class="d-src">고도풍 출처 — 80m: ' + m.w80src + ' / 120m: ' + m.w120src +
      ' (JMA는 고도풍 미제공)</p>' +
      '<p class="d-note">상공 돌풍은 고도풍에 <b>고도 감쇠 계수</b>(지상 돌풍비 초과분 45%만 반영, 상한 1.4)를 곱한 <b>추정값</b>입니다. ' +
      '평지 기준 추정이며 산악·해안·강변 지형 난류는 반영되지 않습니다. ' +
      '윈드시어는 지상 10m ↔ ' + esc(m.aloftLabel) + ' 풍속차 5 m/s 이상 또는(상공 바람이 있을 때) 풍향차 60° 이상일 때 표시합니다.</p>';
    setCard('dc-alt', altHtml);

    /* 3. 강수 + CAPE */
    var rainHtml =
      '<div class="d-main"><span class="num ' + (m.precip > 0 ? 'wx-rain' : '') + '">' + num(m.precip, 1) + '</span>' +
      '<span class="msr">mm / 1시간</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">강수확률</span><span class="v">' + (m.pop == null ? '—' : Math.round(m.pop) + '%') + '</span></div>' +
      '<div class="d-row"><span class="k">날씨 상태</span><span class="v">' + esc((WMO[m.code] || ['—'])[0]) + '</span></div>' +
      '<div class="d-row"><span class="k">소나기 잠재력 CAPE</span><span class="v ' + (m.cape != null && m.cape >= 500 ? 'wx-wind-lv-4' : '') + '">' +
      (m.cape == null ? '—' : Math.round(m.cape) + ' J/kg') + '</span></div>' +
      '</div>' +
      '<span class="d-tag ' + (m.precip > 0 ? 'bad' : 'ok') + '">' + (m.precip > 0 ? '강수 중 — 비행 자제' : '지금은 비 없음') + '</span>' +
      (m.cape != null && m.cape >= 500 ? '<span class="d-tag warn" style="margin-left:4px">CAPE 500+ 소나기 주의</span>' : '') +
      '<p class="d-note">소비자용 드론(Air 3)은 방수 미지원 — 눈·비·김서림에 취약합니다. ' +
      'CAPE는 대기의 불안정도로, 500 J/kg 이상이면 소나기·뇌우가 갑자기 생기기 쉽습니다.</p>';
    setCard('dc-rain', rainHtml);

    /* 4. 가시거리 · 구름 · 운고 */
    var visKm = m.vis == null ? null : m.vis / 1000;
    var visHtml =
      '<div class="d-main"><span class="num ' + (visKm != null && visKm < 5 ? 'wx-wind-lv-4' : '') + '">' +
      (visKm == null ? '—' : num(visKm, 1)) + '</span><span class="msr">km 가시거리</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">추정 운고(LCL)</span><span class="v ' + (m.lcl != null && m.lcl <= 300 ? 'wx-wind-lv-4' : '') + '">' +
      (m.lcl == null ? '—' : Math.round(m.lcl) + ' m') + '</span></div>' +
      '<div class="d-row"><span class="k">저층운량</span><span class="v">' + (m.cloudLow == null ? '—' : Math.round(m.cloudLow) + '%') + '</span></div>' +
      '<div class="d-row"><span class="k">총운량</span><span class="v">' + (m.cloud == null ? '—' : Math.round(m.cloud) + '%') + '</span></div>' +
      '</div>' +
      '<span class="d-tag ' + (visKm == null ? 'warn' : visKm < 5 ? 'warn' : 'ok') + '">' +
      (visKm == null ? '시정 미제공' : 'VLOS ' + (visKm < 5 ? '5km 미만 주의' : '충분(5km↑)')) + '</span>' +
      (lowCloudFlag(m) ? '<span class="d-tag warn" style="margin-left:4px">저운고 (300m 이하)</span>' : '') +
      '<p class="d-note">가시거리 출처 — ' + m.visSrc + ' (ECMWF 우선, 없으면 GFS) — 기상청 실황과 함께 보세요. ' +
      '추정 운고는 기온·이슬점 차로 계산한 LCL(≈125×ΔT m) 근사값입니다.</p>';
    setCard('dc-vis', visHtml);

    /* 5. 기온 · 이슬점 · 배터리 */
    var batteryTag = '';
    if (m.temp != null && m.temp <= 0) batteryTag = '<span class="d-tag bad">영하 — 예열 필수</span>';
    else if (m.temp != null && m.temp <= 5) batteryTag = '<span class="d-tag warn">배터리 20℃+ 예열 권장</span>';
    else batteryTag = '<span class="d-tag ok">예열 부담 적음</span>';
    var dewHtml =
      '<div class="d-main"><span class="num">' + num(m.temp, 1) + '</span><span class="msr">°C 기온</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">이슬점</span><span class="v">' + num(m.dew, 1) + ' ℃</span></div>' +
      '<div class="d-row"><span class="k">기온-이슬점 차</span><span class="v ' + (m.dewDiff != null && m.dewDiff < 3 ? 'wx-wind-lv-4' : '') + '">' +
      num(m.dewDiff, 1) + ' ℃</span></div>' +
      '</div>' +
      (m.dewDiff != null && m.dewDiff < 3 ? '<span class="d-tag warn">안개·렌즈 결로 주의 (3℃ 미만)</span>' :
        '<span class="d-tag ok">결로 위험 낮음</span>') +
      (batteryTag ? (m.dewDiff != null && m.dewDiff < 3 ? '<br>' : '') + batteryTag : '') +
      '<p class="d-note">이슬점에 가까울수록 김서림·안개가 생깁니다. 겨울엔 배터리를 몸에 넣어 데운 뒤 이륙하세요' +
      (m.temp != null && m.temp <= 0 ? ' — 영하에서는 예열 없이 이륙하면 출력이 급격히 떨어집니다.' : '.') + '</p>';
    setCard('dc-temp', dewHtml);

    /* 6. Kp · 일출·일몰 */
    var kp = state.kp;
    var kpStateTxt, kpTimeTxt, kpNumCls = '';
    if (kp) {
      var kpAgeTxt = '';
      if (kp.ageHours != null) {
        kpAgeTxt = (kp.ageHours >= 1 ? Math.floor(kp.ageHours) + '시간' : Math.round(kp.ageHours * 60) + '분') + ' 전';
      }
      kpTimeTxt = (kp.timeTag ? kstStamp(kp.timeTag) : '—') + (kpAgeTxt ? ' · ' + kpAgeTxt : '');
      if (kp.stale) {
        kpStateTxt = '⚠️ 지연 — 판정 보류';
        kpNumCls = 'wx-dimv';
      } else {
        kpStateTxt = kp.value >= 5 ? '지자기 주의' : '안정 (4 이하)';
        kpNumCls = kp.value >= 5 ? 'wx-wind-lv-4' : 'wx-wind-lv-0';
      }
    } else if (state.kpLoading) {
      kpStateTxt = '불러오는 중…';
      kpTimeTxt = '—';
    } else if (state.kpError) {
      kpStateTxt = '확인 불가';
      kpTimeTxt = '—';
    } else {
      kpStateTxt = '드론 탭에서 조회';
      kpTimeTxt = '—';
    }
    var kpHtml =
      '<div class="d-kp"><span class="num ' + kpNumCls + '">' +
      (kp ? num(kp.value, 1) : '—') + '</span><span class="msr">Kp 지수</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">상태</span><span class="v">' + esc(kpStateTxt) + '</span></div>' +
      '<div class="d-row"><span class="k">관측 시각</span><span class="v">' + esc(kpTimeTxt) + '</span></div>' +
      '<div class="d-row"><span class="k">일출 / 일몰</span><span class="v">' + esc(m.sunrise + ' / ' + m.sunset) + '</span></div>' +
      '<div class="d-row"><span class="k">현재</span><span class="v">' + (m.isDay ? '☀️ 주간 — 비행 가능 시간' : '🌙 야간 — 승인 필요') + '</span></div>' +
      '</div>' +
      '<p class="d-note">Kp 5 이상이면 GPS 오차가 커집니다(3시간 간격 발표, 9시간 넘게 지난 값은 판정에 넣지 않습니다). ' +
      (item.isNow ? '지금 이 시각 판정에 반영합니다.' : '실시간 값이라 <b>현재 시각 판정에만</b> 반영하고, 이 미래 시각 판정에는 넣지 않습니다.') +
      ' 사천공항 관제권(반경 9.3km) 인접 — 반경 안에서는 비행 전 관제 협의가 필요합니다.</p>';
    setCard('dc-space', kpHtml);

    // V3.4: 슬라이더 선택 시각의 빛 시간대(골든아워·시민박명) — 일출·일몰 기준은 merge()와 같은 Open-Meteo(daySun)
    var lightHhmm = pad2(item.hh) + ':00';
    if (item.isNow) {
      var lightNow = kstNow();
      lightHhmm = pad2(lightNow.hh) + ':' + pad2(lightNow.mm);
    }
    renderSolarLight(item.date, lightHhmm, daySun(item.date), m.cloud);
  }

  function renderTimeline() {
    var list = q('tl-list');
    if (!list) return;
    var n = Math.min(48, state.series.length);
    var html = '';
    for (var i = 0; i < n; i++) {
      var it = state.series[i];
      var m = it.merged;
      var v = it.verdict || judge(it, it.isNow);
      var cls = ['tl-row'];
      if (i === state.selIdx) cls.push('is-selected');
      if (!m.isDay) cls.push('is-night');
      var flags = flagIcons(m);
      var flagHtml = '';
      flags.forEach(function (f) { flagHtml += '<span title="' + esc(f.t) + '">' + f.ico + '</span>'; });
      html += '<button type="button" class="' + cls.join(' ') + '" data-idx="' + i + '" data-level="' + v.level + '">' +
        '<span class="tl-time">' + pad2(it.hh) + ':00<span>' + dateMini(it.date) + ' ' + weekday(it.date) + '</span></span>' +
        '<span class="tl-badge">' + verdictEmoji(v.level) + '</span>' +
        '<span class="tl-metrics">' +
        '<span class="m">10m <b class="' + windLv(m.wind) + '">' + windNum(m.wind) + '</b> ' + windUnitLabel() + '</span>' +
        '<span class="m">돌풍 <b class="' + windLv(m.gustMax) + '">' + windNum(m.gustMax) + '</b> ' + windUnitLabel() + '</span>' +
        '<span class="m">80m <b>' + windNum(m.w80) + '</b> / 120m <b>' + windNum(m.w120) + '</b> ' + windUnitLabel() + '</span>' +
        '<span class="m">강수 <b>' + num(m.precip, 1) + '</b>mm · 시정 <b>' + (m.vis == null ? '—' : num(m.vis / 1000, 1)) + '</b>km · Δ<b>' + num(m.dewDiff, 1) + '</b>℃</span>' +
        (flagHtml ? '<span class="tl-flags">' + flagHtml + '</span>' : '') +
        '</span>' +
        '</button>';
    }
    list.innerHTML = html;

    Array.prototype.forEach.call(list.querySelectorAll('.tl-row'), function (row) {
      row.addEventListener('click', function () {
        state.selIdx = Number(row.getAttribute('data-idx'));
        syncSelection();
        // 누른 시간의 판정이 어디에 반영됐는지 바로 보이게 상단 판정 카드로 부드럽게 이동
        var card = q('verdict-card');
        if (card && card.scrollIntoView) {
          try { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
          catch (e) { card.scrollIntoView(); }
        }
      });
    });
  }

  function syncSelection() {
    var item = selectedItem();
    if (!item) return;
    state.selTime = item.time;
    renderVerdict(item);
    renderCards(item);

    var range = q('drone-range');
    if (range) range.value = String(state.selIdx);
    setText('drone-sel-time', dateShort(item.date) + ' ' + hourRangeLabel(item));

    var rows = document.querySelectorAll('#tl-list .tl-row');
    Array.prototype.forEach.call(rows, function (r) {
      var idx = Number(r.getAttribute('data-idx'));
      if (idx === state.selIdx) r.classList.add('is-selected');
      else r.classList.remove('is-selected');
    });
  }

  function renderDrone() {
    if (!state.series.length) return;
    var range = q('drone-range');
    var n = Math.min(48, state.series.length) - 1;
    if (range) {
      range.max = String(Math.max(0, n));
      if (Number(range.value) > n) range.value = String(n);
    }
    if (state.selIdx > n) state.selIdx = n;
    renderTimeline();
    syncSelection();
  }

  /* ---------------- 오류 배너 / 상태 ---------------- */

  function showFailures() {
    var el = q('global-error');
    if (!el) return;
    if (!state.failures.length) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = '일부 데이터를 받지 못했습니다: ' + state.failures.join(', ') +
      ' — 잠시 뒤 "↻ 새로고침"을 눌러 주세요.';
  }

  function updateStamp() {
    var now = kstNow();
    var base = dateMini(now.date) + ' ' + pad2(now.hh) + ':' + pad2(now.mm) + ' KST';
    var tail;
    if (state.dataAt) {
      var mins = Math.floor((Date.now() - state.dataAt) / 60000);
      if (state.offline) tail = (state.slow ? '응답 지연 · 저장된 캐시' : '오프라인 캐시') + ' · ' + agoText(mins) + ' 전 데이터';
      else if (mins <= 0) tail = '방금 갱신';
      else tail = agoText(mins) + ' 전 갱신';
    } else {
      tail = '불러오는 중…';
    }
    setText('updated', base + ' · ' + tail + ' · ECMWF·GFS·JMA' + ((kmaHasForecast() || hasKmaMain()) ? '·KMA' : ''));
  }

  /* ---------------- 메인 로드 ---------------- */

  function renderAll() {
    renderKmaStatus();
    renderKmaObs();
    renderKmaChrome();
    renderKmaSettings(false);
    renderQuickChips();
    renderNow();
    renderConsensus();
    renderDayFilter();
    renderTable();
    renderDrone();
    renderFavs();
    updateStamp();
  }

  function applyPayload(p, preserve) {
    var maps = {};
    ['ecmwf', 'gfs', 'jma'].forEach(function (k) { if (p.models && p.models[k]) maps[k] = p.models[k]; });
    if (!Object.keys(maps).length) return;

    // V3.1: preserve=false(지역 전환·첫 적재)면 이전 지역의 current·air·selIdx·selTime·dayFilter를 절대 물려받지 않는다
    if (preserve) {
      state.current = p.current || state.current || null;
      state.air = p.air || state.air || null;
    } else {
      state.current = p.current || null;
      state.air = p.air || null;
      state.selIdx = 0; state.selTime = null; state.dayFilter = null;
    }

    state.maps = maps;
    var series = buildSeries(maps);
    if (!series.length && state.series.length) {
      // 파싱 실패로 표가 비면 직전 시계열을 그대로 둔다.
      return;
    }
    state.series = series;
    state.series.forEach(function (it) { it.verdict = judge(it, it.isNow); });

    // 선택은 인덱스가 아니라 '시각'으로 따라가서, 시계열을 새로 깎아도 같은 시간을 가리킨다.
    var keepTime = preserve ? state.selTime : null;
    var idx = 0;
    if (keepTime) {
      for (var i = 0; i < state.series.length; i++) {
        if (state.series[i].time === keepTime) { idx = i; break; }
      }
    }
    var maxIdx = Math.max(0, Math.min(48, state.series.length) - 1);
    state.selIdx = Math.max(0, Math.min(idx, maxIdx));
    state.selTime = state.series[state.selIdx] ? state.series[state.selIdx].time : null;

    var keepDay = state.dayFilter;
    if (keepDay !== 'all' && keepDay && !state.series.some(function (s) { return s.date === keepDay; })) {
      state.dayFilter = null;
    }

    // 갱신이 끝나면 팝업·표·타임라인·현재 카드까지 한 번에 다시 그린다.
    renderAll();
  }

  /* 옛 v1 캐시(wx_cache_v1_*)·구 버전 KMA 캐시(wx_kma_cache_v1_*)가 남아 저장 공간을 잡고 있으면 한 번에 정리한다. */
  function purgeOldCaches() {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (k && (k.indexOf('wx_cache_v1_') === 0 ||
            (k.indexOf(KMA_CACHE_ROOT) === 0 && k.indexOf(KMA_CACHE_PREFIX) !== 0))) localStorage.removeItem(k);
      }
    } catch (e) { /* noop */ }
  }

  /* force: 강제 갱신, maxAgeMs: 허용할 캐시 수명(기본 30분), resetSelection: 지역 전환처럼 선택을 초기화
     지역을 빠르게 바꿔도 마지막으로 요청한 지역의 응답만 UI에 반영한다(reqSeq). */
  function loadAll(force, maxAgeMs, resetSelection) {
    var reqId = ++state.reqSeq;
    var reqLat = state.lat;
    var reqLon = state.lon;
    var reqName = state.name;
    var ttl = (maxAgeMs != null) ? maxAgeMs : FRESH_MS;
    var cached = readCache(reqLat, reqLon);
    loadKma(!!force);   // 키가 있으면 기상청 실황·예보도 같은 시점에(격자 캐시 TTL 안이면 재호출 없이 캐시 사용)

    if (cached && !force) {
      state.dataAt = cached.data.t;
      state.cacheAge = cached.age;
      state.offline = false;
      applyPayload(cached.data, !resetSelection);
      updateStamp();
      if (cached.age < ttl) {
        showFailures();
        // 대기질만 비어 있으면 날씨 캐시는 그대로 살리고 대기질만 조용히 다시 받아 붙인다.
        if (!cached.data.air) {
          fetchAir().then(function (airJson) {
            if (reqId !== state.reqSeq) return;
            state.air = airJson;
            cached.data.air = airJson;
            writeCache(reqLat, reqLon, cached.data, true);   // 날씨 캐시 나이는 그대로 둔다
            renderAir();
          }).catch(function () { /* 대기질은 있어도 없어도 판정에 영향 없음 */ });
        }
        return;
      }
    }

    state.loading = true;
    state.failures = [];
    setText('updated', cached ? '새 데이터 확인 중…' : '불러오는 중…');

    var tasks = [
      fetchAllModels().then(function (m) { return { kind: 'models', maps: m }; }),
      fetchCurrent().then(function (j) { return { kind: 'current', data: j }; }),
      fetchAir().then(function (j) { return { kind: 'air', data: j }; })
    ];
    var labels = ['모델 예보', '현재값', '대기질'];

    Promise.all(tasks.map(function (p, ti) {
      return p.then(function (r) { return r; }).catch(function (e) {
        if (window.__wx) window.__wx.dbg.push(labels[ti] + ': ' + (e && e.name ? e.name : '?') + ' / ' + (e && e.message ? e.message : String(e)));
        return { kind: 'error', label: labels[ti], error: e, timeout: !!(e && e.name === 'AbortError') };
      });
    })).then(function (results) {
      if (reqId !== state.reqSeq) return;   // 그사이 다른 지역을 골랐으면 이 응답은 버린다

      var maps = {}, current = null, air = null, errs = [], timedOut = false;
      results.forEach(function (r) {
        if (r && r.kind === 'models') {
          maps = r.maps || {};
          MODELS.forEach(function (md) { if (!maps[md.key]) errs.push(md.label + ' 데이터 없음'); });
        } else if (r && r.kind === 'current') {
          current = r.data;
        } else if (r && r.kind === 'air') {
          air = r.data;
        } else {
          if (r && r.timeout) timedOut = true;
          errs.push((r && r.label ? r.label : '일부 API') + ' 지연');
        }
      });
      if (timedOut) state.slow = true; else state.slow = false;

      if (!Object.keys(maps).length) throw new Error('model data empty');

      // 성공하지 못한 모델·현재값은 직전 캐시로 메워 표를 유지한다.
      if (cached) {
        ['ecmwf', 'gfs', 'jma'].forEach(function (k) {
          if (!maps[k] && cached.data.models && cached.data.models[k]) maps[k] = cached.data.models[k];
        });
        if (!current && cached.data.current) current = cached.data.current;
        if (!air && cached.data.air) air = cached.data.air;
      }

      var payload = payloadFrom(maps, current, air);
      payload.name = reqName;
      payload.lat = round2(reqLat);
      payload.lon = round2(reqLon);
      writeCache(reqLat, reqLon, payload);
      state.dataAt = payload.t;
      state.cacheAge = 0;
      state.offline = false;
      state.failures = errs;
      state.loading = false;

      applyPayload(payload, !resetSelection);
      updateStamp();
      showFailures();
      if (state.wantTab === 'drone' && state.tab !== 'drone') setTab('drone');
    }).catch(function (e) {
      if (reqId !== state.reqSeq) return;
      state.loading = false;
      var label = (e && e.name === 'AbortError') ? '응답 지연' : '네트워크';
      if (cached) {
        state.offline = true;
        state.slow = (e && e.name === 'AbortError');
        state.dataAt = cached.data.t;
        updateStamp();
        state.failures = [label + ' — 저장된 캐시로 표시'];
      } else {
        state.failures = ['예보 API'];
        setText('updated', '불러오기 실패 — 잠시 뒤 새로고침');
      }
      showFailures();
      if (window.console) console.warn('[weather] load failed', e);
    });
  }

  /* ---------------- Kp (드론 탭 진입 시 지연 로딩 · 30분 메모리 캐시) ---------------- */

  /* NOAA 행은 보통 {time_tag, Kp} 객체지만, 혹시 [time_tag, Kp] 배열로 와도 읽는다. */
  function parseKpRow(last) {
    var rawKp = Array.isArray(last) ? last[1] : (last && last.Kp != null ? last.Kp : (last && last.kp));
    var rawTag = Array.isArray(last) ? last[0] : (last && last.time_tag);
    var v = Number(rawKp);
    if (isNaN(v)) throw new Error('bad kp');
    var ms = parseUtcMs(rawTag);
    var ageHours = isNaN(ms) ? null : Math.max(0, (Date.now() - ms) / 3600000);
    return {
      value: v,
      timeTag: rawTag,
      ageHours: ageHours,
      // Kp는 3시간 간격 발표 + 발표 지연이 1~2시간 있어 정상값도 5시간대가 나온다.
      // 세 번(9시간) 넘게 새 값이 없으면 구형 데이터로 보고 판정에서 뺀다.
      stale: (ageHours != null && ageHours > 9)
    };
  }

  function ensureKp(force) {
    if (state.kpLoading) return;
    if (!force && state.kp && state.kpAt && (Date.now() - state.kpAt) < KP_TTL) return;
    state.kpLoading = true;
    state.kpError = false;
    if (state.tab === 'drone') {
      var it0 = selectedItem();
      if (it0) renderCards(it0);
    }
    fetchJSONRetry(KP_URL, NET_TIMEOUT, 2).then(function (arr) {
      if (!Array.isArray(arr) || !arr.length) throw new Error('empty');
      state.kp = parseKpRow(arr[arr.length - 1]);
      state.kpAt = Date.now();
    }).catch(function (e) {
      if (window.__wx) window.__wx.dbg.push('kp: ' + (e && e.name ? e.name : '?') + ' / ' + (e && e.message ? e.message : String(e)));
      state.kp = null;
      state.kpError = true;
      state.kpAt = Date.now();
    }).then(function () {
      state.kpLoading = false;
      state.series.forEach(function (it) { it.verdict = judge(it, it.isNow); });
      if (state.tab === 'drone') renderDrone();
    });
  }

  /* ---------------- 레이더 ---------------- */

  var RADAR_ZOOM = 7;        // 무료 RainViewer 타일이 지원하는 최대 줌
  var RADAR_ZOOM_WIDE = 6;   // 광역
  var RADAR_TTL = 10 * 60 * 1000;  // 프레임 목록을 10분은 그대로 재사용(중복 호출 방지)

  function tileTheme(theme) { return theme === 'light' ? 'light' : 'dark'; }

  /* 테마별 기본 지도(Esri, 키 불필요) — 베이스 + 라벨/경계 레이어 */
  function buildBaseLayers(theme) {
    if (!state.map || !window.L) return;
    var t = TILES[tileTheme(theme)];
    if (state.radarBase) { state.map.removeLayer(state.radarBase); state.radarBase = null; }
    if (state.radarRef) { state.map.removeLayer(state.radarRef); state.radarRef = null; }
    state.radarBase = window.L.tileLayer(t.base, {
      attribution: t.attr,
      maxZoom: 18,
      pane: 'wxBase'
    }).addTo(state.map);
    state.radarRef = window.L.tileLayer(t.ref, {
      maxZoom: 18,
      pane: 'wxRef',
      opacity: 0.9
    }).addTo(state.map);
    state.tileTheme = tileTheme(theme);
  }

  function loadRadar(force) {
    // 프레임 목록은 전국 공통이다. 이미 받아 두었으면 지역을 바꿔도 다시 부르지 않는다.
    if (!force && state.radar && state.radarAt && (Date.now() - state.radarAt) < RADAR_TTL) {
      return Promise.resolve();
    }
    var statusEl = q('radar-status');
    return fetchJSONRetry(RV_URL, NET_TIMEOUT, 2).then(function (j) {
      var host = j.host || 'https://tilecache.rainviewer.com';
      var frames = [];
      ((j.radar && j.radar.past) || []).forEach(function (f) { frames.push({ time: f.time, path: f.path, kind: 'past' }); });
      ((j.radar && j.radar.nowcast) || []).forEach(function (f) { frames.push({ time: f.time, path: f.path, kind: 'nowcast' }); });
      frames.sort(function (a, b) { return a.time - b.time; });
      state.radar = { host: host, frames: frames };
      state.radarAt = Date.now();
      state.radarIdx = frames.length ? frames.length - 1 : 0;

      var range = q('radar-range');
      if (range) { range.min = '0'; range.max = String(Math.max(0, frames.length - 1)); range.value = String(state.radarIdx); }

      if (!frames.length) {
        if (statusEl) statusEl.textContent = '레이더 프레임이 없습니다. 잠시 뒤 새로고침해 주세요.';
        return;
      }
      initMap();
      applyRadarFrame(state.radarIdx);
      if (statusEl) {
        var past = frames.filter(function (f) { return f.kind === 'past'; }).length;
        var nc = frames.length - past;
        statusEl.textContent = '과거 2시간 관측 ' + past + '장' + (nc ? ' + 예보 ' + nc + '장' : ' (예보 프레임 없음)') + ' · 10분 간격 · 줌 7';
      }
    }).catch(function (e) {
      if (window.__wx) window.__wx.dbg.push('radar: ' + (e && e.name ? e.name : '?') + ' / ' + (e && e.message ? e.message : String(e)));
      if (statusEl) statusEl.textContent = '레이더를 불러오지 못했습니다 — ↻ 새로고침을 눌러 주세요.';
    });
  }

  function initMap() {
    if (state.map || !window.L) return;
    var el = q('radar-map');
    if (!el) return;
    state.map = window.L.map(el, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
      worldCopyJump: true
    }).setView([state.lat, state.lon], RADAR_ZOOM);

    state.map.createPane('wxBase');
    state.map.getPane('wxBase').style.zIndex = 200;
    state.map.createPane('wxRadar');
    state.map.getPane('wxRadar').style.zIndex = 400;
    state.map.createPane('wxRef');
    state.map.getPane('wxRef').style.zIndex = 450;

    buildBaseLayers(state.theme);

    state.marker = window.L.circleMarker([state.lat, state.lon], {
      radius: 7, color: '#7dd3fc', weight: 2, fillColor: '#38bdf8', fillOpacity: 0.9
    }).addTo(state.map).bindTooltip(state.name, { direction: 'top', offset: [0, -6] });
  }

  function radarUrl(frame) {
    return state.radar.host + frame.path + '/256/{z}/{x}/{y}/2/1_1.png';
  }

  function applyRadarFrame(idx) {
    if (!state.radar || !state.radar.frames.length || !state.map) return;
    var frames = state.radar.frames;
    state.radarIdx = Math.max(0, Math.min(idx, frames.length - 1));
    var f = frames[state.radarIdx];
    var url = radarUrl(f);

    if (!state.radarLayer) {
      state.radarLayer = window.L.tileLayer(url, {
        opacity: 0.72, tileSize: 256, attribution: 'RainViewer',
        pane: 'wxRadar',
        // 무료 API는 줌 8부터 'Zoom Level Not Supported' 이미지를 준다 → 7까지만 실제 타일을 받고,
        // 그보다 확대하면 7 타일을 확대해 보여준다(에러 워터마크 없음).
        maxNativeZoom: 7,
        maxZoom: 10,
        minZoom: 3
      }).addTo(state.map);
    } else {
      state.radarLayer.setUrl(url);
    }

    var range = q('radar-range');
    if (range) range.value = String(state.radarIdx);

    var d = new Date(f.time * 1000);
    var hh = d.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
    var dd = d.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' });
    setText('radar-time', dd + ' ' + hh + ' ' + (f.kind === 'nowcast' ? '예보' : '관측'));
  }

  function toggleRadar() {
    var btn = q('radar-play');
    if (state.radarTimer) {
      clearInterval(state.radarTimer);
      state.radarTimer = null;
      if (btn) btn.textContent = '▶ 재생';
      return;
    }
    if (!state.radar || !state.radar.frames.length) return;
    if (state.radarIdx >= state.radar.frames.length - 1) state.radarIdx = 0;
    if (btn) btn.textContent = '⏸ 정지';
    state.radarTimer = setInterval(function () {
      if (!state.radar || !state.radar.frames.length) return;
      var next = state.radarIdx + 1;
      if (next >= state.radar.frames.length) next = 0;
      applyRadarFrame(next);
    }, 750);
  }

  /* ---------------- 테마 ---------------- */

  function readTheme() {
    try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }

  function applyTheme(t) {
    state.theme = (t === 'light') ? 'light' : 'dark';
    var root = document.documentElement;
    if (state.theme === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    try { localStorage.setItem(THEME_KEY, state.theme); } catch (e) { /* noop */ }

    var btn = q('btn-theme');
    if (btn) {
      btn.textContent = state.theme === 'light' ? '🌙 다크로' : '☀️ 야외 라이트로';
      btn.setAttribute('aria-pressed', state.theme === 'light' ? 'true' : 'false');
      btn.setAttribute('aria-label', state.theme === 'light' ? '다크 모드로 전환' : '야외 고대비 라이트 모드로 전환');
      btn.title = state.theme === 'light' ? '다크 모드로' : '야외 고대비 라이트로';
    }
    var meta = q('meta-theme');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#eef3fa' : '#0b1220');
    var ms = q('meta-scheme');
    if (ms) ms.setAttribute('content', state.theme === 'light' ? 'light' : 'dark');
    // V3.1: black-translucent는 상태바 글자를 흰색으로 강제 → 라이트 배경에서 안 보인다. 라이트면 default
    var sbm = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (sbm) sbm.setAttribute('content', state.theme === 'light' ? 'default' : 'black-translucent');
    if (state.map && state.tileTheme !== tileTheme(state.theme)) buildBaseLayers(state.theme);
  }

  function toggleTheme() {
    applyTheme(state.theme === 'light' ? 'dark' : 'light');
  }

  /* ---------------- 단위 전환 ---------------- */

  function readUnit() {
    try {
      var v = localStorage.getItem(UNIT_KEY);
      // V3.1: 초기 기본값은 m/s (예전에 명시적으로 저장한 값은 그대로 유지)
      return (v === 'ms' || v === 'kt' || v === 'both') ? v : 'ms';
    } catch (e) { return 'ms'; }
  }

  function writeUnit(u) {
    state.unit = (u === 'ms' || u === 'kt') ? u : 'both';
    try { localStorage.setItem(UNIT_KEY, state.unit); } catch (e) { /* noop */ }
    Array.prototype.forEach.call(document.querySelectorAll('#unit-switch button, #drone-unit-switch button'), function (b) {
      var on = b.getAttribute('data-unit') === state.unit;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // 두 탭 모두 즉시 갱신
    renderNow();
    renderConsensus();
    renderTable();
    if (state.series.length) renderDrone();
  }

  /* ---------------- 탭 ---------------- */

  function setTab(name) {
    state.tab = (name === 'drone') ? 'drone' : 'daily';
    Array.prototype.forEach.call(document.querySelectorAll('.wx-tab'), function (b) {
      var on = b.getAttribute('data-tab') === state.tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var daily = q('panel-daily');
    var drone = q('panel-drone');
    if (daily) { daily.classList.toggle('is-active', state.tab === 'daily'); daily.hidden = state.tab !== 'daily'; }
    if (drone) { drone.classList.toggle('is-active', state.tab === 'drone'); drone.hidden = state.tab !== 'drone'; }

    if (state.tab === 'drone') {
      renderDrone();
      ensureKp();      // 드론 탭에 들어올 때만 Kp 조회(30분 메모리 캐시)
    }
    if (state.tab === 'daily' && state.map) {
      setTimeout(function () { state.map.invalidateSize(); }, 60);
    }
  }

  /* ---------------- 즐겨찾기 / 현재위치 ---------------- */

  /* V3.3: 위도 [-90,90]·경도 [-180,180] 범위와 유한한 숫자만 통과 — NaN·범위 밖 좌표 차단 */
  function cleanFavs(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (f) {
      if (!f || !f.name) return false;
      if (!isFiniteNum(f.lat) || !isFiniteNum(f.lon)) return false;
      var la = Number(f.lat), lo = Number(f.lon);
      return la >= -90 && la <= 90 && lo >= -180 && lo <= 180;
    }).map(function (f) {
      return { name: String(f.name), lat: Number(f.lat), lon: Number(f.lon) };
    }).slice(0, 8);
  }

  /* V3.3: 기본 즐겨찾기를 매번 새 객체로 복사 — 참조 공유 차단 */
  function defaultFavsCopy() {
    return DEFAULT_FAVS.map(function (f) { return Object.assign({}, f); });
  }

  /* V3.2: 옛 즐겨찾기(wx.favs.v1)가 그대로 기본값 3곳이면 새 동네 5곳으로 자동 교체하고,
     사용자가 직접 바꿔 둔 목록이면 그대로 가져 온다.
     V3.3: wx.favs.v2가 '[]'(빈 배열)이어도 그대로 유지 — 지운 즐겨찾기가 v1/기본 5곳으로 부활하지 않는다 */
  function loadFavs() {
    try {
      var raw = localStorage.getItem(FAV_KEY);
      if (raw !== null) {
        try {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return cleanFavs(parsed);
        } catch (eParse) { /* 깨진 값이면 아래 마이그레이션으로 */ }
      }
      var oldRaw = localStorage.getItem(FAV_KEY_LEGACY);
      if (oldRaw) {
        var oldArr = cleanFavs(JSON.parse(oldRaw));
        var isLegacyDefault = oldArr.length === LEGACY_DEFAULT_FAVS.length && oldArr.every(function (f, i) {
          return f.name === LEGACY_DEFAULT_FAVS[i];
        });
        if (!isLegacyDefault && oldArr.length) {
          try { localStorage.setItem(FAV_KEY, JSON.stringify(oldArr)); } catch (e2) { /* noop */ }
          return oldArr;
        }
      }
      var defs = defaultFavsCopy();
      if (oldRaw) { try { localStorage.setItem(FAV_KEY, JSON.stringify(defs)); } catch (e3) { /* noop */ } }
      return defs;
    } catch (e) {
      return defaultFavsCopy();
    }
  }

  function saveFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(state.favs)); } catch (e) { /* 저장 불가 시 무시 */ }
  }

  function saveLast() {
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({
        name: state.name, lat: state.lat, lon: state.lon, id: state.locId || ''
      }));
    } catch (e) { /* ignore */ }
  }

  function readLast() {
    try {
      var r = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
      if (!(r && isFiniteNum(r.lat) && isFiniteNum(r.lon))) return null;
      // V3.3: id 기준으로만 이전 — 커스텀 즐겨찾기의 '진주(초전·하대동)' 이름은 그대로 보존
      if (r.id === 'jinju') {
        return { name: PRESETS.hadae.name, lat: PRESETS.hadae.lat, lon: PRESETS.hadae.lon, id: 'hadae' };
      }
      // 옛 '산청' 프리셋 id는 현재 동네 칩 '산청읍'으로 이어 준다(PRESETS.sancheon 은 호환용으로 유지)
      if (r.id === 'sancheon') {
        return { name: PRESETS.sancheongeup.name, lat: PRESETS.sancheongeup.lat, lon: PRESETS.sancheongeup.lon, id: 'sancheongeup' };
      }
      return { name: r.name || '', lat: Number(r.lat), lon: Number(r.lon), id: r.id || '' };
    } catch (e) { return null; }
  }

  function readAuto() {
    try { return localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { return false; }
  }

  function writeAuto(on) {
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
    var cb = q('auto-gps');
    if (cb) cb.checked = !!on;
    var lbl = q('auto-gps-label');
    if (lbl) lbl.textContent = on ? '켜짐' : '꺼짐';
  }

  function currentFavIndex() {
    for (var i = 0; i < state.favs.length; i++) {
      var f = state.favs[i];
      if (Math.abs(f.lat - state.lat) < 0.002 && Math.abs(f.lon - state.lon) < 0.002) return i;
    }
    return -1;
  }

  /* V3.2: 헤더 아래 동네 바로가기 칩 5곳 — 현재 지역이면 강조 */
  function renderQuickChips() {
    var box = q('quick-chips');
    if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('button[data-quick]'), function (b) {
      var id = b.getAttribute('data-quick');
      var p = PRESETS[id];
      if (p) b.textContent = p.name;
      var pid = (state.locId && PRESETS[state.locId]) ? state.locId : presetIdFor(state.lat, state.lon);
      var on = !!p && (pid === id);
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }

  function renderFavs() {
    var box = q('fav-chips');
    var addBtn = q('fav-add');
    var editBtn = q('fav-edit');
    var cur = currentFavIndex();

    if (box) {
      if (!state.favs.length) {
        box.innerHTML = '<span class="fav-empty">즐겨찾기가 비었어요. 도시를 검색하거나 현재 위치를 연 뒤 "⭐ 이 지역 추가"를 눌러 보세요.</span>';
      } else {
        box.innerHTML = state.favs.map(function (f, i) {
          return '<span class="fav-chip' + (i === cur ? ' is-active' : '') + '">' +
            '<button type="button" class="fav-go" data-go="' + i + '" title="' + esc(f.name) + ' 날씨 보기">' +
            esc(f.name) + '</button>' +
            (state.favEdit ? '<button type="button" class="fav-x" data-del="' + i + '" aria-label="' + esc(f.name) + ' 즐겨찾기에서 삭제">✕</button>' : '') +
            '</span>';
        }).join('');
      }
    }

    if (addBtn) {
      addBtn.hidden = (cur >= 0) || !state.series.length;
      addBtn.textContent = '⭐ 즐겨찾기 추가';
    }
    if (editBtn) editBtn.setAttribute('aria-pressed', state.favEdit ? 'true' : 'false');
  }

  function addCurrentFav() {
    if (currentFavIndex() >= 0) return;
    if (state.favs.length >= 8) {
      alert('즐겨찾기는 최대 8곳까지예요. 편집(✕)에서 하나 지우고 추가해 주세요.');
      return;
    }
    state.favs.push({ name: state.name, lat: state.lat, lon: state.lon });
    saveFavs();
    renderFavs();
  }

  function removeFav(i) {
    if (i < 0 || i >= state.favs.length) return;
    state.favs.splice(i, 1);
    saveFavs();
    renderFavs();
  }

  function goFav(i) {
    var f = state.favs[i];
    if (!f) return;
    setLocation(f.lat, f.lon, f.name, null);
  }

  function reverseName(lat, lon) {
    var url = REVERSE_URL + '?latitude=' + lat + '&longitude=' + lon + '&localityLanguage=ko';
    return fetchJSON(url, NET_TIMEOUT).then(function (j) {
      var parts = [];
      var city = j.city || j.principalSubdivision || '';
      var local = j.locality || '';
      if (city && local && city !== local) parts.push(city, local);
      else if (city) parts.push(city);
      else if (local) parts.push(local);
      return parts.join(' ') || null;
    }).catch(function () { return null; });
  }

  function requestGps(opts) {
    opts = opts || {};
    var btn = q('btn-gps');
    if (!navigator.geolocation) {
      if (!opts.silent) alert('이 브라우저에서는 위치를 가져올 수 없어요.');
      return;
    }
    if (btn) { btn.textContent = '⏳'; btn.classList.add('is-busy'); }

    navigator.geolocation.getCurrentPosition(function (pos) {
      if (btn) { btn.textContent = '📍'; btn.classList.remove('is-busy'); }
      var lat = Math.round(pos.coords.latitude * 10000) / 10000;
      var lon = Math.round(pos.coords.longitude * 10000) / 10000;
      setLocation(lat, lon, '내 위치 (' + lat.toFixed(2) + ', ' + lon.toFixed(2) + ')', null);
      reverseName(lat, lon).then(function (nm) {
        if (!nm) return;
        state.name = nm;
        setText('loc-name', nm);
        setText('cur-place', nm);
        var sel = q('loc-select');
        var custom = sel && sel.querySelector('option[value="__custom"]');
        if (custom) { custom.hidden = false; custom.textContent = nm; }
        renderFavs();
        saveLast();
        if (state.marker) state.marker.bindTooltip(nm, { direction: 'top', offset: [0, -6] });
      });
    }, function () {
      if (btn) { btn.textContent = '📍'; btn.classList.remove('is-busy'); }
      if (opts.silent) {
        var last = readLast();
        if (last) setLocation(last.lat, last.lon, last.name, last.id || null);
        else setLocation(PRESETS.hadae.lat, PRESETS.hadae.lon, PRESETS.hadae.name, 'hadae');
        return;
      }
      alert('위치를 가져오지 못했어요. 브라우저 위치 권한을 확인해 주세요.');
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  }

  /* ---------------- 지역 ---------------- */

  function presetIdFor(lat, lon) {
    for (var k in PRESETS) {
      if (!Object.prototype.hasOwnProperty.call(PRESETS, k)) continue;
      var p = PRESETS[k];
      if (Math.abs(p.lat - lat) < 0.002 && Math.abs(p.lon - lon) < 0.002) return k;
    }
    return null;
  }

  function setLocation(lat, lon, name, locId) {
    state.lat = lat;
    state.lon = lon;
    state.name = name;
    clearKma();   // 이전 지역의 기상청 실황·예보는 섞지 않는다(키는 유지)
    // V3.1: 이전 지역의 현재값·대기질·선택 상태를 절대 남기지 않는다
    state.current = null;
    state.air = null;
    state.maps = null;
    state.series = [];
    state.selIdx = 0;
    state.selTime = null;
    state.dayFilter = null;

    // 프리셋과 같은 좌표면 프리셋을 고른 것으로 본다(즐겨찾기 칩으로 들어와도 드롭다운이 중복되지 않게).
    var pid = (locId && PRESETS[locId]) ? locId : presetIdFor(lat, lon);
    state.locId = pid || '__custom';

    var sel = q('loc-select');
    if (sel) {
      var custom = sel.querySelector('option[value="__custom"]');
      if (pid) {
        sel.value = pid;
        if (custom) custom.hidden = true;
      } else {
        if (custom) { custom.hidden = false; custom.textContent = name; }
        sel.value = '__custom';
      }
    }
    setText('loc-name', name);
    setText('cur-place', name);

    if (state.map && state.marker) {
      state.map.setView([lat, lon], RADAR_ZOOM);
      state.marker.setLatLng([lat, lon]).bindTooltip(name, { direction: 'top', offset: [0, -6] });
    }
    saveLast();
    renderFavs();
    renderAll();               // 이전 지역 숫자가 새 지역 이름 아래 남지 않게 먼저 비운다
    loadAll(false, null, true); // resetSelection=true → 새 지역은 selIdx 0·selTime null·dayFilter 자동
    if (!state.radar) loadRadar();   // 이미 프레임이 있으면 지도 중심만 옮긴다(위 setView)
  }

  function doSearch() {
    var input = q('loc-search');
    var box = q('search-results');
    if (!input || !box) return;
    var term = input.value.trim();
    if (!term) { box.hidden = true; return; }

    box.hidden = false;
    box.innerHTML = '<li><button type="button" disabled>검색 중…</button></li>';

    var url = GEO + '?name=' + encodeURIComponent(term) + '&language=ko&count=8';
    fetchJSON(url, NET_TIMEOUT).then(function (j) {
      var results = j && j.results;
      if (!results || !results.length) {
        box.innerHTML = '<li><button type="button" disabled>검색 결과가 없어요</button></li>';
        return;
      }
      box.innerHTML = results.map(function (r) {
        var area = [r.admin1, r.admin2, r.admin3].filter(Boolean).join(' ');
        var label = r.name + (r.country && r.country !== '대한민국' ? ', ' + r.country : '');
        return '<li><button type="button" data-lat="' + r.latitude + '" data-lon="' + r.longitude +
          '" data-name="' + esc(label) + '">' + esc(label) +
          '<span class="sg-dim">' + esc(area) + '</span></button></li>';
      }).join('');

      Array.prototype.forEach.call(box.querySelectorAll('button[data-lat]'), function (b) {
        b.addEventListener('click', function () {
          box.hidden = true;
          setLocation(Number(b.getAttribute('data-lat')), Number(b.getAttribute('data-lon')),
            b.getAttribute('data-name'), null);
          if (input) input.value = '';
          closeModal('loc');
        });
      });
    }).catch(function () {
      box.innerHTML = '<li><button type="button" disabled>검색에 실패했어요</button></li>';
    });
  }

  /* ---------------- 모달 (지역 선택 · 설정) ---------------- */

  var lastFocus = null;

  function openModal(name, focusSel) {
    var el = q(name + '-modal');
    if (!el) return;
    if (name === 'set') renderKmaSettings(true);
    lastFocus = document.activeElement;
    el.hidden = false;
    document.body.classList.add('is-modal');
    var focusEl = el.querySelector('input, button');
    var closeBtn = el.querySelector('.wx-modal-head .wx-ibtn');
    setTimeout(function () {
      if (focusSel) {
        var target = el.querySelector(focusSel);
        if (target) {
          try { if (target.scrollIntoView) target.scrollIntoView({ block: 'center' }); } catch (e) { /* noop */ }
          if (target.focus) target.focus();
          return;
        }
      }
      (closeBtn || focusEl || el).focus && (closeBtn || focusEl).focus();
    }, 40);
  }

  /* V3.2: KMA 상태 배지·오류 칩 → 설정 모달의 기상청 키 입력칸으로 바로 이동
     V3.3: 해외 지역('국내 지역만 지원')일 때는 키 입력칸으로 포커스하지 않고 안내 토스트만 보여 준다 */
  function isKmaOverseas() {
    return state.kmaError === '국내 지역만 지원' && !state.kmaObs && !kmaHasForecast();
  }
  function openKmaSettings() {
    if (isKmaOverseas()) {
      showToast('현재 지역은 해외라 기상청 5km 격자를 지원하지 않아요. 하대동 등 국내 동네 칩을 누르면 기상청 실황이 표시돼요.');
      return;
    }
    openModal('set', '#kma-key');
  }

  var toastTimer = null;
  function showToast(msg) {
    var t = q('wx-toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    if (t.classList) t.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.hidden = true;
      if (t.classList) t.classList.remove('is-show');
    }, 3200);
  }

  function closeModal(name) {
    var el = q(name + '-modal');
    if (!el || el.hidden) return;
    el.hidden = true;
    if (!q('loc-modal') || q('loc-modal').hidden) {
      if (!q('set-modal') || q('set-modal').hidden) document.body.classList.remove('is-modal');
    }
    var box = q('search-results');
    if (box) box.hidden = true;
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* noop */ } }
  }

  /* ---------------- 이벤트 연결 ---------------- */

  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.wx-tab'), function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
    });

    /* ---- 모달(지역 선택 · 설정) ---- */
    var locBtn = q('btn-loc');
    if (locBtn) locBtn.addEventListener('click', function () { openModal('loc'); });
    var setBtn = q('btn-settings');
    if (setBtn) setBtn.addEventListener('click', function () { openModal('set'); });
    var kmaBadge = q('kma-badge');
    if (kmaBadge) kmaBadge.addEventListener('click', openKmaSettings);
    var kmaChipNow = q('now-kma-chip');
    if (kmaChipNow) kmaChipNow.addEventListener('click', openKmaSettings);
    var kmaChip = q('cur-kma');
    if (kmaChip) kmaChip.addEventListener('click', function () {
      if (kmaStatusInfo().state === 'err') openKmaSettings();
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (b) {
      b.addEventListener('click', function () { closeModal(b.getAttribute('data-close')); });
    });

    /* V3.2: 동네 바로가기 칩 5곳 */
    var quickBox = q('quick-chips');
    if (quickBox) {
      quickBox.addEventListener('click', function (e) {
        var t = e.target;
        while (t && t !== quickBox && !(t.getAttribute && t.getAttribute('data-quick'))) t = t.parentNode;
        if (!t || t === quickBox) return;
        var qid = t.getAttribute('data-quick');
        var qp = qid ? PRESETS[qid] : null;
        if (!qp) return;
        setLocation(qp.lat, qp.lon, qp.name, qid);
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeModal('loc'); closeModal('set'); }
    });

    var presetRow = q('preset-row');
    if (presetRow) {
      presetRow.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || t.tagName !== 'BUTTON') return;
        var id = t.getAttribute('data-preset');
        var p = PRESETS[id];
        if (!p) return;
        setLocation(p.lat, p.lon, p.name, id);
        closeModal('loc');
      });
    }

    var themeBtn = q('btn-theme');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

    /* ---- 기상청(KMA) API 키 — 내 브라우저 localStorage에만 저장 ---- */
    var kmaSave = q('kma-save');
    if (kmaSave) kmaSave.addEventListener('click', saveKmaFromModal);
    var kmaDel = q('kma-del');
    if (kmaDel) kmaDel.addEventListener('click', deleteKmaFromModal);
    var kmaInp = q('kma-key');
    if (kmaInp) {
      kmaInp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); saveKmaFromModal(); }
      });
    }

    var unit = q('unit-switch');
    if (unit) {
      unit.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || t.tagName !== 'BUTTON') return;
        var u = t.getAttribute('data-unit');
        if (u) writeUnit(u);
      });
    }
    // V3.1: 드론 탭 상단 빠른 바람 단위 스위치 — 설정 모달 스위치와 writeUnit으로 동기화
    var dunit = q('drone-unit-switch');
    if (dunit) {
      dunit.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || t.tagName !== 'BUTTON') return;
        var u = t.getAttribute('data-unit');
        if (u) writeUnit(u);
      });
    }

    var sel = q('loc-select');
    if (sel) {
      sel.addEventListener('change', function () {
        var p = PRESETS[sel.value];
        if (p) setLocation(p.lat, p.lon, p.name, sel.value);
      });
    }

    var gps = q('btn-gps');
    if (gps) {
      gps.addEventListener('click', function () { requestGps({ silent: false }); });
    }

    var autoCb = q('auto-gps');
    if (autoCb) {
      autoCb.addEventListener('change', function () {
        writeAuto(autoCb.checked);
        if (autoCb.checked) requestGps({ silent: false });
      });
    }

    var favAdd = q('fav-add');
    if (favAdd) favAdd.addEventListener('click', addCurrentFav);

    var favEdit = q('fav-edit');
    if (favEdit) {
      favEdit.addEventListener('click', function () {
        state.favEdit = !state.favEdit;
        renderFavs();
      });
    }

    var favChips = q('fav-chips');
    if (favChips) {
      favChips.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || t.tagName !== 'BUTTON') return;
        var del = t.getAttribute('data-del');
        var go = t.getAttribute('data-go');
        if (del != null) removeFav(Number(del));
        else if (go != null) { goFav(Number(go)); closeModal('loc'); }
      });
    }

    var searchBtn = q('btn-search');
    if (searchBtn) searchBtn.addEventListener('click', doSearch);
    var input = q('loc-search');
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
      });
    }
    // blur(180ms) 방식은 모바일에서 결과 버튼 탭이 씹혔다 → 바깥을 누를 때만 닫는다.
    function closeSearchOutside(e) {
      var box = q('search-results');
      if (!box || box.hidden) return;
      var wrap = box.parentNode;
      if (wrap && wrap.contains && wrap.contains(e.target)) return;
      box.hidden = true;
    }
    document.addEventListener('pointerdown', closeSearchOutside, true);
    document.addEventListener('mousedown', closeSearchOutside, true);

    var refresh = q('btn-refresh');
    if (refresh) refresh.addEventListener('click', function () {
      loadAll(true);
      loadRadar(true);
      if (state.tab === 'drone') ensureKp(true);   // V3.1: 드론 탭 새로고침은 Kp도 강제 재조회
    });

    var range = q('drone-range');
    if (range) {
      range.addEventListener('input', function () {
        state.selIdx = Number(range.value);
        syncSelection();
      });
    }
    var nowBtn = q('drone-now');
    if (nowBtn) nowBtn.addEventListener('click', function () { state.selIdx = 0; syncSelection(); });

    var bestBtn = q('drone-best');
    if (bestBtn) bestBtn.addEventListener('click', function () {
      var b = findBestWindow(48);
      if (b) { state.selIdx = b.start; syncSelection(); }
    });

    var play = q('radar-play');
    if (play) play.addEventListener('click', toggleRadar);
    var rrange = q('radar-range');
    if (rrange) {
      rrange.addEventListener('input', function () {
        if (state.radarTimer) {
          clearInterval(state.radarTimer); state.radarTimer = null;
          var pb = q('radar-play'); if (pb) pb.textContent = '▶ 재생';
        }
        applyRadarFrame(Number(rrange.value));
      });
    }
    var wide = q('radar-wide');
    if (wide) wide.addEventListener('click', function () {
      if (state.map) state.map.setView([state.lat, state.lon], RADAR_ZOOM_WIDE);
    });
    var home = q('radar-home');
    if (home) home.addEventListener('click', function () {
      if (state.map) state.map.setView([state.lat, state.lon], RADAR_ZOOM);
    });
  }

  /* ============================================================
     V3.4 — DJI Air 3 + RC 2 비행 전 체크리스트 (기본 접힘 · 3시간 TTL)
     · 당일 날짜 변경 또는 마지막 체크 후 3시간 경과 시 자동 초기화
     · localStorage가 막힌 환경은 메모리 폴백 · DOM은 createElement + textContent만 사용
     ============================================================ */
  var PREFLIGHT_KEY = 'wx.preflight.v1';
  var PREFLIGHT_TTL = 3 * 60 * 60 * 1000; // 3시간 자동 만료
  var PREFLIGHT_ITEMS = [
    { id: 'airspace', label: '공역·비행승인(드론원스톱) & 일몰 전 착륙 시각 확인' },
    { id: 'power',    label: '기체 배터리 · RC 2 충전량 · microSD 장착/용량 확인' },
    { id: 'hardware', label: '프로펠러 결착·손상 점검 & 짐벌 커버 제거' },
    { id: 'site',     label: '주변 고압선·장애물·인파 이격 및 이착륙장 확보' },
    { id: 'rth',      label: 'GPS 수신(홈포인트 갱신) & RTH 고도 설정' },
    { id: 'weather',  label: '현장 실시간 바람·돌풍·강수 최종 확인' }
  ];

  var preflightMem = null; // localStorage 차단 시 메모리 폴백

  /* KST 날짜('YYYY-MM-DD') — kstNow()의 Asia/Seoul 날짜를 재사용, 실패 시 UTC+9 산술 폴백 */
  function kstDateStr() {
    try {
      var n = kstNow();
      if (n && n.date) return n.date;
    } catch (e) { /* fallback */ }
    var d = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function loadPreflight() {
    var today = kstDateStr();
    var nowMs = Date.now();
    var raw = null;
    var lsOk = true;
    try { raw = localStorage.getItem(PREFLIGHT_KEY); } catch (e) { lsOk = false; raw = null; }
    var data = null;
    if (!lsOk) {
      // localStorage가 막힌 환경에서만 메모리 폴백을 신뢰한다
      data = preflightMem;
    } else if (raw) {
      try { data = JSON.parse(raw); } catch (e2) { data = null; }
    }
    if (!data || data.date !== today || typeof data.updatedAt !== 'number' ||
        (nowMs - data.updatedAt) > PREFLIGHT_TTL || !data.checked || typeof data.checked !== 'object') {
      var fresh = { date: today, updatedAt: 0, checked: {} };
      try { if (lsOk && raw) localStorage.removeItem(PREFLIGHT_KEY); } catch (e3) { /* noop */ }
      preflightMem = fresh;
      return fresh;
    }
    preflightMem = data;
    return data;
  }

  function savePreflight(data) {
    preflightMem = data;
    try { localStorage.setItem(PREFLIGHT_KEY, JSON.stringify(data)); } catch (e) { /* noop */ }
  }

  function resetPreflight() {
    var fresh = { date: kstDateStr(), updatedAt: 0, checked: {} };
    preflightMem = fresh;
    try { localStorage.removeItem(PREFLIGHT_KEY); } catch (e) { /* noop */ }
    renderPreflight();
  }

  function togglePreflightItem(id) {
    var data = loadPreflight();
    if (data.checked[id]) delete data.checked[id];
    else data.checked[id] = true;
    data.date = kstDateStr();
    data.updatedAt = Date.now();
    savePreflight(data);
    renderPreflight();
  }

  function renderPreflight() {
    var listEl = q('pf-list');
    var statEl = q('pf-stat');
    var cardEl = q('preflight-card');
    var resetBtn = q('pf-reset');
    if (!listEl || !statEl) return;

    var data = loadPreflight();
    var total = PREFLIGHT_ITEMS.length;
    var done = 0;

    listEl.textContent = '';
    PREFLIGHT_ITEMS.forEach(function (item) {
      var isOn = !!data.checked[item.id];
      if (isOn) done++;

      var li = document.createElement('li');
      li.className = 'pf-item' + (isOn ? ' is-done' : '');

      var label = document.createElement('label');
      label.className = 'pf-row';

      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'pf-cb';
      cb.checked = isOn;
      cb.setAttribute('data-pf-id', item.id);

      var txt = document.createElement('span');
      txt.className = 'pf-txt';
      txt.textContent = item.label;

      label.appendChild(cb);
      label.appendChild(txt);
      li.appendChild(label);
      listEl.appendChild(li);
    });

    var allDone = done === total;
    statEl.textContent = allDone ? ('점검 완료 ' + done + '/' + total) : (done + '/' + total);
    statEl.className = 'pf-stat' + (allDone ? ' is-done' : '');
    if (cardEl) cardEl.classList.toggle('is-complete', allDone);
    if (resetBtn) resetBtn.hidden = (done === 0);
  }

  function bindPreflight() {
    var toggleBtn = q('pf-toggle');
    var bodyEl = q('pf-body');
    var listEl = q('pf-list');
    var resetBtn = q('pf-reset');

    if (toggleBtn && bodyEl) {
      toggleBtn.addEventListener('click', function () {
        var open = bodyEl.hidden;
        bodyEl.hidden = !open;
        toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) renderPreflight(); // 열 때마다 3시간 TTL 만료 재검사
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        resetPreflight();
      });
    }
    if (listEl) {
      listEl.addEventListener('change', function (e) {
        var t = e.target;
        var id = t && t.getAttribute ? t.getAttribute('data-pf-id') : null;
        if (id) togglePreflightItem(id);
      });
    }
    // 백그라운드에서 돌아오면 TTL 만료·날짜 변경을 즉시 반영
    document.addEventListener('visibilitychange', function () { if (!document.hidden) renderPreflight(); });
    renderPreflight();
  }

  /* ---------------- 진단용 훅 (오류 수집) ---------------- */

  window.__wx = {
    errors: [], dbg: [], state: state, version: 'v3.4',
    // V3.1: BYOK 키는 노출하지 않는다 — 키 등록 여부(불리언)만 허용
    hasKmaKey: function () { return !!kmaApiKey; },
    // QA용 손잡이: 시계열 재계산·현재 카드 다시 그리기 (라이브 점검에서 사용)
    rebuild: function () { var ok = rebuildFromData(); if (ok) renderAll(); return ok; },
    tick: hourTick,
    kmaGrid: kmaGrid,
    kmaBases: function () { var n = kstNow(); return { ncst: kmaBaseNcst(n), ultra: kmaBaseUltraFcst(n), vilage: kmaBaseVilage(n) }; },
    reloadKma: function (force) { return loadKma(!!force); },
    // V3.2 QA 훅 — 키 없이도 계산·상태 로직을 점검할 수 있게 공개(키 값은 포함하지 않음)
    kmaFeelsLike: kmaFeelsLike,
    kmaStatus: kmaStatusInfo,
    hasKmaMain: hasKmaMain,
    renderNow: renderNow,
    renderAll: renderAll,
    // V3.3 QA 훅
    kmaNowWxCode: kmaNowWxCode,
    kmaMapEntryNow: kmaMapEntryNow,
    kmaWxCode: kmaWxCode,
    kmaModelLabel: kmaModelLabel,
    kmaDiffTxt: kmaDiffTxt,
    renderKmaObs: renderKmaObs,
    renderKmaStatus: renderKmaStatus,
    cleanFavs: cleanFavs,
    loadFavs: loadFavs,
    readLast: readLast,
    isFiniteNum: isFiniteNum,
    // V3.4 QA 훅 — 태양 고도각·빛 배지 (js/sun-calc.js)
    calcSolarEvents: (window.WxSunCalc && window.WxSunCalc.calcSolarEvents) || null,
    getLightBadge: (window.WxSunCalc && window.WxSunCalc.getLightBadge) || null,
    renderSolarLight: renderSolarLight,
    kmaGrids: function () {
      var o = {};
      QUICK_IDS.forEach(function (id) {
        var p = PRESETS[id], g = kmaGrid(p.lat, p.lon);
        o[id] = { name: p.name, lat: p.lat, lon: p.lon, nx: g.nx, ny: g.ny };
      });
      return o;
    }
  };
  window.addEventListener('error', function (e) {
    window.__wx.errors.push((e.message || 'resource error') + ' @ ' + (e.filename || ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    window.__wx.errors.push('promise: ' + String(r && r.message ? r.message : r));
  });

  /* ---------------- 시작 ---------------- */

  function start() {
    purgeOldCaches();
    state.unit = readUnit();
    state.theme = readTheme();
    applyTheme(state.theme);
    writeUnit(state.unit);
    kmaApiKey = readKmaKey();   // BYOK 키는 localStorage에서만 읽어 클로저 변수에만 둔다

    bind();
    bindPreflight();   // V3.4: 비행 전 체크리스트 이벤트 1회만 연결
    renderKmaSettings(false);
    renderKmaStatus();
    state.favs = loadFavs();
    renderFavs();
    renderQuickChips();

    var p = null;
    try { p = new URLSearchParams(location.search); } catch (e) { p = null; }
    state.wantTab = p ? p.get('tab') : null;
    var auto = readAuto();
    writeAuto(auto);

    if (state.wantTab === 'drone') setTab('drone');

    if (auto) {
      requestGps({ silent: true });
    } else {
      var last = readLast();
      if (last) setLocation(last.lat, last.lon, last.name, last.id || null);
      else { loadAll(false); loadRadar(); }
    }

    // '몇 분 전 갱신' 표시를 1분마다 갱신
    setInterval(updateStamp, 60000);
    // 정각이 넘어가면 표·타임라인을 지금 시각 기준으로 다시 깎는다(과거 시간이 첫 칸에 남지 않게)
    hourTick();
    setInterval(hourTick, 30000);

    // 앱을 백그라운드에 두었다 다시 열면, 15분 넘은 데이터는 조용히 새로 받는다
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      hourTick();
      // 15분 넘게 지난 데이터면 캐시를 그대로 쓰지 않고 새로 확인한다(30분 TTL을 15분으로 좁힌다).
      if (state.dataAt && (Date.now() - state.dataAt) > 15 * 60 * 1000) {
        loadAll(false, 15 * 60 * 1000);
        loadRadar(false);   // V3.1: 레이더 프레임도 10분 TTL을 넘겼으면 함께 갱신
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
