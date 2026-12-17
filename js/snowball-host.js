/*
 * snowball-host.js — 전광판/방장 화면 (snowball.html)
 *  · AI 봇 연습(혼자)  · 실시간 방 만들기(Firebase) + 방장도 참가
 *  · 경기 엔진(Sim)을 돌리고 220ms마다 폰에 상태를 방송
 */
(function () {
  'use strict';

  var S = window.SNOW;
  var $ = S.$;
  var App = {
    mode: 'home',                  // home | solo | room
    status: 'idle',                // idle | lobby | count | play | over
    name: '',
    myId: 'host',
    myChar: '🐻',
    meColor: 0,
    bots: 5,
    roomBots: 0,
    roomCode: '',
    dbUrl: '',
    roomPlayers: {},
    lastQ: {},
    lastInputAt: {},
    inputsBusy: false,
    hostPlays: true,
    sim: null,
    arena: null,
    targetMode: 'random',
    targetId: null,
    charging: false,
    chargeStart: 0,
    chargePower: 0,
    evSeq: 0,
    recentEv: [],
    lastStateAt: 0,
    stateBusy: false,
    countIv: 0,
    countText: '',
    feedLines: [],
    lastTargetSig: '',
    resultTimer: 0
  };

  /* ============================ 시작 ============================ */

  function boot() {
    App.arena = new S.Arena($('#arena'), { compact: false });
    App.arena.start();

    App.name = S.storageGet(S.STORAGE.nickname) || '';
    $('#name-input').value = App.name;
    if (App.name) S.$('#name-input').placeholder = App.name;

    wireUI();
    updateHudIdle();
    S.sound.updateButtons();
    // 첫 화면에서도 눈이 내리고 설원이 보이도록
    App.arena.setRoster([]);
    requestAnimationFrame(frame);
    setInterval(gameTick, 33);
  }

  function wireUI() {
    $('#name-input').addEventListener('input', function () {
      App.name = this.value.trim();
      S.storageSet(S.STORAGE.nickname, App.name);
    });

    S.$$('#bot-seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.$$('#bot-seg button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        App.bots = Number(b.dataset.bots) || 3;
        S.sound.click();
      });
    });

    $('#btn-practice').addEventListener('click', function () { startSolo(); });
    $('#btn-create').addEventListener('click', function () { createRoom(); });
    $('#btn-start').addEventListener('click', function () { startRound(); });
    $('#btn-lobby-bots').addEventListener('click', function () {
      App.roomBots = Math.min(12, App.roomBots + 3);
      toast('AI 봇 ' + App.roomBots + '명 대기 중');
      renderLobby();
      S.sound.click();
    });
    $('#btn-copy-link').addEventListener('click', function () {
      S.copyText(S.buildPlayUrl(App.roomCode, App.dbUrl), this);
    });
    $('#btn-lobby-cancel').addEventListener('click', function () { leaveRoom(); });
    $('#chk-host-play').addEventListener('change', function () {
      App.hostPlays = this.checked;
      renderLobby();
    });
    $('#btn-again').addEventListener('click', function () { startRound(); });
    $('#btn-result-home').addEventListener('click', function () { goHome(); });
    $('#btn-full').addEventListener('click', toggleFullscreen);
    $('#targets').addEventListener('click', onTargetClick);

    /* 조작 */
    wireCharge($('#btn-charge'));
    $('#btn-shield').addEventListener('click', doShield);
    $('#btn-random').addEventListener('click', function () {
      App.targetMode = 'random';
      App.targetId = null;
      App.arena.setTarget(null);
      updateRandomBtn();
      S.sound.click();
    });

    document.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!App.charging) beginCharge();
      } else if (e.code === 'KeyQ') {
        doShield();
      } else if (e.code === 'KeyR') {
        App.targetMode = 'random';
        App.targetId = null;
        App.arena.setTarget(null);
        updateRandomBtn();
      }
    });
    document.addEventListener('keyup', function (e) {
      if (e.code === 'Space' && App.charging) {
        e.preventDefault();
        endCharge();
      }
    });
  }

  function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen();
      else document.exitFullscreen();
    } catch (e) { /* 무시 */ }
  }

  /* ============================ 화면 ============================ */

  function showScreen(id) {
    ['screen-home', 'screen-lobby', 'screen-result'].forEach(function (k) {
      var el = $('#' + k);
      if (el) el.classList.toggle('hidden', k !== id);
    });
  }

  function showControls(on) {
    var c = $('#controls');
    if (!c) return;
    c.classList.toggle('hidden', !on);
    if (!on) return;
    document.body.classList.add('playing');
  }

  function goHome() {
    stopRoom();
    var code = App.roomCode;
    if (code) S.Net.deleteRoom(code).catch(function () {});
    App.mode = 'home';
    App.status = 'idle';
    App.sim = null;
    App.charging = false;
    App.arena.setRoster([]);
    App.arena.setMe(null);
    App.arena.setTarget(null);
    App.arena.over = false;
    App.arena.winnerId = null;
    App.arena.fever = false;
    showControls(false);
    showScreen('screen-home');
    hideCountdown();
    clearKillFeed();
    $('#fever-banner').classList.add('hidden');
    updateHudIdle();
    S.storageSet('snowball_last_room', '');
  }

  function clearKillFeed() {
    $('#kill-feed').innerHTML = '';
    App.feedLines = [];
  }

  /* ============================ 참가자 만들기 ============================ */

  function addBotTo(list, i) {
    var used = {};
    list.forEach(function (p) { used[p.char] = 1; });
    var pool = S.BOT_NAMES.filter(function (n) { return !list.some(function (p) { return p.name === n; }); });
    var name = pool.length ? pool[i % pool.length] : ('봇' + (i + 1));
    var chars = S.CHARS.filter(function (c) { return !used[c.e]; });
    var ch = chars.length ? chars[i % chars.length] : S.CHARS[i % S.CHARS.length];
    return {
      id: 'bot_' + i + '_' + Math.random().toString(36).slice(2, 6),
      name: name,
      char: ch.e,
      colorIndex: (list.length) % S.COLORS.length,
      isBot: true
    };
  }

  function buildParticipants() {
    var list = [];
    if (App.mode === 'solo') {
      list.push({ id: App.myId, name: App.name || '나', char: App.myChar, colorIndex: 0, isLocal: true, isHost: true });
      for (var i = 0; i < App.bots; i++) list.push(addBotTo(list, i));
      return list;
    }
    // 실시간 방
    if (App.hostPlays) {
      list.push({ id: App.myId, name: App.name || '방장', char: App.myChar, colorIndex: 0, isLocal: true, isHost: true });
    }
    var pids = Object.keys(App.roomPlayers || {}).sort(function (a, b) {
      var pa = App.roomPlayers[a] || {}, pb = App.roomPlayers[b] || {};
      return (pa.joinedAt || 0) - (pb.joinedAt || 0);
    });
    pids.forEach(function (pid) {
      var p = App.roomPlayers[pid];
      if (!p || !p.name) return;
      list.push({
        id: pid,
        name: String(p.name).slice(0, 10),
        char: p.char || '🐰',
        colorIndex: list.length % S.COLORS.length,
        isBot: false
      });
    });
    for (var b = 0; b < App.roomBots && list.length < S.MAX_PLAYERS; b++) list.push(addBotTo(list, b));
    return list.slice(0, S.MAX_PLAYERS);
  }

  /* ============================ 경기 시작 ============================ */

  function startSolo() {
    App.mode = 'solo';
    App.roomCode = '';
    App.myId = 'host';
    App.myChar = App.myChar || '🐻';
    showScreen(null);
    startRound();
  }

  function buildSim() {
    var people = buildParticipants();
    var sim = new S.Sim({ onEvent: onSimEvent, maxHp: S.MAX_HP });
    people.forEach(function (p) {
      sim.addFighter({
        id: p.id, name: p.name, char: p.char, colorIndex: p.colorIndex,
        isBot: p.isBot, isLocal: !!p.isLocal, isHost: !!p.isHost
      });
    });
    App.sim = sim;
    App.lastQ = {};
    App.lastInputAt = {};
    App.charging = false;
    App.chargePower = 0;
    App.targetId = null;
    App.targetMode = 'random';
    updateRandomBtn();
    App.arena.setRoster(people.map(function (p) {
      return { id: p.id, name: p.name, char: p.char, colorIndex: p.colorIndex, isBot: p.isBot };
    }));
    var meThere = people.some(function (p) { return p.id === App.myId; });
    App.arena.setMe(meThere ? App.myId : null);
    App.arena.setTarget(null);
    App.arena.over = false;
    App.arena.winnerId = null;
    App.arena.fever = false;
    App.arena.sudden = false;
    App.arena.fighters.forEach(function (f) { f.hp = S.MAX_HP; f.alive = true; f.dieT = 0; });
    showControls(meThere);
    clearKillFeed();
    renderTargets(true);
    updateHud();
  }

  function startRound() {
    clearTimeout(App.resultTimer);
    clearInterval(App.countIv);
    showScreen(null);

    if (App.mode === 'room') {
      // 폰이 방금 들어왔을 수 있으니 최신 명단을 먼저 받아 옵니다
      S.Net.getPlayers(App.roomCode).then(function (p) {
        App.roomPlayers = p || {};
        beginRound();
      }).catch(function () { beginRound(); });
    } else {
      beginRound();
    }
  }

  function beginRound() {
    buildSim();
    App.roundWallStart = Date.now();

    App.status = 'count';
    App.countText = '3';
    broadcastNow();

    var n = 3;
    showCountdown(String(n));
    S.sound.count();
    App.countIv = setInterval(function () {
      n--;
      if (n > 0) {
        App.countText = String(n);
        showCountdown(String(n));
        S.sound.count();
        broadcastNow();
      } else {
        clearInterval(App.countIv);
        App.countIv = 0;
        App.countText = '';
        showCountdown('출발!', true);
        S.sound.go();
        App.status = 'play';
        App.sim.start(now());
        broadcastNow();
        setTimeout(hideCountdown, 420);
      }
    }, 900);
  }

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function showCountdown(text, go) {
    var el = $('#countdown');
    el.classList.remove('hidden');
    var num = el.querySelector('.num');
    num.textContent = text;
    num.classList.toggle('go', !!go);
    num.style.animation = 'none';
    void num.offsetWidth;
    num.style.animation = '';
  }
  function hideCountdown() { $('#countdown').classList.add('hidden'); }

  /* ============================ 시뮬레이션 → 화면 ============================ */

  function onSimEvent(type, data) {
    App.arena.applyEvent(type, data);
    if (App.mode === 'room') queueEvent(type, data);

    switch (type) {
      case 'throw': S.sound.throwBall(data.kind); break;
      case 'hit':
        S.sound.hit(data.dmg, data.kind);
        if (data.toId === App.myId) flashHit();
        if (data.kind === 'king') toast('👑 왕눈덩이 명중!', 900);
        break;
      case 'block': S.sound.block(); break;
      case 'shield': S.sound.shieldOn(); break;
      case 'kill': S.sound.kill(); addKillFeed(data); break;
      case 'fever':
        S.sound.fever();
        $('#fever-banner').classList.toggle('hidden', !data.on);
        if (data.on && data.sudden) $('#fever-banner').textContent = '💀 서든데스! 공격력 3배';
        else $('#fever-banner').textContent = '🔥 피버 타임! 공격력 2배';
        break;
      case 'over': handleOver(data); break;
    }
  }

  function flashHit() {
    var el = $('#hit-flash');
    el.style.opacity = '1';
    setTimeout(function () { el.style.opacity = '0'; }, 110);
  }

  function addKillFeed(d) {
    var el = $('#kill-feed');
    var line = document.createElement('div');
    line.className = 'kill-line' + (App.sim && App.sim.fever ? ' fever' : '');
    line.innerHTML = '<span class="who">' + S.esc(d.killerName || '사고') + '</span> ❄️→ ' +
      S.esc(d.name || '선수') + ' <b>탈락!</b>';
    el.appendChild(line);
    while (el.children.length > 5) el.removeChild(el.firstChild);
    setTimeout(function () {
      line.classList.add('out');
      setTimeout(function () { if (line.parentNode) line.parentNode.removeChild(line); }, 500);
    }, 5200);
  }

  function handleOver(data) {
    App.status = 'over';
    App.charging = false;
    updateChargeUI(0);
    broadcastNow();
    if (data.winnerId && data.winnerId === App.myId) S.sound.win();
    else if (data.winnerId) S.sound.lose();

    clearTimeout(App.resultTimer);
    App.resultTimer = setTimeout(function () {
      showResult(data);
    }, 1500);
  }

  function showResult(data) {
    var sim = App.sim;
    if (!sim) return;
    var ranking = sim.ranking();
    var winner = data.winnerId ? sim.get(data.winnerId) : null;
    $('#result-emoji').textContent = winner ? winner.char : '⛄';
    $('#result-name').textContent = winner ? winner.name : '생존자 없음';
    $('#result-sub').textContent = data.reason === 'time' ? '제한 시간 종료 — 체력이 가장 많아 우승!' : '최후의 생존자 우승!';

    /* 배지: 킬왕 / 생존왕 / 왕눈덩이 */
    var killKing = sim.fighters.slice().sort(function (a, b) { return b.kills - a.kills; })[0];
    var badges = [];
    if (winner) badges.push('<span class="badge">🏆 생존왕 ' + S.esc(winner.name) + '</span>');
    if (killKing && killKing.kills > 0) badges.push('<span class="badge">🎯 킬왕 ' + S.esc(killKing.name) + ' (' + killKing.kills + '킬)</span>');
    if (winner && winner.kills >= 3) badges.push('<span class="badge">👑 눈싸움 고수</span>');
    if (sim.sudden) badges.push('<span class="badge">💀 서든데스까지 간 승부</span>');
    $('#result-badges').innerHTML = badges.join('');

    var html = '';
    ranking.forEach(function (f, i) {
      var st = f.alive ? '생존' : '탈락';
      html += '<li class="rank-row' + (f.id === App.myId ? ' me' : '') + (i === 0 ? ' first' : '') + (f.alive ? '' : ' dead') + '" style="--c:' + S.COLORS[f.colorIndex % S.COLORS.length] + '">' +
        '<span class="rk">' + (i + 1) + '</span>' +
        '<span class="em">' + f.char + '</span>' +
        '<span class="nm">' + S.esc(f.name) + (f.isBot ? ' <small style="opacity:.5">AI</small>' : '') + '</span>' +
        '<span class="kl">🎯 ' + f.kills + '</span>' +
        '<span class="st">' + st + '</span>' +
        '</li>';
    });
    $('#result-list').innerHTML = html;
    showScreen('screen-result');
    showControls(false);
    hideCountdown();
    $('#fever-banner').classList.add('hidden');
    $('#hud-fever').classList.add('hidden');
    $('#hud-sudden').classList.add('hidden');
  }

  /* ============================ 프레임 루프 ============================ */

  /* 경기 엔진은 rAF와 별도의 타이머로도 돌립니다 —
     TV 탭이 다른 탭 뒤로 가도(백그라운드 스로틀) 경기가 멈추지 않게 */
  function gameTick() {
    var t = now();
    if (App.sim && App.status === 'play') {
      App.sim.update(t);
      App.arena.applySim(App.sim, t);
      broadcastTick();
    }
  }

  function frame() {
    if (App.status === 'play' || App.status === 'over') updateHud();
    updateChargeUI(App.charging ? chargePower() : 0);
    if (App.status === 'play') {
      renderTargets(false);
      updateShieldUI();
    }
    requestAnimationFrame(frame);
  }

  /* ============================ HUD ============================ */

  function updateHudIdle() {
    $('#hud-alive').innerHTML = '👥 <b>0</b> 생존';
    $('#hud-time').textContent = '⏱ 0:00';
    $('#hud-fever').classList.add('hidden');
    $('#hud-sudden').classList.add('hidden');
  }

  function updateHud() {
    var sim = App.sim;
    if (!sim) return updateHudIdle();
    var alive = sim.alive().length;
    $('#hud-alive').innerHTML = '👥 <b>' + alive + '</b> 생존 / ' + sim.fighters.length;
    var t = App.status === 'play' ? Math.max(0, now() - sim.startedAt) : (App.status === 'over' ? sim.now - sim.startedAt : 0);
    $('#hud-time').textContent = '⏱ ' + S.fmtClock(t);
    $('#hud-fever').classList.toggle('hidden', !sim.fever || sim.sudden);
    $('#hud-sudden').classList.toggle('hidden', !sim.sudden);
    if (sim.sudden) $('#hud-fever').classList.add('hidden');
  }

  function myFighter() {
    if (!App.sim) return null;
    return App.sim.get(App.myId);
  }

  function updateRandomBtn() {
    var b = $('#btn-random');
    b.classList.toggle('on', App.targetMode === 'random');
    b.querySelector('span:last-child').textContent = App.targetMode === 'random' ? '랜덤' : '저격';
  }

  /* ============================ 타겟 칩 ============================ */

  function renderTargets(force) {
    var sim = App.sim;
    if (!sim) return;
    var others = sim.fighters.filter(function (f) { return f.id !== App.myId; });
    var structSig = others.map(function (f) { return f.id + (f.alive ? '1' : '0'); }).join(',') +
      '|' + App.targetMode + '|' + (App.targetId || '');

    if (force || structSig !== App.lastTargetSig) {
      App.lastTargetSig = structSig;
      var html = '<button class="tchip random' + (App.targetMode === 'random' ? ' sel' : '') + '" data-id=""><span>🎯</span><span class="tname">랜덤 타겟</span></button>';
      others.forEach(function (f) {
        html += '<button class="tchip' + (App.targetMode === 'manual' && App.targetId === f.id ? ' sel' : '') + (f.alive ? '' : ' dead') + '" data-id="' + S.esc(f.id) + '">' +
          '<span>' + f.char + '</span><span class="tname">' + S.esc(f.name) + '</span>' +
          '<span class="thp"><i data-hp="' + S.esc(f.id) + '" style="width:' + Math.round(100 * f.hp / (f.maxHp || S.MAX_HP)) + '%"></i></span>' +
          '</button>';
      });
      $('#targets').innerHTML = html;
      App.chipHp = {};
      S.$$('#targets .thp i').forEach(function (i) { App.chipHp[i.dataset.hp] = i; });
    } else if (App.chipHp) {
      others.forEach(function (f) {
        var i = App.chipHp[f.id];
        if (i) i.style.width = Math.round(100 * f.hp / (f.maxHp || S.MAX_HP)) + '%';
      });
    }
    App.arena.setTarget(App.targetMode === 'manual' ? App.targetId : null);
  }

  function onTargetClick(e) {
    var b = e.target.closest ? e.target.closest('.tchip') : null;
    if (!b) return;
    var id = b.dataset.id;
    if (!id) {
      App.targetMode = 'random';
      App.targetId = null;
    } else {
      App.targetMode = 'manual';
      App.targetId = id;
    }
    App.lastTargetSig = '';
    updateRandomBtn();
    renderTargets(true);
    S.sound.click();
  }

  /* ============================ 차지 & 던지기 ============================ */

  function chargePower() {
    if (!App.charging) return 0;
    return S.clamp((now() - App.chargeStart) / S.CHARGE_MS, 0, 1);
  }

  function canPlay() {
    if (App.status !== 'play') return false;
    var me = myFighter();
    return !!me && me.alive;
  }

  function beginCharge() {
    if (!canPlay()) {
      if (App.status === 'play' && myFighter() && !myFighter().alive) toast('탈락했어요 — 관전 중 ⛄');
      return;
    }
    var me = myFighter();
    if (now() - me.lastThrowAt < S.COOLDOWN_MS) return;
    App.charging = true;
    App.chargeStart = now();
    App.chargePower = 0;
    App.arena.setCharging(0.001, App.myId);
    S.sound.ensure();
    S.sound.pack();
  }

  function endCharge() {
    if (!App.charging) return;
    var power = chargePower();
    App.charging = false;
    App.chargePower = 0;
    App.arena.setCharging(0, App.myId);
    updateChargeUI(0);
    var me = myFighter();
    if (!me || !me.alive) return;
    power = Math.max(0.1, power);
    var kind = S.ballFor(power).kind;
    var targetId = pickTarget();
    if (!targetId) return;
    if (App.sim.throwBall(me.id, targetId, power, now())) {
      S.sound.throwBall(kind);
      App.lastTargetSig = '';
    }
  }

  function pickTarget() {
    var sim = App.sim;
    if (!sim) return null;
    if (App.targetMode === 'manual' && App.targetId) {
      var t = sim.get(App.targetId);
      if (t && t.alive) return t.id;
    }
    return sim.randomTargetFor(App.myId);
  }

  function wireCharge(btn) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      btn.setPointerCapture && btn.setPointerCapture(e.pointerId);
      beginCharge();
    });
    btn.addEventListener('pointerup', function (e) { e.preventDefault(); endCharge(); });
    btn.addEventListener('pointercancel', function () { endCharge(); });
    btn.addEventListener('pointerleave', function () { if (App.charging) endCharge(); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function updateChargeUI(power) {
    var btn = $('#btn-charge'), fill = $('#charge-fill'), pct = $('#charge-pct');
    if (!btn) return;
    var p = Math.round(Math.max(0, Math.min(1, power)) * 100);
    fill.style.width = p + '%';
    pct.textContent = p + '%';
    btn.classList.toggle('king', p >= 80);
    var me = myFighter();
    var cooling = me ? (now() - me.lastThrowAt < S.COOLDOWN_MS) : false;
    var label = btn.querySelector('.charge-label');
    if (!App.charging && label) {
      label.style.opacity = cooling ? '.55' : '1';
    }
    if (App.charging) S.sound.pack();
  }

  function doShield() {
    if (!canPlay()) return;
    var me = myFighter();
    if (!App.sim.useShield(me.id, now())) {
      if (now() < me.shieldCd) toast('방패는 아직 준비 중… ' + Math.ceil((me.shieldCd - now()) / 1000) + '초');
      return;
    }
    S.sound.shieldOn();
    updateShieldUI();
  }

  function updateShieldUI() {
    var btn = $('#btn-shield'), cd = btn.querySelector('.cd');
    var me = myFighter();
    if (!me) return;
    var left = me.shieldCd - now();
    var ready = left <= 0;
    btn.classList.toggle('ready', ready);
    btn.classList.toggle('cool', !ready);
    cd.classList.toggle('hidden', ready);
    if (!ready) cd.textContent = Math.ceil(left / 1000);
    else cd.textContent = '';
  }

  /* ============================ 실시간 방 ============================ */

  function createRoom() {
    App.dbUrl = S.getDatabaseURL();
    S.Net.init(App.dbUrl);
    if (!S.Net.isConfigured()) {
      toast('Firebase 주소가 비어 있어요 (js/config.js)', 4000, true);
      return;
    }
    var btn = $('#btn-create');
    btn.disabled = true;
    tryCreateRoom(0, btn);
  }

  function tryCreateRoom(attempt, btn) {
    var code = S.randomRoomCode();
    S.Net.getRoom(code).then(function (room) {
      var busy = room && room.players && Object.keys(room.players).length > 0;
      if (busy && attempt < 4) return tryCreateRoom(attempt + 1, btn);
      return S.Net.createRoom(code, { hostName: App.name || '방장' }).then(function () {
        enterLobby(code);
      });
    }).catch(function (err) {
      toast(err.message || '방을 만들지 못했어요', 4200, true);
    }).then(function () {
      if (btn) btn.disabled = false;
    });
  }

  function enterLobby(code) {
    App.mode = 'room';
    App.roomCode = code;
    App.status = 'lobby';
    App.roomPlayers = {};
    App.roomBots = 0;
    App.lastQ = {};
    App.lastInputAt = {};
    App.sim = null;
    App.hostPlays = $('#chk-host-play').checked;
    App.myId = 'host';
    S.storageSet('snowball_last_room', code);
    $('#lobby-code').textContent = code;
    S.renderQR($('#lobby-qr'), S.buildPlayUrl(code, App.dbUrl));
    $('#lobby-status').textContent = '폰이 입장하면 여기에 바로 나타나요. 혼자면 AI 봇을 채워서 시작해도 돼요!';
    showScreen('screen-lobby');
    showControls(false);
    renderLobby();
    startRoomPolling();
    S.sound.joined();
    broadcastNow();
  }

  var pollTimer = 0;

  function startRoomPolling() {
    stopPolling();
    pollTimer = setInterval(pollRoom, 1200);
    pollRoom();
  }
  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = 0;
  }

  function pollRoom() {
    if (App.mode !== 'room') return;
    S.Net.getPlayers(App.roomCode).then(function (players) {
      var prevCount = Object.keys(App.roomPlayers || {}).length;
      App.roomPlayers = players || {};
      // 새로 들어온 폰만 반영 (방장이 방을 새로 만들 때 player가 남아 있는 경우 대비)
      Object.keys(App.roomPlayers).forEach(function (pid) {
        var p = App.roomPlayers[pid];
        if (p && !p.colorIndex && p.colorIndex !== 0) { /* noop */ }
      });
      var nowCount = Object.keys(App.roomPlayers).length;
      if (nowCount > prevCount) S.sound.joined();
      if (App.status === 'lobby') renderLobby();
      else updateLobbyChipsOnly();
    }).catch(function () { /* 잠깐 끊겨도 다음에 다시 */ });
  }

  function updateLobbyChipsOnly() {
    var chips = $('#lobby-players');
    if (!chips) return;
    chips.innerHTML = lobbyChipsHtml();
  }

  function lobbyChipsHtml() {
    var html = '';
    if (App.hostPlays) {
      html += '<span class="pchip me"><span class="dot" style="background:' + S.COLORS[0] + '"></span>🐻 ' + S.esc(App.name || '방장') + ' <small>TV</small></span>';
    }
    Object.keys(App.roomPlayers || {}).sort(function (a, b) {
      return (App.roomPlayers[a].joinedAt || 0) - (App.roomPlayers[b].joinedAt || 0);
    }).forEach(function (pid, i) {
      var p = App.roomPlayers[pid];
      if (!p || !p.name) return;
      var ci = ((App.hostPlays ? 1 : 0) + i) % S.COLORS.length;
      html += '<span class="pchip"><span class="dot" style="background:' + S.COLORS[ci] + '"></span>' + (p.char || '🐰') + ' ' + S.esc(p.name) + '</span>';
    });
    for (var b = 0; b < App.roomBots; b++) {
      html += '<span class="pchip" style="opacity:.75"><span class="dot" style="background:#6f8bad"></span>🤖 AI</span>';
    }
    if (!html) html = '<span class="chip-empty">아직 아무도 없어요 — 폰으로 입장!</span>';
    return html;
  }

  function renderLobby() {
    var count = Object.keys(App.roomPlayers || {}).length + (App.hostPlays ? 1 : 0) + App.roomBots;
    $('#lobby-count').textContent = count;
    $('#lobby-players').innerHTML = lobbyChipsHtml();
    $('#btn-start').textContent = count >= 2 ? '▶ 경기 시작 (' + count + '명)' : '▶ 경기 시작';
    var hasPlayer = Object.keys(App.roomPlayers || {}).length > 0;
    $('#lobby-status').textContent = !hasPlayer
      ? '아직 폰이 없어요. QR을 찍거나 방 코드 ' + App.roomCode + ' 를 입력하면 바로 들어와요!'
      : (count >= 2 ? '준비 완료! 시작을 누르면 3·2·1 카운트다운이 떠요.' : '한 명 더 필요해요. AI 봇을 채워도 좋아요.');
  }

  function leaveRoom() {
    var code = App.roomCode;
    stopRoom();
    App.mode = 'home';
    App.status = 'idle';
    showControls(false);
    showScreen('screen-home');
    App.arena.setRoster([]);
    App.sim = null;
    if (code) S.Net.deleteRoom(code).catch(function () {});
    S.storageSet('snowball_last_room', '');
  }

  function stopRoom() {
    stopPolling();
    if (App.inputTimer) { clearInterval(App.inputTimer); App.inputTimer = 0; }
    if (App.stateTimer) { clearInterval(App.stateTimer); App.stateTimer = 0; }
    if (App.countIv) { clearInterval(App.countIv); App.countIv = 0; }
    clearTimeout(App.resultTimer);
  }

  /* ---------- 폰 입력 읽기 ---------- */
  function startInputPolling() {
    if (App.inputTimer) clearInterval(App.inputTimer);
    App.inputTimer = setInterval(pollInputs, S.INPUT_POLL_MS);
  }

  function pollInputs() {
    if (App.mode !== 'room' || App.status !== 'play' || App.inputsBusy) return;
    if (!App.sim) return;
    App.inputsBusy = true;
    S.Net.getInputs(App.roomCode).then(function (inputs) {
      App.inputsBusy = false;
      if (!inputs || !App.sim) return;
      var t = now();
      Object.keys(inputs).forEach(function (pid) {
        var inp = inputs[pid];
        if (!inp) return;
        // 폰이 보낸 시각(at)으로 중복 처리 방지 — 새로고침해도 이어서 됨
        if (!(Number(inp.at) > (App.lastInputAt[pid] || 0))) return;
        App.lastInputAt[pid] = Number(inp.at) || 0;
        handleRemoteInput(pid, inp, t);
      });
    }).catch(function () { App.inputsBusy = false; });
  }

  function handleRemoteInput(pid, inp, t) {
    var sim = App.sim;
    var f = sim.get(pid);
    if (!f) return;
    // 이번 판이 시작되기 전에 눌러 둔 입력은 무시 (판 시작하자마자 유령 눈덩이 방지)
    if (inp.at && App.roundWallStart && inp.at < App.roundWallStart - 80) return;
    if (inp.sh) {
      sim.useShield(pid, t);
    }
    var power = Number(inp.p) || 0;
    if (power > 0) {
      var target = inp.tg && sim.get(inp.tg) && sim.get(inp.tg).alive ? inp.tg : sim.randomTargetFor(pid);
      if (target) sim.throwBall(pid, target, S.clamp(power / 100, 0.05, 1), t);
    }
    if (!f.isBot && f.name && f.disconnected) {
      f.disconnected = false;
    }
  }

  /* ---------- 상태 방송 ---------- */
  function queueEvent(type, data) {
    App.evSeq++;
    App.recentEv.push(S.Net.encodeEvent(App.evSeq, { type: type, data: data }));
    if (App.recentEv.length > S.MAX_EVENTS) App.recentEv.shift();
  }

  function buildState() {
    var sim = App.sim;
    var st = App.status === 'play' ? 'play' : (App.status === 'over' ? 'over' : (App.status === 'count' ? 'count' : 'lobby'));
    var snap = sim ? sim.snapshot() : { p: {}, al: 0, fv: 0, sd: 0, w: '', t: 0 };
    return {
      st: st,
      seq: App.evSeq,
      cd: App.status === 'count' ? App.countText : '',
      t: snap.t,
      al: snap.al,
      fv: snap.fv,
      sd: snap.sd,
      w: snap.w || '',
      p: snap.p,
      r: sim ? sim.fighters.map(function (f) {
        return [f.id, f.name, f.char, f.colorIndex, f.isBot ? 1 : 0];
      }) : [],
      ev: App.recentEv.slice(-S.MAX_EVENTS),
      at: Date.now(),
      round: sim ? sim.round : 0
    };
  }

  function broadcastNow() {
    if (App.mode !== 'room' || !App.roomCode) return;
    if (App.stateBusy) return;
    App.stateBusy = true;
    var state = buildState();
    S.Net.putState(App.roomCode, state).catch(function () {}).then(function () {
      App.stateBusy = false;
    });
  }

  var lastBroadcast = 0;
  function broadcastTick() {
    var t = now();
    if (t - lastBroadcast < S.STATE_MS) return;
    lastBroadcast = t;
    broadcastNow();
  }

  /* 방 상태가 'play'로 바뀌면 폰 입력 읽기 시작 */
  function ensureRoomLoops() {
    if (App.mode !== 'room') return;
    if (App.status === 'play' && !App.inputTimer) startInputPolling();
    if (App.status !== 'play' && App.inputTimer) {
      clearInterval(App.inputTimer);
      App.inputTimer = 0;
    }
  }

  /* ============================ 토스트 ============================ */

  var toastTimer = 0;
  function toast(msg, ms, isError) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1800);
  }

  /* ============================ 상태 전환 감시 ============================ */

  var lastStatus = '';
  setInterval(function () {
    if (App.status !== lastStatus) {
      lastStatus = App.status;
      ensureRoomLoops();
      if (App.status === 'play' && App.mode === 'room') startInputPolling();
      if (App.status !== 'play' && App.inputTimer) { clearInterval(App.inputTimer); App.inputTimer = 0; }
      if (App.status === 'play') {
        hideCountdown();
      }
    }
    if (App.status === 'play') updateShieldUI();
    if (App.mode === 'room' && (App.status === 'play' || App.status === 'lobby')) {
      // 폰이 떠난 사람 정리 (마지막 소식 20초)
      var stale = [];
      var t = Date.now();
      Object.keys(App.roomPlayers || {}).forEach(function (pid) {
        var p = App.roomPlayers[pid];
        if (p && p.seen && t - p.seen > S.SEEN_MS) stale.push(pid);
      });
      if (stale.length) {
        stale.forEach(function (pid) { delete App.roomPlayers[pid]; });
        if (App.status === 'lobby') renderLobby();
      }
    }
  }, 500);

  document.addEventListener('DOMContentLoaded', boot);
  App._debug = function () { return { App: App, sim: App.sim }; };
  window.SNOW_HOST = App;
})();
