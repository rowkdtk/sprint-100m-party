/* ============================================================
   sun-calc.js — V3.4 태양 고도각 계산 (NOAA / Jean Meeus 2-Pass, 순수 ES5)
   · h0: -6° 시민박명 / -0.833° 표준 일출·일몰 / +6° 골든아워
   · 반환 분(min)은 해당 지역 현지 자정(00:00) 기준 분 단위
   · 일출·일몰 '화면 표시'와 judge() 판정 기준은 Open-Meteo 값이 단일 기준(이 모듈은 보조 계산만)
   · 노출: window.WxSunCalc = { calcSolarEvents, getLightBadge }
   ============================================================ */
(function (global) {
  'use strict';

  var DEG2RAD = Math.PI / 180;
  var RAD2DEG = 180 / Math.PI;

  function mod360(deg) {
    var r = deg % 360;
    return r < 0 ? r + 360 : r;
  }

  /* 분 단위 → 0~1439 정규화 (일출·일몰이 자정을 넘는 극단 지역 대비) */
  function normMin(m) {
    return ((m % 1440) + 1440) % 1440;
  }

  /* 표시 시각(minToHhmm)과 같은 분 단위로 맞춰 비교 — 07:07 처럼 반올림 경계가 어긋나지 않게 */
  function roundMin(m) {
    return (typeof m === 'number' && isFinite(m)) ? normMin(Math.round(m)) : null;
  }

  function solarPosAtJd(jd) {
    var T = (jd - 2451545.0) / 36525.0;
    var L0 = mod360(280.46646 + T * (36000.76983 + 0.0003032 * T));
    var M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    var e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    var Mr = M * DEG2RAD;
    var C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
      Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
      Math.sin(3 * Mr) * 0.000289;
    var trueLon = L0 + C;
    var omega = (125.04 - 1934.136 * T) * DEG2RAD;
    var appLon = (trueLon - 0.00569 - 0.00478 * Math.sin(omega)) * DEG2RAD;

    var obliq0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    var obliq = (obliq0 + 0.00256 * Math.cos(omega)) * DEG2RAD;

    var sinDec = Math.sin(obliq) * Math.sin(appLon);
    var dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));

    var y = Math.tan(obliq / 2);
    y = y * y;
    var L0r = L0 * DEG2RAD;
    var eqt = 4 * RAD2DEG * (
      y * Math.sin(2 * L0r) -
      2 * e * Math.sin(Mr) +
      4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * y * y * Math.sin(4 * L0r) -
      1.25 * e * e * Math.sin(2 * Mr)
    );
    return { dec: dec, eqt: eqt };
  }

  function minToHhmm(m) {
    if (typeof m !== 'number' || !isFinite(m)) return null;
    var r = Math.round(m);
    var shift = Math.floor(r / 1440);
    var norm = r - shift * 1440;
    var hh = Math.floor(norm / 60);
    var mm = norm % 60;
    var out = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    if (shift > 0) out += '(+1일)';
    else if (shift < 0) out += '(-1일)';
    return out;
  }

  /* sun-calc.js 전용 로컬 파서 — weather.js의 hhmmToMin과 이름이 겹치지 않게 IIFE 안에 둔다 */
  function hhmmToMin(str) {
    var mt = String(str || '').match(/(\d{1,2}):(\d{2})/);
    if (!mt) return null;
    return Number(mt[1]) * 60 + Number(mt[2]);
  }

  /* dateStr: 'YYYY-MM-DD' (또는 ISO 문자열 앞 10자리)
     lat, lon: 도(°), 동경/북위 +
     tzMin: 현지 UTC 오프셋 분 (예: KST=540, Open-Meteo utc_offset_seconds / 60) — 없으면 540 */
  function calcSolarEvents(dateStr, lat, lon, tzMin) {
    var mt = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!mt || typeof lat !== 'number' || typeof lon !== 'number' || !isFinite(lat) || !isFinite(lon)) {
      return null;
    }
    var y = Number(mt[1]), mo = Number(mt[2]), d = Number(mt[3]);
    var tz = (typeof tzMin === 'number' && isFinite(tzMin)) ? tzMin : 540;
    var jdMidUtc = Date.UTC(y, mo - 1, d, 0, 0, 0) / 86400000 + 2440587.5;
    var jdLocalNoon = jdMidUtc + (720 - tz) / 1440;
    var latRad = lat * DEG2RAD;
    var sinLat = Math.sin(latRad);
    var cosLat = Math.cos(latRad);

    function solveEvent(altDeg, isRise) {
      var sinAlt = Math.sin(altDeg * DEG2RAD);
      var jd = jdLocalNoon;
      var evMin = null;
      // 2-pass: 1차 현지 정오 근사 → 2차 해당 시각 적위·균시차 재보정
      for (var pass = 0; pass < 2; pass++) {
        var pos = solarPosAtJd(jd);
        var denom = cosLat * Math.cos(pos.dec);
        if (Math.abs(denom) < 1e-12) return null;
        var cosH = (sinAlt - sinLat * Math.sin(pos.dec)) / denom;
        // 극지/고위도(백야·극야·태양 고도 미달) — 클램프 금지, null 반환
        if (cosH < -1 || cosH > 1) return null;
        var haDeg = Math.acos(cosH) * RAD2DEG;
        var noonMin = 720 - 4 * lon - pos.eqt + tz;
        evMin = isRise ? (noonMin - 4 * haDeg) : (noonMin + 4 * haDeg);
        jd = jdMidUtc + (evMin - tz) / 1440;
      }
      return evMin;
    }

    var dawnMin = solveEvent(-6, true);
    var sunriseMin = solveEvent(-0.833, true);
    var goldAmEndMin = solveEvent(6, true);
    var goldPmStartMin = solveEvent(6, false);
    var sunsetMin = solveEvent(-0.833, false);
    var duskMin = solveEvent(-6, false);

    return {
      date: mt[1] + '-' + mt[2] + '-' + mt[3],
      tzMin: tz,
      dawnMin: dawnMin,               dawn: minToHhmm(dawnMin),
      sunriseMin: sunriseMin,         sunrise: minToHhmm(sunriseMin),
      goldAmEndMin: goldAmEndMin,     goldAmEnd: minToHhmm(goldAmEndMin),
      goldPmStartMin: goldPmStartMin, goldPmStart: minToHhmm(goldPmStartMin),
      sunsetMin: sunsetMin,           sunset: minToHhmm(sunsetMin),
      duskMin: duskMin,               dusk: minToHhmm(duskMin)
    };
  }

  /* 슬라이더 선택 시각의 빛 상태 보조 태그 (판정 완화 없음 — judge()는 그대로)
     sunOm: Open-Meteo 기준 { sunrise: 'HH:MM', sunset: 'HH:MM' }
     · 야간(judge='bad') 구간의 시민박명은 경고 톤(is-twilight), 절대 긍정 톤 아님
     · 주간 골든아워만 is-gold / 흐림 80% 이상은 is-gold-dim */
  function getLightBadge(checkHhmm, sunOm, solar, cloudPct) {
    if (!solar) return null;
    var curMin = hhmmToMin(checkHhmm);
    if (curMin == null) return null;
    var srMin = (sunOm && sunOm.sunrise) ? hhmmToMin(sunOm.sunrise) : roundMin(solar.sunriseMin);
    var ssMin = (sunOm && sunOm.sunset) ? hhmmToMin(sunOm.sunset) : roundMin(solar.sunsetMin);
    if (srMin == null || ssMin == null) return null;

    // 야간 구간(judge='bad'): 시민박명이어도 야간 비행금지 명시
    if (curMin < srMin || curMin >= ssMin) {
      var dawnMin = roundMin(solar.dawnMin);
      var duskMin = roundMin(solar.duskMin);
      var inAmTw = dawnMin != null && dawnMin < srMin && curMin >= dawnMin && curMin < srMin;
      var inPmTw = duskMin != null && duskMin > ssMin && curMin >= ssMin && curMin <= duskMin;
      if (inAmTw || inPmTw) {
        return { cls: 'is-twilight', text: '시민박명 · 야간 비행금지' };
      }
      return null;
    }

    // 주간 구간(일출 ≤ curMin < 일몰): 일출~+6° 또는 +6°~일몰
    var goldAmEndMin = roundMin(solar.goldAmEndMin);
    var goldPmStartMin = roundMin(solar.goldPmStartMin);
    var inGoldAm = goldAmEndMin != null && goldAmEndMin >= srMin && curMin >= srMin && curMin <= goldAmEndMin;
    var inGoldPm = goldPmStartMin != null && goldPmStartMin <= ssMin && curMin >= goldPmStartMin && curMin < ssMin;
    if (inGoldAm || inGoldPm) {
      if (typeof cloudPct === 'number' && isFinite(cloudPct) && cloudPct >= 80) {
        return { cls: 'is-gold-dim', text: '골든아워 (흐림 ' + Math.round(cloudPct) + '%)' };
      }
      return { cls: 'is-gold', text: '✨ 골든아워' };
    }
    return null;
  }

  global.WxSunCalc = {
    calcSolarEvents: calcSolarEvents,
    getLightBadge: getLightBadge
  };
})(window);
