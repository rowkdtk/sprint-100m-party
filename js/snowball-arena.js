/*
 * snowball-arena.js — 설원 아레나 캔버스 (60fps requestAnimationFrame)
 * 전광판(TV·PC·아이폰 세로)과 폰 미니 아레나가 같은 그리기 코드를 씁니다.
 * 좌표는 화면 크기와 상관없는 0~1 비율이라 어떤 비율에서도 안 깨져요.
 */
(function () {
  'use strict';

  var S = window.SNOW;
  var TAU = Math.PI * 2;
  var EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","EmojiOne Color",sans-serif';
  var UI_FONT = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,sans-serif';

  function Arena(canvas, opts) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts || {};
    this.compact = !!this.opts.compact;
    this.w = 320;
    this.h = 220;
    this.dpr = 1;
    this.bg = null;

    this.fighters = [];
    this.byId = {};
    this.layout = [];
    this.balls = [];
    this.particles = [];
    this.popups = [];
    this.flakes = [];

    this.time = 0;
    this.shake = 0;
    this.fever = false;
    this.feverLevel = 0;
    this.over = false;
    this.winnerId = null;
    this.meId = null;
    this.targetId = null;
    this.charging = 0;
    this.chargingId = null;
    this.sudden = false;
    this.killFeed = [];

    this._raf = 0;
    this._last = 0;
    this.resize();

    /* 화면이 보였다/커졌다 하면 캔버스 크기를 다시 맞춤 (폰에서 display:none → 보일 때) */
    var self = this;
    if (window.ResizeObserver) {
      try {
        this._ro = new ResizeObserver(function () { self.resize(); });
        this._ro.observe(this.cv);
      } catch (e) { /* 무시 */ }
    }
  }

  /* ============================ 크기 / 배경 ============================ */

  Arena.prototype.resize = function () {
    var rect = this.cv.getBoundingClientRect();
    var w = Math.max(2, Math.round(rect.width || this.cv.clientWidth || 320));
    var h = Math.max(2, Math.round(rect.height || this.cv.clientHeight || 220));
    if (w === this.w && h === this.h && this.bg) return;
    this.w = w;
    this.h = h;
    /* 큰 화면(TV)에서도 60fps가 나오 백킹 스토어는 적당히 제한합니다 */
    var maxBacking = this.compact ? 900 : 2000;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxBacking / Math.max(w, h * 1.2), 2);
    this.dpr = Math.max(0.5, this.dpr);
    this.cv.width = Math.round(w * this.dpr);
    this.cv.height = Math.round(h * this.dpr);
    this.buildBackground();
    this.buildFlakes();
  };

  Arena.prototype.buildFlakes = function () {
    var count = this.compact ? 46 : 110;
    var flakes = [];
    for (var i = 0; i < count; i++) {
      flakes.push({
        x: Math.random(),
        y: Math.random(),
        r: S.rand(0.8, 2.6),
        sp: S.rand(0.02, 0.07),
        drift: S.rand(-0.012, 0.02),
        a: S.rand(0.25, 0.75),
        ph: Math.random() * TAU
      });
    }
    this.flakes = flakes;
  };

  function ridgePath(c, w, h, baseY, amp, peaks, seed) {
    var s = seed || 1;
    var rnd = function () {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    var pts = [];
    for (var i = 0; i <= peaks; i++) {
      var x = (i / peaks) * w * 1.08 - w * 0.04;
      var t = (i === 0 || i === peaks) ? 0.3 : (0.4 + rnd() * 0.8);
      pts.push({ x: x, y: baseY - h * amp * t });
    }
    c.beginPath();
    c.moveTo(-w * 0.06, h);
    c.lineTo(pts[0].x, pts[0].y);
    for (var j = 1; j < pts.length - 1; j++) {
      var mx = (pts[j].x + pts[j + 1].x) / 2;
      var my = (pts[j].y + pts[j + 1].y) / 2;
      c.quadraticCurveTo(pts[j].x, pts[j].y, mx, my);
    }
    var lastP = pts[pts.length - 1];
    c.lineTo(lastP.x, lastP.y);
    c.lineTo(w * 1.06, h);
    c.closePath();
  }

  function drawRidge(c, w, h, baseY, amp, peaks, seed, color, snowW) {
    ridgePath(c, w, h, baseY, amp, peaks, seed);
    c.fillStyle = color;
    c.fill();
    /* 능선 위에 눈을 덮은 느낌: 산 안쪽만 잘라서 흰 선을 그음 */
    c.save();
    c.clip();
    c.strokeStyle = 'rgba(240,250,255,0.82)';
    c.lineWidth = Math.max(3, h * (snowW || 0.012));
    c.lineJoin = 'round';
    ridgePath(c, w, h, baseY, amp, peaks, seed);
    c.stroke();
    c.restore();
  }

  function pine(c, x, y, size) {
    c.fillStyle = '#1b4258';
    c.fillRect(x - size * 0.035, y - size * 0.16, size * 0.07, size * 0.16);
    for (var i = 0; i < 3; i++) {
      var top = y - size * (0.30 + i * 0.23);
      var w = size * (0.40 - i * 0.06);
      c.fillStyle = i === 0 ? '#133c55' : '#164258';
      c.beginPath();
      c.moveTo(x, top - size * 0.32);
      c.lineTo(x + w, top);
      c.lineTo(x - w, top);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(235,248,255,0.88)';
      c.lineWidth = Math.max(1, size * 0.045);
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(x - w * 0.84, top - size * 0.025);
      c.lineTo(x, top - size * 0.30);
      c.lineTo(x + w * 0.84, top - size * 0.025);
      c.stroke();
    }
  }

  Arena.prototype.buildBackground = function () {
    var w = this.w, h = this.h, dpr = this.dpr;
    var bg = document.createElement('canvas');
    bg.width = Math.round(w * dpr);
    bg.height = Math.round(h * dpr);
    var c = bg.getContext('2d');
    c.scale(dpr, dpr);

    var horizon = h * 0.30;

    /* 하늘 */
    var sky = c.createLinearGradient(0, 0, 0, horizon + h * 0.04);
    sky.addColorStop(0, '#04081a');
    sky.addColorStop(0.34, '#081a34');
    sky.addColorStop(0.66, '#123a61');
    sky.addColorStop(0.88, '#2b6892');
    sky.addColorStop(1, '#4a86ad');
    c.fillStyle = sky;
    c.fillRect(0, 0, w, horizon + h * 0.06);

    /* 별 */
    var s = 12345;
    var rnd = function () { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    for (var i = 0; i < (this.compact ? 34 : 80); i++) {
      var sx = rnd() * w;
      var sy = rnd() * horizon * 0.9;
      var sr = rnd() * 1.4 + 0.3;
      c.globalAlpha = 0.25 + rnd() * 0.6;
      c.fillStyle = '#eaf4ff';
      c.beginPath(); c.arc(sx, sy, sr, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;

    /* 달 */
    var mx = w * 0.845, my = h * 0.125, mr = Math.min(w, h) * 0.05;
    var glow = c.createRadialGradient(mx, my, mr * 0.3, mx, my, mr * 4.6);
    glow.addColorStop(0, 'rgba(220,240,255,0.42)');
    glow.addColorStop(0.4, 'rgba(160,205,255,0.13)');
    glow.addColorStop(1, 'rgba(120,180,255,0)');
    c.fillStyle = glow;
    c.beginPath(); c.arc(mx, my, mr * 4.6, 0, TAU); c.fill();
    c.fillStyle = '#f2f8ff';
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.fillStyle = 'rgba(195,215,235,0.14)';
    c.beginPath(); c.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.22, 0, TAU); c.fill();
    c.beginPath(); c.arc(mx + mr * 0.28, my + mr * 0.3, mr * 0.16, 0, TAU); c.fill();

    /* 오로라 */
    if (!this.compact) {
      c.save();
      c.globalCompositeOperation = 'screen';
      for (var a = 0; a < 3; a++) {
        var y0 = h * (0.08 + a * 0.055);
        var grad = c.createLinearGradient(0, y0, w, y0 + h * 0.12);
        grad.addColorStop(0, 'rgba(80,255,200,0)');
        grad.addColorStop(0.35, 'rgba(90,255,205,' + (0.10 - a * 0.02) + ')');
        grad.addColorStop(0.62, 'rgba(120,180,255,' + (0.09 - a * 0.02) + ')');
        grad.addColorStop(1, 'rgba(200,120,255,0)');
        c.strokeStyle = grad;
        c.lineWidth = h * (0.045 + a * 0.012);
        c.beginPath();
        c.moveTo(-w * 0.05, y0 + h * 0.05);
        c.bezierCurveTo(w * 0.28, y0 - h * 0.06, w * 0.55, y0 + h * 0.11, w * 1.05, y0 + h * 0.02);
        c.stroke();
      }
      c.restore();
    }

    /* 먼 산 두 겹 — 눈 덮인 능선 */
    var mH = Math.min(h * 0.19, w * 0.26);
    drawRidge(c, w, h, horizon + h * 0.012, mH / h, w > 900 ? 7 : 5, 7, '#2f5f8f', 0.008);
    var mH2 = Math.min(h * 0.115, w * 0.17);
    drawRidge(c, w, h, horizon + h * 0.045, mH2 / h, w > 900 ? 9 : 6, 31, '#1f4c73', 0.006);

    /* 지평선 빛 번짐 */
    var glowBand = c.createLinearGradient(0, horizon - h * 0.05, 0, horizon + h * 0.02);
    glowBand.addColorStop(0, 'rgba(140,205,245,0)');
    glowBand.addColorStop(0.7, 'rgba(165,220,250,0.22)');
    glowBand.addColorStop(1, 'rgba(205,240,255,0.45)');
    c.fillStyle = glowBand;
    c.fillRect(0, horizon - h * 0.05, w, h * 0.07);

    /* 설원 */
    var ground = c.createLinearGradient(0, horizon, 0, h);
    ground.addColorStop(0, '#f0f8ff');
    ground.addColorStop(0.22, '#e2f0fd');
    ground.addColorStop(0.62, '#cfe4f7');
    ground.addColorStop(1, '#b3d0e9');
    c.fillStyle = ground;
    c.beginPath();
    c.moveTo(0, horizon + h * 0.03);
    c.bezierCurveTo(w * 0.3, horizon - h * 0.024, w * 0.7, horizon + h * 0.062, w, horizon + h * 0.022);
    c.lineTo(w, h); c.lineTo(0, h); c.closePath();
    c.fill();

    /* 지평선 바로 아래 옅은 그림자 */
    var groundShade = c.createLinearGradient(0, horizon + h * 0.01, 0, horizon + h * 0.11);
    groundShade.addColorStop(0, 'rgba(140,180,220,0.42)');
    groundShade.addColorStop(0.5, 'rgba(150,190,225,0.16)');
    groundShade.addColorStop(1, 'rgba(150,190,225,0)');
    c.fillStyle = groundShade;
    c.fillRect(0, horizon + h * 0.01, w, h * 0.11);

    /* 눈 언덕 물결 — 흰색을 여러 겹 겹쳐 부드러운 설원 느낌 */
    for (var d = 0; d < 3; d++) {
      var by = horizon + h * (0.17 + d * 0.17);
      var amp = h * (0.016 + d * 0.007);
      c.beginPath();
      c.moveTo(0, by);
      for (var xx = 0; xx < w; xx += w / 6) {
        c.quadraticCurveTo(xx + w / 12, by - amp * Math.sin((xx / w) * 5.4 + d * 1.7), xx + w / 6, by);
      }
      c.lineTo(w, h);
      c.lineTo(0, h);
      c.closePath();
      c.fillStyle = d % 2 === 0 ? 'rgba(255,255,255,0.34)' : 'rgba(176,206,232,0.22)';
      c.fill();
    }

    /* 앞쪽 눈더미 (화면 아래를 덮는 부드러운 둔덕) */
    c.beginPath();
    c.moveTo(0, h * 0.92);
    c.bezierCurveTo(w * 0.24, h * 0.88, w * 0.62, h * 0.975, w, h * 0.91);
    c.lineTo(w, h);
    c.lineTo(0, h);
    c.closePath();
    c.fillStyle = 'rgba(255,255,255,0.94)';
    c.fill();
    var fgShadow = c.createLinearGradient(0, h * 0.86, 0, h * 0.94);
    fgShadow.addColorStop(0, 'rgba(150,190,225,0)');
    fgShadow.addColorStop(1, 'rgba(140,180,215,0.35)');
    c.fillStyle = fgShadow;
    c.fillRect(0, h * 0.86, w, h * 0.08);

    /* 페넌트 깃발 줄 — 나무 뒤쪽에 걸어 둡니다 (넓은 화면만) */
    if (!this.compact && w >= 760) {
      var fy = horizon + h * 0.045;
      var sag = h * 0.05;
      c.strokeStyle = 'rgba(245,252,255,0.6)';
      c.lineWidth = Math.max(1.5, h * 0.0026);
      c.beginPath();
      c.moveTo(0, fy);
      c.quadraticCurveTo(w * 0.5, fy + sag * 2, w, fy);
      c.stroke();
      var flags = ['#ff595e', '#ffb703', '#8ac926', '#3a86ff', '#9b5de5', '#00b4d8'];
      for (var p = 1; p < 18; p++) {
        var tt = p / 18;
        var fx = w * tt;
        var fyy = fy + tt * (1 - tt) * 4 * sag;
        c.fillStyle = flags[p % flags.length];
        c.globalAlpha = 0.92;
        c.beginPath();
        c.moveTo(fx - w * 0.007, fyy);
        c.lineTo(fx + w * 0.007, fyy);
        c.lineTo(fx + (p % 2 ? w * 0.002 : -w * 0.002), fyy + h * 0.028);
        c.closePath();
        c.fill();
        c.globalAlpha = 1;
      }
    }

    /* 소나무 숲 — 두 줄로 살짝씩 다르게 */
    var trees = this.compact ? 5 : 9;
    for (var t = 0; t < trees; t++) {
      var jit = (((t * 37) % 11) - 5) / 5;
      var tx = (t + 0.5) / trees * w + jit * w * 0.02;
      pine(c, tx, horizon + h * 0.06 + (t % 3) * h * 0.012, Math.min(w, h) * (0.075 + ((t * 7) % 5) * 0.009));
    }
    for (var t2 = 0; t2 < (this.compact ? 3 : 6); t2++) {
      var tx2 = (t2 + 0.35) / 6 * w + w * 0.015;
      pine(c, tx2, horizon + h * 0.035, Math.min(w, h) * (0.05 + (t2 % 3) * 0.007));
    }

    /* 눈 반짝이 */
    for (var k = 0; k < (this.compact ? 24 : 70); k++) {
      var kx = rnd() * w;
      var ky = horizon + h * 0.06 + rnd() * (h * 0.92 - horizon);
      c.globalAlpha = 0.18 + rnd() * 0.4;
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(kx, ky, rnd() * 1.3 + 0.3, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;

    /* 비네트 */
    var vg = c.createRadialGradient(w * 0.5, h * 0.55, Math.min(w, h) * 0.36, w * 0.5, h * 0.55, Math.max(w, h) * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(3,10,22,0.3)');
    c.fillStyle = vg;
    c.fillRect(0, 0, w, h);

    this.bg = bg;
  };

  /* ============================ 참가자 ============================ */

  Arena.prototype.setRoster = function (list) {
    var self = this;
    var old = this.byId;
    var next = [];
    list.forEach(function (p, i) {
      var f = old[p.id];
      if (!f) {
        f = {
          id: p.id,
          name: p.name || '선수',
          char: p.char || '🐰',
          colorIndex: p.colorIndex || 0,
          isBot: !!p.isBot,
          isMe: false,
          hp: S.MAX_HP,
          maxHp: S.MAX_HP,
          alive: true,
          kills: 0,
          shield: false,
          slot: { x: 0.5, y: 0.6 },
          px: 0, py: 0,
          wob: Math.random() * TAU,
          hurt: 0,
          dieT: 0,
          kx: 0, ky: 0,
          order: i
        };
      } else {
        f.name = p.name || f.name;
        f.char = p.char || f.char;
        f.colorIndex = (p.colorIndex == null ? f.colorIndex : p.colorIndex);
        f.isBot = !!p.isBot;
        f.order = i;
      }
      next.push(f);
    });
    this.fighters = next;
    this.byId = {};
    next.forEach(function (f) { self.byId[f.id] = f; });
    this.relayout();
  };

  Arena.prototype.relayout = function () {
    var n = this.fighters.length;
    var slots = S.slotLayout(n);
    this.fighters.forEach(function (f, i) {
      f.slot = slots[i] || { x: 0.5, y: 0.6 };
    });
  };

  /* 방장: 시뮬레이션 상태를 그대로 반영 */
  Arena.prototype.applySim = function (sim, now) {
    var self = this;
    sim.fighters.forEach(function (sf) {
      var f = self.byId[sf.id];
      if (!f) return;
      if (f.hp !== sf.hp) f.hp = sf.hp;
      f.alive = sf.alive;
      f.kills = sf.kills;
      f.maxHp = sim.maxHp;
      f.shield = (now || sim.now) < sf.shieldUntil;
    });
  };

  /* 폰(원격): 압축 상태 반영 */
  Arena.prototype.applyState = function (state, maxHp) {
    if (!state || !state.p) return;
    var self = this;
    Object.keys(state.p).forEach(function (id) {
      var f = self.byId[id];
      if (!f) return;
      var arr = state.p[id] || [];
      f.hp = arr[0] == null ? f.hp : arr[0];
      f.alive = !!arr[1];
      f.shield = !!arr[2];
      f.kills = arr[3] || 0;
      f.maxHp = maxHp || f.maxHp || S.MAX_HP;
    });
  };

  Arena.prototype.setMe = function (id) { this.meId = id; };
  Arena.prototype.setTarget = function (id) { this.targetId = id; };
  Arena.prototype.setCharging = function (power, id) {
    this.charging = S.clamp(power || 0, 0, 1);
    this.chargingId = id || this.meId;
  };

  Arena.prototype.sizeOf = function (f) {
    var n = Math.max(1, this.fighters.length);
    var base;
    if (this.compact) {
      base = Math.min(this.w, this.h) * 0.15;
    } else if (this.h > this.w * 1.2) {
      /* 세로로 긴 화면(폰 전광판)에서는 캐릭터를 좀 더 크게 */
      base = Math.min(this.w * 0.2, this.h * 0.1);
    } else {
      base = Math.min(this.w, this.h) * 0.13;
    }
    base = S.clamp(base, 16, 150);
    var depth = 0.84 + (f.slot ? (f.slot.y - 0.4) : 0.2) * 0.5;
    var countScale = S.clamp(3.3 / Math.sqrt(n), 0.55, 1.1);
    return base * depth * countScale;
  };

  Arena.prototype.posOf = function (f) {
    var s = this.sizeOf(f);
    var x = f.slot.x * this.w + f.kx * this.w;
    var y = f.slot.y * this.h + f.ky * this.h;
    return { x: x, y: y, s: s };
  };

  /* ============================ 효과 ============================ */

  Arena.prototype.spawnThrow = function (fromId, toId, power, kind) {
    var from = this.byId[fromId];
    var to = this.byId[toId];
    if (!from || !to) return;
    var a = this.posOf(from);
    var b = this.posOf(to);
    var ball = S.ballFor(power);
    this.balls.push({
      fromId: fromId, toId: toId,
      x0: a.x, y0: a.y - a.s * 0.5,
      x1: b.x, y1: b.y - b.s * 0.3,
      t0: this.time, dur: (ball.dur || 340) / 1000,
      size: ball.size, kind: ball.kind,
      spin: S.rand(-6, 6)
    });
    from.throwT = 0.22;
  };

  Arena.prototype.burst = function (x, y, count, opts) {
    opts = opts || {};
    var maxP = this.compact ? 220 : 420;
    for (var i = 0; i < count; i++) {
      if (this.particles.length >= maxP) break;
      var ang = Math.random() * TAU;
      var sp = S.rand(opts.min || 40, opts.max || 260) * (this.h / 600);
      this.particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - S.rand(0, 80),
        g: opts.g == null ? 640 : opts.g,
        life: S.rand(0.35, 0.9),
        max: 0.9,
        r: S.rand(1.6, opts.r || 5),
        color: opts.colors ? S.choice(opts.colors) : '#ffffff',
        shape: opts.shape || 'circle',
        rot: Math.random() * TAU,
        vr: S.rand(-8, 8),
        front: !!opts.front
      });
    }
  };

  Arena.prototype.popup = function (x, y, text, color, size) {
    this.popups.push({
      x: x, y: y, text: text, color: color || '#fff',
      size: size || 1, t0: this.time, life: 0.95
    });
  };

  Arena.prototype.centerOf = function (id) {
    var f = this.byId[id];
    if (!f) return null;
    var p = this.posOf(f);
    return { x: p.x, y: p.y - p.s * 0.5, s: p.s, f: f };
  };

  /* 이모지·눈덩이 스프라이트 캐시 — 매 프레임 큰 글자를 새로 그리면 느려서 한 번만 그려 둠 */
  Arena.prototype.glyphSprite = function (glyph, size) {
    var bucket = Math.max(16, Math.round(size / 8) * 8);
    var key = glyph + '@' + bucket;
    var cache = this._glyphs || (this._glyphs = {});
    if (cache[key]) return cache[key];
    var pad = Math.ceil(bucket * 0.28);
    var s = bucket + pad * 2;
    var cv = document.createElement('canvas');
    cv.width = Math.round(s * this.dpr);
    cv.height = Math.round(s * this.dpr);
    var c2 = cv.getContext('2d');
    c2.scale(this.dpr, this.dpr);
    c2.font = Math.round(bucket) + 'px ' + EMOJI_FONT;
    c2.textAlign = 'center';
    c2.textBaseline = 'middle';
    c2.fillText(glyph, s / 2, s / 2 + bucket * 0.03);
    var sprite = { cv: cv, size: s, bucket: bucket };
    cache[key] = sprite;
    if (Object.keys(cache).length > 60) cache[key] = sprite; // 메모리 상한
    return sprite;
  };

  Arena.prototype.drawGlyph = function (c, glyph, size, x, y) {
    var sp = this.glyphSprite(glyph, size);
    var drawSize = size * (sp.size / sp.bucket);
    c.drawImage(sp.cv, x - drawSize / 2, y - drawSize / 2, drawSize, drawSize);
  };

  Arena.prototype.shieldSprite = function () {
    if (this._shield) return this._shield;
    var r = 64;
    var cv = document.createElement('canvas');
    cv.width = Math.round(r * 2 * this.dpr);
    cv.height = Math.round(r * 2 * this.dpr);
    var c2 = cv.getContext('2d');
    c2.scale(this.dpr, this.dpr);
    var g = c2.createRadialGradient(r, r, r * 0.25, r, r, r);
    g.addColorStop(0, 'rgba(150,240,255,0.02)');
    g.addColorStop(0.62, 'rgba(120,225,255,0.2)');
    g.addColorStop(0.93, 'rgba(180,245,255,0.55)');
    g.addColorStop(1, 'rgba(180,245,255,0)');
    c2.fillStyle = g;
    c2.beginPath(); c2.arc(r, r, r, 0, TAU); c2.fill();
    this._shield = { cv: cv, r: r };
    return this._shield;
  };

  Arena.prototype.ballSprite = function () {
    if (this._ball) return this._ball;
    var r = 64;
    var cv = document.createElement('canvas');
    cv.width = Math.round(r * 2 * this.dpr);
    cv.height = Math.round(r * 2 * this.dpr);
    var c2 = cv.getContext('2d');
    c2.scale(this.dpr, this.dpr);
    var g = c2.createRadialGradient(r - r * 0.35, r - r * 0.35, r * 0.12, r, r, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.62, '#eef8ff');
    g.addColorStop(1, '#b6d6f0');
    c2.fillStyle = g;
    c2.beginPath(); c2.arc(r, r, r * 0.96, 0, TAU); c2.fill();
    this._ball = { cv: cv, r: r };
    return this._ball;
  };

  Arena.prototype.applyEvent = function (type, data) {
    data = data || {};
    if (type === 'throw') {
      this.spawnThrow(data.fromId, data.toId, data.power, data.kind);
      return;
    }
    if (type === 'hit') {
      var t = this.centerOf(data.toId);
      if (!t) return;
      t.f.hurt = 0.4;
      t.f.hp = data.hp == null ? Math.max(0, t.f.hp - data.dmg) : data.hp;
      var big = data.kind === 'king' || data.dmg >= 3;
      this.burst(t.x, t.y, big ? 26 : 14, { min: 60, max: big ? 320 : 210, colors: ['#ffffff', '#e6f3ff', '#cfe6ff'] });
      this.popup(t.x, t.y - t.s * 0.6, '-' + data.dmg + (big ? '!' : ''), big ? '#ffd166' : '#ffffff', big ? 1.45 : 1.05);
      this.shake = Math.max(this.shake, big ? 16 : (data.dmg >= 2 ? 9 : 5));
      if (big) this.burst(t.x, t.y, 18, { min: 20, max: 120, g: 120, colors: ['#bde9ff', '#ffffff'], r: 3.4 });
      // 맞은 사람 살짝 밀려나기
      var from = this.byId[data.fromId];
      if (from) {
        var dx = t.f.slot.x - from.slot.x;
        var dy = t.f.slot.y - from.slot.y;
        var len = Math.hypot(dx, dy) || 1;
        t.f.kx += (dx / len) * (big ? 0.022 : 0.01);
        t.f.ky += (dy / len) * (big ? 0.012 : 0.006);
      }
      return;
    }
    if (type === 'block') {
      var b = this.centerOf(data.toId);
      if (!b) return;
      this.burst(b.x, b.y, 16, { min: 40, max: 180, colors: ['#bdeaff', '#8ef0ff', '#ffffff'], r: 3 });
      this.popup(b.x, b.y - b.s * 0.65, '🛡 막았다!', '#8ef0ff', 1.15);
      return;
    }
    if (type === 'kill') {
      var k = this.centerOf(data.toId);
      if (!k) return;
      k.f.dieT = this.time;
      k.f.alive = false;
      k.f.hp = 0;
      this.burst(k.x, k.y, 32, { min: 80, max: 340, colors: ['#ffffff', '#dff1ff', '#bde0ff'], r: 6 });
      this.popup(k.x, k.y - k.s * 0.7, '⛄ 탈락!', '#cfe4ff', 1.3);
      this.shake = Math.max(this.shake, 14);
      return;
    }
    if (type === 'shield') {
      var sh = this.centerOf(data.id);
      if (!sh) return;
      sh.f.shield = true;
      this.burst(sh.x, sh.y, 14, { min: 20, max: 120, colors: ['#9ff0ff', '#ffffff'], r: 3 });
      this.popup(sh.x, sh.y - sh.s * 0.7, '❄️ 방패!', '#9ff0ff', 1.0);
      return;
    }
    if (type === 'fever') {
      this.fever = !!data.on;
      this.sudden = !!data.sudden && this.fever;
      return;
    }
    if (type === 'over') {
      this.finishFx(data.winnerId);
      return;
    }
  };

  Arena.prototype.finishFx = function (winnerId) {
    this.over = true;
    this.winnerId = winnerId || null;
    var c = this.centerOf(winnerId);
    if (c) {
      this.popup(c.x, c.y - c.s * 1.0, '🏆 우승!', '#ffd166', 1.7);
      this.burst(c.x, c.y, 40, { min: 120, max: 420, colors: ['#ffd166', '#ffffff', '#8ef0ff'], r: 5 });
    }
    this.celebrate();
  };

  Arena.prototype.celebrate = function () {
    var colors = ['#ffd166', '#ff595e', '#8ac926', '#3a86ff', '#9b5de5', '#00b4d8', '#f15bb5'];
    for (var i = 0; i < (this.compact ? 60 : 130); i++) {
      if (this.particles.length >= (this.compact ? 260 : 460)) break;
      this.particles.push({
        x: Math.random() * this.w,
        y: -S.rand(0, this.h * 0.4),
        vx: S.rand(-60, 60),
        vy: S.rand(60, 220),
        g: 120,
        life: S.rand(1.6, 3.2),
        max: 3.2,
        r: S.rand(2.5, 6),
        color: S.choice(colors),
        shape: 'rect',
        rot: Math.random() * TAU,
        vr: S.rand(-10, 10),
        front: true
      });
    }
  };

  /* ============================ 프레임 ============================ */

  Arena.prototype.start = function () {
    if (this._raf) return;
    var self = this;
    this._last = (window.performance && performance.now) ? performance.now() : Date.now();
    var loop = function (t) {
      var dt = Math.min(0.05, Math.max(0.001, (t - self._last) / 1000));
      self._last = t;
      self.step(dt);
      self.render();
      self._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  };

  Arena.prototype.stop = function () {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  };

  Arena.prototype.step = function (dt) {
    this.time += dt;

    /* 눈덩이 */
    var now = this.time;
    for (var i = this.balls.length - 1; i >= 0; i--) {
      var b = this.balls[i];
      var to = this.byId[b.toId];
      if (to) {
        var tp = this.posOf(to);
        b.x1 = tp.x; b.y1 = tp.y - tp.s * 0.3;
      }
      if (now - b.t0 >= b.dur) this.balls.splice(i, 1);
    }

    /* 파티클 */
    for (var j = this.particles.length - 1; j >= 0; j--) {
      var p = this.particles[j];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(j, 1); continue; }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }

    /* 팝업 */
    for (var k = this.popups.length - 1; k >= 0; k--) {
      var u = this.popups[k];
      if (now - u.t0 > u.life) this.popups.splice(k, 1);
    }

    /* 참가자 흔들림 */
    for (var q = 0; q < this.fighters.length; q++) {
      var f = this.fighters[q];
      f.hurt = Math.max(0, f.hurt - dt);
      f.throwT = Math.max(0, (f.throwT || 0) - dt);
      f.kx *= Math.pow(0.0015, dt);
      f.ky *= Math.pow(0.0015, dt);
    }

    /* 눈 */
    for (var s = 0; s < this.flakes.length; s++) {
      var fl = this.flakes[s];
      fl.y += fl.sp * dt * (this.compact ? 7 : 10);
      fl.x += (fl.drift + Math.sin(this.time * 0.6 + fl.ph) * 0.004) * dt * 6;
      if (fl.y > 1.03) { fl.y = -0.03; fl.x = Math.random(); }
      if (fl.x < -0.03) fl.x = 1.03;
      if (fl.x > 1.03) fl.x = -0.03;
    }

    this.feverLevel += ((this.fever ? 1 : 0) - this.feverLevel) * Math.min(1, dt * 4);
    this.shake = Math.max(0, this.shake - dt * 42);
  };

  Arena.prototype.render = function () {
    var c = this.ctx, w = this.w, h = this.h;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    var sh = this.shake;
    var ox = sh ? S.rand(-sh, sh) : 0;
    var oy = sh ? S.rand(-sh, sh) * 0.6 : 0;
    c.save();
    c.translate(ox, oy);

    if (this.bg) c.drawImage(this.bg, 0, 0, w, h);

    /* 피버 열기 */
    if (this.feverLevel > 0.01) {
      var fl = this.feverLevel;
      var fg = c.createRadialGradient(w * 0.5, h * 0.62, Math.min(w, h) * 0.2, w * 0.5, h * 0.62, Math.max(w, h) * 0.72);
      var pulse = 0.28 + Math.sin(this.time * 6) * 0.07;
      fg.addColorStop(0, 'rgba(255,150,60,' + (fl * pulse * 0.5).toFixed(3) + ')');
      fg.addColorStop(0.55, 'rgba(255,90,60,' + (fl * pulse * 0.35).toFixed(3) + ')');
      fg.addColorStop(1, 'rgba(120,20,0,0)');
      c.fillStyle = fg;
      c.fillRect(0, 0, w, h);
    }

    /* 뒤쪽 눈 */
    this.drawFlakes(c, 0.45);

    /* 참가자 (먼 사람 → 가까운 사람) */
    var list = this.fighters.slice().sort(function (a, b) { return a.slot.y - b.slot.y; });
    var me = this.meId ? this.byId[this.meId] : null;

    for (var i = 0; i < list.length; i++) this.drawFighter(c, list[i]);

    /* 충전 중인 눈덩이 */
    if (me && me.alive && this.charging > 0.01) {
      var mp = this.posOf(me);
      var rr = mp.s * (0.1 + this.charging * 0.2);
      c.save();
      c.globalAlpha = 0.95;
      var bs = this.ballSprite();
      c.drawImage(bs.cv, mp.x - rr, mp.y - mp.s * 0.55 - rr, rr * 2, rr * 2);
      c.strokeStyle = this.charging >= 0.8 ? 'rgba(255,209,102,0.95)' : 'rgba(140,210,255,0.7)';
      c.lineWidth = Math.max(1.5, mp.s * 0.03);
      c.beginPath(); c.arc(mp.x, mp.y - mp.s * 0.55, rr, 0, TAU); c.stroke();
      if (this.charging >= 0.8) {
        c.globalAlpha = 0.9;
        this.drawGlyph(c, '👑', mp.s * 0.34, mp.x, mp.y - mp.s * 0.55 - rr - mp.s * 0.12);
      }
      c.restore();
    }

    /* 타겟 표시 */
    if (this.targetId && this.byId[this.targetId] && this.byId[this.targetId].alive) {
      var tf = this.byId[this.targetId];
      var tp = this.posOf(tf);
      var bob = Math.sin(this.time * 7) * tp.s * 0.06;
      c.save();
      c.fillStyle = 'rgba(255,209,102,0.95)';
      c.beginPath();
      c.moveTo(tp.x, tp.y - tp.s * 0.72 + bob);
      c.lineTo(tp.x - tp.s * 0.12, tp.y - tp.s * 0.95 + bob);
      c.lineTo(tp.x + tp.s * 0.12, tp.y - tp.s * 0.95 + bob);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(255,209,102,0.75)';
      c.lineWidth = Math.max(1.2, tp.s * 0.02);
      c.beginPath();
      c.arc(tp.x, tp.y - tp.s * 0.05, tp.s * 0.6, 0, TAU);
      c.stroke();
      c.restore();
    }

    /* 눈덩이 */
    for (var b = 0; b < this.balls.length; b++) this.drawBall(c, this.balls[b]);

    /* 파티클 */
    for (var p = 0; p < this.particles.length; p++) {
      var pt = this.particles[p];
      var alpha = S.clamp(pt.life / (pt.max || 1), 0, 1);
      c.save();
      c.globalAlpha = alpha;
      c.fillStyle = pt.color;
      if (pt.shape === 'rect') {
        c.translate(pt.x, pt.y);
        c.rotate(pt.rot);
        c.fillRect(-pt.r * 0.5, -pt.r * 0.35, pt.r, pt.r * 0.7);
      } else {
        c.beginPath();
        c.arc(pt.x, pt.y, pt.r * (0.5 + alpha * 0.5), 0, TAU);
        c.fill();
      }
      c.restore();
    }

    /* 데미지 팝업 */
    for (var u = 0; u < this.popups.length; u++) {
      var pp = this.popups[u];
      var age = (this.time - pp.t0) / pp.life;
      var a = age < 0.12 ? age / 0.12 : (1 - Math.max(0, (age - 0.6) / 0.4));
      var size = Math.max(11, Math.min(w, h) * 0.042 * pp.size) * (1 + Math.max(0, 0.35 - age) * 1.5);
      c.save();
      c.globalAlpha = S.clamp(a, 0, 1);
      c.font = '900 ' + Math.round(size) + 'px ' + UI_FONT;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = Math.max(2, size * 0.16);
      c.strokeStyle = 'rgba(8,18,34,0.85)';
      c.strokeText(pp.text, pp.x, pp.y - age * Math.min(w, h) * 0.09);
      c.fillStyle = pp.color;
      c.fillText(pp.text, pp.x, pp.y - age * Math.min(w, h) * 0.09);
      c.restore();
    }

    /* 앞쪽 눈 */
    this.drawFlakes(c, 1);

    c.restore();
  };

  Arena.prototype.drawFlakes = function (c, layer) {
    c.save();
    for (var i = 0; i < this.flakes.length; i++) {
      var f = this.flakes[i];
      var front = f.r > 1.8;
      if (layer === 0.45 && front) continue;
      if (layer === 1 && !front) continue;
      c.globalAlpha = f.a * (front ? 0.9 : 0.55);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(f.x * this.w, f.y * this.h, f.r, 0, TAU);
      c.fill();
    }
    c.restore();
  };

  Arena.prototype.drawBall = function (c, b) {
    var k = S.clamp((this.time - b.t0) / b.dur, 0, 1);
    var x = S.lerp(b.x0, b.x1, k);
    var dist = Math.abs(b.x1 - b.x0);
    var arc = this.h * (0.20 + Math.min(0.12, dist / this.w * 0.14));
    var y = S.lerp(b.y0, b.y1, k) - Math.sin(Math.PI * k) * arc;
    var base = Math.min(this.w, this.h) * 0.024 * b.size;
    var r = base * (0.8 + 0.5 * Math.sin(Math.PI * k));

    /* 잔상 */
    c.save();
    for (var i = 1; i <= 3; i++) {
      var kk = Math.max(0, k - i * 0.05);
      var tx = S.lerp(b.x0, b.x1, kk);
      var ty = S.lerp(b.y0, b.y1, kk) - Math.sin(Math.PI * kk) * arc;
      c.globalAlpha = 0.16 / i;
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(tx, ty, r * (1 - i * 0.12), 0, TAU); c.fill();
    }
    c.restore();

    /* 그림자 */
    c.save();
    c.globalAlpha = 0.16;
    c.fillStyle = '#0a1730';
    c.beginPath();
    c.ellipse(x, S.lerp(b.y0, b.y1, k) + this.h * 0.03, r * 0.9, r * 0.3, 0, 0, TAU);
    c.fill();
    c.restore();

    var g = this.ballSprite();
    c.save();
    c.drawImage(g.cv, x - r, y - r, r * 2, r * 2);
    if (b.kind === 'king') {
      c.strokeStyle = 'rgba(255,209,102,0.9)';
      c.lineWidth = Math.max(1.5, r * 0.14);
      c.beginPath(); c.arc(x, y, r * 1.15, 0, TAU); c.stroke();
      c.globalAlpha = 0.9;
      c.fillStyle = '#ffd166';
      c.font = Math.round(r * 1.1) + 'px ' + EMOJI_FONT;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('👑', x, y - r * 1.35);
    }
    c.restore();
  };

  Arena.prototype.drawFighter = function (c, f) {
    var p = this.posOf(f);
    var s = p.s;
    var alive = f.alive;
    var t = this.time;
    var bob = alive ? Math.sin(t * 2.1 + f.wob) * s * 0.035 : 0;
    var lean = alive ? Math.sin(t * 1.7 + f.wob * 1.7) * 0.05 : 0;

    /* 그림자 */
    c.save();
    c.globalAlpha = alive ? 0.2 : 0.12;
    c.fillStyle = '#14304f';
    c.beginPath();
    c.ellipse(p.x, p.y + s * 0.42, s * 0.4, s * 0.13, 0, 0, TAU);
    c.fill();
    c.restore();

    /* 내 캐릭터 표시 링 */
    if (f.id === this.meId && alive) {
      c.save();
      c.globalAlpha = 0.55 + Math.sin(t * 4) * 0.12;
      c.strokeStyle = '#ffd166';
      c.lineWidth = Math.max(1.5, s * 0.035);
      c.beginPath();
      c.ellipse(p.x, p.y + s * 0.4, s * 0.46, s * 0.16, 0, 0, TAU);
      c.stroke();
      c.restore();
    }

    /* 방패 */
    if (alive && f.shield) {
      c.save();
      var shR = s * 0.78;
      var shp = this.shieldSprite();
      c.globalAlpha = 0.75 + Math.sin(t * 6) * 0.15;
      c.drawImage(shp.cv, p.x - shR, p.y - s * 0.1 - shR, shR * 2, shR * 2);
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(180,250,255,0.9)';
      c.lineWidth = Math.max(1.5, s * 0.028);
      c.setLineDash([s * 0.12, s * 0.12]);
      c.lineDashOffset = -t * s * 0.14;
      c.beginPath(); c.arc(p.x, p.y - s * 0.1, s * 0.72, 0, TAU); c.stroke();
      c.restore();
    }

    /* 맞았을 때 하얀 섬광 */
    if (f.hurt > 0) {
      c.save();
      c.globalAlpha = f.hurt / 0.4 * 0.5;
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(p.x, p.y - s * 0.05, s * 0.52, 0, TAU); c.fill();
      c.restore();
    }

    c.save();
    c.translate(p.x, p.y + bob - s * 0.02);
    c.rotate(lean);
    if (f.throwT > 0) {
      c.rotate(-0.22 * (f.throwT / 0.22));
      c.translate(0, -s * 0.06 * (f.throwT / 0.22));
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    var glyph = alive ? f.char : '⛄';
    if (!alive) c.globalAlpha = 0.86;
    this.drawGlyph(c, glyph, s, 0, 0);
    c.restore();

    /* 얼음 결정 (탈락) */
    if (!alive) {
      c.save();
      c.globalAlpha = 0.7 + Math.sin(t * 3 + f.wob) * 0.2;
      this.drawGlyph(c, '❄', Math.max(10, s * 0.28), p.x - s * 0.32, p.y - s * 0.5 + Math.sin(t * 2 + f.wob) * 6);
      c.restore();
    }

    /* 머리 위 이름 + 체력 바 */
    var showLabel = s >= 20;
    var barW = Math.max(18, s * 1.05);
    var barH = Math.max(3, s * 0.095);
    var barY = p.y - s * 0.66 - (showLabel ? Math.max(9, s * 0.24) : 0);
    var hpk = alive ? S.clamp(f.hp / (f.maxHp || S.MAX_HP), 0, 1) : 0;

    c.save();
    /* 체력 바 배경 */
    c.globalAlpha = alive ? 0.92 : 0.4;
    c.fillStyle = 'rgba(8,20,36,0.72)';
    this.roundRect(c, p.x - barW / 2, barY, barW, barH, barH / 2);
    c.fill();
    if (hpk > 0) {
      var col = hpk > 0.6 ? '#7ee787' : (hpk > 0.3 ? '#ffd166' : '#ff6b6b');
      c.fillStyle = col;
      this.roundRect(c, p.x - barW / 2 + 1, barY + 1, Math.max(1, (barW - 2) * hpk), barH - 2, (barH - 2) / 2);
      c.fill();
    }
    c.restore();

    if (showLabel) {
      c.save();
      c.globalAlpha = alive ? 0.95 : 0.55;
      c.font = '800 ' + Math.max(9, Math.round(s * 0.23)) + 'px ' + UI_FONT;
      c.textAlign = 'center';
      c.textBaseline = 'bottom';
      var label = S.shortName(f.name, s > 78 ? 8 : (s > 46 ? 6 : 4));
      c.lineWidth = Math.max(2, s * 0.05);
      c.strokeStyle = 'rgba(6,16,30,0.8)';
      c.strokeText(label, p.x, barY - Math.max(2, s * 0.04));
      c.fillStyle = f.id === this.meId ? '#ffd166' : '#f2f8ff';
      c.fillText(label, p.x, barY - Math.max(2, s * 0.04));
      if (f.shield) {
        c.font = Math.round(s * 0.26) + 'px ' + EMOJI_FONT;
        c.fillText('🛡', p.x + barW / 2 + s * 0.12, barY + barH);
      }
      c.restore();
    }
  };

  Arena.prototype.roundRect = function (c, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  };

  /* 현재 화면에 그려지는 위치(폰에서 손가락 표시 등에 쓸 수 있게) */
  Arena.prototype.screenPos = function (id) {
    var f = this.byId[id];
    if (!f) return null;
    var p = this.posOf(f);
    return { x: p.x * this.dpr, y: p.y * this.dpr, s: p.s };
  };

  S.Arena = Arena;
})();
