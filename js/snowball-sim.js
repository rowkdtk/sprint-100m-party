/*
 * snowball-sim.js — 눈싸움 서바이벌 규칙 엔진 + AI 봇
 * 방장(TV)은 이 엔진이 진짜 경기를 돌리고, 폰 혼자 연습도 같은 엔진을 씁니다.
 * 화면 그리기는 snowball-arena.js 담당.
 *
 * 이벤트(onEvent(type, data)): throw · hit · block · kill · shield · fever · start · over
 */
(function () {
  'use strict';

  var S = window.SNOW;

  function Sim(opts) {
    opts = opts || {};
    this.maxHp = opts.maxHp || S.MAX_HP;
    this.onEvent = opts.onEvent || function () {};
    this.fighters = [];
    this.status = 'idle';          // idle | playing | over
    this.startedAt = 0;
    this.now = 0;
    this.flights = [];             // 날아가는 눈덩이 (도착 예정 포함)
    this.pendingShields = [];      // 봇이 반응해서 방패를 켤 예정
    this.fever = false;
    this.sudden = false;
    this.winnerId = null;
    this.round = 0;
    this.lastFever = false;
    this.events = [];              // 방장이 밖으로 내보낼 이벤트(seq 붙이기 전)
  }

  Sim.prototype.get = function (id) {
    for (var i = 0; i < this.fighters.length; i++) {
      if (this.fighters[i].id === id) return this.fighters[i];
    }
    return null;
  };

  Sim.prototype.addFighter = function (meta) {
    if (this.fighters.length >= S.MAX_PLAYERS) return null;
    var f = {
      id: meta.id,
      name: meta.name || '선수',
      char: meta.char || '🐰',
      colorIndex: meta.colorIndex || 0,
      isBot: !!meta.isBot,
      isLocal: !!meta.isLocal,
      isHost: !!meta.isHost,
      hp: this.maxHp,
      alive: true,
      kills: 0,
      deaths: 0,
      shieldUntil: 0,
      shieldCd: 0,
      lastThrowAt: -9999,
      power: 0,
      botNextAt: 0,
      botPower: 0.4,
      botTargetId: null
    };
    this.fighters.push(f);
    return f;
  };

  Sim.prototype.removeFighter = function (id) {
    this.fighters = this.fighters.filter(function (f) { return f.id !== id; });
  };

  Sim.prototype.alive = function () {
    return this.fighters.filter(function (f) { return f.alive; });
  };

  Sim.prototype.start = function (now) {
    this.round++;
    this.status = 'playing';
    this.startedAt = now;
    this.now = now;
    this.flights = [];
    this.pendingShields = [];
    this.fever = false;
    this.sudden = false;
    this.winnerId = null;
    this.lastFever = false;
    this.fighters.forEach(function (f) {
      f.hp = this.maxHp;
      f.alive = true;
      f.kills = 0;
      f.deaths = 0;
      f.shieldUntil = 0;
      f.shieldCd = 0;
      f.lastThrowAt = -9999;
      f.power = 0;
      f.botNextAt = now + S.rand(700, 2200);
      f.botTargetId = null;
    }, this);
    this.emit('start', {});
  };

  Sim.prototype.reset = function () {
    this.status = 'idle';
    this.flights = [];
    this.pendingShields = [];
    this.fever = false;
    this.sudden = false;
    this.winnerId = null;
    this.fighters.forEach(function (f) {
      f.hp = this.maxHp; f.alive = true; f.kills = 0; f.deaths = 0;
      f.shieldUntil = 0; f.shieldCd = 0; f.lastThrowAt = -9999; f.power = 0;
    }, this);
  };

  Sim.prototype.emit = function (type, data) {
    var ev = { type: type, data: data || {} };
    this.events.push(ev);
    if (this.events.length > 60) this.events.shift();
    try { this.onEvent(type, ev.data); } catch (e) { /* 표시 실패가 게임을 멈추지 않게 */ }
  };

  Sim.prototype.multiplier = function () {
    if (this.sudden) return 3;
    return this.fever ? S.FEVER_MULT : 1;
  };

  /* 눈덩이 던지기 — 성공하면 true */
  Sim.prototype.throwBall = function (fromId, toId, power, now) {
    if (this.status !== 'playing') return false;
    var from = this.get(fromId);
    var to = this.get(toId);
    if (!from || !from.alive || !to || !to.alive || from.id === to.id) return false;
    if (now - from.lastThrowAt < S.COOLDOWN_MS) return false;

    var ball = S.ballFor(power);
    from.lastThrowAt = now;
    from.power = 0;

    var dmg = ball.dmg * this.multiplier();
    this.flights.push({
      fromId: fromId, toId: toId, kind: ball.kind,
      arriveAt: now + ball.dur,
      dmg: dmg, baseDmg: ball.dmg, power: power
    });
    this.emit('throw', { fromId: fromId, toId: toId, power: power, kind: ball.kind });

    // 맞을 뻔한 봇은 가끔 얼음 방패로 막아요 (사람처럼 살짝 늦게)
    if (to.isBot && to.alive && now >= to.shieldCd && Math.random() < 0.34) {
      this.pendingShields.push({ id: to.id, at: now + S.rand(90, 240) });
    }
    return true;
  };

  Sim.prototype.useShield = function (id, now) {
    if (this.status !== 'playing') return false;
    var f = this.get(id);
    if (!f || !f.alive) return false;
    if (now < f.shieldCd) return false;
    f.shieldUntil = now + S.SHIELD_MS;
    f.shieldCd = now + S.SHIELD_CD_MS;
    this.emit('shield', { id: id });
    return true;
  };

  Sim.prototype.randomTargetFor = function (id) {
    var others = this.alive().filter(function (f) { return f.id !== id; });
    if (!others.length) return null;
    return S.choice(others).id;
  };

  /* 봇 한 명의 판단 */
  Sim.prototype.thinkBot = function (f, now) {
    if (now < f.botNextAt) return;

    var others = this.alive().filter(function (o) { return o.id !== f.id; });
    if (!others.length) return;

    // 25%는 1등(킬 많은 사람)을 견제, 나머지는 아무나
    var target = null;
    if (Math.random() < 0.25) {
      var best = null;
      others.forEach(function (o) { if (!best || o.kills > best.kills) best = o; });
      target = best;
    } else {
      target = S.choice(others);
    }

    var r = Math.random();
    var power = r < 0.55 ? S.rand(0.08, 0.32) : (r < 0.86 ? S.rand(0.42, 0.74) : S.rand(0.85, 1));
    f.botPower = power;

    if (this.throwBall(f.id, target.id, power, now)) {
      var aliveCount = this.alive().length;
      f.botNextAt = now + S.rand(760, 1750) + aliveCount * 40;
    } else {
      f.botNextAt = now + 260;
    }
  };

  Sim.prototype.update = function (now) {
    this.now = now;
    if (this.status !== 'playing') return;

    var elapsed = now - this.startedAt;

    /* 피버 / 서든데스 */
    this.sudden = elapsed >= S.SUDDEN_MS;
    var inFeverWindow = elapsed >= S.FEVER_PERIOD_MS && (elapsed % S.FEVER_PERIOD_MS) < S.FEVER_MS;
    var feverNow = this.sudden || inFeverWindow;
    if (feverNow !== this.lastFever) {
      this.fever = feverNow;
      this.lastFever = feverNow;
      this.emit('fever', { on: feverNow, sudden: this.sudden });
    }

    /* 봇 방패 예약 */
    var stillPending = [];
    for (var i = 0; i < this.pendingShields.length; i++) {
      var ps = this.pendingShields[i];
      var pf = this.get(ps.id);
      if (!pf || !pf.alive) continue;
      if (now >= ps.at) {
        var incoming = this.flights.some(function (fl) { return fl.toId === ps.id && fl.arriveAt > now - 60; });
        if (incoming) this.useShield(ps.id, now);
      } else {
        stillPending.push(ps);
      }
    }
    this.pendingShields = stillPending;

    /* 날아간 눈덩이 착탄 */
    var remain = [];
    for (var j = 0; j < this.flights.length; j++) {
      var fl = this.flights[j];
      if (fl.arriveAt > now) { remain.push(fl); continue; }

      var target = this.get(fl.toId);
      if (!target || !target.alive) continue;   // 이미 탈락한 사람에게 간 눈덩이는 그냥 사라짐

      if (now < target.shieldUntil) {
        target.shieldUntil = 0;                 // 방패는 한 번 막으면 사라져요
        this.emit('block', { toId: target.id, byId: fl.fromId });
        continue;
      }

      target.hp -= fl.dmg;
      this.emit('hit', { toId: target.id, dmg: fl.dmg, kind: fl.kind, fromId: fl.fromId, hp: Math.max(0, target.hp) });
      if (target.hp <= 0) {
        target.hp = 0;
        target.alive = false;
        target.deaths++;
        var killer = this.get(fl.fromId);
        if (killer && killer.id !== target.id) killer.kills++;
        this.emit('kill', { toId: target.id, byId: fl.fromId, name: target.name, killerName: killer ? killer.name : '' });
      }
    }
    this.flights = remain;

    /* 봇들 생각 */
    var self = this;
    this.fighters.forEach(function (f) {
      if (f.isBot && f.alive) self.thinkBot(f, now);
    });

    /* 끝났나? */
    var alive = this.alive();
    if (alive.length <= 1) {
      this.finish(alive.length ? alive[0].id : null, 'last');
      return;
    }
    if (elapsed >= S.ROUND_MAX_MS) {
      var best = alive[0];
      alive.forEach(function (f) { if (f.hp > best.hp) best = f; });
      this.finish(best.id, 'time');
    }
  };

  Sim.prototype.finish = function (winnerId, reason) {
    if (this.status === 'over') return;
    this.status = 'over';
    this.winnerId = winnerId || null;
    var winner = winnerId ? this.get(winnerId) : null;
    this.emit('over', {
      winnerId: this.winnerId,
      winnerName: winner ? winner.name : '',
      winnerChar: winner ? winner.char : '⛄',
      reason: reason || 'last'
    });
  };

  /* 방장이 Firebase에 올릴 압축 상태 */
  Sim.prototype.snapshot = function () {
    var p = {};
    for (var i = 0; i < this.fighters.length; i++) {
      var f = this.fighters[i];
      p[f.id] = [Math.max(0, Math.round(f.hp)), f.alive ? 1 : 0, (this.now < f.shieldUntil) ? 1 : 0, f.kills | 0];
    }
    return {
      p: p,
      al: this.alive().length,
      fv: this.fever ? 1 : 0,
      sd: this.sudden ? 1 : 0,
      w: this.winnerId || '',
      t: this.status === 'playing' ? Math.max(0, Math.round(this.now - this.startedAt)) : 0
    };
  };

  /* 결과 순위: 살아남은 순 → 체력 → 킬 */
  Sim.prototype.ranking = function () {
    var list = this.fighters.slice();
    list.sort(function (a, b) {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (b.hp !== a.hp) return b.hp - a.hp;
      if (b.kills !== a.kills) return b.kills - a.kills;
      return 0;
    });
    return list;
  };

  S.Sim = Sim;
})();
