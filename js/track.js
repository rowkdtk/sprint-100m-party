/*
 * track.js — 트랙 그리기 (두 가지 모양)
 *  - variant: 'full'  : TV 전광판용 1~8레인 전체 트랙 (마커 25/50/75/100m, 결승 테이프, 달리는 캐릭터)
 *  - variant: 'mini'  : 폰 올인원 화면 상단용 8레인 미니 트랙 (실시간 순위 뱃지 포함)
 *
 * 사용법:
 *   const track = new S100.Track(document.querySelector('#race-track'), { variant: 'full' });
 *   track.setRacers(racers);  // 레이서 배열이 바뀌면 레인을 다시 그림
 *   track.update(racers);     // 매 프레임 위치/순위 갱신
 *   track.hop('me');          // 연타할 때 캐릭터 콩!
 *   track.breakTape();        // 1등이 결승선을 끊었을 때
 */
(function () {
  'use strict';

  var S100 = window.S100;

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
      runsHtml +=
        '<div class="lane-run' + (idx % 2 ? ' alt' : '') + '" data-runner="' + safeId + '">' +
          '<div class="runner' + (r.isMe ? ' me' : '') + '" style="--lane-color:' + color + ';--ratio:0">' +
            '<div class="runner-feet"><span class="runner-foot l"></span><span class="runner-foot r"></span></div>' +
            '<div class="runner-avatar">' + S100.escapeHtml(r.char) + '</div>' +
          '</div>' +
        '</div>';
    });
    this._namesEl.innerHTML = namesHtml;
    this._runsEl.insertAdjacentHTML('beforeend', runsHtml);

    var self = this;
    racers.forEach(function (r) {
      var row = self._runsEl.querySelector('.lane-run[data-runner="' + (window.CSS && CSS.escape ? CSS.escape(r.id) : r.id) + '"]');
      if (!row) return;
      self._els.set(r.id, {
        row: row,
        runner: row.querySelector('.runner'),
        rankEl: null,
        lastRatio: 0,
        runTimer: null,
        hopTimer: null
      });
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
      html +=
        '<div class="mini-lane' + (r.isMe ? ' me' : '') + '" data-runner="' + S100.escapeHtml(r.id) + '" style="--lane-color:' + color + '">' +
          '<span class="mini-no">' + (idx + 1) + '</span>' +
          '<span class="mini-who"><span class="mini-emoji">' + S100.escapeHtml(r.char) + '</span><span class="mini-name">' + S100.escapeHtml(r.name) + '</span></span>' +
          '<div class="mini-run">' +
            '<span class="mini-marker" style="left:25%"></span><span class="mini-marker" style="left:50%"></span><span class="mini-marker" style="left:75%"></span>' +
            '<div class="mini-runner" style="--ratio:0">' + S100.escapeHtml(r.char) + '</div>' +
          '</div>' +
          '<span class="mini-rank">–</span>' +
        '</div>';
    });
    this._lanesEl.innerHTML = html;

    var self = this;
    racers.forEach(function (r) {
      var row = self._lanesEl.querySelector('.mini-lane[data-runner="' + (window.CSS && CSS.escape ? CSS.escape(r.id) : r.id) + '"]');
      if (!row) return;
      self._els.set(r.id, {
        row: row,
        runner: row.querySelector('.mini-runner'),
        rankEl: row.querySelector('.mini-rank'),
        lastRatio: 0,
        runTimer: null,
        hopTimer: null
      });
    });
  };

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

    for (var i = 0; i < racers.length; i++) {
      var r = racers[i];
      var el = this._els.get(r.id);
      if (!el) continue;
      var ratio = S100.clamp((Number(r.progress) || 0) / 100, 0, 1);
      el.runner.style.setProperty('--ratio', ratio.toFixed(4));

      if (ratio > (el.lastRatio || 0) + 0.0005 && !r.finished) {
        var runner = el.runner;
        runner.classList.add('running');
        clearTimeout(el.runTimer);
        el.runTimer = setTimeout(function () { runner.classList.remove('running'); }, 300);
      }
      el.lastRatio = ratio;

      if (r.finished) {
        el.row.classList.add('finished');
        el.runner.classList.remove('running');
      }
      if (el.rankEl) {
        var rk = rankOf[r.id] || '-';
        el.rankEl.textContent = rk + '위';
        el.row.classList.toggle('rank1', rk === 1);
      }
    }
  };

  /* 연타할 때 캐릭터가 콩 하고 튀어 오르는 효과 */
  Track.prototype.hop = function (id) {
    var el = this._els.get(id);
    if (!el) return;
    var runner = el.runner;
    runner.classList.remove('hop');
    void runner.offsetWidth; // 애니메이션 다시 시작
    runner.classList.add('hop');
    clearTimeout(el.hopTimer);
    el.hopTimer = setTimeout(function () { runner.classList.remove('hop'); }, 110);
    if (!el.row.classList.contains('finished')) {
      runner.classList.add('running');
      clearTimeout(el.runTimer);
      el.runTimer = setTimeout(function () { runner.classList.remove('running'); }, 300);
    }
  };

  Track.prototype.breakTape = function () {
    if (this.variant === 'full') this.root.classList.add('tape-broken');
  };

  Track.prototype.resetTape = function () {
    if (this.variant === 'full') this.root.classList.remove('tape-broken');
  };

  /* 같은 멤버로 다시 경기할 때: 위치·순위표시·테이프 초기화 */
  Track.prototype.reset = function () {
    this.resetTape();
    var self = this;
    this._els.forEach(function (el) {
      clearTimeout(el.runTimer);
      clearTimeout(el.hopTimer);
      el.lastRatio = 0;
      el.runner.style.setProperty('--ratio', '0');
      el.runner.classList.remove('running', 'hop');
      el.row.classList.remove('finished', 'rank1');
      if (el.rankEl) el.rankEl.textContent = '–';
    });
    void self; // (eslint 무시용)
  };

  S100.Track = Track;
})();
