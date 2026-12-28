/*
 * track.js — 트랙 그리기 (두 가지 모양)
 *  - variant: 'full'  : TV 전광판용 1~8레인 전체 트랙 (마커 25/50/75/100m, 결승 테이프, 달리는 캐릭터)
 *  - variant: 'mini'  : 폰 올인원 화면 상단용 8레인 미니 트랙 (실시간 순위 뱃지 포함)
 *
 * 캐릭터는 js/pixel-runner.js(S100.PixelRunner)가 만든 레트로 도트 스프라이트를 씁니다.
 *  - 레이서당 7프레임(ready, run0~3, win0~1) 가로 스프라이트 시트 1장을 <img>에 한 번만 꽂고
 *    CSS 변수 --frame(0~6)으로 프레임만 넘김 → 레이스 중 img.src 교체 0회 (Safari 깜빡임 없음)
 *  - 대기/출발 전: 크라우칭 스타트(ready) / 달리기: 4프레임 스프린트(run0~run3)
 *    progress 증가 속도(연타 속도)에 맞춰 프레임 전환 주기가 빨라짐
 *  - 결승: 두 팔 번쩍 만세(win0/win1) 2프레임
 *  - 연타(hop)하면 hop-a / hop-b 클래스를 교대로 붙여 리플로우 없이 콩 하고 튀어 오름
 *
 * 사용법:
 *   const track = new S100.Track(document.querySelector('#race-track'), { variant: 'full' });
 *   track.setRacers(racers);  // 레이서 배열이 바뀌면 레인을 다시 그림
 *   track.update(racers);     // 매 프레임 위치/순위/포즈 갱신
 *   track.hop('me');          // 연타할 때 캐릭터 콩!
 *   track.breakTape();        // 1등이 결승선을 끊었을 때
 */
