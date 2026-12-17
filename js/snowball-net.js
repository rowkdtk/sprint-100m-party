/*
 * snowball-net.js — Firebase Realtime Database REST 어댑터 (SDK 없이 fetch만 사용)
 *
 * 방 구조 (rooms/snowball_1234 — 기존 100m rooms/1234 와 겹치지 않음)
 *   meta      { createdAt, maxPlayers, hostName }
 *   host      { status, round, startedAt }          방장이 씀
 *   players   { pid: { name, char, colorIndex, joinedAt, seen } }   폰이 자기 것만 씀
 *   inputs    { pid: { q, p, tg, sh, at } }         폰이 던지기/방패를 씀
 *   state     { st, t, al, fv, sd, w, p:{pid:[hp,alive,shield,kills]}, ev:[...], seq }  방장이 220ms마다 씀
 */
(function () {
  'use strict';

  var S = window.SNOW;

  function NetError(message, status, detail) {
    this.name = 'NetError';
    this.message = message || '네트워크 오류';
    this.status = status || 0;
    this.detail = detail || null;
  }
  NetError.prototype = Object.create(Error.prototype);
  NetError.prototype.constructor = NetError;

  var Net = {
    url: '',

    init: function (explicitUrl) {
      this.url = S.normalizeDbUrl(explicitUrl || S.getDatabaseURL());
      return this.url;
    },

    isConfigured: function () {
      return !!this.url && S.isValidDbUrl(this.url);
    },

    endpoint: function (path) {
      return this.url + '/' + String(path).replace(/^\/+|\/+$/g, '') + '.json';
    },

    request: function (method, path, body, timeoutMs) {
      if (!this.isConfigured()) {
        return Promise.reject(new NetError('실시간 서버 주소가 설정되지 않았어요.', 0));
      }
      var controller = new AbortController();
      var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 8000);
      var options = { method: method, cache: 'no-store', signal: controller.signal };
      if (body !== undefined) {
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(body);
      }
      return fetch(this.endpoint(path), options)
        .then(function (res) {
          return res.text().then(function (text) {
            clearTimeout(timer);
            var data = null;
            if (text) { try { data = JSON.parse(text); } catch (e) { data = text; } }
            if (!res.ok) {
              var msg = '실시간 서버 요청에 실패했어요. (' + res.status + ')';
              if (res.status === 401 || res.status === 403) {
                msg = '실시간 방 권한이 막혀 있어요. Firebase 규칙을 확인해 주세요.';
              } else if (res.status === 404) {
                msg = '실시간 방 주소를 찾을 수 없어요.';
              }
              throw new NetError(msg, res.status, data);
            }
            return data;
          });
        })
        .catch(function (err) {
          clearTimeout(timer);
          if (err && err.name === 'NetError') throw err;
          if (err && err.name === 'AbortError') throw new NetError('서버 응답이 느려요. 인터넷 연결을 확인해 주세요.', 0, err);
          throw new NetError('서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.', 0, err);
        });
    },

    room: function (code) { return S.roomPath(code); },

    /* ---------- 방 ---------- */
    createRoom: function (code, meta) {
      return this.request('PUT', this.room(code), {
        meta: Object.assign({ createdAt: Date.now(), maxPlayers: S.MAX_PLAYERS, version: S.VERSION }, meta || {}),
        host: { status: 'lobby', round: 0, startedAt: 0, at: Date.now() },
        players: {},
        inputs: {},
        state: { st: 'lobby', seq: 0, ev: [] }
      });
    },
    getRoom: function (code) { return this.request('GET', this.room(code)); },
    deleteRoom: function (code) { return this.request('DELETE', this.room(code)); },
    getPlayers: function (code) { return this.request('GET', this.room(code) + '/players').then(function (p) { return p || {}; }); },
    putPlayer: function (code, pid, data) { return this.request('PUT', this.room(code) + '/players/' + pid, data); },
    patchPlayer: function (code, pid, data) { return this.request('PATCH', this.room(code) + '/players/' + pid, data); },
    removePlayer: function (code, pid) { return this.request('DELETE', this.room(code) + '/players/' + pid); },

    /* ---------- 폰 입력 ---------- */
    getInputs: function (code) { return this.request('GET', this.room(code) + '/inputs').then(function (v) { return v || {}; }); },
    putInput: function (code, pid, data) { return this.request('PUT', this.room(code) + '/inputs/' + pid, data); },

    /* ---------- 방장 상태 ---------- */
    setHost: function (code, host) { return this.request('PUT', this.room(code) + '/host', host); },
    putState: function (code, state) { return this.request('PUT', this.room(code) + '/state', state); },
    getState: function (code) { return this.request('GET', this.room(code) + '/state'); }
  };

  /* ---------- 이벤트 압축 (상태에 실어 보내 대역폭 절약) ---------- */
  var KIND_CODE = { small: 0, mid: 1, king: 2 };
  var CODE_KIND = ['small', 'mid', 'king'];

  Net.encodeEvent = function (seq, ev) {
    var d = ev.data || {};
    switch (ev.type) {
      case 'throw': return [seq, 1, d.fromId, d.toId, Math.round((d.power || 0) * 100)];
      case 'hit': return [seq, 2, d.toId, d.dmg, KIND_CODE[d.kind] == null ? 0 : KIND_CODE[d.kind], d.hp == null ? -1 : d.hp, d.fromId || ''];
      case 'block': return [seq, 3, d.toId, d.byId || '', 0];
      case 'kill': return [seq, 4, d.toId, d.byId || '', 0];
      case 'shield': return [seq, 5, d.id, 0, 0];
      case 'fever': return [seq, 6, d.on ? 1 : 0, d.sudden ? 1 : 0, 0];
      case 'start': return [seq, 7, 0, 0, 0];
      case 'over': return [seq, 8, d.winnerId || '', d.reason || 'last', 0];
      default: return [seq, 0, 0, 0, 0];
    }
  };

  Net.decodeEvent = function (a) {
    if (!a || !a.length) return null;
    var seq = a[0];
    switch (a[1]) {
      case 1: return { seq: seq, type: 'throw', data: { fromId: a[2], toId: a[3], power: (a[4] || 0) / 100, kind: S.ballFor((a[4] || 0) / 100).kind } };
      case 2: return { seq: seq, type: 'hit', data: { toId: a[2], dmg: a[3], kind: CODE_KIND[a[4]] || 'small', hp: (a[5] == null || a[5] < 0) ? null : a[5], fromId: a[6] || '' } };
      case 3: return { seq: seq, type: 'block', data: { toId: a[2], byId: a[3] } };
      case 4: return { seq: seq, type: 'kill', data: { toId: a[2], byId: a[3] } };
      case 5: return { seq: seq, type: 'shield', data: { id: a[2] } };
      case 6: return { seq: seq, type: 'fever', data: { on: !!a[2], sudden: !!a[3] } };
      case 7: return { seq: seq, type: 'start', data: {} };
      case 8: return { seq: seq, type: 'over', data: { winnerId: a[2] || null, reason: a[3] || 'last' } };
      default: return null;
    }
  };

  S.Net = Net;
  S.NetError = NetError;
})();
