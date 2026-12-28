/*
 * track.js — 트랙 그리기 (두 가지 모양)
 *  - variant: 'full'  : TV 전광판용 1~8레인 전체 트랙 (마커 25/50/75/100m, 결승 테이프, 달리는 캐릭터)
 *  - variant: 'mini'  : 폰 올인원 화면 상단용 8레인 미니 트랙 (실시간 순위 뱃지 포함)
 *
 * 캐릭터는 js/pixel-runner.js(S100.PixelRunner)가 만든 레트로 도트 스프라이트를 씁니다.
 *  - 대기/출발 전: 크라우칭 스타트(ready)
 *  - 달리기: 4프레임 스프린트(run0~run3), progress 증가 속도(연타 속도)에 맞춰 프레임 전환 주기가 빨라짐
 *  - 결승: 두 팔 번쩍 만세(win0/win1) 2프레임
 *  - 연타(hop)하면 즉시 다음 프레임으로 넘어가 손맛이 바로 옴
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

  function nowMs() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  /* ---------- 스프라이트 준비 (pixel-runner.js 없으면 null → 이모지 폴백) ---------- */
  function runnerFrames(r, idx) {
    var PR = S100.PixelRunner;
    if (!PR || typeof PR.framesFor !== 'function') return null;
    try { return PR.framesFor(r, idx); } catch (e) { return null; }
  }

  function spriteMarkup(r, idx, cls) {
    var fr = runnerFrames(r, idx);
    if (!fr) return null;
    return '<img class="' + cls + '" src="' + fr.ready + '" alt="" aria-hidden="true" draggable="false">';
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

  Track.prototype._rebuildFull = function () {
    var racers = this.racers;
    this._els.clear();
    // 예전 레인 행만 지우고 마커/결승선은 유지
    S100.$$('.lane-run', this._runsEl).forEach(function (n) { n.remove(); });
    this.root.style.setProperty('--lanes', String(Math.max(1, racers.length)));
    this.root.dataset.lanes = String(racers.length);

    var namesHtml = '';
    var runsHtml = '';
    racers.forEach(function (r, idx) {
      var color = S100.colorFor(r.colorIndex);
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
          '<img class="runner-sprite" src="' + fr.ready + '" alt="" aria-hidden="true" draggable="false">'
        : '<div class="runner-avatar">' + S100.escapeHtml(r.char) + '</div>';
      runsHtml +=
        '<div class="lane-run' + (idx % 2 ? ' alt' : '') + '" data-runner="' + safeId + '">' +
          '<div class="runner' + (r.isMe ? ' me' : '') + '" style="--lane-color:' + color + ';--ratio:0" data-pose="ready" data-frame="0">' +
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
    this._els.clear();
    this._lanesEl.style.setProperty('--lanes', String(Math.max(1, racers.length)));
    var html = '';
    racers.forEach(function (r, idx) {
      var color = S100.colorFor(r.colorIndex);
      var fr = runnerFrames(r, idx);
      var inner = fr
        ? '<img class="mini-sprite" src="' + fr.ready + '" alt="" aria-hidden="true" draggable="false">'
        : S100.escapeHtml(r.char);
      html +=
        '<div class="mini-lane' + (r.isMe ? ' me' : '') + '" data-runner="' + S100.escapeHtml(r.id) + '" style="--lane-color:' + color + '">' +
          '<span class="mini-no">' + (idx + 1) + '</span>' +
          '<span class="mini-who"><span class="mini-emoji">' + S100.escapeHtml(r.char) + '</span><span class="mini-name">' + S100.escapeHtml(r.name) + '</span></span>' +
          '<div class="mini-run">' +
            '<span class="mini-marker" style="left:25%"></span><span class="mini-marker" style="left:50%"></span><span class="mini-marker" style="left:75%"></span>' +
            '<div class="mini-runner" style="--ratio:0" data-pose="ready" data-frame="0">' + inner + '</div>' +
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
      frameClock: 0,
      speed: 0,            // progress 비율(0~1) / 초 — 연타·전진 속도 추정치
      movingUntil: 0,      // 이 시각까지는 달리는 중으로 간주
      lastMovePerf: 0,     // 마지막으로 progress가 증가한 시각
      lastPerf: 0,
      lastRatio: 0,
      runTimer: null,
      hopTimer: null
    };
  };

  /* ---------- 포즈(프레임) 바꾸기 ---------- */
  function setPose(el, pose, frame) {
    if (!el.frames || !el.sprite) return;
    if (el.pose === pose && el.frame === frame) return;
    el.pose = pose;
    el.frame = frame;
    var src;
    if (pose === 'run') src = el.frames.run[frame & 3];
    else if (pose === 'win') src = el.frames.win[frame & 1];
    else src = el.frames.ready;
    if (el.sprite.getAttribute('src') !== src) el.sprite.setAttribute('src', src);
    el.runner.dataset.pose = pose;
    el.runner.dataset.frame = String(frame);
  }

  /* progress 증가 속도(연타 속도) → 프레임 전환 간격(ms)
   *  예: 4%/s(느린 봇) ≈ 110ms, 8.7%/s(빠른 봇) ≈ 58ms, 12%/s 이상 ≈ 42ms */
  function frameIntervalFor(speedRatioPerSec) {
    var pct = speedRatioPerSec * 100;
    return Math.max(42, Math.min(170, 168 - pct * 12));
  }

  /* ---------- 공개 메서드 ---------- */
  Track.prototype.setRacers = function (racers) {
    this.racers = racers;
    var sig = racers.map(function (r) { return r.id + ':' + r.char + ':' + r.colorIndex + ':' + r.name + ':' + (r.isMe ? '1' : '0'); }).join('|');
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

    for (var i = 0; i < racers.length; i++) {
      var r = racers[i];
      var el = this._els.get(r.id);
      if (!el) continue;
      var ratio = S100.clamp((Number(r.progress) || 0) / 100, 0, 1);
      el.runner.style.setProperty('--ratio', ratio.toFixed(4));

      var dt = el.lastPerf ? Math.min(90, Math.max(4, t - el.lastPerf)) : 16;
      el.lastPerf = t;

      var prev = el.lastRatio || 0;
      var delta = ratio - prev;
      var moved = delta > 0.00005 && !r.finished;

      if (moved) {
        // 실제로 progress가 늘어난 간격으로 속도를 재면 연타 속도가 그대로 반영됨
        var gap = el.lastMovePerf ? Math.max(16, t - el.lastMovePerf) : dt;
        var inst = delta / (gap / 1000);                 // 비율/초
        el.speed += (inst - el.speed) * Math.min(1, dt / 130);
        el.lastMovePerf = t;
        el.movingUntil = t + 280;
        el.runner.classList.add('running');
      } else {
        // 손을 멈추면 속도 추정치가 천천히 식음
        el.speed *= Math.max(0, 1 - dt / 380);
        if (t > el.movingUntil) {
          el.lastMovePerf = t;
          if (el.runner.classList.contains('running')) el.runner.classList.remove('running');
        }
      }
      el.lastRatio = ratio;

      if (r.finished) {
        el.row.classList.add('finished');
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

      var rk = rankOf[r.id] || 0;
      if (rk) el.row.classList.toggle('rank1', rk === 1);
      if (el.rankEl) {
        el.rankEl.textContent = (rk || '-') + '위';
      }
    }
  };

  /* 연타할 때 캐릭터가 콩 하고 튀어 오르고, 즉시 다음 달리기 프레임으로 */
  Track.prototype.hop = function (id) {
    var el = this._els.get(id);
    if (!el) return;
    var runner = el.runner;
    var t = nowMs();
    runner.classList.remove('hop');
    void runner.offsetWidth; // 애니메이션 다시 시작
    runner.classList.add('hop');
    clearTimeout(el.hopTimer);
    el.hopTimer = setTimeout(function () { runner.classList.remove('hop'); }, 110);
    if (!el.row.classList.contains('finished')) {
      runner.classList.add('running');
      el.movingUntil = t + 320;
      if (el.speed < 0.045) el.speed = 0.045;   // 연타 직후엔 바로 달리기 프레임이 보이게
      el.frameClock = 0;
      setPose(el, 'run', (el.frame + 1) % 4);
    }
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
      clearTimeout(el.runTimer);
      clearTimeout(el.hopTimer);
      el.lastRatio = 0;
      el.lastPerf = 0;
      el.lastMovePerf = 0;
      el.movingUntil = 0;
      el.speed = 0;
      el.frameClock = 0;
      el.runner.style.setProperty('--ratio', '0');
      el.runner.classList.remove('running', 'hop');
      el.row.classList.remove('finished', 'rank1');
      if (el.rankEl) el.rankEl.textContent = '–';
      el.pose = '';                 // 무조건 다시 ready로 그리도록
      el.frame = -1;
      setPose(el, 'ready', 0);
    });
  };

  S100.Track = Track;
})();
