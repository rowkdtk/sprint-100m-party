/*
 * common.js — 두 화면(전광판 index.html / 폰 player.html)이 함께 쓰는 상수와 도우미 함수
 * 여기 숫자만 바꾸면 게임 규칙이 바뀝니다. (예: TAPS_TO_FINISH)
 */
(function () {
  'use strict';

  window.S100 = window.S100 || {};
  var S100 = window.S100;

  /* ---------- 게임 규칙 상수 ---------- */
  S100.MAX_PLAYERS = 8;        // 방 최대 인원 (= 트랙 레인 수)
  S100.LANE_COUNT = 8;
  S100.TAPS_TO_FINISH = 70;    // 100m 완주에 필요한 연타 횟수 (줄이면 더 빨리 끝남)
  S100.RACE_TIME_LIMIT_SEC = 45; // 제한 시간(초). 넘으면 남은 선수는 완주 못 한 것으로 처리
  S100.MY_CHAR = '🏃';         // 전광판 연습/2인 모드에서 내 캐릭터

  /* ---------- 캐릭터 목록 (폰에서 고를 수 있음) ---------- */
  S100.CHARACTERS = [
    { emoji: '🐰', name: '토끼' }, { emoji: '🐱', name: '고양이' }, { emoji: '🐶', name: '강아지' }, { emoji: '🐻', name: '곰' },
    { emoji: '🐯', name: '호랑이' }, { emoji: '🦊', name: '여우' }, { emoji: '🐼', name: '판다' }, { emoji: '🐸', name: '개구리' },
    { emoji: '🐷', name: '돼지' }, { emoji: '🐵', name: '원숭이' }, { emoji: '🐧', name: '펭귄' }, { emoji: '🦖', name: '공룡' },
    { emoji: '🦄', name: '유니콘' }, { emoji: '🐨', name: '코알라' }, { emoji: '🐮', name: '소' }, { emoji: '🦁', name: '사자' }
  ];

  /* ---------- 1~8번 레인 색상 (레인마다 다른 색) ---------- */
  S100.TEAM_COLORS = [
    '#ff595e', '#ffb703', '#8ac926', '#3a86ff',
    '#9b5de5', '#ff7b00', '#00b4d8', '#f15bb5'
  ];

  /* ---------- AI 봇 이름 후보 ---------- */
  S100.BOT_NAMES = [
    '번개발', '치타군', '막판스퍼트', '체력왕', '허세왕', '꿀주먹', '소풍러', '느림보'
  ];

  S100.STORAGE = {
    firebaseUrl: 'sprint100m_firebase_url',
    muted: 'sprint100m_muted',
    nickname: 'sprint100m_nickname',
    character: 'sprint100m_character'
  };

  /* ---------- 짧은 도우미 ---------- */
  S100.$ = function (sel, root) { return (root || document).querySelector(sel); };
  S100.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  S100.escapeHtml = function (str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  S100.randomRoomCode = function () {
    return String(Math.floor(1000 + Math.random() * 9000)); // 1000~9999
  };

  S100.formatSec = function (sec) {
    if (sec == null || isNaN(sec)) return '-.--';
    return Number(sec).toFixed(2);
  };

  S100.clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

  S100.colorFor = function (colorIndex) {
    return S100.TEAM_COLORS[((colorIndex || 0) % S100.TEAM_COLORS.length + S100.TEAM_COLORS.length) % S100.TEAM_COLORS.length];
  };

  /* ---------- Firebase 주소 도우미 ---------- */
  S100.normalizeDbUrl = function (url) {
    var u = String(url || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    u = u.replace(/\/+$/, '');
    return u;
  };

  S100.isValidDbUrl = function (url) {
    var u = S100.normalizeDbUrl(url);
    return /^https:\/\/[a-z0-9.-]+\.(firebaseio\.com|firebasedatabase\.app)$/i.test(u);
  };

  S100.getConfigDatabaseURL = function () {
    return (window.SPRINT_CONFIG && window.SPRINT_CONFIG.firebaseDatabaseURL) ? String(window.SPRINT_CONFIG.firebaseDatabaseURL).trim() : '';
  };
  S100.getStoredDatabaseURL = function () {
    try { return localStorage.getItem(S100.STORAGE.firebaseUrl) || ''; } catch (e) { return ''; }
  };
  S100.getDatabaseURL = function () {
    return S100.normalizeDbUrl(S100.getStoredDatabaseURL() || S100.getConfigDatabaseURL());
  };
  S100.setDatabaseURL = function (url) {
    try {
      if (url) localStorage.setItem(S100.STORAGE.firebaseUrl, S100.normalizeDbUrl(url));
      else localStorage.removeItem(S100.STORAGE.firebaseUrl);
    } catch (e) { /* 저장소를 못 쓰는 환경이면 무시 */ }
  };

  /* ---------- 초대 링크 & QR ---------- */
  // 폰 입장 링크: player.html?room=1234&db=Firebase주소
  // db 파라미터 덕분에 폰은 서버 주소를 따로 입력하지 않아도 바로 접속돼요.
  S100.buildJoinUrl = function (code, dbUrl) {
    var u = new URL('player.html', location.href);
    u.search = '';
    u.hash = '';
    if (code) u.searchParams.set('room', code);
    var db = S100.normalizeDbUrl(dbUrl || S100.getDatabaseURL());
    if (db) u.searchParams.set('db', db);
    return u.toString();
  };

  // 외부 API 없이 브라우저 안에서 바로 QR SVG를 만듭니다 (js/qrcode.js, MIT 라이선스).
  S100.renderQR = function (el, text) {
    if (!el) return;
    try {
      var qr = window.qrcode(0, 'M'); // 0 = 내용에 맞는 크기 자동
      qr.addData(text);
      qr.make();
      el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      var svg = el.querySelector('svg');
      if (svg) svg.setAttribute('aria-label', '입장 QR 코드');
    } catch (e) {
      el.innerHTML = '<div style="color:#333;font-size:12px;padding:8px;word-break:break-all">QR 생성 실패<br>링크를 복사해 주세요</div>';
    }
  };

  /* ---------- 클립보드 복사 (버튼에 '복사됨!' 표시) ---------- */
  S100.copyText = function (text, btn) {
    var done = function () {
      if (!btn) return;
      var original = btn.dataset.label || btn.textContent;
      btn.dataset.label = original;
      btn.textContent = '복사됨! ✅';
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () { btn.textContent = original; }, 1400);
    };
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (e) { /* 무시 */ }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(fallback);
    } else {
      fallback();
    }
  };

  /* ---------- 순위 계산 ---------- */
  // 완주한 선수(빠른 순) → 아직 뛰는 선수(많이 간 순)
  S100.getRanking = function (racers) {
    return racers.slice().sort(function (a, b) {
      if (a.finished && b.finished) return (a.timeSec || 999) - (b.timeSec || 999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (b.progress !== a.progress) return b.progress - a.progress;
      return (a.colorIndex || 0) - (b.colorIndex || 0);
    });
  };

  /* ---------- 공통 변환: 저장된 참가자 → 레이서 객체 ---------- */
  S100.playersToList = function (playersMap) {
    var list = Object.keys(playersMap || {}).map(function (id) {
      return Object.assign({ id: id }, playersMap[id]);
    });
    list.sort(function (a, b) {
      return ((a.colorIndex || 0) - (b.colorIndex || 0)) || ((a.joinedAt || 0) - (b.joinedAt || 0));
    });
    return list;
  };

  S100.makeRacerFromPlayer = function (p) {
    var prog = Math.max(0, Math.min(100, Number(p.progress) || 0));
    return {
      id: p.id, name: p.name || '선수', char: p.char || '🐰', colorIndex: Number(p.colorIndex) || 0,
      isBot: false, isMe: false,
      taps: Number(p.taps) || 0, progress: prog,
      finished: !!(p.done || prog >= 100), timeSec: null
    };
  };

  // 방 코드 문자열 검사
  S100.isRoomCode = function (code) { return /^\d{4}$/.test(String(code || '').trim()); };
})();
