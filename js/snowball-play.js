/*
 * snowball-play.js — 폰 참가 화면 (snowball-play.html)
 *  · 방 코드/QR로 실시간 방 참가  · AI 봇과 혼자 연습
 *  · 방장이 보내는 상태(200ms)를 받아 미니 설원 아레나에 그림
 *  · 꾹 눌러 모은 파워를 Firebase inputs/{pid} 로 전송
 */
(function () {
  'use strict';

  var S = window.SNOW;
  var $ = S.$;

  var P = {
    mode: 'home',            // home | solo | room
    status: 'home',          // home | wait | play | over
    name: '',
    charIndex: 0,
    roomCode: '',
    dbUrl: '',
    pid: '',
    meId: '',
    roster: [],
    arena: null,
    sim: null,
    targetMode: 'random',
    targetId: null,
    charging: false,
    chargeStart: 0,
    power: 0,
    q: 0,
    pendingThrows: [],
    lastThrowAt: -9999,
    shieldReadyAt: 0,
    lastEvSeq: 0,
    pollTimer: 0,
    pollBusy: false,
    playersTimer: 0,
    seenTimer: 0,
    lastState: null,
    lastStateAt: 0,
    statusAt: 0,
    feedTimer: 0,
    lastRosterSig: '',
    soloBots: 4,
    roomPlayers: {}
  };

  /* ============================ 시작 ============================ */

  function boot() {
    P.arena = new S.Arena($('#arena'), { compact: true });
    P.arena.start();
    requestAnimationFrame(frame);

    P.name = S.storageGet(S.STORAGE.nickname) || '';
    var savedChar = Number(S.storageGet(S.STORAGE.char));
    P.charIndex = isFinite(savedChar) && savedChar >= 0 && savedChar < S.CHARS.length ? savedChar : 0;
    $('#name-input').value = P.name;

    renderCharGrid();
    wireUI();
    S.sound.updateButtons();

    /* QR 링크(?room=1234&db=...)로 들어오면 코드를 채워 줌 */
    var params = new URLSearchParams(location.search);
    var room = params.get('room');
    var db = params.get('db');
    if (db && S.isValidDbUrl(db)) S.storageSet(S.STORAGE.firebaseUrl, S.normalizeDbUrl(db));
    if (room && S.isRoomCode(room)) {
      $('#code-input').value = room;
      toast('방 코드 ' + room + ' 이 채워졌어요 — 이름 고르고 참가!', 2600);
      if (!P.name) setTimeout(function () { $('#name-input').focus(); }, 500);
    }
  }

  function renderCharGrid() {
    var grid = $('#char-grid');
    grid.innerHTML = S.CHARS.map(function (c, i) {
      return '<button type="button" class="char-btn' + (i === P.charIndex ? ' on' : '') + '" data-i="' + i + '" aria-label="' + c.n + '">' + c.e + '</button>';
    }).join('');
    S.$$('.char-btn', grid).forEach(function (b) {
      b.addEventListener('click', function () {
        P.charIndex = Number(b.dataset.i) || 0;
        S.$$('.char-btn', grid).forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        S.storageSet(S.STORAGE.char, P.charIndex);
        S.sound.click();
      });
    });
  }

  function wireUI() {
    $('#name-input').addEventListener('input', function () {
      P.name = this.value.trim();
      S.storageSet(S.STORAGE.nickname, P.name);
    });
    $('#btn-solo').addEventListener('click', startSolo);
    $('#btn-join').addEventListener('click', joinRoom);
    $('#code-input').addEventListener('input', function () {
      this.value = this.value.replace(/[^0-9]/g, '').slice(0, 4);
    });
    $('#code-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') joinRoom();
    });
    $('#btn-wait-leave').addEventListener('click', leaveRoom);
    $('#btn-res-home').addEventListener('click', leaveRoom);
    $('#btn-res-again').addEventListener('click', function () {
      if (P.mode === 'solo') startSolo();
      else toast('TV에서 ‘한 판 더’를 누르면 다시 시작돼요!', 2400);
    });
    wireCharge($('#btn-charge'));
    $('#btn-shield').addEventListener('click', doShield);
    $('#btn-random').addEventListener('click', function () {
      P.targetMode = 'random';
      P.targetId = null;
      updateRandomBtn();
      S.sound.click();
    });
    $('#targets').addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.tchip') : null;
      if (!b) return;
      var id = b.dataset.id;
      if (!id) { P.targetMode = 'random'; P.targetId = null; }
      else { P.targetMode = 'manual'; P.targetId = id; }
      P.lastRosterSig = '';
      updateRandomBtn();
      renderTargets(true);
      S.sound.click();
    });
  }

  /* ============================ 혼자 연습 ============================ */

  function startSolo() {
    var name = (P.name || $('#name-input').value || '').trim() || ('눈사람' + S.randInt(10, 99));
    P.name = name;
    S.storageSet(S.STORAGE.nickname, name);
    P.mode = 'solo';
    P.meId = 'me';
    P.q = 0;
    P.pendingThrows = [];
    $('#room-tag-box').innerHTML = '🤖 연습';

    var sim = new S.Sim({ onEvent: onSimEvent });
    sim.addFighter({ id: 'me', name: name, char: S.CHARS[P.charIndex].e, colorIndex: 0, isLocal: true });
    for (var i = 0; i < P.soloBots; i++) {
      sim.addFighter({
        id: 'bot' + i,
        name: S.BOT_NAMES[i % S.BOT_NAMES.length],
        char: S.CHARS[(P.charIndex + i + 3) % S.CHARS.length].e,
        colorIndex: (i + 1) % S.COLORS.length,
        isBot: true
      });
    }
    P.sim = sim;
    var roster = sim.fighters.map(function (f) {
      return { id: f.id, name: f.name, char: f.char, colorIndex: f.colorIndex, isBot: f.isBot };
    });
    P.arena.setRoster(roster);
    P.arena.setMe('me');
    P.arena.setTarget(null);
    P.arena.fever = false;
    P.arena.over = false;
    P.arena.winnerId = null;
    P.lastEvSeq = 0;
    P.pendingThrows = [];
    showApp(true);
    hideScreens();
    clearFeed();
    startSoloRound();
  }

  function startSoloRound() {
    if (!P.sim) return;
    P.status = 'count';
    P.targetMode = 'random';
    P.targetId = null;
    P.shieldReadyAt = 0;
    P.lastThrowAt = -9999;
    P.arena.over = false;
    P.arena.winnerId = null;
    P.arena.fighters.forEach(function (f) { f.hp = S.MAX_HP; f.alive = true; f.dieT = 0; });
    $('#arena-wrap').classList.remove('show-dead');
    showApp(true);
    hideScreens();
    renderTargets(true);
    updateHud();
    countdown(3, function () {
      S.sound.go();
      P.status = 'play';
      P.sim.start(now());
    });
  }

  /* ============================ 방 참가 ============================ */

  function joinRoom() {
    var code = ($('#code-input').value || '').trim();
    var err = $('#home-error');
    err.textContent = '';
    if (!S.isRoomCode(code)) { err.textContent = '방 코드 4자리를 입력해 주세요.'; return; }
    var db = S.getDatabaseURL();
    if (!S.isValidDbUrl(db)) { err.textContent = '서버 주소가 없어요. TV 화면의 QR로 다시 들어와 주세요.'; return; }

    P.name = (P.name || $('#name-input').value || '').trim() || ('눈사람' + S.randInt(10, 99));
    S.storageSet(S.STORAGE.nickname, P.name);
    P.roomCode = code;
    P.dbUrl = S.normalizeDbUrl(db);
    S.Net.init(P.dbUrl);

    var btn = $('#btn-join');
    btn.disabled = true;
    err.textContent = '입장 중…';

    S.Net.getRoom(code).then(function (room) {
      if (!room) throw new S.NetError('그 방이 없어요. TV 화면의 코드를 다시 확인해 주세요.', 0);
      var players = room.players || {};
      var count = Object.keys(players).length;
      if (count >= S.MAX_PLAYERS) throw new S.NetError('방이 꽉 찼어요 (최대 ' + S.MAX_PLAYERS + '명).', 0);

      P.pid = S.storageGet(S.STORAGE.pid + code) || ('p_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4));
      S.storageSet(S.STORAGE.pid + code, P.pid);

      // 색상: 방에서 안 쓰는 번호 고르기
      var used = {};
      Object.keys(players).forEach(function (k) { used[players[k].colorIndex] = 1; });
      var ci = 0;
      while (used[ci] && ci < S.COLORS.length) ci++;

      return S.Net.putPlayer(code, P.pid, {
        name: P.name.slice(0, 10),
        char: S.CHARS[P.charIndex].e,
        colorIndex: ci,
        joinedAt: Date.now(),
        seen: Date.now()
      }).then(function () { return room; });
    }).then(function (room) {
      P.mode = 'room';
      P.meId = P.pid;
      P.q = 0;
      P.lastEvSeq = 0;
      P._gotFirst = false;
      P.pendingThrows = [];
      P.status = 'wait';
      P.roomPlayers = room.players || {};
      $('#wait-code').textContent = code;
      $('#room-tag-box').innerHTML = '방 <b id="room-tag">' + S.esc(code) + '</b>';
      showScreens('wait');
      showApp(false);
      startPolling();
      startSeen();
      S.sound.joined();
      toast('입장 완료! TV 화면을 봐 주세요 🎉', 2200);
    }).catch(function (e) {
      err.textContent = e && e.message ? e.message : '입장하지 못했어요.';
    }).then(function () {
      btn.disabled = false;
    });
  }

  function startPolling() {
    stopPolling();
    var tick = function () {
      if (P.mode !== 'room') return;
      pollState().then(function () {
        P.pollTimer = setTimeout(tick, S.STATE_POLL_MS);
      });
    };
    tick();
    if (!P.playersTimer) {
      P.playersTimer = setInterval(pollPlayers, 1600);
    }
  }
  function stopPolling() {
    if (P.pollTimer) clearTimeout(P.pollTimer);
    P.pollTimer = 0;
    if (P.playersTimer) clearInterval(P.playersTimer);
    P.playersTimer = 0;
    if (P.seenTimer) clearInterval(P.seenTimer);
    P.seenTimer = 0;
  }

  function startSeen() {
    if (P.seenTimer) clearInterval(P.seenTimer);
    P.seenTimer = setInterval(function () {
      if (P.mode === 'room' && P.pid) S.Net.patchPlayer(P.roomCode, P.pid, { seen: Date.now() }).catch(function () {});
    }, 4000);
  }

  function pollPlayers() {
    if (P.mode !== 'room') return;
    S.Net.getPlayers(P.roomCode).then(function (players) {
      P.roomPlayers = players || {};
      if (P.status === 'wait' || P.status === 'over') {
        $('#wait-players').innerHTML = chipsHtml();
      }
    }).catch(function () {});
  }

  function chipsHtml() {
    var html = '';
    Object.keys(P.roomPlayers || {}).forEach(function (pid) {
      var p = P.roomPlayers[pid];
      if (!p || !p.name) return;
      html += '<span class="pchip">' + (p.char || '🐰') + ' ' + S.esc(p.name) + (pid === P.pid ? ' <b style="color:#ffd166">나</b>' : '') + '</span>';
    });
    return html || '<span class="pchip">아직 아무도 없어요</span>';
  }

  /* ---------- 상태 받기 ---------- */
  function pollState() {
    if (P.pollBusy) return Promise.resolve();
    P.pollBusy = true;
    return S.Net.getState(P.roomCode).then(function (st) {
      P.pollBusy = false;
      applyState(st);
    }).catch(function () {
      P.pollBusy = false;
    });
  }

  function applyState(st) {
    if (!st) {
      if (P.status !== 'home') {
        stopPolling();
        toast('방이 닫혔어요. TV에서 새로 방을 만들어 주세요.', 3200, true);
        goHomeScreen();
      }
      return;
    }
    P.lastState = st;
    P.lastStateAt = Date.now();

    /* 로스터 구성 */
    var roster = (st.r || []).map(function (a) {
      return { id: a[0], name: a[1], char: a[2], colorIndex: a[3] || 0, isBot: !!a[4] };
    });
    var sig = roster.map(function (f) { return f.id + f.char + f.name; }).join('|');
    if (sig !== P.lastRosterSig) {
      P.lastRosterSig = sig;
      P.roster = roster;
      P.arena.setRoster(roster);
      P.lastTargetSig = '';
    }
    P.arena.setMe(P.pid);
    P.arena.applyState(st, S.MAX_HP);

    /* 이벤트 처리 (seq 중복 무시) */
    var evs = st.ev || [];
    if (!P._gotFirst) {
      P._gotFirst = true;
      P.lastEvSeq = st.seq || 0;    // 새로 들어왔을 때 지난 이벤트는 건너뜀
    }
    if (st.st === 'count' && P.status !== 'count') {
      P.lastEvSeq = st.seq || 0;    // 새 판: 지난 이벤트는 건너뜀
      P.pendingThrows = [];
      P.shieldReadyAt = 0;
      P.lastThrowAt = -9999;
    }
    for (var i = 0; i < evs.length; i++) {
      var e = S.Net.decodeEvent(evs[i]);
      if (!e || e.seq <= P.lastEvSeq) continue;
      P.lastEvSeq = e.seq;
      onNetEvent(e);
    }

    /* 상태 전환 */
    if (st.st === 'count') {
      if (P.status !== 'count') {
        setStatus('count');
        hideScreens();
        showApp(true);
        P.arena.over = false;
        P.arena.winnerId = null;
        P.arena.fighters.forEach(function (f) { f.hp = S.MAX_HP; f.alive = true; f.dieT = 0; });
        $('#arena-wrap').classList.remove('show-dead');
        setCountdown(String(st.cd || '3'), false);
        S.sound.count();
      } else if (st.cd && st.cd !== P._lastCd) {
        setCountdown(String(st.cd), false);
        S.sound.count();
      }
      P._lastCd = st.cd || '';
      updateHud();
    } else if (st.st === 'play') {
      P._lastCd = '';
      var inRound = roster.some(function (r) { return r.id === P.pid; });
      if (!inRound) {
        if (P.status !== 'spectate') {
          setStatus('spectate');
          showScreens('wait');
          showApp(false);
          $('#wait-msg').innerHTML = '이번 판은 관전이에요!<br>다음 판이 시작되면 바로 참가돼요 😊';
        }
        return;
      }
      if (P.status !== 'play') {
        setStatus('play');
        hideCountdown();
        P.arena.over = false;
        P.arena.winnerId = null;
        P.arena.fighters.forEach(function (f) { f.dieT = 0; });
        hideScreens();
        showApp(true);
        renderTargets(true);
      }
      updateHud();
      renderTargets(false);
      updateShieldUI();
    } else if (st.st === 'over') {
      if (P.status !== 'over') {
        setStatus('over');
        P.arena.over = true;
        hideCountdown();
        showResult(st, null);
      }
    } else {
      /* lobby — 아직 시작 전 */
      if (P.status === 'play' || P.status === 'over' || P.status === 'spectate') {
        setStatus('wait');
        showScreens('wait');
        showApp(false);
        $('#wait-msg').innerHTML = 'TV 화면이 시작하기를 기다리는 중…<br>준비되면 3·2·1 카운트다운이 떠요!';
      } else if (P.status === 'home') {
        setStatus('wait');
        showScreens('wait');
      }
    }

    /* 방장이 8초 넘게 조용하면 알림 */
    if (st.at && Date.now() - st.at > 9000 && P.status === 'play') {
      /* 한 번만 띄우기 */
      if (!P._hostWarned) {
        P._hostWarned = true;
        toast('TV(방장) 연결이 잠시 끊긴 것 같아요', 2600, true);
      }
    } else if (st.at && Date.now() - st.at < 3000) {
      P._hostWarned = false;
    }
  }

  function setStatus(s) {
    P.status = s;
    P.statusAt = Date.now();
  }

  /* ============================ 이벤트 ============================ */

  function onNetEvent(e) {
    var d = e.data || {};
    if (e.type === 'throw') {
      if (d.fromId === P.pid) {
        var nowMs = Date.now();
        var idx = -1;
        for (var k = 0; k < P.pendingThrows.length; k++) {
          if (nowMs - P.pendingThrows[k] < 3000) { idx = k; break; }
        }
        if (idx >= 0) {
          P.pendingThrows.splice(idx, 1);   // 내 눈덩이는 이미 화면에서 날아가고 있음
          return;
        }
      }
      P.arena.applyEvent('throw', d);
      S.sound.throwBall(d.kind);
      return;
    }
    if (e.type === 'hit') {
      P.arena.applyEvent('hit', d);
      S.sound.hit(d.dmg, d.kind);
      if (d.toId === P.pid) {
        flashHit();
        buzz(60);
      }
      return;
    }
    if (e.type === 'block') {
      P.arena.applyEvent('block', d);
      S.sound.block();
      if (d.toId === P.pid) toast('🛡 방패로 막았어요!', 1200);
      return;
    }
    if (e.type === 'kill') {
      P.arena.applyEvent('kill', d);
      S.sound.kill();
      addFeed(d);
      if (d.toId === P.pid) {
        buzz([80, 60, 120]);
        setTimeout(function () { document.getElementById('arena-wrap').classList.add('show-dead'); }, 300);
      }
      var byName = '';
      P.roster.forEach(function (f) { if (f.id === d.byId) byName = f.name; });
      if (d.byId === P.pid && byName) toast('⛄ ' + (d.name || '상대') + ' 탈락시켰다!', 1500);
      return;
    }
    if (e.type === 'shield') {
      P.arena.applyEvent('shield', d);
      if (d.id === P.pid) { S.sound.shieldOn(); S.$$('#btn-shield').forEach(function (b) { b.classList.add('ready'); }); }
      return;
    }
    if (e.type === 'fever') {
      P.arena.applyEvent('fever', d);
      setFever(d.on && !d.sudden, d.sudden);
      S.sound.fever();
      return;
    }
    if (e.type === 'start') {
      P.lastEvSeq = Math.max(P.lastEvSeq, e.seq);
      return;
    }
    if (e.type === 'over') {
      P.arena.applyEvent('over', d);
      if (d.winnerId === P.pid) S.sound.win();
      else if (d.winnerId) S.sound.lose();
      return;
    }
  }

  function onSimEvent(type, data) {
    /* 혼자 연습 모드 */
    P.arena.applyEvent(type, data);
    switch (type) {
      case 'throw': S.sound.throwBall(data.kind); break;
      case 'hit':
        S.sound.hit(data.dmg, data.kind);
        if (data.toId === P.meId) { flashHit(); buzz(60); }
        break;
      case 'block': S.sound.block(); if (data.toId === P.meId) toast('🛡 방패로 막았어요!', 1200); break;
      case 'shield': S.sound.shieldOn(); break;
      case 'kill':
        S.sound.kill();
        addFeed(data);
        if (data.toId === P.meId) {
          buzz([80, 60, 120]);
          setTimeout(function () { $('#arena-wrap').classList.add('show-dead'); }, 250);
        }
        break;
      case 'fever':
        setFever(data.on && !data.sudden, data.sudden);
        S.sound.fever();
        break;
      case 'over':
        if (data.winnerId === P.meId) S.sound.win();
        else S.sound.lose();
        setTimeout(function () { showResult(P.sim.snapshot(), data); }, 1200);
        break;
    }
  }

  function nameOf(id) {
    var n = '';
    P.roster.forEach(function (f) { if (f.id === id) n = f.name; });
    if (!n && P.sim) {
      var sf = P.sim.get(id);
      if (sf) n = sf.name;
    }
    return n;
  }

  function addFeed(d) {
    var killer = d.killerName || nameOf(d.byId) || '사고';
    var victim = d.name || nameOf(d.toId) || '선수';
    var line = document.createElement('div');
    line.className = 'fl';
    line.innerHTML = '<b>' + S.esc(killer) + '</b> ❄️→ ' + S.esc(victim) + ' 탈락!';
    var feed = $('#feed');
    feed.appendChild(line);
    while (feed.children.length > 2) feed.removeChild(feed.firstChild);
    clearTimeout(P.feedTimer);
    P.feedTimer = setTimeout(function () {
      line.style.opacity = '0';
      setTimeout(function () { if (line.parentNode) line.parentNode.removeChild(line); }, 400);
    }, 5200);
  }
  function clearFeed() { $('#feed').innerHTML = ''; }

  function setFever(on, sudden) {
    P.arena.fever = !!on;
    P.arena.sudden = !!sudden;
    $('#fever-veil').classList.toggle('on', !!on);
    $('#mini-fever').classList.toggle('hidden', !on);
    $('#arena-fever').classList.toggle('hidden', !on);
    $('#mini-fever').textContent = sudden ? '💀 ×3' : '🔥 ×2';
    $('#arena-fever').textContent = sudden ? '💀 서든데스' : '🔥 피버';
  }

  function flashHit() {
    var el = $('#hit-flash');
    if (el) { el.style.opacity = '1'; setTimeout(function () { el.style.opacity = '0'; }, 120); }
    var app = $('#phone-app');
    if (app) {
      app.style.filter = 'brightness(1.28) saturate(1.2)';
      setTimeout(function () { app.style.filter = ''; }, 110);
    }
  }

  function buzz(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* 무시 */ }
  }

  /* ============================ 화면 ============================ */

  function showApp(on) {
    $('#phone-app').classList.toggle('hidden', !on);
  }
  function showScreens(which) {
    ['home', 'wait', 'result'].forEach(function (k) {
      var el = $('#screen-' + k);
      if (el) el.classList.toggle('hidden', k !== which);
    });
  }
  function hideScreens() {
    ['home', 'wait', 'result'].forEach(function (k) {
      var el = $('#screen-' + k);
      if (el) el.classList.add('hidden');
    });
  }

  function goHomeScreen() {
    P.mode = 'home';
    P.status = 'home';
    P.sim = null;
    P.arena.setRoster([]);
    P.arena.fever = false;
    showApp(false);
    showScreens('home');
    stopPolling();
    clearFeed();
    setFever(false, false);
    $('#arena-wrap').classList.remove('show-dead');
    hideCountdown();
  }

  function leaveRoom() {
    var code = P.roomCode;
    var pid = P.pid;
    stopPolling();
    if (code && pid) S.Net.removePlayer(code, pid).catch(function () {});
    S.storageSet(S.STORAGE.pid + code, '');
    P.pid = '';
    P.roomCode = '';
    goHomeScreen();
  }

  /* ============================ 차지 & 던지기 ============================ */

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function myHp() {
    if (P.mode === 'solo' && P.sim) {
      var f = P.sim.get(P.meId);
      return f ? { hp: f.hp, alive: f.alive, kills: f.kills } : { hp: 0, alive: false, kills: 0 };
    }
    var st = P.lastState;
    if (st && st.p && st.p[P.pid]) {
      var a = st.p[P.pid];
      return { hp: a[0], alive: !!a[1], kills: a[3] || 0 };
    }
    return { hp: S.MAX_HP, alive: P.status === 'play', kills: 0 };
  }

  function chargePower() {
    if (!P.charging) return 0;
    return S.clamp((now() - P.chargeStart) / S.CHARGE_MS, 0, 1);
  }

  function canPlay() {
    if (P.status !== 'play') return false;
    var me = myHp();
    return me.alive;
  }

  function beginCharge() {
    if (!canPlay()) return;
    if (now() - P.lastThrowAt < S.COOLDOWN_MS) return;
    P.charging = true;
    P.chargeStart = now();
    P.power = 0;
    P.arena.setCharging(0.001, P.meId);
    S.sound.ensure();
    S.sound.pack();
    buzz(8);
  }

  function endCharge() {
    if (!P.charging) return;
    var power = Math.max(0.1, chargePower());
    P.charging = false;
    P.power = 0;
    P.arena.setCharging(0, P.meId);
    updateChargeUI(0);
    if (!canPlay()) return;

    var targetId = pickTarget();
    if (!targetId) return;
    var kind = S.ballFor(power).kind;

    if (P.mode === 'solo') {
      if (!P.sim.throwBall(P.meId, targetId, power, now())) return;
      P.lastThrowAt = now();
      S.sound.throwBall(kind);
    } else {
      sendInput({ p: Math.round(power * 100), tg: targetId, at: Date.now() });
      P.lastThrowAt = now();
      P.pendingThrows.push(Date.now());
      // 바로 손맛이 나도록 내 눈덩이는 화면에서 먼저 날아갑니다 (방장 확인은 뒤에)
      P.arena.applyEvent('throw', { fromId: P.pid, toId: targetId, power: power, kind: kind });
      S.sound.throwBall(kind);
      buzz(12);
    }
    renderTargets(true);
  }

  function pickTarget() {
    if (P.targetMode === 'manual' && P.targetId) {
      var alive = P.roster.some(function (f) { return f.id === P.targetId; });
      if (alive) return P.targetId;
    }
    var others = P.roster.filter(function (f) { return f.id !== P.meId; });
    if (P.mode === 'solo' && P.sim) others = P.sim.alive().filter(function (f) { return f.id !== P.meId; });
    if (!others.length) return null;
    return S.choice(others).id;
  }

  function sendInput(data) {
    P.q++;
    S.Net.putInput(P.roomCode, P.pid, {
      q: P.q,
      p: data.p || 0,
      tg: data.tg || '',
      sh: data.sh ? 1 : 0,
      at: Date.now()
    }).catch(function () {});
  }

  function wireCharge(btn) {
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      beginCharge();
    });
    btn.addEventListener('pointerup', function (e) { e.preventDefault(); endCharge(); });
    btn.addEventListener('pointercancel', function () { endCharge(); });
    btn.addEventListener('pointerleave', function () { if (P.charging) endCharge(); });
    btn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('touchmove', function (e) {
      if (P.charging) e.preventDefault();
    }, { passive: false });
  }

  function doShield() {
    if (!canPlay()) return;
    if (now() < P.shieldReadyAt) {
      toast('방패는 아직 준비 중… ' + Math.ceil((P.shieldReadyAt - now()) / 1000) + '초', 1200);
      return;
    }
    P.shieldReadyAt = now() + S.SHIELD_CD_MS;
    if (P.mode === 'solo') {
      if (P.sim) P.sim.useShield(P.meId, now());
    } else {
      sendInput({ sh: 1, at: Date.now() });
    }
    S.sound.shieldOn();
    buzz(20);
    updateShieldUI();
  }

  /* ============================ UI ============================ */

  function updateChargeUI(power) {
    var btn = $('#btn-charge'), fill = $('#charge-fill'), pct = $('#charge-pct');
    if (!btn) return;
    var p = Math.round(S.clamp(power, 0, 1) * 100);
    fill.style.width = p + '%';
    pct.textContent = p + '%';
    btn.classList.toggle('king', p >= 80);
    if (P.charging) S.sound.pack();
  }

  function updateShieldUI() {
    var btn = $('#btn-shield'), cd = btn.querySelector('.cd');
    var left = P.shieldReadyAt - now();
    var ready = left <= 0;
    btn.classList.toggle('ready', ready);
    btn.classList.toggle('cool', !ready);
    cd.classList.toggle('hidden', ready);
    if (!ready) cd.textContent = Math.ceil(left / 1000);
    else cd.textContent = '';
  }

  function updateRandomBtn() {
    var b = $('#btn-random');
    b.classList.toggle('on', P.targetMode === 'random');
    b.querySelector('span:last-child').textContent = P.targetMode === 'random' ? '랜덤' : '저격';
  }

  function updateHud() {
    var st = P.lastState;
    var solo = P.mode === 'solo' && P.sim;
    var alive = solo ? P.sim.alive().length : (st ? (st.al || 0) : 0);
    var t = solo && P.sim.status === 'playing' ? Math.max(0, now() - P.sim.startedAt) : (st ? (st.t || 0) : 0);
    $('#mini-alive').textContent = '👥 ' + alive;
    $('#mini-time').textContent = '⏱ ' + S.fmtClock(t);
    $('#arena-alive').textContent = alive;

    var me = myHp();
    var f = null;
    P.roster.forEach(function (r) { if (r.id === P.meId) f = r; });
    if (P.mode === 'solo' && P.sim) { var sf = P.sim.get(P.meId); if (sf) f = { name: sf.name, char: sf.char }; }
    if (f) {
      $('#my-emoji').textContent = me.alive ? f.char : '⛄';
      $('#my-name').textContent = f.name;
    }
    var pct = Math.max(0, Math.min(100, me.hp / S.MAX_HP * 100));
    $('#my-hp-fill').style.width = pct + '%';
    $('#my-hp-fill').style.background = pct > 60 ? 'linear-gradient(90deg,#7ee787,#b6f09c)'
      : (pct > 30 ? 'linear-gradient(90deg,#ffd166,#ffe2a3)' : 'linear-gradient(90deg,#ff6b6b,#ff9a9a)');
    $('#my-hp').textContent = Math.max(0, me.hp) + '/' + S.MAX_HP;
    $('#my-kills').textContent = '🎯 ' + (me.kills || 0);

    var dead = P.status === 'play' && !me.alive;
    $('#arena-wrap').classList.toggle('show-dead', !!dead);
    if (dead) {
      var w = 0;
      P.roster.forEach(function (r) { if (r.id === P.meId) w = 1; });
      $('#dead-text').textContent = w ? '탈락! 관전 중…' : '관전 중…';
      $('#btn-charge').style.opacity = '.45';
      $('#btn-shield').style.opacity = '.45';
    } else {
      $('#btn-charge').style.opacity = '';
      $('#btn-shield').style.opacity = '';
    }
  }

  function renderTargets(force) {
    var others;
    if (P.mode === 'solo' && P.sim) {
      others = P.sim.alive().filter(function (f) { return f.id !== P.meId; }).map(function (f) {
        return { id: f.id, name: f.name, char: f.char, hp: f.hp, alive: f.alive, isBot: f.isBot };
      });
    } else {
      var st = P.lastState;
      others = P.roster.filter(function (f) { return f.id !== P.meId; }).map(function (f) {
        var a = (st && st.p && st.p[f.id]) || [];
        return { id: f.id, name: f.name, char: f.char, hp: a[0] == null ? S.MAX_HP : a[0], alive: a[1] == null ? true : !!a[1], isBot: f.isBot };
      });
    }
    var structSig = others.map(function (f) { return f.id + (f.alive ? 1 : 0); }).join(',') + '|' + P.targetMode + '|' + (P.targetId || '');
    if (force || structSig !== P.lastTargetSig) {
      P.lastTargetSig = structSig;
      var html = '<button class="tchip random' + (P.targetMode === 'random' ? ' sel' : '') + '" data-id=""><span>🎯</span><span class="tname">랜덤</span></button>';
      others.forEach(function (f) {
        html += '<button class="tchip' + (P.targetMode === 'manual' && P.targetId === f.id ? ' sel' : '') + (f.alive ? '' : ' dead') + '" data-id="' + S.esc(f.id) + '">' +
          '<span>' + f.char + '</span><span class="tname">' + S.esc(S.shortName(f.name, 5)) + '</span>' +
          '<span class="thp"><i data-hp="' + S.esc(f.id) + '" style="width:' + Math.round(100 * Math.max(0, f.hp) / S.MAX_HP) + '%"></i></span>' +
          '</button>';
      });
      $('#targets').innerHTML = html;
      P.chipHp = {};
      S.$$('#targets .thp i').forEach(function (i) { P.chipHp[i.dataset.hp] = i; });
    } else if (P.chipHp) {
      others.forEach(function (f) {
        var i = P.chipHp[f.id];
        if (i) i.style.width = Math.round(100 * Math.max(0, f.hp) / S.MAX_HP) + '%';
      });
    }
    P.arena.setTarget(P.targetMode === 'manual' ? P.targetId : null);
  }

  /* ============================ 프레임 ============================ */

  function frame() {
    var t = now();
    if (P.mode === 'solo' && P.sim && P.status === 'play') {
      P.sim.update(t);
      P.arena.applySim(P.sim, t);
      updateHud();
      renderTargets(false);
      updateShieldUI();
    }
    updateChargeUI(P.charging ? chargePower() : 0);
    requestAnimationFrame(frame);
  }

  /* ============================ 카운트다운 / 토스트 ============================ */

  var cdTimer = 0;
  function countdown(from, done) {
    var el = $('#countdown');
    var num = el.querySelector('.num');
    var n = from;
    el.classList.remove('hidden');
    var step = function () {
      num.textContent = String(n);
      num.classList.remove('go');
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = '';
      S.sound.count();
      n--;
      if (n > 0) {
        cdTimer = setTimeout(step, 800);
      } else {
        num.textContent = '출발!';
        num.classList.add('go');
        num.style.animation = 'none';
        void num.offsetWidth;
        num.style.animation = '';
        if (done) done();
        cdTimer = setTimeout(hideCountdown, 500);
      }
    };
    clearTimeout(cdTimer);
    step();
  }
  function hideCountdown() {
    clearTimeout(cdTimer);
    $('#countdown').classList.add('hidden');
  }

  /* 방장이 보내는 카운트(cd)를 그대로 표시 */
  function setCountdown(text, go) {
    var el = $('#countdown');
    var num = el.querySelector('.num');
    el.classList.remove('hidden');
    if (num.textContent !== text || go) {
      num.textContent = text;
      num.classList.toggle('go', !!go);
      num.style.animation = 'none';
      void num.offsetWidth;
      num.style.animation = '';
    }
  }

  var toastTimer = 0;
  function toast(msg, ms, isError) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, ms || 1800);
  }

  /* ============================ 결과 ============================ */

  function showResult(st, overData) {
    var rows = [];
    var meRow = null;

    if (P.mode === 'solo' && P.sim) {
      P.sim.ranking().forEach(function (f, i) {
        rows.push({ id: f.id, name: f.name, char: f.char, alive: f.alive, kills: f.kills, hp: f.hp, rank: i + 1 });
      });
      var winnerId = (P.sim.winnerId || (rows[0] && rows[0].id));
      var winner = rows.filter(function (r) { return r.id === winnerId; })[0] || rows[0];
      $('#res-emoji').textContent = winner ? (winner.alive ? winner.char : '⛄') : '🏆';
      $('#res-name').textContent = winner ? winner.name : '-';
      meRow = rows.filter(function (r) { return r.id === P.meId; })[0];
      $('#res-sub').textContent = winner && winner.id === P.meId ? '내가 최후의 생존자! 🏆' : ((meRow ? meRow.rank + '위' : '') + ' · 다시 도전!');
    } else {
      var p = (st && st.p) || {};
      var r = (st && st.r) || [];
      r.forEach(function (a) {
        var v = p[a[0]] || [];
        rows.push({ id: a[0], name: a[1], char: a[2], alive: !!v[1], kills: v[3] || 0, hp: v[0] || 0 });
      });
      rows.sort(function (x, y) {
        if (x.alive !== y.alive) return x.alive ? -1 : 1;
        if (y.hp !== x.hp) return y.hp - x.hp;
        return y.kills - x.kills;
      });
      rows.forEach(function (x, i) { x.rank = i + 1; });
      var wId = (overData && overData.winnerId) || (st && st.w) || '';
      var w = rows.filter(function (x) { return x.id === wId; })[0] || rows[0];
      $('#res-emoji').textContent = w ? w.char : '⛄';
      $('#res-name').textContent = w ? w.name : '-';
      meRow = rows.filter(function (x) { return x.id === P.pid; })[0];
      $('#res-sub').textContent = w && w.id === P.pid ? '내가 최후의 생존자! 🏆'
        : (meRow ? (meRow.rank + '위 / ' + rows.length + '명') : '다음 판을 노려 보세요!');
    }

    $('#res-stats').innerHTML =
      '<div class="rs"><b>' + (meRow ? meRow.rank : '-') + '위</b>순위</div>' +
      '<div class="rs"><b>' + (meRow ? meRow.kills : 0) + '</b>킬</div>' +
      '<div class="rs"><b>' + (meRow ? Math.max(0, meRow.hp) : 0) + '</b>남은 체력</div>';

    var badges = [];
    if (meRow && meRow.kills >= 3) badges.push('<span class="pchip">🎯 킬왕 후보</span>');
    if (meRow && meRow.alive) badges.push('<span class="pchip">🏆 생존</span>');
    if (meRow && meRow.rank === 1) badges.push('<span class="pchip">👑 우승</span>');
    $('#res-badges').innerHTML = badges.join('');

    $('#btn-res-again').textContent = P.mode === 'solo' ? '🔁 다시 도전' : '🔁 한 판 더 (TV에서 시작)';
    showScreens('result');
    showApp(false);
    $('#arena-wrap').classList.remove('show-dead');
  }

  document.addEventListener('DOMContentLoaded', boot);

  /* 폰을 닫으면 방에서 빠지게 */
  window.addEventListener('pagehide', function () {
    if (P.mode === 'room' && P.roomCode && P.pid) {
      try {
        var url = S.Net.endpoint(S.roomPath(P.roomCode) + '/players/' + P.pid);
        fetch(url, { method: 'DELETE', keepalive: true });
      } catch (e) { /* 무시 */ }
    }
  });

  window.SNOW_PLAY = P;
})();
