/*
 * fx.js — 결승 폭죽/색종이 효과 (canvas, 외부 라이브러리 없음)
 * 사용법: S100.FX.init(canvas);  S100.FX.celebrate(3);  S100.FX.burst(x, y);
 */
(function () {
  'use strict';

  var S100 = window.S100;

  var FX = {
    canvas: null,
    ctx: null,
    particles: [],
    raf: null,
    last: 0,

    init: function (canvas) {
      if (!canvas) return;
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this._resize();
      var self = this;
      window.addEventListener('resize', function () { self._resize(); });
    },

    _resize: function () {
      if (!this.canvas) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },

    burst: function (x, y, count, power) {
      if (!this.ctx) return;
      count = count || 60;
      power = power || 9;
      var colors = S100.TEAM_COLORS;
      for (var i = 0; i < count; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = Math.random() * power + 2;
        this.particles.push({
          x: x, y: y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 3,
          w: 5 + Math.random() * 6,
          h: 8 + Math.random() * 8,
          color: colors[Math.floor(Math.random() * colors.length)],
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.35,
          life: 1,
          decay: 0.008 + Math.random() * 0.01
        });
      }
      this._start();
    },

    /* 몇 초 동안 여러 군데서 폭죽 터뜨리기 */
    celebrate: function (seconds) {
      if (!this.ctx) return;
      var self = this;
      var endAt = performance.now() + (seconds || 3) * 1000;
      this.burst(window.innerWidth * 0.5, window.innerHeight * 0.35, 90, 12);
      var loop = function () {
        if (performance.now() > endAt) return;
        self.burst(window.innerWidth * (0.15 + Math.random() * 0.7), window.innerHeight * (0.25 + Math.random() * 0.25), 36, 10);
        setTimeout(loop, 360);
      };
      loop();
    },

    _start: function () {
      if (this.raf) return;
      var self = this;
      this.last = performance.now();
      var frame = function (now) {
        var dt = Math.min(32, now - self.last) / 16.67;
        self.last = now;
        var ctx = self.ctx;
        var W = window.innerWidth, H = window.innerHeight;
        ctx.clearRect(0, 0, W, H);
        for (var i = self.particles.length - 1; i >= 0; i--) {
          var p = self.particles[i];
          p.vy += 0.25 * dt;
          p.vx *= 0.995;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
          p.life -= p.decay * dt;
          if (p.life <= 0 || p.y > H + 40) { self.particles.splice(i, 1); continue; }
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.5));
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
        if (self.particles.length) {
          self.raf = requestAnimationFrame(frame);
        } else {
          self.raf = null;
          ctx.clearRect(0, 0, W, H);
        }
      };
      this.raf = requestAnimationFrame(frame);
    },

    clear: function () {
      this.particles = [];
      if (this.ctx) this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  };

  S100.FX = FX;
})();
