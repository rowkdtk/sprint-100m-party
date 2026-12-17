/* ============================================================
   weather.js — 진주 날씨 & 드론 비행 대시보드
   데이터: Open-Meteo(ECMWF/GFS/JMA) · RainViewer · NOAA SWPC
   ============================================================ */
(function () {
  'use strict';

  /* ---------------- 상수 ---------------- */

  var KT = 1.94384; // 1 m/s = 1.94384 kt
  var API = 'https://api.open-meteo.com/v1/forecast';
  var GEO = 'https://geocoding-api.open-meteo.com/v1/search';
  var KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
  var RV_URL = 'https://api.rainviewer.com/public/weather-maps.json';
  var REVERSE_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
  var FAV_KEY = 'wx.favs.v1';
  var LAST_KEY = 'wx.lastLoc.v1';
  var AUTO_KEY = 'wx.autoGps.v1';
  var DEFAULT_FAVS = [
    { name: '진주(초전·하대동)', lat: 35.1802, lon: 128.1076 },
    { name: '사천/삼천포', lat: 34.9370, lon: 128.0710 },
    { name: '남해', lat: 34.8375, lon: 127.8925 }
  ];

  var VARS = [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'dew_point_2m',
    'precipitation', 'precipitation_probability', 'weather_code',
    'cloud_cover', 'cloud_cover_low', 'visibility',
    'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
    'wind_speed_80m', 'wind_speed_120m', 'wind_direction_80m', 'wind_direction_120m'
  ];

  var PRESETS = {
    jinju:   { name: '진주(초전·하대동)', lat: 35.1802, lon: 128.1076 },
    sacheon: { name: '사천/삼천포', lat: 34.9370, lon: 128.0710 },
    namhae:  { name: '남해', lat: 34.8375, lon: 127.8925 },
    sancheon:{ name: '산청', lat: 35.4150, lon: 127.8730 },
    seoul:   { name: '서울', lat: 37.5665, lon: 126.9780 }
  };

  var MODELS = [
    { key: 'ecmwf', api: 'ecmwf_ifs025', label: 'ECMWF', sub: '유럽 9km' },
    { key: 'gfs',   api: 'gfs_seamless', label: 'GFS',   sub: '미국 NOAA' },
    { key: 'jma',   api: 'jma_msm',      label: 'JMA',   sub: '일본 5km' }
  ];

  var WMO = {
    0: ['맑음', '☀️', '🌙'], 1: ['대체로 맑음', '🌤️', '🌙'], 2: ['부분 흐림', '⛅', '☁️'], 3: ['흐림', '☁️', '☁️'],
    45: ['안개', '🌫️', '🌫️'], 48: ['짙은 안개', '🌫️', '🌫️'],
    51: ['약한 이슬비', '🌦️', '🌦️'], 53: ['이슬비', '🌦️', '🌦️'], 55: ['강한 이슬비', '🌧️', '🌧️'],
    56: ['어는 이슬비', '🌧️', '🌧️'], 57: ['강한 어는 이슬비', '🌧️', '🌧️'],
    61: ['약한 비', '🌦️', '🌧️'], 63: ['비', '🌧️', '🌧️'], 65: ['강한 비', '🌧️', '🌧️'],
    66: ['어는 비', '🌧️', '🌧️'], 67: ['강한 어는 비', '🌧️', '🌧️'],
    71: ['약한 눈', '🌨️', '🌨️'], 73: ['눈', '🌨️', '🌨️'], 75: ['강한 눈', '❄️', '❄️'],
    77: ['눈알갱이', '🌨️', '🌨️'],
    80: ['약한 소나기', '🌦️', '🌦️'], 81: ['소나기', '🌧️', '🌧️'], 82: ['강한 소나기', '🌧️', '🌧️'],
    85: ['소낙눈', '🌨️', '🌨️'], 86: ['강한 소낙눈', '❄️', '❄️'],
    95: ['뇌우', '⛈️', '⛈️'], 96: ['뇌우·우박', '⛈️', '⛈️'], 99: ['강한 뇌우·우박', '⛈️', '⛈️']
  };
  var THUNDER = [95, 96, 99];
  var DIR16 = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동',
               '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
  var WD = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------------- 상태 ---------------- */

  var state = {
    locId: 'jinju',
    name: PRESETS.jinju.name,
    lat: PRESETS.jinju.lat,
    lon: PRESETS.jinju.lon,
    series: [],          // 72시간 병합 시계열
    current: null,       // current + daily
    kp: null,            // {value, timeTag}
    kpError: false,
    dayFilter: null,     // 'YYYY-MM-DD' or 'all'
    selIdx: 0,
    radar: null,         // {host, frames[]}
    radarIdx: 0,
    radarTimer: null,
    map: null,
    marker: null,
    radarLayer: null,
    favs: [],
    favEdit: false,
    failures: [],
    loading: false
  };

  /* ---------------- 작은 도우미 ---------------- */

  function q(id) { return document.getElementById(id); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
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
  function windText(v) {
    if (v == null) return '—';
    return num(v, 1) + ' m/s (' + ktOf(v) + ' kt)';
  }
  function windLv(v) {
    if (v == null) return 'wx-dimv';
    if (v < 3) return 'wx-wind-lv-0';
    if (v < 6) return 'wx-wind-lv-1';
    if (v < 8) return 'wx-wind-lv-2';
    if (v < 11) return 'wx-wind-lv-3';
    return 'wx-wind-lv-4';
  }
  function dirText(deg) {
    if (deg == null) return '—';
    var i = Math.round(((deg % 360) / 22.5)) % 16;
    return DIR16[i] + ' ' + Math.round(deg) + '°';
  }
  function parseHour(s) {
    // '2026-12-17T23:00'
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

  function kstStamp(utcIso) {
    // '2026-12-17T09:00:00' (UTC) -> '12/17 18:00 KST'
    try {
      var d = new Date(utcIso.indexOf('Z') >= 0 ? utcIso : utcIso + 'Z');
      var p = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(d);
      var o = {};
      p.forEach(function (x) { o[x.type] = x.value; });
      return o.month + '/' + o.day + ' ' + o.hour + ':' + o.minute + ' KST';
    } catch (e) { return utcIso; }
  }

  /* ---------------- 데이터 요청 ---------------- */

  function fetchJSON(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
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

  function fetchModel(model) {
    var params = new URLSearchParams();
    params.set('latitude', state.lat);
    params.set('longitude', state.lon);
    params.set('hourly', VARS.join(','));
    params.set('models', model.api);
    params.set('timezone', 'Asia/Seoul');
    params.set('wind_speed_unit', 'ms');
    params.set('forecast_days', '4');
    return fetchJSON(API + '?' + params.toString()).then(function (json) {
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
    params.set('models', 'ecmwf_ifs025');
    params.set('timezone', 'Asia/Seoul');
    params.set('wind_speed_unit', 'ms');
    params.set('forecast_days', '4');
    return fetchJSON(API + '?' + params.toString());
  }

  function loadKp() {
    return fetchJSON(KP_URL).then(function (arr) {
      if (!Array.isArray(arr) || !arr.length) throw new Error('empty');
      var last = arr[arr.length - 1];
      var v = Number(last.Kp);
      if (isNaN(v)) throw new Error('bad kp');
      state.kp = { value: v, timeTag: last.time_tag };
    }).catch(function () {
      state.kp = null;
      state.kpError = true;
    });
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

  function merge(hourItem) {
    var e = hourItem.ecmwf || {};
    var g = hourItem.gfs || {};
    var j = hourItem.jma || {};
    var all = firstNonNull(hourItem.ecmwf, hourItem.gfs, hourItem.jma) || {};

    var gustE = (e.wind_gusts_10m != null) ? e.wind_gusts_10m : null;
    var gustG = (g.wind_gusts_10m != null) ? g.wind_gusts_10m : null;
    var gustMax = (gustE == null && gustG == null) ? null : Math.max(
      gustE == null ? -Infinity : gustE,
      gustG == null ? -Infinity : gustG
    );

    var w80 = null, w80src = '—', w120 = null, w120src = '—';
    if (e.wind_speed_80m != null) { w80 = e.wind_speed_80m; w80src = 'ECMWF'; }
    else if (g.wind_speed_80m != null) { w80 = g.wind_speed_80m; w80src = 'GFS'; }
    if (e.wind_speed_120m != null) { w120 = e.wind_speed_120m; w120src = 'ECMWF'; }
    else if (g.wind_speed_120m != null) { w120 = g.wind_speed_120m; w120src = 'GFS'; }

    var vis = (g.visibility != null) ? g.visibility : null; // m
    var visSrc = vis != null ? 'GFS' : '—';

    var temp = firstNonNull(e.temperature_2m, g.temperature_2m, j.temperature_2m);
    var dew = firstNonNull(e.dew_point_2m, g.dew_point_2m, j.dew_point_2m);

    var sun = daySun(hourItem.date) || { sunrise: '07:30', sunset: '17:20' };
    var hhmm = pad2(hourItem.hh) + ':00';
    var isDay = hhmm >= sun.sunrise && hhmm < sun.sunset;

    return {
      temp: temp,
      tempMax: all.temperature_2m,
      feels: firstNonNull(e.apparent_temperature, g.apparent_temperature),
      dew: dew,
      dewDiff: (temp != null && dew != null) ? (temp - dew) : null,
      rh: firstNonNull(e.relative_humidity_2m, g.relative_humidity_2m, j.relative_humidity_2m),
      precip: firstNonNull(e.precipitation, g.precipitation, j.precipitation),
      pop: firstNonNull(e.precipitation_probability, g.precipitation_probability),
      code: firstNonNull(e.weather_code, g.weather_code, j.weather_code),
      cloud: firstNonNull(e.cloud_cover, g.cloud_cover, j.cloud_cover),
      cloudLow: firstNonNull(e.cloud_cover_low, g.cloud_cover_low, j.cloud_cover_low),
      vis: vis,
      visSrc: visSrc,
      wind: firstNonNull(e.wind_speed_10m, g.wind_speed_10m, j.wind_speed_10m),
      wdir: firstNonNull(e.wind_direction_10m, g.wind_direction_10m, j.wind_direction_10m),
      gustE: gustE,
      gustG: gustG,
      gustMax: (gustMax === -Infinity) ? null : gustMax,
      w80: w80, w80src: w80src,
      w120: w120, w120src: w120src,
      wdir80: firstNonNull(e.wind_direction_80m, g.wind_direction_80m),
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      isDay: isDay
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
        ecmwf: (maps.ecmwf || {})[t] || null,
        gfs: (maps.gfs || {})[t] || null,
        jma: (maps.jma || {})[t] || null
      };
      item.merged = merge(item);
      out.push(item);
    }
    return out;
  }

  /* ---------------- 비행 판정 ---------------- */

  function judge(item) {
    var m = item.merged;
    var reasons = [];
    var level = 'good';
    var add = function (lvl, ico, txt) {
      reasons.push({ lvl: lvl, ico: ico, txt: txt });
      if (lvl === 'bad') level = 'bad';
      else if (lvl === 'warn' && level !== 'bad') level = 'warn';
    };

    if (!m.isDay) {
      add('bad', '🌙', '야간 (' + m.sunset + '~' + m.sunrise + ') — 육안 시야 확보 불가. 야간 비행은 사전 승인·조명 장치가 필요합니다.');
    }
    if (m.gustMax != null && m.gustMax >= 11) {
      add('bad', '💨', '돌풍 ' + windText(m.gustMax) + ' — DJI Air 3 내풍 한계 12 m/s에 너무 가깝습니다.');
    }
    if (m.precip != null && m.precip > 0) {
      add('bad', '🌧️', '강수 ' + num(m.precip, 1) + 'mm — 소비자용 드론은 방수가 되지 않습니다.');
    }
    if (m.code != null && THUNDER.indexOf(m.code) >= 0) {
      add('bad', '⛈️', '뇌우 코드(' + m.code + ') — 즉시 비행 중단 대상입니다.');
    }

    if (m.gustMax != null && m.gustMax >= 8 && m.gustMax < 11) {
      add('warn', '💨', '돌풍 ' + windText(m.gustMax) + ' — 8 m/s 이상이면 기체가 밀리고 짐벌이 흔들립니다.');
    }
    if (m.w120 != null && m.w120 >= 10) {
      add('warn', '📈', '고도 120m 풍속 ' + windText(m.w120) + ' — 상층 바람이 더 강합니다.');
    }
    if (m.vis != null && m.vis < 5000) {
      add('warn', '👁️', '가시거리 ' + num(m.vis / 1000, 1) + 'km — 육안 가시권(VLOS) 5km 미만입니다.');
    }
    if (m.dewDiff != null && m.dewDiff < 3) {
      add('warn', '🌫️', '기온-이슬점 차 ' + num(m.dewDiff, 1) + '℃ — 안개·렌즈 결로 주의.');
    }
    if (m.temp != null && m.temp <= 5) {
      add('warn', '🔋', '기온 ' + num(m.temp, 1) + '℃ — 배터리를 10℃ 이상으로 예열하세요.');
    }
    if (state.kp && state.kp.value >= 5) {
      add('warn', '🧭', 'Kp ' + num(state.kp.value, 1) + ' — 지자기 활동 주의(GPS 오차·컴퍼스 흔들림 가능).');
    }

    if (!reasons.length) add('ok', '✅', '제한 요소가 없습니다. 이륙 전 프로펠러·배터리만 확인하세요.');

    return { level: level, reasons: reasons };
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

  function findBestWindow(limit) {
    var n = Math.min(limit || 48, state.series.length);
    var runs = [];
    var cur = null;
    for (var i = 0; i < n; i++) {
      var it = state.series[i];
      var v = it.verdict ? it.verdict.level : judge(it).level;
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

  /* ---------------- 렌더: 현재 요약 ---------------- */

  function renderNow() {
    var cur = state.current && state.current.current;
    var now = kstNow();
    var today = (state.current && state.current.daily && state.current.daily.time) ? state.current.daily.time[0] : now.date;
    var sunrise = (state.current && state.current.daily && state.current.daily.sunrise[0]) ?
      state.current.daily.sunrise[0].slice(11, 16) : '07:30';
    var sunset = (state.current && state.current.daily && state.current.daily.sunset[0]) ?
      state.current.daily.sunset[0].slice(11, 16) : '17:20';

    if (!cur) {
      // 폴백: ECMWF 시간별 첫 지점
      var first = state.series[0];
      if (first) {
        var m = first.merged;
        var fallbackDay = (pad2(now.hh) + ':00') >= sunrise && (pad2(now.hh) + ':00') < sunset;
        var code0 = m.code != null ? m.code : 0;
        var w0 = WMO[code0] || ['—', '❔', '❔'];
        setText('cur-temp', num(m.temp, 1) + '°');
        setText('cur-weather', w0[0]);
        setText('cur-icon', fallbackDay ? w0[1] : w0[2]);
        setText('cur-feels', m.feels != null ? num(m.feels, 1) + '℃' : '—');
        setWindStat('cur-wind', m.wind);
        setWindStat('cur-gust', m.gustMax);
        setText('cur-dir', dirText(m.wdir));
        setText('cur-hum', m.rh != null ? Math.round(m.rh) + '%' : '—');
        setText('cur-precip', m.precip != null ? num(m.precip, 1) + 'mm' : '—');
        setText('cur-cloud', m.cloud != null ? Math.round(m.cloud) + '%' : '—');
        setText('cur-time', dateShort(today) + ' ' + pad2(now.hh) + ':' + pad2(now.mm) + ' KST · 모델 시간값');
        setText('cur-place', state.name);
        return;
      }
      return;
    }

    var isDay = Number(cur.is_day) === 1;
    var code = cur.weather_code != null ? cur.weather_code : 0;
    var w = WMO[code] || ['—', '❔', '❔'];
    setText('cur-temp', num(cur.temperature_2m, 1) + '°');
    setText('cur-weather', w[0]);
    setText('cur-icon', isDay ? w[1] : w[2]);
    setText('cur-feels', cur.apparent_temperature != null ? num(cur.apparent_temperature, 1) + '℃' : '—');
    setText('cur-hum', cur.relative_humidity_2m != null ? Math.round(cur.relative_humidity_2m) + '%' : '—');
    setText('cur-precip', num(cur.precipitation, 2) + 'mm');
    setWindStat('cur-wind', cur.wind_speed_10m);
    setWindStat('cur-gust', cur.wind_gusts_10m);
    setText('cur-dir', dirText(cur.wind_direction_10m));
    setText('cur-cloud', cur.cloud_cover != null ? Math.round(cur.cloud_cover) + '%' : '—');
    setText('cur-place', state.name);

    var riseTxt = isDay ? ('일몰 ' + sunset) : ('일출 ' + sunrise);
    setText('cur-time', dateShort(today) + ' ' + (cur.time || '').slice(11, 16) + ' KST · ECMWF · ' + riseTxt);
  }

  function setText(id, txt) {
    var el = q(id);
    if (el) el.textContent = txt;
  }
  function setWindStat(id, v) {
    var el = q(id);
    if (!el) return;
    if (v == null) { el.textContent = '—'; return; }
    el.innerHTML = '<span class="' + windLv(v) + '">' + num(v, 1) + ' m/s</span>' +
      '<span class="kt">' + ktOf(v) + ' kt</span>';
  }

  /* ---------------- 렌더: 3모델 비교 표 ---------------- */

  function renderDayFilter() {
    var el = q('cmp-days');
    if (!el) return;
    var dates = [];
    state.series.forEach(function (s) { if (dates.indexOf(s.date) < 0) dates.push(s.date); });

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
      var nm = names[i];
      var label = nm ? (nm + ' <em>' + dateMini(d) + '</em>') : dateMini(d);
      html += '<button type="button" data-day="' + d + '"' +
        (state.dayFilter === d ? ' class="is-active"' : '') + '>' + label + '</button>';
    });
    html += '<button type="button" data-day="all"' +
      (state.dayFilter === 'all' ? ' class="is-active"' : '') + '>전체 72h</button>';
    el.innerHTML = html;

    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        state.dayFilter = b.getAttribute('data-day');
        renderDayFilter();
        renderTable();
      });
    });
  }



  function renderTable() {
    var table = q('cmp-table');
    if (!table) return;
    var thead = table.querySelector('thead');
    var tbody = table.querySelector('tbody');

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
    var head = '<tr class="dayrow"><th class="sticky" scope="col">모델 · 항목</th>';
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

    /* --- 본문 --- */
    var body = '';
    var metrics = [
      {
        key: 'temp', label: '기온', unit: '°C', cell: function (h) {
          if (h.temperature_2m == null) return null;
          return { title: num(h.temperature_2m, 1) + '°C', html: '<span class="v">' + num(h.temperature_2m, 1) + '</span><span class="u">°C</span>' };
        }
      },
      {
        key: 'code', label: '날씨', unit: '', cell: function (h) {
          if (h.weather_code == null) return null;
          var w = WMO[h.weather_code] || ['—', '❔', '❔'];
          return { title: w[0] + ' (' + h.weather_code + ')', html: '<span class="v wx-wxcode">' + w[1] + '</span><span class="u">' + esc(w[0]) + '</span>' };
        }
      },
      {
        key: 'precip', label: '강수', unit: 'mm · %', cell: function (h) {
          if (h.precipitation == null && h.precipitation_probability == null) return null;
          var mm = h.precipitation == null ? '—' : num(h.precipitation, 1);
          var pp = h.precipitation_probability == null ? '—' : Math.round(h.precipitation_probability) + '%';
          var cls = (h.precipitation != null && h.precipitation > 0) ? 'wx-rain' : 'wx-dimv';
          return { title: mm + 'mm · ' + pp, html: '<span class="v ' + cls + '">' + mm + '</span><span class="u">' + pp + '</span>' };
        }
      },
      {
        key: 'wind', label: '풍속', unit: 'm/s · kt', cell: function (h) {
          if (h.wind_speed_10m == null) return null;
          return { html: '<span class="v ' + windLv(h.wind_speed_10m) + '">' + num(h.wind_speed_10m, 1) +
            '</span><span class="u">' + ktOf(h.wind_speed_10m) + ' kt</span>', title: windText(h.wind_speed_10m) };
        }
      },
      {
        key: 'gust', label: '돌풍', unit: 'm/s · kt', cell: function (h) {
          if (h.wind_gusts_10m == null) return null;
          return { html: '<span class="v ' + windLv(h.wind_gusts_10m) + '">' + num(h.wind_gusts_10m, 1) +
            '</span><span class="u">' + ktOf(h.wind_gusts_10m) + ' kt</span>', title: windText(h.wind_gusts_10m) };
        }
      }
    ];

    MODELS.forEach(function (model) {
      metrics.forEach(function (met, ri) {
        var trCls = ['m-' + model.key];
        if (ri === 0) trCls.push('group-start');
        body += '<tr class="' + trCls.join(' ') + '"><th class="rowhead" scope="row">' +
          '<span class="dot"></span>' + model.label + ' · ' + met.label +
          (met.unit ? '<span class="u">' + met.unit + '</span>' : '') + '</th>';
        rows.forEach(function (r, i) {
          var h = r[model.key];
          var extra = [];
          if (i > 0 && rows[i - 1].date !== r.date) extra.push('day-start');
          if (r.time === nowKey) extra.push('now-cell');
          var res = h ? met.cell(h) : null;
          if (!res) {
            extra.push('empty');
            body += '<td class="' + extra.join(' ') + '">—</td>';
          } else {
            body += '<td class="' + extra.join(' ') + '" title="' + esc(res.title || '') + '">' + res.html + '</td>';
          }
        });
        body += '</tr>';
      });
    });

    tbody.innerHTML = body;

    var cnt = rows.length;
    setText('cmp-status', dateShort(rows[0].date) + (rows[0].date === rows[cnt - 1].date ? '' : ' ~ ' + dateMini(rows[cnt - 1].date)) +
      ' · ' + cnt + '시간 · 1시간 간격');
  }

  /* ---------------- 렌더: 드론 탭 ---------------- */

  function selectedItem() {
    if (!state.series.length) return null;
    var i = Math.max(0, Math.min(state.selIdx, state.series.length - 1));
    return state.series[i];
  }

  function renderVerdict(item) {
    var v = item.verdict;
    var card = q('verdict-card');
    card.setAttribute('data-level', v.level);
    setText('verdict-badge', verdictEmoji(v.level));
    setText('verdict-level', verdictLabel(v.level));
    setText('verdict-when', dateShort(item.date) + ' ' + hourRangeLabel(item) + ' · ' +
      (item.merged.isDay ? '주간' : '야간'));

    var wEl = q('verdict-wind');
    var m = item.merged;
    if (m.wind == null && m.gustMax == null) {
      wEl.innerHTML = '—';
    } else {
      wEl.innerHTML =
        '<b>10m ' + num(m.wind, 1) + ' m/s · ' + ktOf(m.wind) + ' kt</b>' +
        '<b>돌풍 ' + num(m.gustMax, 1) + ' m/s · ' + ktOf(m.gustMax) + ' kt</b>';
    }

    var reasonsHtml = '';
    v.reasons.forEach(function (r) {
      reasonsHtml += '<li class="is-' + r.lvl + '"><span class="r-ico">' + r.ico + '</span><span>' + esc(r.txt) + '</span></li>';
    });
    q('verdict-reasons').innerHTML = reasonsHtml;

    var best = findBestWindow(48);
    var bestEl = q('verdict-best');
    if (best) {
      var s = state.series[best.start];
      var e = state.series[best.end];
      var span = best.end - best.start + 1;
      if (best.fallback) {
        bestEl.textContent = '🟢 양호 구간이 없어요. 그래도 가장 나은 때는 ' +
          dateShort(s.date) + ' ' + pad2(s.hh) + ':00 (돌풍 ' + num(s.merged.gustMax, 1) + ' m/s / ' + ktOf(s.merged.gustMax) + ' kt)';
      } else {
        bestEl.textContent = '🌤 가장 잔잔한 비행 창: ' + dateShort(s.date) + ' ' + pad2(s.hh) + ':00 ~ ' +
          dateShort(e.date) + ' ' + pad2(e.hh + 1) + ':00 (' + span + '시간, 최대 돌풍 ' + num(s.merged.gustMax, 1) + ' m/s / ' + ktOf(s.merged.gustMax) + ' kt)';
      }
    } else {
      bestEl.textContent = '';
    }
  }

  function setCard(id, html) {
    var card = q(id);
    if (!card) return;
    var body = card.querySelector('.d-body');
    if (body) body.innerHTML = html;
  }

  function renderCards(item) {
    var m = item.merged;

    /* 1. 지상 10m 바람 */
    var windHtml =
      '<div class="d-main"><span class="num ' + windLv(m.wind) + '">' + num(m.wind, 1) + '</span>' +
      '<span class="msr">m/s · ' + ktOf(m.wind) + ' kt</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">돌풍 (ECMWF·GFS 최대)</span><span class="v">' + num(m.gustMax, 1) +
      ' m/s<span class="kt">' + ktOf(m.gustMax) + ' kt</span></span></div>' +
      '<div class="d-row"><span class="k">풍향</span><span class="v">' + esc(dirText(m.wdir)) + '</span></div>' +
      (m.gustE != null && m.gustG != null ? '<div class="d-row"><span class="k">모델별 돌풍</span><span class="v">ECMWF ' +
        num(m.gustE, 1) + ' · GFS ' + num(m.gustG, 1) + '<span class="kt">m/s</span></span></div>' : '') +
      '</div>' +
      '<span class="d-tag ' + (m.wind != null && m.wind >= 8 ? 'bad' : m.wind != null && m.wind >= 5 ? 'warn' : 'ok') + '">' +
      '지속풍 ' + num(m.wind, 1) + ' m/s (' + ktOf(m.wind) + ' kt)</span>';
    setCard('dc-wind', windHtml);

    /* 2. 고도별 바람 */
    var altItems = [
      { label: '10m', v: m.wind, src: 'ECMWF' },
      { label: '80m', v: m.w80, src: m.w80src },
      { label: '120m', v: m.w120, src: m.w120src }
    ];
    var altHtml = '';
    var maxV = 15;
    altItems.forEach(function (a) {
      var pct = a.v == null ? 0 : Math.max(3, Math.min(100, (a.v / maxV) * 100));
      altHtml += '<div class="d-alt-row">' +
        '<span class="h">' + a.label + '</span>' +
        '<span class="bar"><i style="width:' + pct.toFixed(0) + '%"></i></span>' +
        '<span class="val ' + windLv(a.v) + '">' + num(a.v, 1) + '<em>m/s · ' + ktOf(a.v) + ' kt</em></span>' +
        '</div>';
    });
    altHtml += '<p class="d-src">고도풍 출처 — 80m: ' + m.w80src + ' / 120m: ' + m.w120src +
      ' (JMA MSM은 고도풍 미제공)</p>';
    setCard('dc-alt', altHtml);

    /* 3. 강수 */
    var rainHtml =
      '<div class="d-main"><span class="num ' + (m.precip > 0 ? 'wx-rain' : '') + '">' + num(m.precip, 1) + '</span>' +
      '<span class="msr">mm / 1시간</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">강수확률</span><span class="v">' + (m.pop == null ? '—' : Math.round(m.pop) + '%') + '</span></div>' +
      '<div class="d-row"><span class="k">날씨 상태</span><span class="v">' + esc((WMO[m.code] || ['—'])[0]) + '</span></div>' +
      '</div>' +
      '<span class="d-tag ' + (m.precip > 0 ? 'bad' : 'ok') + '">' + (m.precip > 0 ? '강수 중 — 비행 자제' : '지금은 비 없음') + '</span>' +
      '<p class="d-note">소비자용 드론(Air 3)은 방수 미지원 — 눈·비·김서림에 취약합니다.</p>';
    setCard('dc-rain', rainHtml);

    /* 4. 가시거리 · 구름 */
    var visKm = m.vis == null ? null : m.vis / 1000;
    var visHtml =
      '<div class="d-main"><span class="num ' + (visKm != null && visKm < 5 ? 'wx-wind-lv-4' : '') + '">' +
      (visKm == null ? '—' : num(visKm, 1)) + '</span><span class="msr">km 가시거리</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">저층운량</span><span class="v">' + (m.cloudLow == null ? '—' : Math.round(m.cloudLow) + '%') + '</span></div>' +
      '<div class="d-row"><span class="k">총운량</span><span class="v">' + (m.cloud == null ? '—' : Math.round(m.cloud) + '%') + '</span></div>' +
      '</div>' +
      '<span class="d-tag ' + (visKm == null ? 'warn' : visKm < 5 ? 'warn' : 'ok') + '">' +
      (visKm == null ? '시정 미제공' : 'VLOS ' + (visKm < 5 ? '5km 미만 주의' : '충분(5km↑)')) + '</span>' +
      '<p class="d-note">가시거리는 GFS만 제공(' + m.visSrc + ') — 기상청 실황과 함께 보세요. VLOS는 육안으로 기체를 볼 수 있는 거리입니다.</p>';
    setCard('dc-vis', visHtml);

    /* 5. 기온 · 이슬점 */
    var dewHtml =
      '<div class="d-main"><span class="num">' + num(m.temp, 1) + '</span><span class="msr">°C 기온</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">이슬점</span><span class="v">' + num(m.dew, 1) + ' ℃</span></div>' +
      '<div class="d-row"><span class="k">기온-이슬점 차</span><span class="v ' + (m.dewDiff != null && m.dewDiff < 3 ? 'wx-wind-lv-4' : '') + '">' +
      num(m.dewDiff, 1) + ' ℃</span></div>' +
      '</div>' +
      (m.dewDiff != null && m.dewDiff < 3 ? '<span class="d-tag warn">안개·렌즈 결로 주의 (3℃ 미만)</span>' :
        '<span class="d-tag ok">결로 위험 낮음</span>') +
      (m.temp != null && m.temp <= 5 ? '<span class="d-tag warn">배터리 10℃+ 예열 (기온 5℃ 이하)</span>' : '') +
      '<p class="d-note">이슬점에 가까울수록 김서림·안개가 생깁니다. 겨울엔 배터리를 몸에 넣어 데운 뒤 이륙하세요.</p>';
    setCard('dc-temp', dewHtml);

    /* 6. Kp · 일출·일몰 */
    var kp = state.kp;
    var kpHtml =
      '<div class="d-kp"><span class="num ' + (kp ? (kp.value >= 5 ? 'wx-wind-lv-4' : 'wx-wind-lv-0') : '') + '">' +
      (kp ? num(kp.value, 1) : '—') + '</span><span class="msr">Kp 지수</span></div>' +
      '<div class="d-rows">' +
      '<div class="d-row"><span class="k">상태</span><span class="v">' +
      (kp ? (kp.value >= 5 ? '지자기 주의' : '안정 (4 이하)') : '확인 불가') + '</span></div>' +
      '<div class="d-row"><span class="k">관측 시각</span><span class="v">' + (kp && kp.timeTag ? kstStamp(kp.timeTag) : '—') + '</span></div>' +
      '<div class="d-row"><span class="k">일출 / 일몰</span><span class="v">' + m.sunrise + ' / ' + m.sunset + '</span></div>' +
      '<div class="d-row"><span class="k">현재</span><span class="v">' + (m.isDay ? '☀️ 주간 — 비행 가능 시간' : '🌙 야간 — 승인 필요') + '</span></div>' +
      '</div>' +
      '<p class="d-note">Kp 5 이상이면 GPS 오차가 커집니다(3시간 간격 발표). 사천공항 관제권(반경 9.3km) 인접 — 반경 안에서는 비행 전 관제 협의가 필요합니다.</p>';
    setCard('dc-space', kpHtml);
  }

  function renderTimeline() {
    var list = q('tl-list');
    if (!list) return;
    var n = Math.min(48, state.series.length);
    var html = '';
    for (var i = 0; i < n; i++) {
      var it = state.series[i];
      var m = it.merged;
      var v = it.verdict;
      var cls = ['tl-row'];
      if (i === state.selIdx) cls.push('is-selected');
      if (!m.isDay) cls.push('is-night');
      html += '<button type="button" class="' + cls.join(' ') + '" data-idx="' + i + '" data-level="' + v.level + '">' +
        '<span class="tl-time">' + pad2(it.hh) + ':00<span>' + dateMini(it.date) + ' ' + weekday(it.date) + '</span></span>' +
        '<span class="tl-badge">' + verdictEmoji(v.level) + '</span>' +
        '<span class="tl-metrics">' +
        '<span class="m">10m <b class="' + windLv(m.wind) + '">' + num(m.wind, 1) + '</b> m/s · ' + ktOf(m.wind) + ' kt</span>' +
        '<span class="m">돌풍 <b class="' + windLv(m.gustMax) + '">' + num(m.gustMax, 1) + '</b> m/s · ' + ktOf(m.gustMax) + ' kt</span>' +
        '<span class="m">80m <b>' + num(m.w80, 1) + '</b> / 120m <b>' + num(m.w120, 1) + '</b> m/s</span>' +
        '<span class="m">강수 <b>' + num(m.precip, 1) + '</b>mm · 시정 <b>' + (m.vis == null ? '—' : num(m.vis / 1000, 1)) + '</b>km · Δ<b>' + num(m.dewDiff, 1) + '</b>℃</span>' +
        '</span>' +
        '</button>';
    }
    list.innerHTML = html;

    Array.prototype.forEach.call(list.querySelectorAll('.tl-row'), function (row) {
      row.addEventListener('click', function () {
        state.selIdx = Number(row.getAttribute('data-idx'));
        syncSelection();
      });
    });
  }

  function syncSelection() {
    var item = selectedItem();
    if (!item) return;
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

  /* ---------------- 메인 로드 ---------------- */

  function loadAll() {
    if (state.loading) return;
    state.loading = true;
    state.failures = [];
    setText('updated', '불러오는 중…');

    var tasks = [];
    var names = {};
    MODELS.forEach(function (md) {
      names['m_' + md.key] = md.label;
      tasks.push(fetchModel(md).then(function (map) {
        return { kind: 'model', key: md.key, map: map };
      }));
    });
    tasks.push(fetchCurrent().then(function (j) { return { kind: 'current', data: j }; }));

    Promise.all(tasks.map(function (p) {
      return p.then(function (r) { return r; }).catch(function (e) { return { kind: 'error', error: e }; });
    })).then(function (results) {
      var maps = {};
      results.forEach(function (r) {
        if (r && r.kind === 'model') {
          if (r.map && Object.keys(r.map).length) maps[r.key] = r.map;
          else state.failures.push(names['m_' + r.key] + ' 데이터 없음');
        } else if (r && r.kind === 'current') {
          state.current = r.data;
        } else if (r && r.kind === 'error') {
          state.failures.push('기본 예보');
        }
      });

      state.series = buildSeries(maps);
      state.series.forEach(function (it) { it.verdict = judge(it); });

      state.selIdx = 0;
      state.dayFilter = null;

      renderNow();
      renderDayFilter();
      renderTable();
      renderDrone();
      renderFavs();
      updateStamp();
      showFailures();
      setText('cmp-status', state.series.length ?
        (dateShort(state.series[0].date) + ' ~ ' + dateMini(state.series[state.series.length - 1].date) + ' · ' + state.series.length + '시간 · 1시간 간격') : '데이터 없음');

      if (!state.series.length) {
        state.failures.push('3모델 예보');
        showFailures();
      }
      state.loading = false;
      if (state.wantTab === 'drone') setTab('drone');
      return loadKp().then(function () {
        var it = selectedItem();
        if (it) renderCards(it);
      });
    }).catch(function (e) {
      state.loading = false;
      state.failures.push('예보 API');
      showFailures();
      setText('updated', '불러오기 실패');
      if (window.console) console.error('[weather] load failed', e);
    });
  }

  function updateStamp() {
    var now = kstNow();
    setText('updated', dateMini(now.date) + ' ' + pad2(now.hh) + ':' + pad2(now.mm) + ' KST 기준 · ECMWF·GFS·JMA');
  }

  /* ---------------- 레이더 ---------------- */

  function loadRadar() {
    var statusEl = q('radar-status');
    return fetchJSON(RV_URL).then(function (j) {
      var host = j.host || 'https://tilecache.rainviewer.com';
      var frames = [];
      ((j.radar && j.radar.past) || []).forEach(function (f) { frames.push({ time: f.time, path: f.path, kind: 'past' }); });
      ((j.radar && j.radar.nowcast) || []).forEach(function (f) { frames.push({ time: f.time, path: f.path, kind: 'nowcast' }); });
      frames.sort(function (a, b) { return a.time - b.time; });
      state.radar = { host: host, frames: frames };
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
        statusEl.textContent = '과거 ' + past + '장' + (nc ? ' + 예보 ' + nc + '장' : ' (예보 프레임 없음)') + ' · 10분 간격';
      }
    }).catch(function () {
      if (statusEl) statusEl.textContent = '레이더를 불러오지 못했습니다.';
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
    }).setView([state.lat, state.lon], 8);

    window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19
    }).addTo(state.map);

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
        opacity: 0.72, zIndex: 5, tileSize: 256, attribution: 'RainViewer'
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

  /* ---------------- 탭 ---------------- */

  function setTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.wx-tab'), function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var daily = q('panel-daily');
    var drone = q('panel-drone');
    if (daily) { daily.classList.toggle('is-active', name === 'daily'); daily.hidden = name !== 'daily'; }
    if (drone) { drone.classList.toggle('is-active', name === 'drone'); drone.hidden = name !== 'drone'; }

    if (name === 'drone') renderDrone();
    if (name === 'daily' && state.map) {
      setTimeout(function () { state.map.invalidateSize(); }, 60);
    }
  }

  /* ---------------- 즐겨찾기 / 현재위치 ---------------- */

  function loadFavs() {
    try {
      var raw = localStorage.getItem(FAV_KEY);
      if (!raw) return DEFAULT_FAVS.slice();
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return DEFAULT_FAVS.slice();
      return arr.filter(function (f) {
        return f && typeof f.lat === 'number' && typeof f.lon === 'number' && f.name;
      }).slice(0, 8);
    } catch (e) {
      return DEFAULT_FAVS.slice();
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
      return (r && typeof r.lat === 'number' && typeof r.lon === 'number') ? r : null;
    } catch (e) { return null; }
  }

  function readAuto() {
    try { return localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { return false; }
  }

  function writeAuto(on) {
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
    var cb = q('auto-gps');
    if (cb) cb.checked = !!on;
  }

  function currentFavIndex() {
    for (var i = 0; i < state.favs.length; i++) {
      var f = state.favs[i];
      if (Math.abs(f.lat - state.lat) < 0.002 && Math.abs(f.lon - state.lon) < 0.002) return i;
    }
    return -1;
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
    return fetchJSON(url).then(function (j) {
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
    if (btn) btn.textContent = '📍 찾는 중…';

    navigator.geolocation.getCurrentPosition(function (pos) {
      if (btn) btn.textContent = '📍 현재 위치';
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
      if (btn) btn.textContent = '📍 현재 위치';
      if (opts.silent) {
        var last = readLast();
        if (last) setLocation(last.lat, last.lon, last.name, last.id || null);
        else setLocation(PRESETS.jinju.lat, PRESETS.jinju.lon, PRESETS.jinju.name, 'jinju');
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
      state.map.setView([lat, lon], 8);
      state.marker.setLatLng([lat, lon]).bindTooltip(name, { direction: 'top', offset: [0, -6] });
    }
    saveLast();
    renderFavs();
    loadAll();
    loadRadar();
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
    fetchJSON(url).then(function (j) {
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
        });
      });
    }).catch(function () {
      box.innerHTML = '<li><button type="button" disabled>검색에 실패했어요</button></li>';
    });
  }

  /* ---------------- 이벤트 연결 ---------------- */

  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.wx-tab'), function (b) {
      b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
    });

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
        else if (go != null) goFav(Number(go));
      });
    }

    var searchBtn = q('btn-search');
    if (searchBtn) searchBtn.addEventListener('click', doSearch);
    var input = q('loc-search');
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
      });
      input.addEventListener('blur', function () {
        setTimeout(function () { var b = q('search-results'); if (b) b.hidden = true; }, 180);
      });
    }

    var refresh = q('btn-refresh');
    if (refresh) refresh.addEventListener('click', function () { loadAll(); loadRadar(); });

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
  }

  /* ---------------- 진단용 훅 (오류 수집) ---------------- */

  window.__wx = { errors: [], state: state };
  window.addEventListener('error', function (e) {
    window.__wx.errors.push((e.message || 'resource error') + ' @ ' + (e.filename || ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    window.__wx.errors.push('promise: ' + String(r && r.message ? r.message : r));
  });

  /* ---------------- 시작 ---------------- */

  function start() {
    bind();
    state.favs = loadFavs();
    renderFavs();

    var p = null;
    try { p = new URLSearchParams(location.search); } catch (e) { p = null; }
    state.wantTab = p ? p.get('tab') : null;
    var auto = readAuto();
    var cb = q('auto-gps');
    if (cb) cb.checked = auto;

    if (auto) {
      requestGps({ silent: true });
    } else {
      var last = readLast();
      if (last) setLocation(last.lat, last.lon, last.name, last.id || null);
      else { loadAll(); loadRadar(); }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
