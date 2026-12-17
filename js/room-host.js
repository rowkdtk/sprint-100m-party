/*
 * room-host.js — 온라인 방의 '방장' 역할 (TV 전광판과 폰 방장이 같이 씀)
 *  - 4자리 방 코드로 방 생성
 *  - 로비에서 참가자 목록 폴링
 *  - 경기 시작(카운트다운/출발)을 host.json에 알림
 *  - 경기 중 참가자 상태 폴링
 *  - 결과(results) 방송
 */
(function () {
  'use strict';

  var S100 = window.S100;
  var Net = S100.Net;

  function RoomHost(code) {
    this.code = code;
    this.round = 0;
    this.raceStartPerf = 0;
    this._closed = false;
    this._lobbyTimer = null;
    this._raceTimer = null;
    this._raceWatchStop = null;
  }

  /* 새 방 만들기: 겹치지 않는 4자리 코드를 골라 생성 */
  RoomHost.create = function (meta) {
    var attempt = 0;
    var tryCreate = function () {
      var code = S100.randomRoomCode();
      return Net.roomExists(code).then(function (exists) {
        if (exists) {
          attempt += 1;
          if (attempt >= 6) throw new Error('방 코드를 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
          return tryCreate();
        }
        var host = new RoomHost(code);
        return Net.createRoom(code, meta).then(function () { return host; });
      });
    };
    return tryCreate();
  };

  RoomHost.prototype.deleteRoom = function () {
    this.stopLobbyWatch();
    this.stopRaceWatch();
    this._closed = true;
    return Net.deleteRoom(this.code).catch(function () { /* 이미 없어도 OK */ });
  };

  /* ---------- 로비: 참가자 목록 폴링 ---------- */
  RoomHost.prototype.startLobbyWatch = function (onPlayers, intervalMs) {
    var self = this;
    this.stopLobbyWatch();
    intervalMs = intervalMs || 700;
    var tick = function () {
      if (self._closed) return;
      Net.getPlayers(self.code)
        .then(function (map) { if (!self._closed) onPlayers(S100.playersToList(map)); })
        .catch(function () { /* 순간적인 네트워크 오류는 넘기고 다음에 다시 */ })
        .then(function () {
          if (!self._closed) self._lobbyTimer = setTimeout(tick, intervalMs);
        });
    };
    tick();
  };

  RoomHost.prototype.stopLobbyWatch = function () {
    clearTimeout(this._lobbyTimer);
    this._lobbyTimer = null;
  };

  /* ---------- 경기 진행 ---------- */
  RoomHost.prototype.resetPlayersForRound = function () {
    var self = this;
    return Net.getPlayers(self.code).then(function (players) {
      var patch = {};
      Object.keys(players || {}).forEach(function (pid) {
        patch[pid] = { taps: 0, progress: 0, done: false };
      });
      if (!Object.keys(patch).length) return {};
      return Net.resetPlayers(self.code, patch).then(function () { return players; });
    });
  };

  RoomHost.prototype.announceCountdown = function () {
    var self = this;
    this.round += 1;
    return this.resetPlayersForRound().then(function () {
      return Net.setHost(self.code, { status: 'countdown', round: self.round, sentAt: Date.now() });
    });
  };

  RoomHost.prototype.announceRace = function () {
    this.raceStartPerf = performance.now();
    return Net.setHost(this.code, { status: 'racing', round: this.round, sentAt: Date.now() });
  };

  RoomHost.prototype.announceFinished = function (results) {
    return Net.setHost(this.code, {
      status: 'finished', round: this.round, sentAt: Date.now(), results: results
    });
  };

  RoomHost.prototype.backToLobby = function () {
    return Net.setHost(this.code, { status: 'lobby', round: this.round, sentAt: Date.now() });
  };

  /* ---------- 경기 중: 참가자 상태 폴링 (약 0.1초마다) ---------- */
  RoomHost.prototype.startRaceWatch = function (onPlayers, onError, intervalMs) {
    var self = this;
    this.stopRaceWatch();
    var stopped = false;
    this._raceWatchStop = function () { stopped = true; };
    intervalMs = intervalMs || 110;
    var tick = function () {
      if (stopped || self._closed) return;
      Net.getPlayers(self.code)
        .then(function (map) { if (!stopped) onPlayers(map || {}); })
        .catch(function (e) { if (onError) onError(e); })
        .then(function () {
          if (!stopped && !self._closed) self._raceTimer = setTimeout(tick, intervalMs);
        });
    };
    tick();
  };

  RoomHost.prototype.stopRaceWatch = function () {
    if (this._raceWatchStop) { this._raceWatchStop(); this._raceWatchStop = null; }
    clearTimeout(this._raceTimer);
    this._raceTimer = null;
  };

  RoomHost.prototype.elapsedSec = function () {
    return (performance.now() - this.raceStartPerf) / 1000;
  };

  S100.RoomHost = RoomHost;
})();
