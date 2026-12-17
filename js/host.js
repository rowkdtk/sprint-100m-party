/*
 * host.js — TV 전광판(index.html) 앱 로직
 *
 * 세 가지 모드:
 *   1) solo   : 나 + AI 봇(3/5/7명) 연습·시연 — Space 또는 달리기! 버튼 연타
 *   2) duo    : 같은 화면 2인 대결 — 1P(A/S) vs 2P(K/L), 또는 좌·우 버튼 터치
 *   3) online : 실시간 방(최대 8명) — QR/코드로 폰 입장, TV는 전광판 역할
 *
 * 화면 흐름: home → (lobby →) race → 결과 오버레이
 */
(function () {
  'use strict';

  var S100 = window.S100;
  var Net = S100.Net;
  var sound = S100.sound;
  var $ = S100.$;

  var state = {
    screen: 'home',
    mode: null,          // 'solo' | 'duo' | 'online'
    botCount: 7,
    racers: [],
    phase: 'idle',       // 'idle' | 'countdown' | 'racing' | 'finished'
    raceStartPerf: 0,
    lastFramePerf: 0,
    rafId: 0,
    endTimer: null,
    endScheduled: false,
    firstFinishAnnounced: false,
    lastRankUpdate: 0,
    lastTimerUpdate: 0,
    online: null         // { engine, code, players: [] }
  };

  var track = null;
  var countdownTimers = [];

  /* ============================================================
   * 시작
   * ============================================================ */
  function init() {
    track = new S100.Track($('#race-track'), { variant: 'full' });
    S100.FX.init($('#fx-canvas'));
    Net.init();

    $('#home-tap-info').textContent = String(S100.TAPS_TO_FINISH);

    bindHome();
    bindLobby();
    bindRace();
    bindSettings();
    bindKeyboard();

    updateFirebaseStatus();
    showScreen('home');
  }

  function showScreen(name) {
    state.screen = name;
    $('#screen-home').classList.toggle('hidden', name !== 'home');
    $('#screen-lobby').classList.toggle('hidden', name !== 'lobby');
    $('#screen-race').classList.toggle('hidden', name !== 'race');
  }

  /* ============================================================
   * 홈 화면
   * ============================================================ */
  function bindHome() {
    S100.$$('.bot-chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        S100.$$('.bot-chip').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        state.botCount = Number(chip.dataset.bots) || 7;
        sound.uiClick();
      });
    });

    $('#btn-start-solo').addEventListener('click', function () {
      sound.uiClick();
      startSoloRace(state.botCount);
    });

    $('#btn-start-duo').addEventListener('click', function () {
      sound.uiClick();
      startDuoRace();
    });

    $('#btn-create-room').addEventListener('click', function () {
      sound.uiClick();
      createOnlineRoom();
    });

    $('#btn-fullscreen').addEventListener('click', function () {
      try {
        if (!document.fullscreenElement) {
          var p = document.documentElement.requestFullscreen();
          if (p && p.catch) p.catch(function () {});
        } else {
          document.exitFullscreen();
        }
      } catch (e) { /* 전체 화면을 지원하지 않으면 무시 */ }
    });
  }

  /* ============================================================
   * ① AI 봇 연습 / ② 2인 대결 (오프라인, 바로 시작!)
   * ============================================================ */
  function startSoloRace(botCount) {
    var bots = S100.Bots.makeRacers(botCount, [S100.MY_CHAR], 1);
    var me = {
      id: 'me', name: '나', char: S100.MY_CHAR, colorIndex: 0,
      isBot: false, isMe: true, taps: 0, progress: 0, finished: false, timeSec: null
    };
    state.mode = 'solo';
    state.racers = [me].concat(bots);
    startOfflineCountdown();
  }

  function startDuoRace() {
    state.mode = 'duo';
    state.racers = [
      { id: 'p1', name: '1P', char: '🐰', colorIndex: 0, isBot: false, isMe: false, taps: 0, progress: 0, finished: false, timeSec: null },
      { id: 'p2', name: '2P', char: '🐯', colorIndex: 1, isBot: false, isMe: false, taps: 0, progress: 0, finished: false, timeSec: null }
    ];
    startOfflineCountdown();
  }

  function startOfflineCountdown() {
    prepareRace(state.racers, state.mode);
    runCountdown(function () { startClock(); });
  }

  /* 오프라인 모드에서 "다시 하기" */
  function againOffline() {
    state.racers.forEach(function (r) {
      r.taps = 0; r.progress = 0; r.finished = false; r.timeSec = null;
    });
    $('#result').classList.add('hidden');
    startOfflineCountdown();
  }

  /* ============================================================
   * 경기 공통 준비 / 카운트다운 / 메인 루프
   * ============================================================ */
  function prepareRace(racers, mode) {
    clearCountdownTimers();
    cancelAnimationFrame(state.rafId);
    clearTimeout(state.endTimer);

    state.mode = mode;
    state.racers = racers;
    state.phase = 'countdown';
    state.endScheduled = false;
    state.firstFinishAnnounced = false;
    state.lastRankUpdate = 0;
    state.lastTimerUpdate = 0;

    $('#result').classList.add('hidden');
    S100.FX.clear();

    track.setRacers(racers);
    track.reset();

    setPadsForMode(mode);
    configureRaceBadge();
    renderRank();
    $('#race-timer').textContent = '0.00초';
    showScreen('race');
  }

  function configureRaceBadge() {
    var el = $('#race-badge');
    if (state.mode === 'solo') el.textContent = '🤖 AI 봇 연습 · ' + state.racers.length + '레인';
    else if (state.mode === 'duo') el.textContent = '👥 2인 분할 대결';
    else if (state.mode === 'online') el.textContent = '🌐 방 ' + state.online.code + ' · ' + state.racers.length + ' / ' + S100.MAX_PLAYERS + '명';
  }

  function setPadsForMode(mode) {
    var offline = (mode === 'solo' || mode === 'duo');
    $('#tap-area').classList.toggle('hidden', !offline);
    $('#pad-solo').classList.toggle('hidden', mode !== 'solo');
    $('#pad-p1').classList.toggle('hidden', mode !== 'duo');
    $('#pad-p2').classList.toggle('hidden', mode !== 'duo');
    setPadsDisabled(true);
  }

  function setPadsDisabled(disabled) {
    S100.$$('.tap-pad').forEach(function (p) { p.disabled = disabled; });
  }

  function clearCountdownTimers() {
    countdownTimers.forEach(clearTimeout);
    countdownTimers = [];
  }

  /* 카운트다운 숫자 크게 보여주기 (애니메이션 다시 시작) */
  function showCountdownNum(text, isGo) {
    var overlay = $('#countdown');
    var el = $('#countdown-num');
    overlay.classList.remove('hidden');
    el.textContent = text;
    el.classList.toggle('go', !!isGo);
    el.style.animation = 'none';
    void el.offsetWidth; // 강제로 다시 그려서 애니메이션 재시작
    el.style.animation = '';
  }

  /* 3 → 2 → 1 → 출발! (약 2.55초) */
  function runCountdown(onGo) {
    clearCountdownTimers();
    state.phase = 'countdown';
    setPadsDisabled(true);

    showCountdownNum('3');
    sound.countdownTick();
    countdownTimers.push(setTimeout(function () { showCountdownNum('2'); sound.countdownTick(); }, 850));
    countdownTimers.push(setTimeout(function () { showCountdownNum('1'); sound.countdownTick(); }, 1700));
    countdownTimers.push(setTimeout(function () {
      showCountdownNum('출발!', true);
      sound.countdownGo();
      onGo();
      countdownTimers.push(setTimeout(function () {
        $('#countdown').classList.add('hidden');
      }, 620));
    }, 2550));
  }

  /* 오프라인 경기 시작 신호 */
  function startClock() {
    state.phase = 'racing';
    state.raceStartPerf = performance.now();
    state.lastFramePerf = state.raceStartPerf;
    state.endScheduled = false;
    state.lastRankUpdate = 0;
    state.lastTimerUpdate = 0;
    setPadsDisabled(false);
    state.rafId = requestAnimationFrame(frame);
  }

  /* 매 프레임: 봇 이동 → 결승 판정 → 트랙/순위/타이머 갱신 */
  function frame(now) {
    if (state.phase !== 'racing') return;

    var dt = Math.min(0.06, Math.max(0, (now - state.lastFramePerf) / 1000));
    state.lastFramePerf = now;
    var elapsed = (now - state.raceStartPerf) / 1000;

    if (state.mode === 'solo') {
      S100.Bots.step(state.racers, dt);
    }

    for (var i = 0; i < state.racers.length; i++) {
      var r = state.racers[i];
      if (!r.finished && r.progress >= 100) markFinish(r, elapsed);
    }

    track.update(state.racers);

    if (now - state.lastTimerUpdate > 33) {
      state.lastTimerUpdate = now;
      $('#race-timer').textContent = S100.formatSec(elapsed) + '초';
    }
    if (now - state.lastRankUpdate > 100) {
      state.lastRankUpdate = now;
      renderRank();
    }

    var allFinished = state.racers.length > 0 && state.racers.every(function (x) { return x.finished; });
    if (allFinished && !state.endScheduled) {
      state.endScheduled = true;
      state.endTimer = setTimeout(endRace, 900);
    } else if (elapsed >= S100.RACE_TIME_LIMIT_SEC && !state.endScheduled) {
      state.endScheduled = true;
      state.endTimer = setTimeout(endRace, 100);
    }

    if (state.phase === 'racing') state.rafId = requestAnimationFrame(frame);
  }

  function findRacer(id) {
    for (var i = 0; i < state.racers.length; i++) {
      if (state.racers[i].id === id) return state.racers[i];
    }
    return null;
  }

  function markFinish(racer, timeSec) {
    if (racer.finished) return;
    racer.finished = true;
    racer.progress = 100;
    racer.timeSec = timeSec;
    if (!state.firstFinishAnnounced) {
      state.firstFinishAnnounced = true;
      track.breakTape();
      sound.finish();
      S100.FX.celebrate(2.8);
    }
    renderRank();
  }

  /* ============================================================
   * 입력 (연타)
   * ============================================================ */
  function handleTap(racerId) {
    if (state.phase !== 'racing') return;
    if (state.mode !== 'solo' && state.mode !== 'duo') return;
    var r = findRacer(racerId);
    if (!r || r.finished || r.isBot) return;

    r.taps += 1;
    r.progress = Math.min(100, r.taps * 100 / S100.TAPS_TO_FINISH);

    track.hop(r.id);
    track.update(state.racers);
    sound.step();

    if (r.progress >= 100) {
      markFinish(r, (performance.now() - state.raceStartPerf) / 1000);
    }
  }

  function pressPadVisual(selector) {
    var el = $(selector);
    if (!el) return;
    el.classList.add('pressed');
    clearTimeout(el._pressTimer);
    el._pressTimer = setTimeout(function () { el.classList.remove('pressed'); }, 80);
  }

  function bindRace() {
    $('#pad-solo').addEventListener('pointerdown', function (e) { e.preventDefault(); handleTap('me'); });
    $('#pad-p1').addEventListener('pointerdown', function (e) { e.preventDefault(); handleTap('p1'); });
    $('#pad-p2').addEventListener('pointerdown', function (e) { e.preventDefault(); handleTap('p2'); });

    $('#btn-race-home').addEventListener('click', quitRace);
    $('#btn-again').addEventListener('click', function () {
      sound.uiClick();
      if (state.mode === 'online') againOnline();
      else againOffline();
    });
    $('#btn-result-home').addEventListener('click', function () {
      sound.uiClick();
      if (state.mode === 'online' && state.online) {
        var eng = state.online.engine;
        eng.stopRaceWatch(); eng.stopLobbyWatch(); eng.deleteRoom();
        state.online = null;
      }
      goHome();
    });
  }

  function bindKeyboard() {
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return; // 키를 꾹 누르고 있는 건 인정 안 함! 진짜 연타만!
      if (e.code === 'Escape') { closeSettings(); return; }

      if (state.screen === 'race' && state.phase === 'racing') {
        if (state.mode === 'solo' && (e.code === 'Space' || e.code === 'Enter')) {
          e.preventDefault();
          pressPadVisual('#pad-solo');
          handleTap('me');
          return;
        }
        if (state.mode === 'duo') {
          if (e.code === 'KeyA' || e.code === 'KeyS') {
            e.preventDefault(); pressPadVisual('#pad-p1'); handleTap('p1'); return;
          }
          if (e.code === 'KeyK' || e.code === 'KeyL') {
            e.preventDefault(); pressPadVisual('#pad-p2'); handleTap('p2'); return;
          }
        }
      }
    });
  }

  /* ============================================================
   * 순위표 / 결과
   * ============================================================ */
  function renderRank() {
    var ordered = S100.getRanking(state.racers);
    var html = '';
    ordered.forEach(function (r, i) {
      var color = S100.colorFor(r.colorIndex);
      var dist = r.finished ? '🏁 ' + S100.formatSec(r.timeSec) + '초' : Math.floor(r.progress) + 'm';
      html += '<li class="rank-item' + (i < 3 ? ' r' + (i + 1) : '') + (r.finished ? ' finished' : '') + '" style="--lane-color:' + color + '">' +
        '<span class="rank-no">' + (i + 1) + '</span>' +
        '<span class="rank-emoji">' + S100.escapeHtml(r.char) + '</span>' +
        '<span class="rank-name">' + S100.escapeHtml(r.name) + '</span>' +
        '<span class="rank-dist">' + dist + '</span>' +
      '</li>';
    });
    $('#rank-list').innerHTML = html;
  }

  function buildResults() {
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

  function endRace() {
    if (state.phase !== 'racing') return;
    cancelAnimationFrame(state.rafId);
    clearTimeout(state.endTimer);
    state.phase = 'finished';
    setPadsDisabled(true);

    track.update(state.racers);
    renderRank();

    var results = buildResults();
    renderResult(results);
    $('#result').classList.remove('hidden');
    S100.FX.celebrate(3);

    if (state.mode === 'online' && state.online) {
      state.online.engine.stopRaceWatch();
      state.online.engine.announceFinished(results).catch(function () { /* 결과 방송 실패해도 화면은 유지 */ });
    }
  }

  function renderResult(results) {
    var html = '';
    results.forEach(function (res) {
      var color = S100.colorFor(res.colorIndex);
      html += '<li class="result-row' + (res.didNotFinish ? '' : ' finished') + '" style="--lane-color:' + color + '">' +
        '<span class="rr-rank">' + res.rank + '</span>' +
        '<span class="rr-emoji">' + S100.escapeHtml(res.char) + '</span>' +
        '<span class="rr-name">' + S100.escapeHtml(res.name) + '</span>' +
        '<span class="rr-time">' + (res.didNotFinish ? '미완주 ' + res.progress + 'm' : S100.formatSec(res.timeSec) + '초') + '</span>' +
      '</li>';
    });
    $('#result-list').innerHTML = html;

    var last = results[results.length - 1];
    if (results.length >= 2) {
      $('#result-last').innerHTML = '🍺 <b>꼴찌 벌칙 당첨!</b> ' + S100.escapeHtml(last.name) +
        (last.didNotFinish ? '' : ' (' + S100.formatSec(last.timeSec) + '초)') + ' — 오늘 한 잔! 🍻';
    } else {
      $('#result-last').innerHTML = '🏁 기록: <b>' + S100.escapeHtml(last.name) + '</b> ' +
        (last.didNotFinish ? '미완주 ' + last.progress + 'm' : S100.formatSec(last.timeSec) + '초');
    }

    $('#btn-again').textContent = state.mode === 'online' ? '🔁 한 번 더 (같은 멤버)' : '🔁 다시 하기';
    $('#btn-result-home').textContent = state.mode === 'online' ? '🏠 방 닫고 나가기' : '🏠 모드 선택으로';
  }

  /* ============================================================
   * ③ 실시간 방 (온라인) — TV는 전광판(방장) 역할
   * ============================================================ */
  function createOnlineRoom() {
    if (!Net.isConfigured()) {
      openSettings('실시간 방을 만들려면 먼저 Firebase databaseURL을 입력해 주세요. (README.md에 만드는 법이 있어요)');
      return;
    }
    var btn = $('#btn-create-room');
    btn.disabled = true;
    btn.textContent = '방 만드는 중...';

    S100.RoomHost.create({ host: 'tv' }).then(function (engine) {
      state.online = { engine: engine, code: engine.code, players: [] };
      state.mode = 'online';
      showLobby();
    }).catch(function (err) {
      sound.error();
      alert('방을 만들지 못했어요: ' + (err.message || err));
    }).then(function () {
      btn.disabled = false;
      btn.textContent = '📱 방 만들기 (4자리 코드 + QR)';
    });
  }

  function showLobby() {
    var o = state.online;
    if (!o) return;

    $('#lobby-code').textContent = o.code;
    $('#lobby-count').textContent = '0 / ' + S100.MAX_PLAYERS;
    $('#lobby-players').innerHTML = '<div class="lobby-empty">폰으로 QR을 찍거나 방 코드를 입력해 입장해 주세요!</div>';

    var url = S100.buildJoinUrl(o.code, Net.url);
    $('#lobby-url').textContent = url;
    S100.renderQR($('#lobby-qr'), url);

    var startBtn = $('#btn-lobby-start');
    startBtn.disabled = true;
    startBtn.textContent = '🚀 경기 시작!';

    showScreen('lobby');

    var prevCount = -1;
    o.engine.startLobbyWatch(function (list) {
      o.players = list;
      renderLobbyPlayers(list, prevCount);
      if (prevCount >= 0 && list.length > prevCount) sound.joined();
      prevCount = list.length;
    });
  }

  function renderLobbyPlayers(list, prevCount) {
    $('#lobby-count').textContent = list.length + ' / ' + S100.MAX_PLAYERS;
    if (!list.length) {
      $('#lobby-players').innerHTML = '<div class="lobby-empty">폰으로 QR을 찍거나 방 코드를 입력해 입장해 주세요!</div>';
    } else {
      var html = '';
      list.forEach(function (p, i) {
        var color = S100.colorFor(p.colorIndex);
        html += '<div class="lobby-player" style="--lane-color:' + color + '">' +
          '<span class="lp-emoji">' + S100.escapeHtml(p.char || '🐰') + '</span>' +
          '<span class="lp-lane">' + (i + 1) + '레인</span>' +
          '<span class="lp-name">' + S100.escapeHtml(p.name || '선수') + '</span>' +
        '</div>';
      });
      $('#lobby-players').innerHTML = html;
    }
    var startBtn = $('#btn-lobby-start');
    startBtn.disabled = list.length === 0;
    startBtn.textContent = list.length >= S100.MAX_PLAYERS ? '🚀 경기 시작! (8명 풀!)' : '🚀 경기 시작!';
    void prevCount;
  }

  function bindLobby() {
    $('#btn-copy-code').addEventListener('click', function () {
      if (state.online) S100.copyText(state.online.code, this);
    });
    $('#btn-copy-link').addEventListener('click', function () {
      if (state.online) S100.copyText(S100.buildJoinUrl(state.online.code, Net.url), this);
    });
    $('#btn-lobby-start').addEventListener('click', function () {
      sound.uiClick();
      startOnlineRace();
    });
    $('#btn-lobby-close').addEventListener('click', closeLobby);
  }

  function startOnlineRace() {
    var o = state.online;
    if (!o) return;
    o.engine.stopLobbyWatch();
    var startBtn = $('#btn-lobby-start');
    startBtn.disabled = true;

    // 로비 폴링이 조금 늦었을 수 있으니 시작 직전에 참가자 명단을 한 번 더 새로 읽어요.
    Net.getPlayers(o.code).then(function (map) {
      var list = S100.playersToList(map || {});
      o.players = list;
      if (!list.length) {
        sound.error();
        alert('아직 입장한 참가자가 없어요. 폰으로 QR을 찍어 입장해 주세요!');
        if (state.screen === 'lobby') showLobby();
        return null;
      }
      return o.engine.announceCountdown().then(function () {
        // 서버 참가자 초기화 완료 → 레이스 화면 준비
        var racers = list.map(S100.makeRacerFromPlayer);
        racers.forEach(function (r) { r.taps = 0; r.progress = 0; r.finished = false; r.timeSec = null; });
        prepareRace(racers, 'online');

        runCountdown(function () {
          // 출발! → host.json에 racing 기록 (engine이 시작 시각을 먼저 잡음)
          o.engine.announceRace().catch(function () { /* 잠깐 끊겨도 화면은 진행 */ });
          state.phase = 'racing';
          state.raceStartPerf = o.engine.raceStartPerf;
          state.lastFramePerf = performance.now();
          state.endScheduled = false;
          state.lastRankUpdate = 0;
          state.lastTimerUpdate = 0;

          o.engine.startRaceWatch(function (map2) {
            applyOnlinePlayers(map2);
          }, function () { /* 순간 오류는 넘김 */ });

          state.rafId = requestAnimationFrame(frame);
        });
      });
    }).catch(function (err) {
      sound.error();
      alert('경기를 시작하지 못했어요: ' + (err.message || err));
      if (state.screen === 'lobby') showLobby();
    });
  }

  /* 폰들이 보내온 진행률을 TV 트랙에 반영 */
  function applyOnlinePlayers(map) {
    if (state.mode !== 'online' || state.phase !== 'racing') return;
    var elapsed = (performance.now() - state.raceStartPerf) / 1000;
    for (var i = 0; i < state.racers.length; i++) {
      var r = state.racers[i];
      var sp = map[r.id];
      if (!sp) continue;
      var prog = Number(sp.progress);
      if (isNaN(prog)) prog = (Number(sp.taps) || 0) * 100 / S100.TAPS_TO_FINISH;
      prog = S100.clamp(prog, 0, 100);
      if (prog > r.progress) r.progress = prog;
      if (!r.finished && (sp.done || prog >= 100)) markFinish(r, elapsed);
    }
  }

  /* 결과 화면에서 "한 번 더" → 같은 멤버로 로비 대기 */
  function againOnline() {
    var o = state.online;
    if (!o) { goHome(); return; }
    state.phase = 'idle';
    $('#result').classList.add('hidden');
    o.engine.backToLobby().catch(function () {});
    showLobby();
  }

  function closeLobby() {
    var o = state.online;
    if (!o) { goHome(); return; }
    if (!confirm('방을 닫을까요? 참가자들의 화면에서 방이 사라져요.')) return;
    o.engine.deleteRoom();
    state.online = null;
    goHome();
  }

  function quitRace() {
    var online = state.mode === 'online';
    if (!confirm(online ? '경기를 그만두면 방이 닫혀요. 홈으로 갈까요?' : '경기를 그만두고 홈으로 갈까요?')) return;
    clearCountdownTimers();
    cancelAnimationFrame(state.rafId);
    clearTimeout(state.endTimer);
    if (state.online) {
      var eng = state.online.engine;
      eng.stopRaceWatch(); eng.stopLobbyWatch(); eng.deleteRoom();
      state.online = null;
    }
    state.phase = 'idle'; state.mode = null; state.racers = [];
    $('#countdown').classList.add('hidden');
    $('#result').classList.add('hidden');
    S100.FX.clear();
    showScreen('home');
    updateFirebaseStatus();
  }

  function goHome() {
    clearCountdownTimers();
    cancelAnimationFrame(state.rafId);
    clearTimeout(state.endTimer);
    state.phase = 'idle'; state.mode = null; state.racers = []; state.online = null;
    $('#countdown').classList.add('hidden');
    $('#result').classList.add('hidden');
    S100.FX.clear();
    showScreen('home');
    updateFirebaseStatus();
  }

  /* ============================================================
   * 설정 모달 (Firebase databaseURL)
   * ============================================================ */
  function openSettings(notice) {
    var input = $('#input-db-url');
    input.value = S100.getStoredDatabaseURL() || S100.getConfigDatabaseURL();
    if (notice) setSettingsStatus(notice, 'info');
    else if (Net.isConfigured()) setSettingsStatus('현재 연결됨: ' + Net.url, 'ok');
    else setSettingsStatus('아직 서버 주소가 없어요. 아래에 입력해 주세요.', 'info');
    $('#settings-modal').classList.remove('hidden');
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 60);
  }

  function closeSettings() {
    var modal = $('#settings-modal');
    if (modal) modal.classList.add('hidden');
  }

  function setSettingsStatus(msg, cls) {
    var el = $('#settings-status');
    el.textContent = msg || '';
    el.className = 'settings-status ' + (cls || '');
  }

  function bindSettings() {
    $('#btn-settings').addEventListener('click', function () { sound.uiClick(); openSettings(); });
    $('#btn-close-settings').addEventListener('click', closeSettings);
    $('#settings-modal').addEventListener('click', function (e) {
      if (e.target === this) closeSettings(); // 바깥 어두운 곳 클릭하면 닫기
    });

    $('#btn-save-db').addEventListener('click', function () {
      var url = S100.normalizeDbUrl($('#input-db-url').value);
      if (!S100.isValidDbUrl(url)) {
        setSettingsStatus('주소가 올바르지 않아요. https://...firebaseio.com 또는 ...firebasedatabase.app 주소를 넣어 주세요.', 'error');
        sound.error();
        return;
      }
      S100.setDatabaseURL(url);
      Net.init(url);
      $('#input-db-url').value = url;
      setSettingsStatus('저장 완료! 이제 실시간 방을 만들 수 있어요. (QR에도 주소가 함께 담겨요)', 'ok');
      updateFirebaseStatus();
      sound.uiClick();
    });

    $('#btn-test-db').addEventListener('click', function () {
      var raw = $('#input-db-url').value;
      setSettingsStatus('연결 테스트 중...', 'info');
      Net.testConnection(raw).then(function (res) {
        setSettingsStatus(res.message, res.ok ? 'ok' : 'error');
        if (res.ok) sound.joined(); else sound.error();
      });
    });

    $('#btn-clear-db').addEventListener('click', function () {
      S100.setDatabaseURL('');
      Net.init();
      var fallback = S100.getConfigDatabaseURL();
      $('#input-db-url').value = fallback;
      setSettingsStatus(fallback ? '이 브라우저에 저장한 주소를 지웠어요. (js/config.js 주소가 대신 쓰여요)' : '저장한 주소를 지웠어요.', 'info');
      updateFirebaseStatus();
    });

    $('#input-db-url').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') $('#btn-save-db').click();
    });
  }

  function updateFirebaseStatus() {
    var el = $('#firebase-status');
    if (Net.isConfigured()) {
      var source = S100.getStoredDatabaseURL() ? '이 브라우저 설정' : 'js/config.js';
      el.textContent = '🟢 실시간 서버 연결됨 (' + source + ')';
      el.className = 'server-status ok';
    } else {
      el.textContent = '⚪ 실시간 서버 미설정 — ⚙️ 버튼에서 Firebase 주소를 넣어 주세요';
      el.className = 'server-status warn';
    }
  }

  /* ============================================================ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
