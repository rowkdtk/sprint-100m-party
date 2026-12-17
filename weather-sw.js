/* ============================================================
   weather-sw.js — weather.html PWA 서비스 워커
   • 캐시 범위: weather.html + 날씨 앱 껍데기(css/weather.css, js/weather.js,
     weather-manifest.json, icons/wx-*.png)만. 같은 사이트의 다른 게임 페이지는
     서비스 워커가 관여하지 않습니다.
   • 외부 API(Open-Meteo·RainViewer·NOAA·지도 타일 등)는 절대 가로채지 않습니다.
   ============================================================ */
'use strict';

var CACHE = 'wx-shell-v2.5';

function isWeatherUrl(url) {
  if (url.origin !== self.location.origin) return false;
  var p = url.pathname;
  if (p.indexOf('/sprint-100m-party/') !== 0) return false;
  return /\/weather\.html$/.test(p) ||
    /\/weather-sw\.js$/.test(p) ||
    /\/weather-manifest\.json$/.test(p) ||
    /\/css\/weather\.css$/.test(p) ||
    /\/js\/weather\.js$/.test(p) ||
    /\/icons\/wx-\d+\.png$/.test(p);
}

var SHELL = [
  './weather.html',
  './weather-manifest.json',
  './css/weather.css',
  './js/weather.js',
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

  // 날씨 앱 밖(다른 페이지·외부 API·타일·CDN)은 그대로 네트워크로 통과시킨다.
  if (!isWeatherUrl(url)) return;

  // weather.html 문서는 네트워크 우선 — 최신본을 보여주고, 끊겼을 때만 캐시로 폴백.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (hit) {
          return hit || caches.match('./weather.html');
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
