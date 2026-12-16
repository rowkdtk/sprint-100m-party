/*
 * sound.js — Web Audio API 효과음 (외부 음원 파일 없음!)
 * 카운트다운 삐-삐-삐-빵!, 발걸음/연타음, 결승 환호 팡파르
 * 오른쪽 위 🔊 버튼(.js-mute)으로 음소거 가능 (localStorage에 기억)
 */
(function () {
  'use strict';

  var S100 = window.S100;

  function SoundEngine() {
    this.ctx = null;
    this.muted = false;
    try { this.muted = localStorage.getItem(S100.STORAGE.muted) === '1'; } catch (e) { this.muted = false; }
    this._lastStep = 0;
  }

  SoundEngine.prototype.ensure = function () {
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* 오디오를 못 쓰는 환경은 조용히 넘어감 */ }
    return this.ctx;
  };

  SoundEngine.prototype.setMuted = function (m) {
    this.muted = !!m;
    try {
      if (this.muted) localStorage.setItem(S100.STORAGE.muted, '1');
      else localStorage.removeItem(S100.STORAGE.muted);
    } catch (e) { /* 무시 */ }
    this.updateButtons();
  };

  SoundEngine.prototype.toggle = function () {
    this.setMuted(!this.muted);
    if (!this.muted) this.uiClick();
    return this.muted;
  };

  SoundEngine.prototype.updateButtons = function () {
    var self = this;
    S100.$$('.js-mute').forEach(function (btn) {
      btn.textContent = self.muted ? '🔇' : '🔊';
      btn.title = self.muted ? '소리 켜기' : '소리 끄기';
      btn.setAttribute('aria-pressed', String(self.muted));
    });
  };

  /* 기본 삐 소리 하나 */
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
      var vol = (opts.volume == null) ? 0.2 : opts.volume;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    } catch (e) { /* 무시 */ }
  };

  SoundEngine.prototype.uiClick = function () { this.tone(660, 0.06, { type: 'sine', volume: 0.12 }); };

  /* 카운트다운: 3·2·1 삐, 출발 빵! */
  SoundEngine.prototype.countdownTick = function () { this.tone(440, 0.14, { type: 'square', volume: 0.16 }); };
  SoundEngine.prototype.countdownGo = function () {
    this.tone(880, 0.42, { type: 'square', volume: 0.2 });
    this.tone(1320, 0.42, { type: 'sine', volume: 0.1 });
  };

  /* 발걸음 / 연타 소리 (너무 잦으면 45ms에 한 번만) */
  SoundEngine.prototype.step = function () {
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (now - this._lastStep < 45) return;
    this._lastStep = now;
    this.tone(130 + Math.random() * 60, 0.05, { type: 'triangle', volume: 0.15, slideTo: 70 });
  };

  /* 결승 팡파르 */
  SoundEngine.prototype.finish = function () {
    var notes = [523.25, 659.25, 783.99, 1046.5];
    for (var i = 0; i < notes.length; i++) {
      this.tone(notes[i], 0.18, { type: 'square', volume: 0.14, delay: i * 0.09 });
    }
    this.tone(1046.5, 0.7, { type: 'triangle', volume: 0.18, delay: 0.36 });
    this.tone(1318.5, 0.7, { type: 'triangle', volume: 0.14, delay: 0.36 });
  };

  /* 새 참가자 입장 알림 */
  SoundEngine.prototype.joined = function () {
    this.tone(700, 0.07, { type: 'sine', volume: 0.12 });
    this.tone(1000, 0.09, { type: 'sine', volume: 0.12, delay: 0.07 });
  };

  SoundEngine.prototype.error = function () { this.tone(180, 0.22, { type: 'sawtooth', volume: 0.12 }); };

  S100.SoundEngine = SoundEngine;
  S100.sound = new SoundEngine();

  document.addEventListener('DOMContentLoaded', function () {
    S100.sound.updateButtons();
    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.js-mute') : null;
      if (btn) S100.sound.toggle();
    });
    // 브라우저는 사용자가 화면을 한 번 건드려야 소리를 허락해요.
    window.addEventListener('pointerdown', function () { S100.sound.ensure(); }, { passive: true });
    window.addEventListener('keydown', function () { S100.sound.ensure(); }, { passive: true });
  });
})();
