/* ============================================================
 * duck.js — 🦆 오리 경주 (duck.html)
 * 폰 1대만으로 다 같이 즐기는 커피 내기용 오리 경주 게임
 *  - 공정한 랜덤(crypto.getRandomValues)으로 최종 순위를 먼저 뽑고,
 *    그 순위에 맞춰 물길 위 진행 곡선을 만들어요. (중간 역전 연출은 덤!)
 *  - Web Audio API 합성음 (음원 파일 없음)
 * ============================================================ */
(function () {
  'use strict';

  /* ---------------- 상수 ---------------- */
  var MAX_PLAYERS = 16;
  var MIN_PLAYERS = 2;
  var LS_KEY = 'duckrace.v1';
  var LEN_MS = { short: 12000, normal: 20000, long: 30000 };

  var COLORS = [
    '#ff595e', '#ffca3a', '#8ac926', '#4cc9f0', '#b5179e', '#ff924c',
    '#2ec4b6', '#f15bb5', '#4361ee', '#a3e635', '#ff7b00', '#7bdff2',
    '#c1121f', '#9d4edd', '#00b4d8', '#ffe066'
  ];
  var HATS = ['🎩', '🧢', '👒', '⛑️', '👑', '🎓', '🪖', '🎃', '🍄', '🎀', '🧣', '🕶️', '🥇', '🪅', '🍥', '🎈'];

  var EV_TEXT = {
    boost: '무지개 부스터 발동!! 🌈',
    weed: '물풀에 걸렸어요… 🌿',
    doze: '잠깐 딴짓 중… 💤',
    sprint: '막판 역전 스퍼트!!! 💨'
  };
  var EV_EMOJI = { boost: '🌈', weed: '🌿', doze: '💤', sprint: '💨' };

  /* ---------------- DOM ---------------- */
  var $ = function (sel) { return document.querySelector(sel); };
  var el = {
    screenSetup: $('#screen-setup'),
    screenRace: $('#screen-race'),
    screenResult: $('#screen-result'),
    chips: $('#chips'),
    chipsEmpty: $('#chips-empty'),
    count: $('#player-count'),
    nameInput: $('#name-input'),
    btnAdd: $('#btn-add'),
    btnStart: $('#btn-start'),
    startHint: $('#start-hint'),
    betSeg: $('#bet-seg'),
    lenSeg: $('#len-seg'),
    subtitle: $('#subtitle'),
    lanes: $('#lanes'),
    rankbar: $('#rankbar'),
    rankTitle: $('#rankbar-title'),
    countdown: $('#countdown'),
    countdownNum: $('#countdown-num'),
    timer: $('#race-timer'),
    btnMute: $('#btn-mute'),
    btnFullscreen: $('#btn-fullscreen'),
    resultBadge: $('#result-badge'),
    winnerDuck: $('#winner-duck'),
    winnerHat: $('#winner-duck .winner-hat'),
    winnerName: $('#winner-name'),
    winnerLine: $('#winner-line'),
    resultList: $('#result-list'),
    btnAgain: $('#btn-again'),
    btnEdit: $('#btn-edit'),
    fx: $('#fx')
  };

  /* ---------------- 상태 ---------------- */
  var state = {
    players: [],          // [{name, color, hat}]
    bet: 'last',          // 'last' | 'first'
    length: 'normal',     // 'short' | 'normal' | 'long'
    muted: false,
    phase: 'setup',       // setup | countdown | racing | result
    race: null
  };

  /* ---------------- 랜덤 (crypto) ---------------- */
  var _buf = null, _bi = 0;
  function rnd() {
    if (!_buf || _bi >= _buf.length) {
      try {
        _buf = new Uint32Array(64);
        window.crypto.getRandomValues(_buf);
        _bi = 0;
      } catch (e) {
        _buf = null;
        return Math.random();
      }
    }
    return _buf[_bi++] / 4294967296;
  }
  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------------- 저장 / 불러오기 ---------------- */
  function save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        players: state.players,
        bet: state.bet,
        length: state.length,
        muted: state.muted
      }));
    } catch (e) { /* 저장이 막힌 브라우저는 그냥 넘어감 */ }
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) { return; }
    if (!raw) return;
    var d;
    try { d = JSON.parse(raw); } catch (e) { return; }
    if (!d || typeof d !== 'object') return;

    if (Array.isArray(d.players)) {
      state.players = d.players.slice(0, MAX_PLAYERS).map(function (p, i) {
        var name = (p && typeof p.name === 'string') ? p.name.trim().slice(0, 12) : '';
        if (!name) return null;
        return {
          name: name,
          color: (p && typeof p.color === 'string' && p.color) || COLORS[i % COLORS.length],
          hat: (p && typeof p.hat === 'string' && p.hat) || HATS[i % HATS.length]
        };
      }).filter(Boolean);
    }
    if (d.bet === 'first' || d.bet === 'last') state.bet = d.bet;
    if (d.length && LEN_MS[d.length]) state.length = d.length;
    if (typeof d.muted === 'boolean') state.muted = d.muted;
  }

  /* ============================================================
   * 소리 — Web Audio API 합성 (음원 파일 없음)
   * ============================================================ */
  var Sound = (function () {
    var ctx = null, master = null, muted = false;

    function ensure() {
      try {
        if (!ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.85;
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume();
      } catch (e) { return null; }
      return ctx;
    }

    function tone(o) {
      if (muted) return;
      var c = ensure(); if (!c) return;
      try {
        var t0 = c.currentTime + (o.delay || 0);
        var dur = o.dur || 0.15;
        var osc = c.createOscillator();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(o.freq, t0);
        if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
        var g = c.createGain();
        var peak = (o.gain == null ? 0.18 : o.gain);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(0.03, dur * 0.4));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g); g.connect(master);
        osc.start(t0); osc.stop(t0 + dur + 0.03);
      } catch (e) { /* 조용히 무시 */ }
    }

    function noise(dur, o) {
      if (muted) return;
      var c = ensure(); if (!c) return;
      o = o || {};
      try {
        var t0 = c.currentTime + (o.delay || 0);
        var len = Math.max(1, Math.floor(c.sampleRate * dur));
        var buf = c.createBuffer(1, len, c.sampleRate);
        var data = buf.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        var src = c.createBufferSource(); src.buffer = buf;
        var f = c.createBiquadFilter();
        f.type = o.type || 'bandpass';
        f.frequency.setValueAtTime(o.freq || 1200, t0);
        if (o.sweepTo) f.frequency.exponentialRampToValueAtTime(o.sweepTo, t0 + dur);
        f.Q.value = o.q == null ? 1 : o.q;
        var g = c.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(o.gain == null ? 0.14 : o.gain, t0 + Math.min(0.025, dur * 0.4));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(f); f.connect(g); g.connect(master);
        src.start(t0); src.stop(t0 + dur + 0.03);
      } catch (e) { /* 조용히 무시 */ }
    }

    return {
      unlock: function () { ensure(); },
      isMuted: function () { return muted; },
      setMuted: function (m) {
        muted = !!m;
        if (muted) {
          if (ctx) { try { ctx.suspend(); } catch (e) { /* 무시 */ } }
        } else if (ctx) {
          ensure();
        }
        updateMuteButtons();
      },
      toggle: function () { this.setMuted(!muted); return muted; },

      tick: function () { tone({ freq: 700, dur: 0.11, type: 'square', gain: 0.1 }); },
      go: function () {
        tone({ freq: 880, dur: 0.16, type: 'triangle', gain: 0.16 });
        tone({ freq: 1320, dur: 0.32, type: 'triangle', gain: 0.16, delay: 0.1 });
        noise(0.35, { freq: 700, sweepTo: 2600, gain: 0.1, q: 0.8 });
      },
      splash: function () {
        noise(0.22, { freq: 1100, sweepTo: 400, gain: 0.1, q: 0.7 });
      },
      boost: function () {
        noise(0.3, { freq: 500, sweepTo: 3000, gain: 0.09, q: 0.9 });
        tone({ freq: 520, slideTo: 1150, dur: 0.26, type: 'sine', gain: 0.1 });
        this.quack();
      },
      quack: function () {
        if (muted) return;
        var c = ensure(); if (!c) return;
        try {
          var t0 = c.currentTime;
          var o = c.createOscillator();
          o.type = 'sawtooth';
          var f0 = 520 + Math.random() * 160;
          o.frequency.setValueAtTime(f0, t0);
          o.frequency.exponentialRampToValueAtTime(f0 * 0.42, t0 + 0.15);
          var g = c.createGain();
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.exponentialRampToValueAtTime(0.2, t0 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
          var lfo = c.createOscillator();
          lfo.frequency.value = 26;
          var lg = c.createGain();
          lg.gain.value = 0.11;
          lfo.connect(lg); lg.connect(g.gain);
          var bp = c.createBiquadFilter();
          bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = 1.4;
          o.connect(g); g.connect(bp); bp.connect(master);
          o.start(t0); o.stop(t0 + 0.22);
          lfo.start(t0); lfo.stop(t0 + 0.22);
        } catch (e) { /* 무시 */ }
      },
      cheer: function () {
        if (muted) return;
        var notes = [523, 659, 784, 1046];
        for (var i = 0; i < notes.length; i++) {
          tone({ freq: notes[i], dur: 0.26, type: 'triangle', gain: 0.14, delay: i * 0.11 });
        }
        noise(0.9, { freq: 2400, sweepTo: 700, gain: 0.11, q: 0.5, delay: 0.05 });
        var self = this;
        setTimeout(function () { self.quack(); }, 180);
        setTimeout(function () { self.quack(); }, 420);
      }
    };
  })();

  function updateMuteButtons() {
    var m = Sound.isMuted();
    var btns = document.querySelectorAll('.js-mute');
    for (var i = 0; i < btns.length; i++) {
      btns[i].textContent = m ? '🔇' : '🔊';
      btns[i].title = m ? '소리 켜기' : '소리 끄기';
      btns[i].setAttribute('aria-pressed', String(m));
    }
  }

  /* ============================================================
   * 참가자 관리
   * ============================================================ */
  function usedColors() {
    return state.players.map(function (p) { return p.color; });
  }
  function nextColor() {
    var used = usedColors();
    for (var i = 0; i < COLORS.length; i++) {
      if (used.indexOf(COLORS[i]) < 0) return COLORS[i];
    }
    return COLORS[state.players.length % COLORS.length];
  }
  function nextHat() {
    var used = state.players.map(function (p) { return p.hat; });
    for (var i = 0; i < HATS.length; i++) {
      if (used.indexOf(HATS[i]) < 0) return HATS[i];
    }
    return HATS[state.players.length % HATS.length];
  }

  function parseNames(text) {
    return String(text || '')
      .split(/[\n\r,，、;；\t]+/)
      .map(function (s) { return s.replace(/\s+/g, ' ').trim(); })
      .filter(function (s) { return s.length > 0; });
  }

  function addNames(text) {
    var names = parseNames(text);
    if (!names.length) return { added: 0, dup: 0, full: 0 };
    var added = 0, dup = 0, full = 0;
    names.forEach(function (nm) {
      nm = nm.slice(0, 12);
      if (state.players.length >= MAX_PLAYERS) { full++; return; }
      var lower = nm.toLowerCase();
      var exists = state.players.some(function (p) { return p.name.toLowerCase() === lower; });
      if (exists) { dup++; return; }
      state.players.push({ name: nm, color: nextColor(), hat: nextHat() });
      added++;
    });
    if (added) { renderPlayers(); save(); Sound.tick(); }
    return { added: added, dup: dup, full: full, total: names.length };
  }

  function removePlayer(i) {
    state.players.splice(i, 1);
    renderPlayers();
    save();
  }

  function renderPlayers() {
    el.chips.innerHTML = '';
    state.players.forEach(function (p, i) {
      var chip = document.createElement('div');
      chip.className = 'chip';
      chip.style.setProperty('--c', p.color);

      var num = document.createElement('span');
      num.className = 'chip-num';
      num.textContent = String(i + 1);

      var hat = document.createElement('span');
      hat.className = 'chip-hat';
      hat.textContent = p.hat;

      var name = document.createElement('span');
      name.className = 'chip-name';
      name.textContent = p.name;

      var x = document.createElement('button');
      x.className = 'chip-x';
      x.type = 'button';
      x.setAttribute('aria-label', p.name + ' 삭제');
      x.textContent = '✕';
      x.addEventListener('click', function () { removePlayer(i); });

      chip.appendChild(num);
      chip.appendChild(hat);
      chip.appendChild(name);
      chip.appendChild(x);
      el.chips.appendChild(chip);
    });

    el.chipsEmpty.classList.toggle('hidden', state.players.length > 0);
    el.count.textContent = state.players.length + ' / ' + MAX_PLAYERS;
    updateStartState();
  }

  function updateStartState() {
    var ok = state.players.length >= MIN_PLAYERS;
    var left = MIN_PLAYERS - state.players.length;
    el.startHint.textContent = ok
      ? '준비 완료! ' + state.players.length + '명이 물길로 출발해요 🦆'
      : (state.players.length === 0
        ? '참가자를 2명 이상 넣어 주세요'
        : left + '명 더 넣으면 출발할 수 있어요');
    el.startHint.classList.remove('warn');
  }

  /* ============================================================
   * 내기 / 길이 선택
   * ============================================================ */
  function syncSegs() {
    var b = el.betSeg.querySelectorAll('.seg-btn');
    for (var i = 0; i < b.length; i++) {
      b[i].classList.toggle('on', b[i].getAttribute('data-bet') === state.bet);
      b[i].setAttribute('aria-pressed', String(b[i].getAttribute('data-bet') === state.bet));
    }
    var l = el.lenSeg.querySelectorAll('.seg-btn');
    for (var j = 0; j < l.length; j++) {
      l[j].classList.toggle('on', l[j].getAttribute('data-len') === state.length);
      l[j].setAttribute('aria-pressed', String(l[j].getAttribute('data-len') === state.length));
    }
  }

  el.betSeg.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.seg-btn') : null;
    if (!btn) return;
    var v = btn.getAttribute('data-bet');
    if (!v || v === state.bet) return;
    state.bet = v;
    syncSegs();
    save();
    Sound.tick();
  });

  el.lenSeg.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.seg-btn') : null;
    if (!btn) return;
    var v = btn.getAttribute('data-len');
    if (!v || v === state.length) return;
    state.length = v;
    syncSegs();
    save();
    Sound.tick();
  });

  /* ============================================================
   * 화면 전환
   * ============================================================ */
  function showScreen(name) {
    var map = { setup: el.screenSetup, race: el.screenRace, result: el.screenResult };
    Object.keys(map).forEach(function (k) {
      map[k].classList.toggle('hidden', k !== name);
    });
    document.body.classList.toggle('racing', name === 'race');
    el.timer.classList.toggle('hidden', name !== 'race');
    if (name !== 'result') stopFireworks();
  }

  /* ============================================================
   * 레이스 데이터 만들기
   * 1) crypto 랜덤으로 최종 도착 순서를 먼저 뽑는다 (공정)
   * 2) 오리마다 구간(segment)별 속도를 만들어 총 거리 1에 맞춘다
   * 3) 구간 성격(부스터/물풀/딴짓/스퍼트)으로 중계 자막·연출을 만든다
   * ============================================================ */
  function buildRace(durationMs) {
    var n = state.players.length;
    var order = shuffle(Array.from({ length: n }, function (_, i) { return i; })); // order[rank] = 참가자 index

    var tStart = durationMs * 0.80;
    var tEnd = durationMs * 0.985;
    var gap = n > 1 ? (tEnd - tStart) / (n - 1) : 0;
    var jitter = Math.min(110, gap * 0.22);

    var finishT = new Array(n);
    order.forEach(function (pi, rank) {
      finishT[pi] = tStart + gap * rank + (rnd() - 0.5) * jitter;
    });

    var segCount = durationMs <= 13000 ? 5 : (durationMs <= 22000 ? 7 : 9);
    var events = [];

    var ducks = state.players.map(function (p, i) {
      var d = {
        i: i,
        num: i + 1,
        name: p.name,
        color: p.color,
        hat: p.hat,
        finishT: Math.max(600, finishT[i]),
        segs: [],
        p: 0,
        el: null,
        pEl: null,
        rankEl: null,
        eveEl: null,
        eveTimer: 0
      };

      // 구간 시간 배분
      var weights = [];
      for (var s = 0; s < segCount; s++) weights.push(0.7 + rnd() * 0.85);
      var totalW = weights.reduce(function (a, b) { return a + b; }, 0);

      // 구간 성격 배정
      var plan = {};   // segIndex -> type
      if (segCount > 2) {
        var drama = 1 + Math.floor(rnd() * 2); // 1~2개
        for (var k = 0; k < drama; k++) {
          var si = 1 + Math.floor(rnd() * (segCount - 1));
          if (plan[si]) continue;
          var r = rnd();
          plan[si] = r < 0.45 ? 'boost' : (r < 0.75 ? 'weed' : 'doze');
        }
      }
      if (rnd() < 0.6) plan[segCount - 1] = 'sprint';

      var t = 0;
      var segs = [];
      for (var j = 0; j < segCount; j++) {
        var type = plan[j] || null;
        var m;
        if (type === 'boost') m = 1.9 + rnd() * 0.8;
        else if (type === 'sprint') m = 1.65 + rnd() * 0.7;
        else if (type === 'weed') m = 0.26 + rnd() * 0.18;
        else if (type === 'doze') m = 0.04 + rnd() * 0.1;
        else m = 0.62 + rnd() * 0.72;

        var dur = d.finishT * (weights[j] / totalW);
        segs.push({ start: t, end: t + dur, mult: m, type: type });
        t += dur;
      }

      // 총 이동거리가 정확히 1이 되도록 정규화
      var integ = segs.reduce(function (a, sg) { return a + (sg.end - sg.start) * sg.mult; }, 0);
      var scale = integ > 0 ? 1 / integ : 1;
      var prog = 0;
      segs.forEach(function (sg) {
        var seg = (sg.end - sg.start) * sg.mult * scale;
        sg.p0 = prog;
        prog += seg;
        sg.p1 = prog;
      });
      d.segs = segs;

      // 자막용 이벤트 (첫 구간 제외)
      segs.forEach(function (sg, idx) {
        if (sg.type && idx > 0) {
          events.push({ t: sg.start, i: i, type: sg.type, p: sg.p0 });
        }
      });

      return d;
    });

    events.sort(function (a, b) { return a.t - b.t; });

    return {
      dur: durationMs,
      ducks: ducks,
      events: events,
      evIdx: 0,
      pending: [],
      chipEls: [],
      lastSub: -9999,
      lastRank: -9999,
      startedAt: 0,
      raf: 0,
      ended: false
    };
  }

  /* ---------------- 레인 DOM ---------------- */
  function renderLanes(race) {
    el.lanes.innerHTML = '';
    race.ducks.forEach(function (d) {
      var lane = document.createElement('div');
      lane.className = 'lane';
      lane.style.setProperty('--c', d.color);

      var head = document.createElement('div');
      head.className = 'lane-head';
      var num = document.createElement('span');
      num.className = 'lane-num';
      num.textContent = d.num;
      var name = document.createElement('span');
      name.className = 'lane-name';
      name.textContent = d.name;
      head.appendChild(num);
      head.appendChild(name);

      var water = document.createElement('div');
      water.className = 'water';
      var fill = document.createElement('div');
      fill.className = 'water-fill';
      var finish = document.createElement('div');
      finish.className = 'finish';

      var duck = document.createElement('div');
      duck.className = 'duck';
      var tube = document.createElement('span');
      tube.className = 'duck-tube';
      var body = document.createElement('span');
      body.className = 'duck-body';
      body.textContent = '🦆';
      var hat = document.createElement('span');
      hat.className = 'duck-hat';
      hat.textContent = d.hat;
      var badge = document.createElement('span');
      badge.className = 'duck-num';
      badge.textContent = d.num;
      var eve = document.createElement('span');
      eve.className = 'duck-eve';
      duck.appendChild(tube);
      duck.appendChild(body);
      duck.appendChild(hat);
      duck.appendChild(badge);
      duck.appendChild(eve);

      water.appendChild(fill);
      water.appendChild(finish);
      water.appendChild(duck);

      var rank = document.createElement('div');
      rank.className = 'lane-rank';
      rank.textContent = '–';

      lane.appendChild(head);
      lane.appendChild(water);
      lane.appendChild(rank);

      d.el = lane;
      d.pEl = duck;
      d.rankEl = rank;
      d.eveEl = eve;

      el.lanes.appendChild(lane);
    });
  }

  function buildRankbar(race) {
    el.rankbar.innerHTML = '';
    race.chipEls = race.ducks.map(function (d) {
      var chip = document.createElement('div');
      chip.className = 'rank-chip';
      chip.style.setProperty('--c', d.color);
      var r = document.createElement('span');
      r.className = 'rc-rank';
      var nm = document.createElement('span');
      nm.className = 'rc-name';
      nm.textContent = d.name;
      chip.appendChild(r);
      chip.appendChild(nm);
      return chip;
    });
    race.ducks.forEach(function (d) {
      el.rankbar.appendChild(race.chipEls[d.i]);
    });
    el.rankTitle.textContent = state.bet === 'last' ? '실시간 순위 (빨강 = 꼴찌)' : '실시간 순위';
  }

  function sizeDucks() {
    var laneEl = el.lanes.querySelector('.lane');
    if (!laneEl) return;
    var laneH = laneEl.getBoundingClientRect().height;
    if (!laneH) return;
    // 물길 높이 상한: 참가자가 적으면 더 두퉁하게, 많으면 레인에 꽉 차게
    var waterMax = laneH <= 80
      ? laneH - 2
      : Math.min(laneH - 2, Math.max(96, Math.min(170, laneH * 0.55)));
    el.lanes.style.setProperty('--water-max', waterMax.toFixed(1) + 'px');

    var wEl = laneEl.querySelector('.water');
    var h = wEl ? wEl.getBoundingClientRect().height : 0;
    if (!h) return;
    var dw = Math.max(15, Math.min(74, h * 0.9));
    el.lanes.style.setProperty('--dw', dw.toFixed(1) + 'px');
    // 이름 글씨는 물길 높이와 화면 폭 둘 다에 맞춰 키운다 (폰에서 잘리지 않게)
    var fs = Math.max(8.5, Math.min(27, h * 0.3, window.innerWidth * 0.036));
    el.lanes.style.setProperty('--name-fs', fs.toFixed(1) + 'px');
  }

  /* ---------------- 진행률 계산 ---------------- */
  function progressAt(segs, t) {
    if (t <= 0) return 0;
    var n = segs.length;
    if (!n) return 1;
    if (t >= segs[n - 1].end) return 1;
    for (var i = 0; i < n; i++) {
      var s = segs[i];
      if (t < s.end) {
        var f = (t - s.start) / (s.end - s.start);
        return s.p0 + (s.p1 - s.p0) * f;
      }
    }
    return 1;
  }

  /* ---------------- 자막 ---------------- */
  function setSubtitle(text, pop) {
    el.subtitle.textContent = text;
    if (pop !== false) {
      el.subtitle.classList.remove('pop');
      void el.subtitle.offsetWidth;
      el.subtitle.classList.add('pop');
    }
  }

  function showEventBadge(d, type) {
    if (!d.eveEl) return;
    d.eveEl.textContent = EV_EMOJI[type] || '';
    d.eveEl.classList.add('show');
    if (d.eveTimer) clearTimeout(d.eveTimer);
    d.eveTimer = setTimeout(function () {
      d.eveEl.classList.remove('show');
    }, 1300);
  }

  function processEvents(t) {
    var race = state.race;
    while (race.evIdx < race.events.length && race.events[race.evIdx].t <= t) {
      var ev = race.events[race.evIdx++];
      var d = race.ducks[ev.i];
      showEventBadge(d, ev.type);
      race.pending.push(ev);
      if (race.pending.length > 4) race.pending.shift();
    }
    if (race.pending.length && t - race.lastSub > 1050) {
      var e2 = race.pending.shift();
      var duck = race.ducks[e2.i];
      setSubtitle(duck.num + '번 오리 ' + duck.name + ' ' + EV_TEXT[e2.type]);
      race.lastSub = t;
      if (e2.type === 'boost' || e2.type === 'sprint') Sound.quack();
      else Sound.splash();
    }
  }

  /* ---------------- 순위 갱신 ---------------- */
  function updateRanks(race) {
    var sorted = race.ducks.slice().sort(function (a, b) {
      if (b.p !== a.p) return b.p - a.p;
      return a.finishT - b.finishT;
    });
    var n = sorted.length;
    sorted.forEach(function (d, rank) {
      var r = rank + 1;
      if (d.rankEl) {
        d.rankEl.textContent = r;
        d.rankEl.classList.toggle('medal', r === 1);
        d.rankEl.classList.toggle('last-place', r === n && n > 1);
      }
      var chip = race.chipEls[d.i];
      if (chip) {
        chip.querySelector('.rc-rank').textContent = r;
        chip.classList.toggle('top1', r === 1);
        chip.classList.toggle('last-place', r === n && n > 1 && state.bet === 'last');
        el.rankbar.appendChild(chip); // 순위대로 재배치
      }
    });
  }

  /* ---------------- 레이스 루프 ---------------- */
  function tick(now) {
    var race = state.race;
    if (!race || race.ended) return;

    var t = now - race.startedAt;
    if (t < 0) t = 0;

    var allDone = true;
    for (var i = 0; i < race.ducks.length; i++) {
      var d = race.ducks[i];
      var p = progressAt(d.segs, t);
      d.p = p;
      d.el.style.setProperty('--p', p.toFixed(4));
      if (p < 1) allDone = false;
    }

    el.timer.textContent = (Math.min(t, race.dur) / 1000).toFixed(1) + 's';

    if (t - race.lastRank > 110) {
      updateRanks(race);
      race.lastRank = t;
    }

    processEvents(t);

    if (allDone) {
      updateRanks(race);
      endRace();
      return;
    }
    race.raf = requestAnimationFrame(tick);
  }

  /* ---------------- 카운트다운 → 출발 ---------------- */
  function runCountdown() {
    state.phase = 'countdown';
    el.countdown.classList.remove('hidden');
    var seq = ['3', '2', '1', '출발!'];
    var i = 0;

    function step() {
      if (i >= seq.length) {
        el.countdown.classList.add('hidden');
        beginRace();
        return;
      }
      el.countdownNum.textContent = seq[i];
      el.countdownNum.classList.remove('pop');
      void el.countdownNum.offsetWidth;
      el.countdownNum.classList.add('pop');

      if (i < 3) {
        Sound.tick();
        setSubtitle((3 - i) + '초 후 출발!', false);
      } else {
        Sound.go();
        setSubtitle('출발!! 오리들아 헤엄쳐 🦆💨');
      }
      i++;
      setTimeout(step, i === seq.length ? 560 : 800);
    }
    step();
  }

  function beginRace() {
    var race = state.race;
    state.phase = 'racing';
    race.startedAt = performance.now();
    race.raf = requestAnimationFrame(tick);
  }

  function endRace() {
    var race = state.race;
    if (race.ended) return;
    race.ended = true;
    cancelAnimationFrame(race.raf);
    state.phase = 'result';
    setSubtitle('결승!! 🏁');
    Sound.cheer();
    setTimeout(function () {
      if (state.phase === 'result') showResults();
    }, 780);
  }

  /* ---------------- 결과 화면 ---------------- */
  function showResults() {
    var race = state.race;
    if (!race) return;

    var ranking = race.ducks.slice().sort(function (a, b) { return a.finishT - b.finishT; });
    var winner = state.bet === 'last' ? ranking[ranking.length - 1] : ranking[0];

    el.resultBadge.textContent = state.bet === 'last' ? '☕ 꼴찌 당첨!' : '🏆 1등 당첨!';
    el.winnerDuck.style.setProperty('--c', winner.color);
    el.winnerHat.textContent = winner.hat;
    el.winnerName.textContent = winner.name;
    el.winnerLine.textContent = state.bet === 'last'
      ? '오늘 커피는 이 사람이 쏩니다 ☕'
      : '오늘의 1등! 커피 한 잔 받아가세요 ☕🎉';

    el.resultList.innerHTML = '';
    ranking.forEach(function (d, idx) {
      var rank = idx + 1;
      var li = document.createElement('li');
      li.className = 'res-row';
      li.style.setProperty('--c', d.color);
      if (rank <= 3) li.classList.add('podium');
      if (d.i === winner.i) li.classList.add('winner-row');

      var rk = document.createElement('span');
      rk.className = 'res-rank';
      rk.textContent = rank <= 3 ? ['🥇', '🥈', '🥉'][rank - 1] : String(rank);

      var duck = document.createElement('span');
      duck.className = 'res-duck';
      duck.textContent = '🦆';

      var nm = document.createElement('span');
      nm.className = 'res-name';
      nm.textContent = d.hat + ' ' + d.name;

      var tm = document.createElement('span');
      tm.className = 'res-time';
      tm.textContent = (d.finishT / 1000).toFixed(2) + '초';

      li.appendChild(rk);
      li.appendChild(duck);
      li.appendChild(nm);
      li.appendChild(tm);
      el.resultList.appendChild(li);
    });

    showScreen('result');
    el.screenResult.scrollTop = 0;
    startFireworks();
  }

  /* ============================================================
   * 폭죽 (canvas)
   * ============================================================ */
  var FX = {
    ctx: null,
    w: 0,
    h: 0,
    raf: 0,
    parts: [],
    bursts: [],
    startAt: 0,
    running: false
  };

  function fxResize() {
    var c = el.fx;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    FX.w = c.clientWidth || window.innerWidth;
    FX.h = c.clientHeight || window.innerHeight;
    c.width = Math.floor(FX.w * dpr);
    c.height = Math.floor(FX.h * dpr);
    FX.ctx = c.getContext('2d');
    FX.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  var FW_COLORS = ['#ffd166', '#ff6b6b', '#7bd389', '#4cc9f0', '#f15bb5', '#ffffff', '#ffb42e'];

  function burst(x, y) {
    var color = FW_COLORS[Math.floor(rnd() * FW_COLORS.length)];
    var count = 44 + Math.floor(rnd() * 26);
    var power = 1.6 + rnd() * 1.4;
    for (var i = 0; i < count; i++) {
      var ang = (Math.PI * 2 * i) / count + rnd() * 0.12;
      var sp = (0.7 + rnd() * 1.3) * power;
      FX.parts.push({
        x: x, y: y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: 1,
        decay: 0.008 + rnd() * 0.012,
        size: 1.4 + rnd() * 2.2,
        color: color
      });
    }
  }

  function fxFrame(now) {
    if (!FX.running) return;
    var ctx = FX.ctx;
    if (!ctx) return;
    var t = now - FX.startAt;

    // 배경은 투명하게 지우기
    ctx.clearRect(0, 0, FX.w, FX.h);

    // 새 폭죽 발사
    if (t < 6500 && rnd() < 0.12) {
      burst(FX.w * (0.12 + rnd() * 0.76), FX.h * (0.12 + rnd() * 0.5));
    }

    for (var i = FX.parts.length - 1; i >= 0; i--) {
      var p = FX.parts[i];
      p.vy += 0.035;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;
      if (p.life <= 0) { FX.parts.splice(i, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + p.life), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (t > 8500 && FX.parts.length === 0) {
      stopFireworks();
      return;
    }
    FX.raf = requestAnimationFrame(fxFrame);
  }

  function startFireworks() {
    if (!FX.ctx) fxResize();
    FX.parts = [];
    FX.running = true;
    FX.startAt = performance.now();
    cancelAnimationFrame(FX.raf);
    FX.raf = requestAnimationFrame(fxFrame);
    // 시작하자마자 4발
    for (var i = 0; i < 4; i++) {
      setTimeout(function () {
        if (!FX.running) return;
        burst(FX.w * (0.18 + rnd() * 0.64), FX.h * (0.15 + rnd() * 0.45));
      }, i * 260);
    }
  }

  function stopFireworks() {
    FX.running = false;
    cancelAnimationFrame(FX.raf);
    FX.parts = [];
    if (FX.ctx) FX.ctx.clearRect(0, 0, FX.w, FX.h);
  }

  /* ============================================================
   * 시작 / 다시 하기
   * ============================================================ */
  function startRace() {
    if (state.phase !== 'setup' && state.phase !== 'result') return;
    if (state.players.length < MIN_PLAYERS) {
      el.startHint.classList.add('warn');
      el.startHint.textContent = '참가자를 2명 이상 넣어 주세요';
      el.btnStart.classList.remove('shake');
      void el.btnStart.offsetWidth;
      el.btnStart.classList.add('shake');
      el.nameInput.focus();
      return;
    }
    Sound.unlock();
    prepareRace();
    showScreen('race');
    sizeDucks();
    runCountdown();
  }

  function prepareRace() {
    var dur = LEN_MS[state.length] || LEN_MS.normal;
    state.race = buildRace(dur);
    renderLanes(state.race);
    buildRankbar(state.race);
    setSubtitle('오리들이 물길로 모여듭니다…', false);
    el.timer.textContent = '0.0s';
    // 1차 레이아웃 뒤 오리 크기 맞추기
    requestAnimationFrame(sizeDucks);
    setTimeout(sizeDucks, 60);
  }

  function playAgain() {
    if (state.phase === 'countdown' || state.phase === 'racing') return;
    if (!state.players.length) { showScreen('setup'); return; }
    cancelAnimationFrame(state.race ? state.race.raf : 0);
    state.phase = 'countdown';
    prepareRace();
    showScreen('race');
    sizeDucks();
    runCountdown();
  }

  function backToSetup() {
    cancelAnimationFrame(state.race ? state.race.raf : 0);
    state.phase = 'setup';
    stopFireworks();
    showScreen('setup');
    renderPlayers();
    el.screenSetup.scrollTop = 0;
  }

  /* ============================================================
   * 이벤트 연결
   * ============================================================ */
  el.btnAdd.addEventListener('click', function () {
    var res = addNames(el.nameInput.value);
    if (res.added) {
      el.nameInput.value = '';
      el.nameInput.focus();
      if (res.full) {
        el.startHint.classList.add('warn');
        el.startHint.textContent = '최대 16명까지 넣을 수 있어요';
      }
    } else if (res.full) {
      el.startHint.classList.add('warn');
      el.startHint.textContent = '최대 16명까지 넣을 수 있어요';
    } else if (res.dup) {
      el.startHint.classList.add('warn');
      el.startHint.textContent = '이미 있는 이름이에요';
    } else {
      el.nameInput.focus();
    }
  });

  el.nameInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      el.btnAdd.click();
    }
  });

  el.btnStart.addEventListener('click', startRace);
  el.btnAgain.addEventListener('click', playAgain);
  el.btnEdit.addEventListener('click', backToSetup);

  el.btnMute.addEventListener('click', function () {
    Sound.unlock();
    Sound.toggle();
    state.muted = Sound.isMuted();
    save();
  });

  el.btnFullscreen.addEventListener('click', function () {
    var d = document;
    try {
      if (!d.fullscreenElement && !d.webkitFullscreenElement) {
        var p = d.documentElement;
        (p.requestFullscreen || p.webkitRequestFullscreen || function () {}).call(p);
      } else {
        (d.exitFullscreen || d.webkitExitFullscreen || function () {}).call(d);
      }
    } catch (e) { /* 무시 */ }
  });

  // 화면 돌리기/크기 변경 시 오리 크기 다시 맞추기
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (state.phase === 'racing' || state.phase === 'countdown') sizeDucks();
      fxResize();
    }, 120);
  });
  window.addEventListener('orientationchange', function () {
    setTimeout(function () {
      if (state.phase === 'racing' || state.phase === 'countdown') sizeDucks();
    }, 260);
  });

  // 한 번이라도 터치하면 오디오 잠금 해제 (iOS Safari)
  document.addEventListener('pointerdown', function once() {
    Sound.unlock();
    document.removeEventListener('pointerdown', once);
  }, { passive: true });

  /* ============================================================
   * 초기화
   * ============================================================ */
  load();
  Sound.setMuted(state.muted);
  updateMuteButtons();
  renderPlayers();
  syncSegs();
  fxResize();

  // 디버그/검증용 (콘솔에서 상태 확인)
  window.__duckRace = { state: state, start: startRace, playAgain: playAgain };
})();
