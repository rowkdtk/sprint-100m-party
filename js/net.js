/*
 * net.js — Firebase Realtime Database REST 어댑터
 * SDK를 따로 불러오지 않고 가벼운 fetch()만으로 실시간 방을 동기화합니다.
 * (Firebase 콘솔 > Realtime Database > 규칙이 읽기/쓰기 허용이어야 동작해요. README 참고)
 *
 * 방 구조:
 *   rooms/{4자리코드}/meta    { createdAt, maxPlayers }         방 기본 정보
 *   rooms/{4자리코드}/host    { status, round, sentAt, results } 방장(TV 또는 폰 방장)이 쓰는 경기 상태
 *   rooms/{4자리코드}/players/{pid} { name, char, colorIndex, taps, progress, done, joinedAt }
 */
(function () {
  'use strict';

  var S100 = window.S100;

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

    /* active database URL 설정 (우선순위: 넘겨준 값 → 저장된 값 → config.js) */
    init: function (explicitUrl) {
      var url = explicitUrl ? explicitUrl : S100.getDatabaseURL();
      this.url = S100.normalizeDbUrl(url);
      return this.url;
    },

    isConfigured: function () {
      return !!this.url && S100.isValidDbUrl(this.url);
    },

    endpoint: function (path) {
      return this.url + '/' + String(path).replace(/^\/+|\/+$/g, '') + '.json';
    },

    /* REST 요청 하나. 실패하면 한국어 메시지의 NetError를 던짐 */
    request: function (method, path, body, timeoutMs) {
      var self = this;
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
                msg = 'Firebase 권한이 막혀 있어요. Realtime Database 규칙(.read/.write)을 확인해 주세요.';
              } else if (res.status === 404) {
                msg = 'Firebase 주소를 찾을 수 없어요. databaseURL을 다시 확인해 주세요.';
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
          throw new NetError('서버에 연결할 수 없어요. 인터넷 연결과 Firebase 주소를 확인해 주세요.', 0, err);
        });
    },

    /* [연결 테스트] 읽기 + 쓰기 + 지우기까지 해 봄 */
    testConnection: function (rawUrl) {
      var self = this;
      var testUrl = S100.normalizeDbUrl(rawUrl);
      if (!S100.isValidDbUrl(testUrl)) {
        return Promise.resolve({
          ok: false,
          message: '주소 형식이 올바르지 않아요. https://내프로젝트-default-rtdb.asia-southeast1.firebasedatabase.app 같은 주소여야 해요.'
        });
      }
      var saved = this.url;
      this.url = testUrl;
      return this.request('GET', 'rooms', undefined, 6000)
        .then(function () { return self.request('PUT', '_sprint_ping', { t: Date.now() }, 6000); })
        .then(function () { return self.request('DELETE', '_sprint_ping', undefined, 6000); })
        .then(function () { return { ok: true, message: '연결 성공! 읽기·쓰기가 모두 잘 돼요. 이제 [저장]을 눌러 주세요.' }; })
        .catch(function (e) { return { ok: false, message: e.message || String(e) }; })
        .then(function (result) { self.url = saved; return result; });
    },

    /* ---------- 방(Room) ---------- */
    getRoom: function (code) { return this.request('GET', 'rooms/' + code); },
    roomExists: function (code) { return this.request('GET', 'rooms/' + code + '/meta'); },

    createRoom: function (code, meta) {
      return this.request('PUT', 'rooms/' + code, {
        meta: Object.assign({ createdAt: Date.now(), maxPlayers: S100.MAX_PLAYERS }, meta || {}),
        host: { status: 'lobby', round: 0, sentAt: Date.now() },
        players: {}
      });
    },

    deleteRoom: function (code) { return this.request('DELETE', 'rooms/' + code); },

    /* ---------- 참가자(players) ---------- */
    getPlayers: function (code) {
      return this.request('GET', 'rooms/' + code + '/players').then(function (p) { return p || {}; });
    },
    addPlayer: function (code, pid, player) {
      return this.request('PUT', 'rooms/' + code + '/players/' + pid, player);
    },
    updatePlayer: function (code, pid, data) {
      return this.request('PATCH', 'rooms/' + code + '/players/' + pid, data);
    },
    removePlayer: function (code, pid) {
      return this.request('DELETE', 'rooms/' + code + '/players/' + pid);
    },
    /* 여러 참가자를 한 번에 초기화 (PATCH = 기존 필드 유지하고 덮어쓰기) */
    resetPlayers: function (code, patchByPid) {
      return this.request('PATCH', 'rooms/' + code + '/players', patchByPid);
    },

    /* ---------- 방장 상태(host) ---------- */
    getHost: function (code) { return this.request('GET', 'rooms/' + code + '/host'); },
    setHost: function (code, host) { return this.request('PUT', 'rooms/' + code + '/host', host); }
  };

  S100.Net = Net;
  S100.NetError = NetError;
})();
