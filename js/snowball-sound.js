/*
 * snowball-sound.js — 눈싸움 효과음 (Web Audio API 합성, 외부 음원 파일 없음)
 * 사각사각 눈 뭉치기 / 휙~ 던지기 / 퍽! 명중 / 쾅! 왕눈덩이 / 땡! 탈락 / 팡파르
 * iOS Safari: 첫 터치(pointerdown)에 오디오 잠금을 풉니다.
 */
(function () {
  'use strict';

  var S = window.SNOW;

  function SoundEngine() {
    this.ctx = null;
    this.muted = S.storageGet(S.STORAGE.muted) === '1';
    this._noiseBuf = null;
    this._lastPack = 0;
  }

  SoundEngine.prototype.ensure = function () {
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') this.ctx.resume();
    } catch (e) { /* 오디오를 못 쓰는 환경은 조용히 넘어감 */ }
    return this.ctx;
  };

  SoundEngine.prototype.noiseBuffer = function () {
    var ctx = this.ensure();
    if (!ctx) return null;
    if (this._noiseBuf) return this._noiseBuf;
    var len = Math.floor(ctx.sampleRate * 1.2);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noiseBuf = buf;
    return buf;
  };

  SoundEngine.prototype.setMuted = function (m) {
    this.muted = !!m;
    S.storageSet(S.STORAGE.muted, this.muted ? '1' : '');
    this.updateButtons();
  };

  SoundEngine.prototype.toggle = function () {
    this.setMuted(!this.muted);
    if (!this.muted) this.click();
    return this.muted;
  };

  SoundEngine.prototype.updateButtons = function () {
    var self = this;
    S.$$('.js-mute').forEach(function (btn) {
      btn.textContent = self.muted ? '🔇' : '🔊';
      btn.setAttribute('aria-pressed', String(self.muted));
      btn.title = self.muted ? '소리 켜기' : '소리 끄기';
    });
  };

  /* 기본 삐 소리 */
  SoundEngine.prototype.tone = function (freq, dur, opts) {
    if (this.muted) return;
    var ctx = this.ensure();
    if (!ctx) return;
    opts = opts || {};
    try {
      var t0 = ctx.currentTime + (opts.delay || 0);
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = opts.type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t0 + dur);
      var vol = (opts.volume == null) ? 0.18 : opts.volume;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    } catch (e) { /* 무시 */ }
  };

  /* 필터를 건 노이즈 한 덩어리 (눈/바람/퍽 소리의 재료) */
  SoundEngine.prototype.noise = function (dur, opts) {
    if (this.muted) return;
    var ctx = this.ensure();
    var buf = this.noiseBuffer();
    if (!ctx || !buf) return;
    opts = opts || {};
    try {
      var t0 = ctx.currentTime + (opts.delay || 0);
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      var filter = ctx.createBiquadFilter();
      filter.type = opts.filter || 'bandpass';
      filter.frequency.setValueAtTime(opts.freq || 1200, t0);
      if (opts.freqTo) filter.frequency.exponentialRampToValueAtTime(Math.max(60, opts.freqTo), t0 + dur);
      filter.Q.setValueAtTime(opts.q == null ? 1.2 : opts.q, t0);
      var gain = ctx.createGain();
      var vol = opts.volume == null ? 0.2 : opts.volume;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + (opts.attack || 0.01));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      src.start(t0); src.stop(t0 + dur + 0.05);
    } catch (e) { /* 무시 */ }
  };

  SoundEngine.prototype.click = function () { this.tone(680, 0.05, { type: 'sine', volume: 0.1 }); };

  /* 사각사각 눈 뭉치기 — 차지 중 250ms에 한 번 */
  SoundEngine.prototype.pack = function () {
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (now - this._lastPack < 230) return;
    this._lastPack = now;
    this.noise(0.09, { freq: 2600, freqTo: 1900, q: 0.9, volume: 0.055 });
  };

  /* 휙~ 던지기 */
  SoundEngine.prototype.throwBall = function (kind) {
    var big = kind === 'king';
    this.noise(big ? 0.26 : 0.17, {
      freq: big ? 900 : 1500, freqTo: big ? 320 : 620, q: 0.8,
      volume: big ? 0.16 : 0.1, filter: 'lowpass'
    });
    this.tone(big ? 300 : 520, 0.1, { type: 'triangle', volume: 0.05, slideTo: big ? 140 : 300 });
  };

  /* 퍽! 명중 */
  SoundEngine.prototype.hit = function (dmg, kind) {
    if (kind === 'king' || dmg >= 3) {
      this.noise(0.3, { freq: 420, freqTo: 90, q: 0.7, volume: 0.3, filter: 'lowpass' });
      this.tone(120, 0.28, { type: 'sawtooth', volume: 0.16, slideTo: 50 });
      this.tone(70, 0.36, { type: 'sine', volume: 0.22, slideTo: 40 });
    } else if (dmg >= 2) {
      this.noise(0.18, { freq: 900, freqTo: 200, q: 0.9, volume: 0.2, filter: 'lowpass' });
      this.tone(190, 0.14, { type: 'triangle', volume: 0.1, slideTo: 90 });
    } else {
      this.noise(0.1, { freq: 1800, freqTo: 600, q: 1.1, volume: 0.14, filter: 'bandpass' });
      this.tone(330, 0.07, { type: 'triangle', volume: 0.07, slideTo: 200 });
    }
  };

  /* 🛡 막았다 */
  SoundEngine.prototype.block = function () {
    this.tone(1180, 0.1, { type: 'sine', volume: 0.12 });
    this.tone(1560, 0.16, { type: 'sine', volume: 0.1, delay: 0.05 });
    this.noise(0.12, { freq: 3800, freqTo: 2600, q: 2, volume: 0.08 });
  };

  /* ❄️ 방패 켜기 */
  SoundEngine.prototype.shieldOn = function () {
    this.tone(740, 0.12, { type: 'sine', volume: 0.1, slideTo: 1200 });
    this.tone(1320, 0.2, { type: 'sine', volume: 0.07, delay: 0.06 });
  };

  /* ⛄ 탈락 땡! */
  SoundEngine.prototype.kill = function () {
    this.tone(520, 0.16, { type: 'square', volume: 0.13 });
    this.tone(390, 0.2, { type: 'square', volume: 0.13, delay: 0.13 });
    this.tone(260, 0.42, { type: 'square', volume: 0.14, delay: 0.28 });
    this.noise(0.3, { freq: 1200, freqTo: 200, q: 0.7, volume: 0.12, filter: 'lowpass', delay: 0.28 });
  };

  /* 🔥 피버 타임 */
  SoundEngine.prototype.fever = function () {
    var notes = [392, 523.25, 659.25, 783.99];
    for (var i = 0; i < notes.length; i++) {
      this.tone(notes[i], 0.16, { type: 'square', volume: 0.1, delay: i * 0.07 });
    }
    this.noise(0.5, { freq: 400, freqTo: 2400, q: 0.8, volume: 0.07 });
  };

  SoundEngine.prototype.count = function () { this.tone(480, 0.13, { type: 'square', volume: 0.16 }); };
  SoundEngine.prototype.go = function () {
    this.tone(880, 0.36, { type: 'square', volume: 0.18 });
    this.tone(1320, 0.4, { type: 'sine', volume: 0.1, delay: 0.02 });
    this.noise(0.3, { freq: 800, freqTo: 2400, q: 0.7, volume: 0.08 });
  };

  /* 🏆 우승 팡파르 */
  SoundEngine.prototype.win = function () {
    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    for (var i = 0; i < notes.length; i++) {
      this.tone(notes[i], 0.22, { type: 'triangle', volume: 0.13, delay: i * 0.1 });
    }
    this.tone(1046.5, 0.9, { type: 'square', volume: 0.09, delay: 0.55 });
    this.tone(1318.5, 0.9, { type: 'sine', volume: 0.09, delay: 0.55 });
    for (var j = 0; j < 5; j++) {
      this.noise(0.2, { freq: 3000, freqTo: 900, q: 1, volume: 0.05, delay: 0.6 + j * 0.14 });
    }
  };

  SoundEngine.prototype.lose = function () {
    this.tone(392, 0.2, { type: 'triangle', volume: 0.1 });
    this.tone(311, 0.24, { type: 'triangle', volume: 0.1, delay: 0.16 });
    this.tone(233, 0.5, { type: 'triangle', volume: 0.1, delay: 0.34 });
  };

  SoundEngine.prototype.joined = function () {
    this.tone(700, 0.07, { type: 'sine', volume: 0.1 });
    this.tone(1000, 0.09, { type: 'sine', volume: 0.1, delay: 0.08 });
  };

  S.SoundEngine = SoundEngine;
  S.sound = new SoundEngine();

  document.addEventListener('DOMContentLoaded', function () {
    S.sound.updateButtons();
    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.js-mute') : null;
      if (btn) S.sound.toggle();
    });
    // 브라우저는 사용자가 화면을 한 번 건드려야 소리를 허락해요 (iOS Safari 포함)
    var unlock = function () { S.sound.ensure(); };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  });
})();
