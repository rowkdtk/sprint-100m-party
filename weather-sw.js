/* ============================================================
   weather-sw.js — weather.html PWA 서비스 워커
   앱 껍데기(HTML/CSS/JS/manifest/icons)만 캐시합니다.
   외부 API(Open-Meteo·RainViewer·NOAA·지도 타일 등)는 절대 가로채지 않습니다.
   ============================================================ */
'use strict';

var CACHE = 'wx-shell-v2.1';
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

function isShellAsset(url) {
  return /\.(?:css|js|png|json)$/i.test(url.pathname) &&
    url.pathname.indexOf('/sprint-100m-party/') === 0;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 외부 출처(API·타일·CDN)는 서비스 워커가 손대지 않고 그대로 네트워크로 통과시킨다.
  if (url.origin !== self.location.origin) return;

  // 앱 범위 밖 경로도 통과(다른 게임 페이지 등)
  if (url.pathname.indexOf('/sprint-100m-party/') !== 0) return;

  // 문서(HTML)는 네트워크 우선 — 최신본을 보여주고, 끊겼을 때만 캐시로 폴백.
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

  if (!isShellAsset(url)) return;

  // 정적 자산은 캐시 우선 + 뒤에서 조용히 갱신(stale-while-revalidate).
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