(function () {
  'use strict';

  var S100 = window.S100;

  var RUN_HOLD_MS = 280;    // 마지막 progress 증가 뒤 이 시간까지는 달리는 중으로 간주
  var HOP_HOLD_MS = 320;    // hop 직후 달리기 프레임 유지 시간
  var HOP_MS = 120;         // CSS @keyframes pixelHopA/B 지속시간과 정확히 일치
  var HOP_THROTTLE_MS = 40; // 초고속 연타·동일 프레임 2회 호출 시 hop 애니메이션 상쇄 방지
  var MAX_SPEED = 0.45;     // 추정 속도 상한 (비율/초 = 45%/초)
  var SPEED_TAU_MS = 260;   // 손을 멈췄을 때 속도 추정치 감쇠 시정수
  var EMA_TAU_MS = 160;     // gap 기반 EMA 가중치 기준 (gap/160, 최대 1)
  var FIRST_GAP_MS = 120;   // 첫 탭(아직 한 번도 안 달림)의 기본 간격 — 대기 후 첫 탭 폭주 방지
  var MAX_GAP_MS = 800;     // 멈췄다 다시 달릴 때 gap 상한 (너무 오래 쉰 뒤 첫 탭도 안정적으로)

  var DEFAULT_FRAME_INDEX = { ready: 0, run: [1, 2, 3, 4], win: [5, 6] };

  function nowMs() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  function frameIndexOf() {
    var PR = S100.PixelRunner;
    return (PR && PR.FRAME_INDEX) ? PR.FRAME_INDEX : DEFAULT_FRAME_INDEX;
  }

  /* ---------- 스프라이트 준비 (pixel-runner.js 없으면 null → 이모지 폴백) ---------- */
  function runnerFrames(r, idx) {
    var PR = S100.PixelRunner;
    if (!PR || typeof PR.framesFor !== 'function') return null;
    try { return PR.framesFor(r, idx); } catch (e) { return null; }
  }

  /* 레인 색 번호 — pixel-runner.js와 같은 정규화 함수를 써서 레인색 = 유니폼색 보장 */
  function colorIndexFor(r, idx) {
    var PR = S100.PixelRunner;
    if (PR && typeof PR.normalizeColorIndex === 'function') return PR.normalizeColorIndex(r, idx);
    var c = r ? r.colorIndex : null;
    var n = null;
    if (c != null && typeof c !== 'boolean') {
      if (typeof c === 'string') { if (c.trim() !== '') { n = Number(c); if (!isFinite(n)) n = null; } }
      else { n = Number(c); if (!isFinite(n)) n = null; }
    }
    var i = (n == null) ? Number(idx) : n;
    if (!isFinite(i)) i = 0;
    i = Math.floor(i);
    return ((i % 8) + 8) % 8;
  }

  function laneColorFor(r, idx) {
    var ci = colorIndexFor(r, idx);
    return (S100.colorFor ? S100.colorFor(ci) : null) || '#ff595e';
  }

  function Track(root, options) {
    this.root = root;
    this.variant = (options && options.variant) || 'full';
    this.racers = [];
    this._signature = '';
    this._els = new Map();
    this.root.classList.add(this.variant === 'mini' ? 'mini-track' : 'track-full');
    if (this.variant === 'full') this._buildShell();
    else this._buildMiniShell();
  }

  /* ---------- 뼈대 만들기 (full) ---------- */
  Track.prototype._buildShell = function () {
    this.root.innerHTML =
      '<div class="track-ruler">' +
        '<div class="ruler-names-spacer"></div>' +
        '<div class="ruler-marks">' +
          '<span class="ruler-mark at-start">0m</span>' +
          '<span class="ruler-mark" style="left:25%">25m</span>' +
          '<span class="ruler-mark" style="left:50%">50m</span>' +
          '<span class="ruler-mark" style="left:75%">75m</span>' +
          '<span class="ruler-mark at-finish">🏁 100m</span>' +
        '</div>' +
      '</div>' +
      '<div class="track-field">' +
        '<div class="lane-names"></div>' +
        '<div class="lane-runs">' +
          '<div class="marker-layer" aria-hidden="true">' +
            '<span class="vline" style="left:25%"></span>' +
            '<span class="vline" style="left:50%"></span>' +
            '<span class="vline" style="left:75%"></span>' +
          '</div>' +
          '<div class="finish-zone" aria-hidden="true"></div>' +
          '<div class="finish-tape" aria-hidden="true"><span class="tape-half top"></span><span class="tape-half bottom"></span></div>' +
        '</div>' +
      '</div>';
    this._namesEl = this.root.querySelector('.lane-names');
    this._runsEl = this.root.querySelector('.lane-runs');
  };

  Track.prototype._clearAllTimers = function () {
    this._els.forEach(function (el) {
      if (el.runTimer) clearTimeout(el.runTimer);
      if (el.hopTimer) clearTimeout(el.hopTimer);
      el.runTimer = null;
      el.hopTimer = null;
    });
  };

  function sheetMarkup(fr, cls) {
    return '<div class="' + cls + '-wrap"><img class="' + cls + '" src="' + fr.sheetUrl +
      '" alt="" aria-hidden="true" draggable="false"></div>';
  }

  Track.prototype._rebuildFull = function () {
    var racers = this.racers;
    this._clearAllTimers();
    this._els.clear();
    // 예전 레인 행만 지우고 마커/결승선은 유지
    S100.$$('.lane-run', this._runsEl).forEach(function (n) { n.remove(); });
    this.root.style.setProperty('--lanes', String(Math.max(1, racers.length)));
    this.root.dataset.lanes = String(racers.length);

    var namesHtml = '';
    var runsHtml = '';
    racers.forEach(function (r, idx) {
      var color = laneColorFor(r, idx);
      var safeId = S100.escapeHtml(r.id);
      namesHtml +=
        '<div class="lane-name" style="--lane-color:' + color + '">' +
          '<span class="lane-no">' + (idx + 1) + '</span>' +
          '<span class="lane-emoji">' + S100.escapeHtml(r.char) + '</span>' +
          '<span class="lane-label">' + S100.escapeHtml(r.name) + '</span>' +
        '</div>';
      var fr = runnerFrames(r, idx);
      var inner = fr
        ? '<img class="runner-dust" src="' + fr.dust + '" alt="" aria-hidden="true" draggable="false">' +
          sheetMarkup(fr, 'runner-sprite')
        : '<div class="runner-avatar">' + S100.escapeHtml(r.char) + '</div>';
      runsHtml +=
        '<div class="lane-run' + (idx % 2 ? ' alt' : '') + '" data-runner="' + safeId + '">' +
          '<div class="runner' + (r.isMe ? ' me' : '') + '" style="--lane-color:' + color + ';--ratio:0;--frame:0" data-pose="ready" data-frame="0">' +
            inner +
          '</div>' +
        '</div>';
    });
    this._namesEl.innerHTML = namesHtml;
    this._runsEl.insertAdjacentHTML('beforeend', runsHtml);

    var self = this;
    racers.forEach(function (r, idx) {
      var row = self._runsEl.querySelector('.lane-run[data-runner="' + (window.CSS && CSS.escape ? CSS.escape(r.id) : r.id) + '"]');
      if (!row) return;
      self._els.set(r.id, self._makeEl(r, idx, row, row.querySelector('.runner'), null));
    });
  };

  /* ---------- 뼈대 만들기 (mini) ---------- */
  Track.prototype._buildMiniShell = function () {
    this.root.innerHTML =
      '<div class="mini-ruler">' +
        '<span></span>' +
        '<span class="mini-ruler-who">선수</span>' +
        '<div class="mini-ruler-marks">' +
          '<span style="left:25%">25</span><span style="left:50%">50</span><span style="left:75%">75</span>' +
          '<span class="finish" style="right:0">🏁</span>' +
        '</div>' +
        '<span class="mini-ruler-rank">순위</span>' +
      '</div>' +
      '<div class="mini-lanes"></div>';
    this._lanesEl = this.root.querySelector('.mini-lanes');
  };

  Track.prototype._rebuildMini = function () {
    var racers = this.racers;
    this._clearAllTimers();
    this._els.clear();
    this._lanesEl.style.setProperty('--lanes', String(Math.max(1, racers.length)));
    var html = '';
    racers.forEach(function (r, idx) {
      var color = laneColorFor(r, idx);
      var fr = runnerFrames(r, idx);
      var inner = fr
        ? sheetMarkup(fr, 'mini-sprite')
        : '<span class="mini-fallback">' + S100.escapeHtml(r.char) + '</span>';
      html +=
        '<div class="mini-lane' + (r.isMe ? ' me' : '') + '" data-runner="' + S100.escapeHtml(r.id) + '" style="--lane-color:' + color + '">' +
          '<span class="mini-no">' + (idx + 1) + '</span>' +
          '<span class="mini-who"><span class="mini-emoji">' + S100.escapeHtml(r.char) + '</span><span class="mini-name">' + S100.escapeHtml(r.name) + '</span></span>' +
          '<div class="mini-run">' +
            '<span class="mini-marker" style="left:25%"></span><span class="mini-marker" style="left:50%"></span><span class="mini-marker" style="left:75%"></span>' +
            '<div class="mini-runner" style="--ratio:0;--frame:0" data-pose="ready" data-frame="0">' + inner + '</div>' +
          '</div>' +
          '<span class="mini-rank">–</span>' +
        '</div>';
    });
    this._lanesEl.innerHTML = html;

    var self = this;
    racers.forEach(function (r, idx) {
      var row = self._lanesEl.querySelector('.mini-lane[data-runner="' + (window.CSS && CSS.escape ? CSS.escape(r.id) : r.id) + '"]');
      if (!row) return;
      self._els.set(r.id, self._makeEl(r, idx, row, row.querySelector('.mini-runner'), row.querySelector('.mini-rank')));
    });
  };

  /* 레이서 1명의 DOM 참조 + 애니메이션 상태 */
  Track.prototype._makeEl = function (r, idx, row, runner, rankEl) {
    var fr = runnerFrames(r, idx);
    return {
      row: row,
      runner: runner,
      rankEl: rankEl,
      frames: fr,
      sprite: runner.querySelector('.runner-sprite, .mini-sprite'),
      pose: 'ready',
      frame: 0,
      frameKey: 0,
      frameClock: 0,
      speed: 0,            // progress 비율(0~1) / 초 — 연타·전진 속도 추정치
      movingUntil: 0,      // 이 시각까지는 달리는 중으로 간주
      lastMovePerf: null,  // 마지막으로 progress가 증가한 시각 (멈추면 null로 초기화)
      idleBasePerf: 0,     // 멈춘 직전 마지막 이동 시각 — 재시작 첫 탭의 gap 기준
      lastPerf: 0,
      lastRatio: 0,
      ratioStr: '0',
      rankText: '–',
      runTimer: null,      // 달리기 표시 안전 해제 타이머
      hopTimer: null,
      hopAlt: false,
      lastHopPerf: 0
    };
  };

  /* ---------- 포즈(프레임) 바꾸기 — 스프라이트 시트 위에서 --frame만 이동 ---------- */
  function frameIdFor(pose, frame) {
    var map = frameIndexOf();
    if (pose === 'run') return map.run[((frame % 4) + 4) % 4];
    if (pose === 'win') return map.win[((frame % 2) + 2) % 2];
    return map.ready;
  }

  function setPose(el, pose, frame) {
    if (!el.frames || !el.sprite) return;
    if (el.pose === pose && el.frame === frame) return;
    el.pose = pose;
    el.frame = frame;
    var fid = frameIdFor(pose, frame);
    if (el.frameKey !== fid) {
      el.frameKey = fid;
      el.runner.style.setProperty('--frame', String(fid));
    }
    el.runner.dataset.pose = pose;
    el.runner.dataset.frame = String(frame);
  }

  /* progress 증가 속도(연타 속도) → 프레임 전환 간격(ms)
   *  예: 4%/s(느린 봇) ≈ 120ms, 8.7%/s(빠른 봇) ≈ 64ms, 12%/s 이상 ≈ 42ms */
  function frameIntervalFor(speedRatioPerSec) {
    var pct = speedRatioPerSec * 100;
    return Math.max(42, Math.min(170, 168 - pct * 12));
  }

  /* hop 직후 달리기 표시(.running)를 update()가 멈춰 있어도 영구히 남기지 않는 안전 타이머 */
  function scheduleRunStop(el) {
    if (el.runTimer) clearTimeout(el.runTimer);
    el.runTimer = setTimeout(function () {
      el.runTimer = null;
      if (el.row.classList.contains('finished')) return;
      if (nowMs() < el.movingUntil) return;
      el.runner.classList.remove('running');
      if (el.lastMovePerf != null) el.idleBasePerf = el.lastMovePerf;
      el.lastMovePerf = null;
    }, HOP_HOLD_MS + 60);
  }

  /* ---------- 공개 메서드 ---------- */
  Track.prototype.setRacers = function (racers) {
    this.racers = racers;
    var sig = racers.map(function (r, i) {
      return r.id + ':' + r.char + ':' + colorIndexFor(r, i) + ':' + r.name + ':' + (r.isMe ? '1' : '0');
    }).join('|');
    if (sig === this._signature) return;
    this._signature = sig;
    if (this.variant === 'full') this._rebuildFull();
    else this._rebuildMini();
  };

  Track.prototype.update = function (racers) {
    this.racers = racers;
    var order = S100.getRanking(racers);
    var rankOf = {};
    order.forEach(function (r, i) { rankOf[r.id] = i + 1; });
    var t = nowMs();

    // 출발 전(전원 0m·아무도 안 달림)에는 1등 글로우를 켜지 않음
    var started = false;
    for (var k = 0; k < racers.length; k++) {
      if ((Number(racers[k].progress) || 0) > 0.01 || racers[k].finished) { started = true; break; }
    }

    for (var i = 0; i < racers.length; i++) {
      var r = racers[i];
      var el = this._els.get(r.id);
      if (!el) continue;
      var ratio = S100.clamp((Number(r.progress) || 0) / 100, 0, 1);

      // --ratio: 이전에 쓴 값과 다를 때만 DOM 쓰기
      var ratioStr = ratio.toFixed(4);
      if (el.ratioStr !== ratioStr) {
        el.ratioStr = ratioStr;
        el.runner.style.setProperty('--ratio', ratioStr);
      }

      var rawDt = el.lastPerf ? Math.max(0, t - el.lastPerf) : 16;
      var dt = Math.min(90, Math.max(4, rawDt));
      el.lastPerf = t;

      var prev = el.lastRatio;
      var delta = ratio - prev;
      var moved = delta > 0.00005 && !r.finished;

      if (moved) {
        var rawGap;
        if (el.lastMovePerf != null) rawGap = t - el.lastMovePerf;
        else if (el.idleBasePerf) rawGap = t - el.idleBasePerf;
        else rawGap = Math.max(dt, FIRST_GAP_MS);
        var gap = Math.max(8, Math.min(MAX_GAP_MS, rawGap));
        var inst = delta / (gap / 1000);
        if (!isFinite(inst) || inst < 0) inst = 0;
        if (inst > MAX_SPEED) inst = MAX_SPEED;
        var w = Math.min(1, gap / EMA_TAU_MS);
        el.speed += (inst - el.speed) * w;
        el.lastMovePerf = t;
        el.idleBasePerf = t;
        el.movingUntil = t + RUN_HOLD_MS;
        el.runner.classList.add('running');
      } else {
        // 감쇠는 클램프 없는 실제 경과 시간(rawDt) 기준 → 탭 복귀·지연 후 속도 잔존 방지
        el.speed *= Math.exp(-rawDt / SPEED_TAU_MS);
        if (el.speed < 0.0001) el.speed = 0;
        if (t > el.movingUntil) {
          if (el.lastMovePerf != null) el.idleBasePerf = el.lastMovePerf;
          el.lastMovePerf = null;
          if (el.runner.classList.contains('running')) el.runner.classList.remove('running');
        }
      }
      el.lastRatio = ratio;

      var isFinished = !!r.finished;
      el.row.classList.toggle('finished', isFinished);

      if (isFinished) {
        el.runner.classList.remove('running');
        // 두 팔 번쩍 만세 2프레임 (기쁨 바운스)
        setPose(el, 'win', Math.floor(t / 300) % 2);
      } else if (moved || t < el.movingUntil) {
        if (el.pose !== 'run') { el.frameClock = 0; setPose(el, 'run', el.frame); }
        var interval = frameIntervalFor(el.speed);
        el.frameClock += dt;
        if (el.frameClock >= interval) {
          el.frameClock -= interval;
          if (el.frameClock > interval) el.frameClock = 0;
          setPose(el, 'run', (el.frame + 1) % 4);
        }
      } else if (ratio <= 0.0001) {
        // 출발 전: 크라우칭 스타트
        setPose(el, 'ready', 0);
      } else {
        // 달리는 도중 연타를 멈춤: 마지막 달리기 자세 유지
        if (el.pose !== 'run') setPose(el, 'run', el.frame);
      }

      // 순위: 출발 전엔 1등 글로우 없음 (rk===0이면 확실히 제거)
      var rk = started ? (rankOf[r.id] || 0) : 0;
      el.row.classList.toggle('rank1', rk === 1);
      if (el.rankEl) {
        var rankText = rk ? (rk + '위') : '–';
        if (el.rankText !== rankText) {
          el.rankText = rankText;
          el.rankEl.textContent = rankText;
        }
      }
    }
  };

  /* 연타할 때 캐릭터가 콩 하고 튀어 오르고, 즉시 다음 달리기 프레임으로
   *  - 강제 리플로우(void offsetWidth) 없이 hop-a / hop-b 클래스를 교대로 붙여 재시작 */
  Track.prototype.hop = function (id) {
    var el = this._els.get(id);
    if (!el || el.row.classList.contains('finished')) return;
    var runner = el.runner;
    var t = nowMs();

    if (t - el.lastHopPerf >= HOP_THROTTLE_MS) {
      el.lastHopPerf = t;
      if (el.hopTimer) { clearTimeout(el.hopTimer); el.hopTimer = null; }
      runner.classList.remove('hop-a', 'hop-b');
      el.hopAlt = !el.hopAlt;
      runner.classList.add(el.hopAlt ? 'hop-a' : 'hop-b');
      el.hopTimer = setTimeout(function () {
        el.hopTimer = null;
        runner.classList.remove('hop-a', 'hop-b');
      }, HOP_MS);
    }

    runner.classList.add('running');
    el.movingUntil = t + HOP_HOLD_MS;
    if (el.speed < 0.03) el.speed = 0.03;
    el.frameClock = 0;
    setPose(el, 'run', (el.frame + 1) % 4);
    scheduleRunStop(el);
  };

  Track.prototype.breakTape = function () {
    if (this.variant === 'full') this.root.classList.add('tape-broken');
  };

  Track.prototype.resetTape = function () {
    if (this.variant === 'full') this.root.classList.remove('tape-broken');
  };

  /* 같은 멤버로 다시 경기할 때: 위치·순위표시·테이프·포즈 초기화 */
  Track.prototype.reset = function () {
    this.resetTape();
    this._els.forEach(function (el) {
      if (el.runTimer) clearTimeout(el.runTimer);
      if (el.hopTimer) clearTimeout(el.hopTimer);
      el.runTimer = null;
      el.hopTimer = null;
      el.lastRatio = 0;
      el.lastPerf = 0;
      el.lastMovePerf = null;
      el.idleBasePerf = 0;
      el.lastHopPerf = 0;
      el.movingUntil = 0;
      el.speed = 0;
      el.frameClock = 0;
      el.ratioStr = '0';
      el.rankText = '–';
      el.runner.style.setProperty('--ratio', '0');
      el.runner.classList.remove('running', 'hop-a', 'hop-b');
      el.row.classList.remove('finished', 'rank1');
      if (el.rankEl) el.rankEl.textContent = '–';
      el.pose = '';
      el.frame = -1;
      el.frameKey = -1;
      setPose(el, 'ready', 0);
    });
  };

  S100.Track = Track;
})();
