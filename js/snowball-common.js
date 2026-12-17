/*
 * snowball-common.js — ❄️ 눈싸움 서바이벌 공통 상수·도우미
 * 두 화면(snowball.html 전광판 / snowball-play.html 폰)이 함께 씁니다.
 * 여기 숫자만 바꾸면 게임 규칙이 바뀝니다.
 */
(function () {
  'use strict';

  window.SNOW = window.SNOW || {};
  var S = window.SNOW;

  S.VERSION = '20261217s1';

  /* ---------- 게임 규칙 ---------- */
  S.MAX_PLAYERS = 16;
  S.MIN_PLAYERS = 2;
  S.MAX_HP = 20;                 // 체력 (작은 눈덩이 1, 중간 2, 왕눈덩이 3)
  S.CHARGE_MS = 1200;            // 꾹 눌러 100%까지 차는 시간
  S.COOLDOWN_MS = 420;           // 던진 뒤 다음 눈덩이까지
  S.SHIELD_CD_MS = 8000;         // 얼음 방패 재사용 대기
  S.SHIELD_MS = 1500;            // 방패가 공격을 막아 주는 시간
  S.FEVER_PERIOD_MS = 15000;     // 15초마다
  S.FEVER_MS = 5000;             // 5초간 피버 (공격력 2배)
  S.FEVER_MULT = 2;
  S.SUDDEN_MS = 75000;           // 75초 뒤 서든데스 (영구 피버 + 공격력 3배)
  S.ROUND_MAX_MS = 150000;       // 150초가 지나면 남은 체력 순으로 우승
  S.STATE_MS = 220;              // 방장이 상태를 올리는 주기
  S.INPUT_POLL_MS = 90;          // 방장이 폰 입력을 확인하는 주기
  S.STATE_POLL_MS = 200;         // 폰이 상태를 받아오는 주기
  S.SEEN_MS = 20000;             // 이 시간 동안 소식 없으면 잠수 → 봇이 대신 조종

  /* 실시간 방 경로: Firebase 규칙이 rooms/ 아래만 허용해서 rooms/snowball_4821 처럼 씀
     (기존 100m 방 rooms/4821 과 절대 겹치지 않아요) */
  S.ROOM_PREFIX = 'snowball_';
  S.MAX_EVENTS = 18;             // 상태에 같이 실어 보내는 최근 이벤트 수

  /* ---------- 캐릭터 ---------- */
  S.CHARS = [
    { e: '🐰', n: '토끼' }, { e: '🐱', n: '고양이' }, { e: '🐶', n: '강아지' }, { e: '🐻', n: '곰' },
    { e: '🐯', n: '호랑이' }, { e: '🦊', n: '여우' }, { e: '🐼', n: '판다' }, { e: '🐸', n: '개구리' },
    { e: '🐷', n: '돼지' }, { e: '🐵', n: '원숭이' }, { e: '🐧', n: '펭귄' }, { e: '🦖', n: '공룡' },
    { e: '🦄', n: '유니콘' }, { e: '🐨', n: '코알라' }, { e: '🐮', n: '소' }, { e: '🦁', n: '사자' }
  ];

  S.COLORS = [
    '#ff595e', '#ffb703', '#8ac926', '#3a86ff', '#9b5de5', '#ff7b00', '#00b4d8', '#f15bb5',
    '#06d6a0', '#ef476f', '#118ab2', '#ffd166', '#c77dff', '#4cc9f0', '#f9844a', '#90be6d'
  ];

  S.BOT_NAMES = [
    '눈사냥꾼', '얼음여우', '딸기눈덩이', '펭귄짱', '북극곰', '빙수왕', '손시려', '겨울아이',
    '왕눈덩이', '설원의고수', '퍽퍽이', '눈토끼'
  ];

  S.STORAGE = {
    firebaseUrl: 'sprint100m_firebase_url',
    muted: 'snowball_muted',
    nickname: 'snowball_nickname',
    char: 'snowball_char',
    pid: 'snowball_pid_'
  };

  /* ---------- 도우미 ---------- */
  S.$ = function (sel, root) { return (root || document).querySelector(sel); };
  S.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  S.clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
  S.lerp = function (a, b, t) { return a + (b - a) * t; };
  S.rand = function (a, b) { return a + Math.random() * (b === undefined ? 1 - a : b - a); };
  S.randInt = function (a, b) { return Math.floor(S.rand(a, b + 1)); };
  S.choice = function (arr) { return arr[Math.floor(Math.random() * arr.length)]; };
  S.shuffle = function (arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  };

  S.esc = function (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  S.fmtClock = function (ms) {
    var t = Math.max(0, Math.floor((ms || 0) / 1000));
    var m = Math.floor(t / 60);
    var s = t % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  };

  S.shortName = function (name, max) {
    var n = String(name || '');
    max = max || 5;
    return n.length > max ? n.slice(0, max - 1) + '…' : n;
  };

  S.storageGet = function (key) {
    try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
  };
  S.storageSet = function (key, val) {
    try {
      if (val === '' || val == null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(val));
    } catch (e) { /* 저장소를 못 쓰는 환경이면 무시 */ }
  };

  /* ---------- Firebase 주소 ---------- */
  S.normalizeDbUrl = function (url) {
    var u = String(url || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return u.replace(/\/+$/, '');
  };
  S.isValidDbUrl = function (url) {
    var u = S.normalizeDbUrl(url);
    return /^https:\/\/[a-z0-9.-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(u);
  };
  S.getConfigDatabaseURL = function () {
    return (window.SPRINT_CONFIG && window.SPRINT_CONFIG.firebaseDatabaseURL)
      ? String(window.SPRINT_CONFIG.firebaseDatabaseURL).trim() : '';
  };
  S.getDatabaseURL = function () {
    return S.normalizeDbUrl(S.storageGet(S.STORAGE.firebaseUrl) || S.getConfigDatabaseURL());
  };

  /* ---------- 방 코드 / 링크 / QR ---------- */
  S.isRoomCode = function (code) { return /^\d{4}$/.test(String(code || '').trim()); };
  S.randomRoomCode = function () { return String(Math.floor(1000 + Math.random() * 9000)); };
  S.roomPath = function (code) { return 'rooms/' + S.ROOM_PREFIX + code; };

  S.buildPlayUrl = function (code, dbUrl) {
    var u = new URL('snowball-play.html', location.href);
    u.search = '';
    u.hash = '';
    if (code) u.searchParams.set('room', code);
    var db = S.normalizeDbUrl(dbUrl || S.getDatabaseURL());
    if (db) u.searchParams.set('db', db);
    return u.toString();
  };

  S.renderQR = function (el, text) {
    if (!el) return;
    try {
      var qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      var svg = el.querySelector('svg');
      if (svg) svg.setAttribute('aria-label', '입장 QR 코드');
    } catch (e) {
      el.innerHTML = '<div class="qr-fail">QR을 못 만들었어요.<br>방 코드를 직접 입력해 주세요.</div>';
    }
  };

  S.copyText = function (text, btn) {
    var done = function () {
      if (!btn) return;
      var label = btn.dataset.label || btn.textContent;
      btn.dataset.label = label;
      btn.textContent = '복사됐어요 ✅';
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () { btn.textContent = label; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {});
    } else {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (e) { /* 무시 */ }
    }
  };

  /* ---------- 눈덩이 종류 (차지 파워 → 데미지/크기/속도) ---------- */
  S.ballFor = function (power) {
    var p = S.clamp(Number(power) || 0, 0, 1);
    if (p >= 0.8) return { kind: 'king', dmg: 3, size: 1.62, dur: 470, label: '👑 왕눈덩이!' };
    if (p >= 0.35) return { kind: 'mid', dmg: 2, size: 1.22, dur: 380, label: '큰 눈덩이' };
    return { kind: 'small', dmg: 1, size: 0.86, dur: 300, label: '눈덩이' };
  };

  /* ---------- 설원 자리 배치 (화면 비율과 상관없는 0~1 좌표) ---------- */
  S.slotLayout = function (n) {
    n = Math.max(1, Math.min(S.MAX_PLAYERS, n | 0));
    var out = [];
    if (n === 1) { out.push({ x: 0.5, y: 0.62 }); return out; }
    if (n === 2) { out.push({ x: 0.38, y: 0.62 }); out.push({ x: 0.62, y: 0.62 }); return out; }

    var cols = Math.ceil(Math.sqrt(n * 1.45));   // 5→3, 8→4, 12→5, 16→5
    cols = Math.max(2, Math.min(5, cols));
    var rows = Math.ceil(n / cols);
    // 줄마다 인원을 고르게 나눕니다 (16명이면 4·4·4·4)
    var per = Math.floor(n / rows);
    var extra = n % rows;
    var idx = 0;
    for (var r = 0; r < rows; r++) {
      var count = per + (r < extra ? 1 : 0);
      if (count <= 0) continue;
      var rowT = rows === 1 ? 0.5 : r / (rows - 1);          // 0 = 멀리, 1 = 가까이
      var y = 0.40 + rowT * 0.36;
      var half = count === 1 ? 0 : Math.min(0.40, 0.10 * (count - 1) + 0.07);
      for (var c = 0; c < count; c++) {
        var t = count === 1 ? 0.5 : c / (count - 1);
        var jitter = ((r * 7 + c * 3) % 5 - 2) * 0.008;
        out.push({
          x: S.clamp(0.5 + (t - 0.5) * 2 * half + jitter, 0.10, 0.90),
          y: S.clamp(y + ((c % 2) ? 0.014 : -0.008) * (rows > 1 ? 1 : 0), 0.34, 0.80)
        });
        idx++;
        if (idx >= n) break;
      }
      if (idx >= n) break;
    }
    return out;
  };
})();
