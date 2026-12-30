/* ============================================================
   weather-sw.js — weather.html PWA 서비스 워커
   • 캐시 범위: weather.html + 날씨 앱 껍데기(css/weather.css, js/weather.js,
     weather-manifest.json, icons/wx-*.png)만. 같은 사이트의 다른 게임 페이지는
     서비스 워커가 관여하지 않습니다.
   • 외부 API(Open-Meteo·기상청 apis.data.go.kr·RainViewer·NOAA·지도 타일 등)는 절대 가로채지 않습니다.
   ============================================================ */
'use strict';

var CACHE = 'wx-shell-v3.4';

/* 데이터·타일·CDN — 이 서비스 워커가 절대 가로채지도, 캐시하지도 않는 호스트.
   (레이더·타일이 옛 이미지로 고정되거나 API 응답이 캐시되는 사고를 막기 위해 명시한다) */
var BYPASS_HOSTS = [
  'api.open-meteo.com',
  'air-quality-api.open-meteo.com',
  'geocoding-api.open-meteo.com',
  'apis.data.go.kr',          /* 기상청(KMA) 단기예보 — BYOK 키의 실황·예보 응답은 캐시하지 않는다 */
  'api.rainviewer.com',
  'tilecache.rainviewer.com',
  'services.swpc.noaa.gov',
  'server.arcgisonline.com',
  'tile.openstreetmap.org',
  'unpkg.com',
  'api.bigdatacloud.net'
];

function isWeatherUrl(url) {
  if (url.origin !== self.location.origin) return false;
  var p = url.pathname;
  if (p.indexOf('/sprint-100m-party/') !== 0) return false;
  // V3.1: 서비스 워커 스스로(weather-sw.js)는 가로채지 않는다 — 새 워커 스크립트 갱신을 막지 않게
  return /\/weather\.html$/.test(p) ||
    /\/weather-manifest\.json$/.test(p) ||
    /\/css\/weather\.css$/.test(p) ||
    /\/js\/weather\.js$/.test(p) ||
    /\/js\/sun-calc\.js$/.test(p) ||
    /\/icons\/wx-\d+\.png$/.test(p);
}

/* 실제 요청 주소와 같은 모양으로 적는다 — weather.html은 css/weather.css?v=…,
   js/weather.js?v=… 로 부르므로, 쿼리 없는 주소를 넣으면 install 캐시가 빈손이 된다. */
var SHELL = [
  './weather.html',
  './weather-manifest.json',
  './css/weather.css?v=v3.4',
  './js/sun-calc.js?v=v3.4',
  './js/weather.js?v=v3.4',
  './icons/wx-180.png',
  './icons/wx-192.png',
  './icons/wx-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 한 파일이 없어도 설치가 통째로 실패하지 않도록 개별 add
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 1) 외부 호스트(기상 API·레이더·지도 타일·CDN)는 무조건 통과 — 캐시 저장도 하지 않는다.
  if (url.origin !== self.location.origin) return;
  if (BYPASS_HOSTS.indexOf(url.hostname) >= 0) return;
  // 2) 날씨 앱 밖(같은 사이트의 다른 게임 페이지 등)도 그대로 통과시킨다.
  if (!isWeatherUrl(url)) return;

  // weather.html 문서는 네트워크 우선 — 최신본을 보여주고, 끊겼을 때만 캐시로 폴백.
  // V3.1: ?v=·utm 등 쿼리가 붙은 주소로 들어와도 캐시 키는 쿼리 없는 './weather.html' 하나로 정규화한다.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./weather.html', copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('./weather.html').then(function (hit) {
          return hit || caches.match(req, { ignoreSearch: true });
        });
      })
    );
    return;
  }

  // 정적 자산: 같은 URL 캐시가 있으면 즉시 주고 뒤에서 갱신(stale-while-revalidate).
  // ?v= 같은 쿼리가 바뀐 새 주소는 캐시에 없으므로 네트워크에서 새 파일을 받는다
  // (배포 직후 옛 JS/CSS가 계속 나오는 문제 방지). 오프라인일 때만 쿼리를 무시한 캐시로 폴백.
  event.respondWith(
    caches.match(req).then(function (exact) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () {
        return exact || caches.match(req, { ignoreSearch: true });
      });
      return exact || net;
    })
  );
});
