/*
 * player.js — 폰 참가자 화면(player.html) 앱 로직
 *
 * 세 가지 역할:
 *   · guest : 방 코드/QR로 입장한 참가자. 위쪽 미니 트랙 + 실시간 순위를 보며 아래 버튼 연타
 *   · host  : TV 없이 "이 폰으로 방 만들기"를 누른 방장. 로비 진행 + 경기 진행 + 자기도 1번 레인으로 달림
 *   · solo  : AI 봇과 혼자 연습 (서버 불필요)
 *
 * 실시간 통신은 js/net.js (Firebase REST) + js/room-host.js 를 사용해요.
 */
(function () {
  'use strict';

  var S100 = window.S100;
  var Net = S100.Net;
  var sound = S100.sound;
  var $ = S100.$;

  var state = {
    screen: 'join',
    role: null,             // 'guest' | 'host' | 'solo' | null
    code: '',
    myPid: '',
    me: { name: '', char: '🐰', colorIndex: 0 },
    racers: [],
    myRacer: null,
    phase: 'idle',          // 'idle' | 'countdown' | 'racing' | 'finished'
    round: 0,
    startPerf: 0,
    lastFramePerf: 0,
    rafId: 0,
    endTimer: null,
    endScheduled: false,
    firstFinishAnnounced: false,
    lastTimerUpdate: 0,
    lastRankUpdate: 0,

    hostEngine: null,
    hostLobbyPlayers: [],

    pollActive: false,
    pollTimer: null,

    syncTimer: null,
    syncInFlight: false,
    lastSyncPerf: 0,

    countdownTimers: [],
    visualTimers: [],
    joinCheck: null
  };

  var trackMini = null;
  var wakeLock = null;

  /* ============================================================
   * 시작
   * ============================================================ */
  function init() {
    trackMini = new S100.Track($('#p-mini-track'), { variant: 'mini' });

    var params = new URLSearchParams(location.search);
    var dbParam = params.get('db');
    if (dbParam) S100.setDatabaseURL(dbParam); // QR 링크로 들어오면 서버 주소 자동 저장
    Net.init(dbParam || '');

    buildCharGrid();
    restorePrefs();
    bindJoin();
    bindRace();
    bindLobbyScreens();
    bindResult();
    bindGestureGuards();

    var roomParam = params.get('room');
    if (roomParam && /^\d{4}$/.test(roomParam)) {
      $('#join-room-code').value = roomParam;
    }

    updateJoinServerUI();
    showScreen('join');

    if (roomParam && /^\d{4}$/.test(roomParam)) checkRoomCode();
  }

  function showScreen(name) {
    state.screen = name;
    var ids = ['join', 'lobby', 'hjoin', 'race', 'result'];
    ids.forEach(function (id) {
      $('#screen-' + id).classList.toggle('hidden', id !== name);
    });
  }

  function setJoinStatus(msg, cls) {
    var el = $('#join-status');
    el.textContent = msg || '';
    el.className = 'p-status ' + (cls || 'info');
  }

  /* ============================================================
   * 입장 화면 (닉네임 / 캐릭터 / 방 코드)
   * ============================================================ */
  function buildCharGrid() {
    var html = '';
    S100.CHARACTERS.forEach(function (c) {
      html += '<button type="button" class="char-btn" data-emoji="' + c.emoji + '" title="' + S100.escapeHtml(c.name) + '">' + c.emoji + '</button>';
    });
    var grid = $('#join-char-grid');
    grid.innerHTML = html;
    S100.$$('.char-btn', grid).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        sound.uiClick();
        selectChar(btn.dataset.emoji);
        savePrefs();
      });
    });
  }

  function selectChar(emoji) {
    state.me.char = emoji;
    S100.$$('.char-btn').forEach(function (btn) {
      btn.classList.toggle('selected', btn.dataset.emoji === emoji);
    });
  }

  function restorePrefs() {
    try {
      var nick = localStorage.getItem(S100.STORAGE.nickname) || '';
      var ch = localStorage.getItem(S100.STORAGE.character) || '';
      if (nick) { $('#join-nickname').value = nick; state.me.name = nick; }
      if (ch && S100.CHARACTERS.some(function (c) { return c.emoji === ch; })) state.me.char = ch;
    } catch (e) { /* 무시 */ }
    selectChar(state.me.char);
  }

  function savePrefs() {
    try {
      localStorage.setItem(S100.STORAGE.nickname, state.me.name || '');
      localStorage.setItem(S100.STORAGE.character, state.me.char || '');
    } catch (e) { /* 무시 */ }
  }

  /* 입장 화면: 방에서 이미 쓰는 캐릭터는 '사용중'으로 막고, 내 캐릭터가 겹치면 자동 변경 */
  function updateCharTaken(playersMap) {
    var taken = {};
    Object.keys(playersMap || {}).forEach(function (k) { taken[playersMap[k].char] = true; });
    S100.$$('.char-btn').forEach(function (btn) {
      var isTaken = !!taken[btn.dataset.emoji];
      btn.classList.toggle('taken', isTaken);
      btn.disabled = isTaken;
    });
    if (state.role === null && taken[state.me.char]) {
      var free = null;
      for (var i = 0; i < S100.CHARACTERS.length; i++) {
        if (!taken[S100.CHARACTERS[i].emoji]) { free = S100.CHARACTERS[i]; break; }
      }
      if (free) {
        selectChar(free.emoji);
        setJoinStatus('이미 사용 중인 캐릭터라 ' + free.emoji + '(' + free.name + ')로 바꿨어요!', 'warn');
      }
    }
  }

  function updateJoinServerUI() {
    var d = $('#server-details');
    if (!d) return;
    var summary = d.querySelector('summary');
    summary.textContent = Net.isConfigured()
      ? '⚙️ 실시간 서버: 연결 설정됨 ✓ (주소 바꾸려면 누르기)'
      : '⚙️ 실시간 서버 주소 직접 입력 (아직 미설정)';
    var input = $('#join-db-input');
    if (document.activeElement !== input) {
      input.value = S100.getStoredDatabaseURL() || S100.getConfigDatabaseURL();
    }
  }

  function bindJoin() {
    var codeInput = $('#join-room-code');
    codeInput.addEventListener('input', function () {
      codeInput.value = codeInput.value.replace(/[^0-9]/g, '').slice(0, 4);
      state.joinCheck = null;
      if (codeInput.value.length < 4) { updateCharTaken({}); setJoinStatus('', 'info'); }
      clearTimeout(codeInput._checkTimer);
      if (codeInput.value.length === 4) {
        codeInput._checkTimer = setTimeout(checkRoomCode, 250);
      }
    });

    $('#btn-join').addEventListener('click', function () { sound.uiClick(); joinRoom(); });

    $('#btn-create-room').addEventListener('click', function () { sound.uiClick(); createPhoneRoom(); });

    $('#btn-solo-start').addEventListener('click', function () { sound.uiClick(); startSolo(); });

    $('#btn-join-db-save').addEventListener('click', function () {
      var url = S100.normalizeDbUrl($('#join-db-input').value);
      if (!S100.isValidDbUrl(url)) {
        setJoinStatus('주소 형식이 올바르지 않아요. https://...firebasedatabase.app 형태를 넣어 주세요.', 'error');
        sound.error();
        return;
      }
      S100.setDatabaseURL(url);
      Net.init(url);
      updateJoinServerUI();
      setJoinStatus('서버 주소를 저장했어요!', 'ok');
      sound.uiClick();
      if ($('#join-room-code').value.length === 4) checkRoomCode();
    });

    $('#join-nickname').addEventListener('change', function () {
      state.me.name = ($('#join-nickname').value || '').trim().slice(0, 10);
      savePrefs();
    });
  }

  function checkRoomCode() {
    var code = $('#join-room-code').value.trim();
    state.joinCheck = null;
    if (!S100.isRoomCode(code)) { updateCharTaken({}); return Promise.resolve(null); }
    if (!Net.isConfigured()) {
      setJoinStatus('실시간 서버가 아직 연결되지 않았어요. 방장 QR로 들어오거나 ⚙️ 서버 주소를 넣어 주세요. (🤖 봇 연습은 바로 가능!)', 'warn');
      return Promise.resolve(null);
    }
    setJoinStatus('방 찾는 중...', 'info');
    return Promise.all([Net.roomExists(code), Net.getHost(code), Net.getPlayers(code)]).then(function (res) {
      var meta = res[0], host = res[1], players = res[2] || {};
      if (!meta) {
        setJoinStatus('방을 찾을 수 없어요. 4자리 코드를 확인해 주세요.', 'error');
        updateCharTaken({});
        return null;
      }
      var count = Object.keys(players).length;
      state.joinCheck = { code: code, host: host, players: players };
      updateCharTaken(players);
      if (host && host.status && host.status !== 'lobby') {
        setJoinStatus('방 ' + code + ' · 지금 경기 중이에요! 끝나고 입장할 수 있어요.', 'warn');
      } else if (count >= S100.MAX_PLAYERS) {
        setJoinStatus('방 ' + code + ' · 정원(8명)이 가득 찼어요!', 'error');
      } else {
        setJoinStatus('방 ' + code + ' · 현재 ' + count + '/' + S100.MAX_PLAYERS + '명 입장 — [입장하기]를 눌러 주세요!', 'ok');
      }
      return state.joinCheck;
    }).catch(function (e) {
      setJoinStatus(e.message || '방을 확인하지 못했어요.', 'error');
      return null;
    });
  }

  function joinRoom() {
    var name = ($('#join-nickname').value || '').trim() || state.me.name;
    var code = $('#join-room-code').value.trim();
    if (!name) { setJoinStatus('닉네임을 입력해 주세요!', 'error'); $('#join-nickname').focus(); return; }
    if (!S100.isRoomCode(code)) { setJoinStatus('4자리 방 코드를 입력해 주세요.', 'error'); return; }
    if (!Net.isConfigured()) {
      setJoinStatus('실시간 서버가 설정되지 않았어요. 방장 QR로 들어오거나 ⚙️에서 서버 주소를 넣어 주세요.', 'error');
      return;
    }
    state.me.name = name.slice(0, 10);
    savePrefs();

    var btn = $('#btn-join');
    btn.disabled = true;
    btn.textContent = '입장 중...';

    Promise.all([Net.roomExists(code), Net.getHost(code), Net.getPlayers(code)]).then(function (res) {
      var meta = res[0], host = res[1], players = res[2] || {};
      if (!meta) throw new Error('방을 찾을 수 없어요. 방 코드를 확인해 주세요.');
      if (host && host.status && host.status !== 'lobby') throw new Error('지금 경기 중이에요! 끝나고 다시 입장해 주세요.');
      var ids = Object.keys(players);
      if (ids.length >= S100.MAX_PLAYERS) throw new Error('방이 가득 찼어요! (최대 8명)');

      // 1~8번 레인 색 배정: 비어 있는 번호 중 가장 앞 것
      var usedColors = {}, usedChars = {};
      ids.forEach(function (id) {
        usedColors[players[id].colorIndex] = true;
        usedChars[players[id].char] = true;
      });
      var colorIndex = -1;
      for (var i = 0; i < S100.LANE_COUNT; i++) {
        if (!usedColors[i]) { colorIndex = i; break; }
      }
      if (colorIndex < 0) throw new Error('방이 가득 찼어요! (최대 8명)');

      var char = state.me.char;
      var changedChar = false;
      if (usedChars[char]) {
        var free = S100.CHARACTERS.filter(function (c) { return !usedChars[c.emoji]; })[0];
        if (free) { char = free.emoji; changedChar = true; }
      }
      if (changedChar) { state.me.char = char; selectChar(char); }

      var pid = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      var player = {
        name: state.me.name, char: char, colorIndex: colorIndex,
        taps: 0, progress: 0, done: false, joinedAt: Date.now()
      };
      return Net.addPlayer(code, pid, player).then(function () {
        state.role = 'guest';
        state.code = code;
        state.myPid = pid;
        state.me.colorIndex = colorIndex;
        state.racers = []; state.myRacer = null; state.phase = 'idle'; state.round = 0;
        enterGuestLobby(changedChar ? char + ' 캐릭터로 입장했어요!' : '');
      });
    }).catch(function (err) {
      sound.error();
      setJoinStatus(err.message || String(err), 'error');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '🏃 입장하기';
    });
  }

  /* ============================================================
   * 폰 올인원 방(방장) 만들기
   * ============================================================ */
  function createPhoneRoom() {
    var name = ($('#join-nickname').value || '').trim() || state.me.name;
    if (!name) { setJoinStatus('닉네임을 먼저 입력해 주세요! (방장 이름이 돼요)', 'error'); $('#join-nickname').focus(); return; }
    if (!Net.isConfigured()) {
      setJoinStatus('실시간 서버 주소가 필요해요. 펼쳐서 입력하거나, TV가 만든 방의 QR로 들어와 주세요.', 'warn');
      $('#server-details').open = true;
      return;
    }
    state.me.name = name.slice(0, 10);
    savePrefs();

    var btn = $('#btn-create-room');
    btn.disabled = true;
    btn.textContent = '방 만드는 중...';

    S100.RoomHost.create({ host: 'phone' }).then(function (engine) {
      state.hostEngine = engine;
      state.role = 'host';
      state.code = engine.code;
      state.myPid = 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      state.me.colorIndex = 0;
      var player = {
        name: state.me.name, char: state.me.char, colorIndex: 0,
        taps: 0, progress: 0, done: false, joinedAt: Date.now()
      };
      return Net.addPlayer(engine.code, state.myPid, player).then(function () {
        enterHostLobby();
      });
    }).catch(function (err) {
      sound.error();
      setJoinStatus('방을 만들지 못했어요: ' + (err.message || err), 'error');
      state.hostEngine = null;
      state.role = null;
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '📱 이 폰으로 방 만들기 (TV 없이!)';
    });
  }

  function buildPeopleChipsHtml(list, myPid) {
    var html = '';
    list.forEach(function (p, i) {
      var color = S100.colorFor(p.colorIndex);
      var isMe = p.id === myPid;
      html += '<span class="people-chip' + (isMe ? ' me' : '') + '" style="--lane-color:' + color + '">' +
        '<span class="pc-emoji">' + S100.escapeHtml(p.char || '🐰') + '</span>' +
        '<span class="pc-name">' + S100.escapeHtml(p.name || '선수') + (isMe ? ' (나)' : '') + '</span>' +
      '</span>';
      void i;
    });
    return html;
  }

  function enterHostLobby() {
    var code = state.code;
    var url = S100.buildJoinUrl(code, Net.url);
    $('#hjoin-code').textContent = code;
    $('#hjoin-url').textContent = url;
    S100.renderQR($('#hjoin-qr'), url);
    $('#hjoin-people').innerHTML = '';
    $('#hjoin-count').textContent = '1 / ' + S100.MAX_PLAYERS;
    var startBtn = $('#btn-hjoin-start');
    startBtn.disabled = false;
    startBtn.textContent = '🚀 경기 시작!';
    showScreen('hjoin');

    var prevCount = -1;
    state.hostEngine.startLobbyWatch(function (list) {
      state.hostLobbyPlayers = list;
      $('#hjoin-count').textContent = list.length + ' / ' + S100.MAX_PLAYERS;
      $('#hjoin-people').innerHTML = list.length ? buildPeopleChipsHtml(list, state.myPid) : '<p class="people-empty">친구들이 입장하길 기다리는 중…</p>';
      if (prevCount >= 0 && list.length > prevCount) sound.joined();
      prevCount = list.length;
      startBtn.textContent = list.length >= S100.MAX_PLAYERS ? '🚀 경기 시작! (8명 풀!)' : '🚀 경기 시작!';
    }, 650);
  }

  function bindLobbyScreens() {
    $('#btn-lobby-leave').addEventListener('click', function () { sound.uiClick(); leaveGuestRoom(); });

    $('#btn-hjoin-copy-code').addEventListener('click', function () { S100.copyText(state.code, this); });
    $('#btn-hjoin-copy-link').addEventListener('click', function () {
      S100.copyText(S100.buildJoinUrl(state.code, Net.url), this);
    });
    $('#btn-hjoin-start').addEventListener('click', function () { sound.uiClick(); hostStartRace(); });
    $('#btn-hjoin-close').addEventListener('click', function () {
      if (!confirm('방을 닫을까요? 친구들의 화면에서 방이 사라져요.')) return;
      closeHostRoom();
    });
  }

  /* ============================================================
   * 게스트: 방 상태 폴링 (로비 → 카운트다운 → 레이스 → 결과 → 다음 판…)
   * ============================================================ */
  function enterGuestLobby(note) {
    $('#lobby-room-code').textContent = state.code;
    $('#lobby-my-char').textContent = state.me.char;
    $('#lobby-my-name').textContent = state.me.name;
    $('#lobby-my-lane').textContent = (state.me.colorIndex + 1) + '레인';
    $('#lobby-wait-text').textContent = note ? note + ' 곧 경기가 시작돼요!' : '곧 경기가 시작돼요! 화면을 켜 두세요…';
    $('#p-countdown').classList.add('hidden');
    $('#p-wait-banner').classList.add('hidden');
    setPadsEnabled(false);
    showScreen('lobby');
    startGuestPoll();
  }

  function renderGuestLobbyPeople(playersMap) {
    var list = S100.playersToList(playersMap);
    $('#lobby-people').innerHTML = list.length ? buildPeopleChipsHtml(list, state.myPid) : '';
    var me = null;
    list.forEach(function (p) { if (p.id === state.myPid) me = p; });
    if (me) {
      state.me.colorIndex = Number(me.colorIndex) || 0;
      $('#lobby-my-lane').textContent = (state.me.colorIndex + 1) + '레인';
    }
  }

  function startGuestPoll() {
    state.pollActive = true;
    clearTimeout(state.pollTimer);
    state.pollTimer = setTimeout(guestTick, 120);
  }

  function stopGuestPoll() {
    state.pollActive = false;
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }

  function guestTick() {
    if (!state.pollActive || state.role !== 'guest') return;
    Promise.all([Net.getHost(state.code), Net.getPlayers(state.code)]).then(function (res) {
      if (!state.pollActive || state.role !== 'guest') return;
      var host = res[0], players = res[1] || {};
      if (!host) {
        stopGuestPoll();
        leaveToJoin('방이 닫혔어요. 방장이 나갔어요.', 'warn');
        return;
      }
      if (state.screen === 'lobby') renderGuestLobbyPeople(players);
      handleGuestHost(host, players);
    }).catch(function () {
      /* 순간 네트워크 오류는 다음 폴링에서 다시 */
    }).then(function () {
      if (!state.pollActive || state.role !== 'guest') return;
      var delay = 550;
      if (state.phase === 'countdown') delay = 170;
      else if (state.screen === 'race') delay = 340;
      else if (state.screen === 'result') delay = 600;
      state.pollTimer = setTimeout(guestTick, delay);
    });
  }

  function handleGuestHost(host, players) {
    var status = host.status || 'lobby';
    var round = host.round || 0;

    if (status === 'countdown' || status === 'racing') {
      if (round !== state.round || state.screen !== 'race') {
        enterGuestRace(round, status, players);
      } else if (status === 'racing' && state.phase === 'countdown') {
        guestGo();
      }
      if (state.screen === 'race' && state.phase === 'racing') applyGuestPlayers(players);
    } else if (status === 'finished') {
      if (round === state.round && (state.screen === 'race' || state.screen === 'lobby') && state.phase !== 'finished') {
        guestShowResult(host.results || []);
      }
    } else if (status === 'lobby') {
      if (state.screen === 'race' || state.screen === 'result') {
        stopLocalRaceLoop();
        clearTimeout(state.endTimer);
        state.phase = 'idle';
        state.round = round;
        enterGuestLobby('');
      }
    }
  }

  function enterGuestRace(round, status, playersMap) {
    clearVisualCountdown();
    clearCountdownTimers();
    clearTimeout(state.endTimer);
    state.round = round;
    state.phase = (status === 'racing') ? 'racing' : 'countdown';
    state.endScheduled = false;
    state.firstFinishAnnounced = false;
    state.lastTimerUpdate = 0;

    state.racers = S100.playersToList(playersMap).map(function (p) { return S100.makeRacerFromPlayer(p); });
    state.racers.forEach(function (r) {
      r.taps = 0; r.progress = 0; r.finished = false; r.timeSec = null;
      r.isMe = (r.id === state.myPid);
    });
    state.myRacer = null;
    for (var i = 0; i < state.racers.length; i++) {
      if (state.racers[i].isMe) state.myRacer = state.racers[i];
    }
    if (!state.myRacer) {
      leaveToJoin('방에서 나갔어요. 다시 입장해 주세요.', 'warn');
      return;
    }
    if (state.racers.length < 1) return;

    setupRaceScreen('guest');
    trackMini.setRacers(state.racers);
    trackMini.reset();
    renderMini();
    updateHud(0);
    showScreen('race');
    requestWakeLock();

    if (status === 'racing') {
      guestGo();
    } else {
      runVisualCountdown();
    }
    startLocalRaceLoop();
  }

  /* 게스트 폰: 3·2·1 숫자만 먼저 보여주고, 진짜 '출발!'은 방장의 racing 신호가 오면! */
  function runVisualCountdown() {
    clearVisualCountdown();
    showBigNumber('3');
    sound.countdownTick();
    state.visualTimers.push(setTimeout(function () { showBigNumber('2'); sound.countdownTick(); }, 700));
    state.visualTimers.push(setTimeout(function () { showBigNumber('1'); sound.countdownTick(); }, 1400));
  }

  function clearVisualCountdown() {
    state.visualTimers.forEach(clearTimeout);
    state.visualTimers = [];
  }

  function guestGo() {
    if (state.phase === 'racing') return;
    clearVisualCountdown();
    clearCountdownTimers();
    state.phase = 'racing';
    state.startPerf = performance.now();
    state.lastFramePerf = state.startPerf;
    state.endScheduled = false;
    if (state.myRacer) {
      state.myRacer.taps = 0;
      state.myRacer.progress = 0;
      state.myRacer.finished = false;
      state.myRacer.timeSec = null;
    }
    showBigNumber('출발!', true);
    sound.countdownGo();
    vibrate(60);
    setPadsEnabled(true);
    state.countdownTimers.push(setTimeout(function () { $('#p-countdown').classList.add('hidden'); }, 600));
  }

  function applyGuestPlayers(playersMap) {
    for (var i = 0; i < state.racers.length; i++) {
      var r = state.racers[i];
      if (r.isMe) continue;
      var p = playersMap[r.id];
      if (!p) continue;
      var prog = Number(p.progress);
      if (isNaN(prog)) prog = (Number(p.taps) || 0) * 100 / S100.TAPS_TO_FINISH;
      prog = S100.clamp(prog, 0, 100);
      if (prog > r.progress) r.progress = prog;
      if ((p.done || prog >= 100) && !r.finished) { r.finished = true; r.progress = 100; }
    }
  }

  function guestShowResult(results) {
    if (state.phase === 'finished') return;
    state.phase = 'finished';
    stopLocalRaceLoop();
    clearVisualCountdown();
    clearCountdownTimers();
    clearTimeout(state.endTimer);
    $('#p-countdown').classList.add('hidden');
    $('#p-wait-banner').classList.add('hidden');
    setPadsEnabled(false);
    renderPhoneResult(results, 'guest');
  }

  /* ============================================================
   * 폰 방장(host): 경기 시작 → 참가자 폴링 → 결과 방송
   * ============================================================ */
  function hostStartRace() {
    var eng = state.hostEngine;
    if (!eng) return;

    // 로비에 아직 반영 안 된 내 정보를 위해 목록 새로 한 번 확인
    eng.stopLobbyWatch();
    var btn = $('#btn-hjoin-start');
    btn.disabled = true;
    btn.textContent = '준비 중...';

    Net.getPlayers(state.code).then(function (map) {
      var list = S100.playersToList(map);
      if (!list.length) throw new Error('참가자가 없어요.');
      state.hostLobbyPlayers = list;
      return eng.announceCountdown();
    }).then(function () {
      var racers = state.hostLobbyPlayers.map(S100.makeRacerFromPlayer);
      racers.forEach(function (r) { r.taps = 0; r.progress = 0; r.finished = false; r.timeSec = null; r.isMe = (r.id === state.myPid); });
      state.racers = racers;
      state.myRacer = null;
      for (var i = 0; i < racers.length; i++) if (racers[i].isMe) state.myRacer = racers[i];
      if (!state.myRacer) {
        // 내가 목록에 없으면(희귀 케이스) 직접 추가
        state.myRacer = S100.makeRacerFromPlayer({
          id: state.myPid, name: state.me.name, char: state.me.char, colorIndex: state.me.colorIndex || 0
        });
        state.myRacer.isMe = true;
        state.racers.unshift(state.myRacer);
      }
      state.round = eng.round;
      state.phase = 'countdown';
      state.endScheduled = false;
      state.firstFinishAnnounced = false;
      state.lastTimerUpdate = 0;
      clearTimeout(state.endTimer);

      setupRaceScreen('host');
      trackMini.setRacers(state.racers);
      trackMini.reset();
      renderMini();
      updateHud(0);
      showScreen('race');
      requestWakeLock();

      runFullCountdown(function () {
        eng.announceRace().catch(function () {});
        state.phase = 'racing';
        state.startPerf = eng.raceStartPerf;
        state.lastFramePerf = performance.now();
        state.endScheduled = false;
        setPadsEnabled(true);
        eng.startRaceWatch(function (map) { applyHostPlayers(map); }, function () {});
        startLocalRaceLoop();
      });
    }).catch(function (err) {
      sound.error();
      alert('경기를 시작하지 못했어요: ' + (err.message || err));
      if (state.role === 'host') enterHostLobby();
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '🚀 경기 시작!';
    });
  }

  function applyHostPlayers(map) {
    if (state.role !== 'host' || state.phase !== 'racing') return;
    var elapsed = (performance.now() - state.startPerf) / 1000;
    for (var i = 0; i < state.racers.length; i++) {
      var r = state.racers[i];
      if (r.isMe) continue; // 내 진행은 이 폰에서 직접 관리
      var p = map[r.id];
      if (!p) continue;
      var prog = Number(p.progress);
      if (isNaN(prog)) prog = (Number(p.taps) || 0) * 100 / S100.TAPS_TO_FINISH;
      prog = S100.clamp(prog, 0, 100);
      if (prog > r.progress) r.progress = prog;
      if ((p.done || prog >= 100) && !r.finished) markRemoteFinish(r, elapsed);
    }
  }

  function markRemoteFinish(r, timeSec) {
    if (r.finished) return;
    r.finished = true;
    r.progress = 100;
    r.timeSec = timeSec;
    if (!state.firstFinishAnnounced) {
      state.firstFinishAnnounced = true;
      sound.finish();
      vibrate([40, 60, 120]);
    }
  }

  function hostEndRace() {
    if (state.role !== 'host' || state.phase !== 'racing') return;
    state.phase = 'finished';
    stopLocalRaceLoop();
    clearTimeout(state.endTimer);
    setPadsEnabled(false);
    $('#p-wait-banner').classList.add('hidden');
    trackMini.update(state.racers);
    var results = buildLocalResults();
    if (state.hostEngine) {
      state.hostEngine.stopRaceWatch();
      state.hostEngine.announceFinished(results).catch(function () {});
    }
    renderPhoneResult(results, 'host');
  }

  function hostAgain() {
    var eng = state.hostEngine;
    if (!eng) { resetToJoin(); return; }
    state.phase = 'idle';
    eng.backToLobby().catch(function () {});
    enterHostLobby();
  }

  function closeHostRoom() {
    var eng = state.hostEngine;
    state.hostEngine = null;
    stopLocalRaceLoop();
    clearTimeout(state.endTimer);
    clearCountdownTimers();
    clearVisualCountdown();
    if (eng) {
      eng.stopLobbyWatch();
      eng.stopRaceWatch();
      eng.deleteRoom();
    }
    resetToJoin();
  }

  /* ============================================================
   * 솔로 연습 (AI 봇 대결, 서버 불필요)
   * ============================================================ */
  function startSolo() {
    var name = ($('#join-nickname').value || '').trim() || state.me.name || '나';
    state.me.name = name.slice(0, 10);
    savePrefs();
    var botCount = Number($('#solo-bots').value);
    if (isNaN(botCount)) botCount = 7;

    state.role = 'solo';
    state.code = '';
    state.round = 0;
    state.myPid = 'me';

    var bots = S100.Bots.makeRacers(botCount, [state.me.char], 1);
    var me = {
      id: 'me', name: state.me.name || '나', char: state.me.char, colorIndex: 0,
      isBot: false, isMe: true, taps: 0, progress: 0, finished: false, timeSec: null
    };
    state.racers = [me].concat(bots);
    state.myRacer = me;
    state.phase = 'countdown';
    state.endScheduled = false;
    state.firstFinishAnnounced = false;
    state.lastTimerUpdate = 0;
    clearTimeout(state.endTimer);

    setupRaceScreen('solo');
    trackMini.setRacers(state.racers);
    trackMini.reset();
    renderMini();
    updateHud(0);
    showScreen('race');
    requestWakeLock();

    runFullCountdown(function () {
      state.phase = 'racing';
      state.startPerf = performance.now();
      state.lastFramePerf = state.startPerf;
      state.endScheduled = false;
      setPadsEnabled(true);
    });
    startLocalRaceLoop();
  }

  function endSoloRace() {
    if (state.role !== 'solo' || state.phase !== 'racing') return;
    state.phase = 'finished';
    stopLocalRaceLoop();
    clearTimeout(state.endTimer);
    setPadsEnabled(false);
    renderPhoneResult(buildLocalResults(), 'solo');
  }

  /* ============================================================
   * 레이스 공통 UI & 루프
   * ============================================================ */
  function setupRaceScreen(role) {
    var badge = $('#p-room-badge');
    if (role === 'guest') badge.textContent = '방 ' + state.code;
    else if (role === 'host') badge.textContent = '방장 · 방 ' + state.code;
    else badge.textContent = '🤖 봇 연습';
    $('#p-my-label').textContent = '나 · ' + state.me.char + ' ' + (state.me.name || '');
    $('#p-my-rank').textContent = '–위';
    $('#p-my-pos').textContent = '0m';
    $('#p-progress-fill').style.width = '0%';
    $('#p-timer').textContent = '0.00초';
    $('#p-wait-banner').classList.add('hidden');
    $('#p-countdown').classList.add('hidden');
    setPadsEnabled(false);
  }

  function setPadsEnabled(enabled) {
    $('#pad-left').disabled = !enabled;
    $('#pad-right').disabled = !enabled;
  }

  function clearCountdownTimers() {
    state.countdownTimers.forEach(clearTimeout);
    state.countdownTimers = [];
  }

  function showBigNumber(text, isGo) {
    var overlay = $('#p-countdown');
    var el = $('#p-countdown-num');
    overlay.classList.remove('hidden');
    el.textContent = text;
    el.classList.toggle('go', !!isGo);
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  /* 3 → 2 → 1 → 출발! (솔로 / 폰 방장용) */
  function runFullCountdown(onGo) {
    clearCountdownTimers();
    clearVisualCountdown();
    setPadsEnabled(false);
    showBigNumber('3');
    sound.countdownTick();
    state.countdownTimers.push(setTimeout(function () { showBigNumber('2'); sound.countdownTick(); }, 850));
    state.countdownTimers.push(setTimeout(function () { showBigNumber('1'); sound.countdownTick(); }, 1700));
    state.countdownTimers.push(setTimeout(function () {
      showBigNumber('출발!', true);
      sound.countdownGo();
      vibrate(60);
      onGo();
      state.countdownTimers.push(setTimeout(function () { $('#p-countdown').classList.add('hidden'); }, 600));
    }, 2550));
  }

  function bindRace() {
    ['#pad-left', '#pad-right'].forEach(function (sel) {
      var pad = $(sel);
      pad.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        pad.classList.add('pressed');
        clearTimeout(pad._releaseTimer);
        pad._releaseTimer = setTimeout(function () { pad.classList.remove('pressed'); }, 70);
        localTap();
      });
    });

    // 컴퓨터에서 테스트할 때: Space / ← / → 로도 연타 가능
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (state.screen === 'race' && state.phase === 'racing') {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
          e.preventDefault();
          localTap();
        }
      }
    });
  }

  function localTap() {
    if (state.phase !== 'racing' || !state.myRacer || state.myRacer.finished) return;
    var r = state.myRacer;
    r.taps += 1;
    r.progress = Math.min(100, r.taps * 100 / S100.TAPS_TO_FINISH);

    trackMini.hop(r.id);
    trackMini.update(state.racers);
    updateHud((performance.now() - state.startPerf) / 1000);
    sound.step();

    if (r.progress >= 100) {
      markLocalFinish(r, (performance.now() - state.startPerf) / 1000);
    }
    if (state.role !== 'solo') queueSync(!!r.finished);
  }

  function markLocalFinish(r, timeSec) {
    if (r.finished) return;
    r.finished = true;
    r.progress = 100;
    r.timeSec = timeSec;

    if (!state.firstFinishAnnounced) {
      state.firstFinishAnnounced = true;
      sound.finish();
      vibrate([40, 60, 120]);
    }
    if (r === state.myRacer) {
      setPadsEnabled(false);
      if (state.role !== 'solo') {
        $('#p-wait-banner').classList.remove('hidden');
        queueSync(true);
      }
    }
    renderMini();
    updateHud((performance.now() - state.startPerf) / 1000);
  }

  function startLocalRaceLoop() {
    cancelAnimationFrame(state.rafId);
    state.lastFramePerf = performance.now();
    state.rafId = requestAnimationFrame(localFrame);
  }

  function stopLocalRaceLoop() {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }

  function localFrame(now) {
    if (state.screen !== 'race') { state.rafId = 0; return; }
    var dt = Math.min(0.06, Math.max(0, (now - state.lastFramePerf) / 1000));
    state.lastFramePerf = now;
    var elapsed = state.phase === 'racing' ? (now - state.startPerf) / 1000 : 0;

    if (state.role === 'solo' && state.phase === 'racing') {
      S100.Bots.step(state.racers, dt);
      for (var i = 0; i < state.racers.length; i++) {
        var r = state.racers[i];
        if (r.isBot && !r.finished && r.progress >= 100) markLocalFinish(r, elapsed);
      }
    }

    renderMini();
    if (now - state.lastTimerUpdate > 50) {
      state.lastTimerUpdate = now;
      updateHud(elapsed);
    }

    if (state.phase === 'racing' && state.role !== 'guest') {
      var allDone = state.racers.length > 0 && state.racers.every(function (x) { return x.finished; });
      if (allDone && !state.endScheduled) {
        state.endScheduled = true;
        state.endTimer = setTimeout(state.role === 'host' ? hostEndRace : endSoloRace, 900);
      } else if (elapsed >= S100.RACE_TIME_LIMIT_SEC && !state.endScheduled) {
        state.endScheduled = true;
        state.endTimer = setTimeout(state.role === 'host' ? hostEndRace : endSoloRace, 100);
      }
    }

    if (state.screen === 'race') state.rafId = requestAnimationFrame(localFrame);
  }

  function renderMini() {
    trackMini.update(state.racers);
  }

  function updateHud(elapsed) {
    if (!state.myRacer) return;
    var r = state.myRacer;
    var ordered = S100.getRanking(state.racers);
    var myRank = 1;
    for (var i = 0; i < ordered.length; i++) {
      if (ordered[i].id === r.id) { myRank = i + 1; break; }
    }
    $('#p-my-rank').textContent = (r.finished ? '🏁 ' : '') + myRank + '위 / ' + state.racers.length + '명';
    $('#p-my-pos').textContent = r.finished ? '결승!' : Math.floor(r.progress) + 'm';
    $('#p-progress-fill').style.width = S100.clamp(r.progress, 0, 100).toFixed(1) + '%';
    $('#p-timer').textContent = S100.formatSec(elapsed || 0) + '초';
  }

  /* ---------- 내 진행률을 서버로 보내기 (약 0.1초에 한 번, 결승 때는 즉시) ---------- */
  function queueSync(force) {
    if (state.role === 'solo' || !state.myRacer) return;
    if (force) { doSyncNow(); return; }
    if (state.syncTimer) return;
    var wait = Math.max(0, 90 - (performance.now() - state.lastSyncPerf));
    state.syncTimer = setTimeout(function () {
      state.syncTimer = null;
      doSyncNow();
    }, wait);
  }

  function doSyncNow() {
    if (state.role === 'solo' || !state.myRacer) return;
    state.lastSyncPerf = performance.now();
    var data = {
      taps: Math.round(state.myRacer.taps),
      progress: Math.round(state.myRacer.progress * 100) / 100,
      done: !!state.myRacer.finished
    };
    Net.updatePlayer(state.code, state.myPid, data).catch(function () { /* 잠깐 끊겨도 다음 전송에서 따라잡음 */ });
  }

  /* ============================================================
   * 결과 화면
   * ============================================================ */
  function buildLocalResults() {
    var ordered = S100.getRanking(state.racers);
    return ordered.map(function (r, i) {
      return {
        id: r.id,
        rank: i + 1,
        name: r.name,
        char: r.char,
        colorIndex: r.colorIndex,
        timeSec: r.finished ? Math.round((r.timeSec || 0) * 100) / 100 : null,
        didNotFinish: !r.finished,
        progress: Math.round(r.progress || 0)
      };
    });
  }

  function renderPhoneResult(results, role) {
    var myId = (role === 'guest' || role === 'host') ? state.myPid : 'me';
    var myRes = null, lastRes = results.length ? results[results.length - 1] : null;
    results.forEach(function (res) { if (res.id === myId) myRes = res; });

    var headline = $('#p-result-headline');
    var sub = $('#p-result-sub');
    var listHtml = '';
    results.forEach(function (res) {
      var color = S100.colorFor(res.colorIndex);
      var isMe = res.id === myId;
      listHtml += '<li class="result-row' + (isMe ? ' me' : '') + (res.didNotFinish ? '' : ' finished') + '" style="--lane-color:' + color + '">' +
        '<span class="rr-rank">' + res.rank + '</span>' +
        '<span class="rr-emoji">' + S100.escapeHtml(res.char) + '</span>' +
        '<span class="rr-name">' + S100.escapeHtml(res.name) + (isMe ? '<span class="rr-me">(나)</span>' : '') + '</span>' +
        '<span class="rr-time">' + (res.didNotFinish ? '미완주 ' + res.progress + 'm' : S100.formatSec(res.timeSec) + '초') + '</span>' +
      '</li>';
    });
    $('#p-result-list').innerHTML = listHtml;

    var myTimeText = myRes ? (myRes.didNotFinish ? '미완주 ' + myRes.progress + 'm' : '내 기록 ' + S100.formatSec(myRes.timeSec) + '초') : '';
    headline.className = 'p-result-headline';
    if (myRes && results.length >= 2 && lastRes && lastRes.id === myId) {
      headline.textContent = '🍺 꼴찌 벌칙 당첨!';
      headline.classList.add('last');
      sub.textContent = myTimeText + ' · ' + myRes.rank + '위 / ' + results.length + '명 — 오늘 한 잔! 🍻';
    } else if (myRes && myRes.rank === 1) {
      headline.textContent = '🏆 우승! 1위!';
      headline.classList.add('win');
      sub.textContent = myTimeText + ' · ' + results.length + '명 중 1위!';
    } else if (myRes) {
      headline.textContent = myRes.rank + '위 완주!';
      sub.textContent = myTimeText + ' · ' + results.length + '명 중 ' + myRes.rank + '위';
    } else {
      headline.textContent = '🏁 결과';
      sub.textContent = '';
    }

    if (results.length >= 2 && lastRes) {
      $('#p-result-last').innerHTML = '🍺 꼴찌는 <b>' + S100.escapeHtml(lastRes.name) + '</b>' +
        (lastRes.didNotFinish ? '' : ' (' + S100.formatSec(lastRes.timeSec) + '초)') + ' — 한 잔! 🍻';
    } else if (lastRes) {
      $('#p-result-last').innerHTML = '🏁 기록: <b>' + S100.escapeHtml(lastRes.name) + '</b> ' +
        (lastRes.didNotFinish ? '미완주 ' + lastRes.progress + 'm' : S100.formatSec(lastRes.timeSec) + '초');
    }

    var btnAgain = $('#btn-result-again');
    var btnHome = $('#btn-result-home');
    var btnLeave = $('#btn-result-leave');
    var note = $('#p-result-note');

    btnAgain.classList.add('hidden');
    btnHome.classList.add('hidden');
    btnLeave.classList.add('hidden');

    if (role === 'solo') {
      btnAgain.classList.remove('hidden');
      btnAgain.textContent = '🔁 다시 달리기';
      btnHome.classList.remove('hidden');
      btnHome.textContent = '🏠 처음으로';
      note.textContent = '같은 버튼으로 한 번 더! 위쪽 미니 트랙과 실시간 순위도 함께 나와요.';
    } else if (role === 'host') {
      btnAgain.classList.remove('hidden');
      btnAgain.textContent = '🔁 한 번 더 (같은 멤버)';
      btnHome.classList.remove('hidden');
      btnHome.textContent = '🏠 방 닫기';
      note.textContent = '친구들 폰에도 결과가 표시돼요. [한 번 더]를 누르면 같은 멤버로 로비로 돌아가요!';
    } else {
      btnLeave.classList.remove('hidden');
      btnLeave.textContent = '🚪 방 나가기';
      note.textContent = '방장이 다음 경기를 시작하면 자동으로 다시 출발해요! 🏃';
    }

    releaseWakeLock();
    showScreen('result');
  }

  function bindResult() {
    $('#btn-result-again').addEventListener('click', function () {
      sound.uiClick();
      if (state.role === 'solo') startSolo();
      else if (state.role === 'host') hostAgain();
    });
    $('#btn-result-home').addEventListener('click', function () {
      sound.uiClick();
      if (state.role === 'solo') resetToJoin();
      else if (state.role === 'host') closeHostRoom();
    });
    $('#btn-result-leave').addEventListener('click', function () {
      sound.uiClick();
      if (state.role === 'guest') leaveGuestRoom();
    });
  }

  /* ============================================================
   * 나가기 / 초기화
   * ============================================================ */
  function leaveGuestRoom() {
    var code = state.code, pid = state.myPid;
    stopGuestPoll();
    if (state.role === 'guest' && code && pid) Net.removePlayer(code, pid).catch(function () {});
    resetToJoin();
  }

  function leaveToJoin(message, cls) {
    stopGuestPoll();
    resetToJoin();
    if (message) setJoinStatus(message, cls || 'info');
  }

  function resetToJoin() {
    stopGuestPoll();
    stopLocalRaceLoop();
    clearTimeout(state.endTimer);
    clearCountdownTimers();
    clearVisualCountdown();
    setPadsEnabled(false);
    releaseWakeLock();

    state.role = null;
    state.code = '';
    state.myPid = '';
    state.round = 0;
    state.racers = [];
    state.myRacer = null;
    state.phase = 'idle';
    state.joinCheck = null;

    $('#p-countdown').classList.add('hidden');
    $('#p-wait-banner').classList.add('hidden');
    updateCharTaken({});
    updateJoinServerUI();
    showScreen('join');
  }

  /* ============================================================
   * 모바일 더블탭 확대 / 길게 누르기 메뉴 / 화면 꺼짐 방지
   * ============================================================ */
  function bindGestureGuards() {
    document.addEventListener('dblclick', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('gesturechange', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // 두 손가락 확대(멀티터치) 막기
    document.addEventListener('touchstart', function (e) {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    }, { passive: false });
  }

  function vibrate(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* 무시 */ }
  }

  function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        navigator.wakeLock.request('screen').then(function (wl) {
          wakeLock = wl;
          wl.addEventListener('release', function () { wakeLock = null; });
        }).catch(function () {});
      }
    } catch (e) { /* 무시 */ }
  }

  function releaseWakeLock() {
    try { if (wakeLock) wakeLock.release(); } catch (e) { /* 무시 */ }
    wakeLock = null;
  }

  /* ============================================================ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
