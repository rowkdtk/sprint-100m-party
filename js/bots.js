/*
 * bots.js — AI 봇 선수 만들기 & 속도 계산
 * 봇의 빠르기는 BOT_TPS_MIN ~ BOT_TPS_MAX (초당 연타 수) 사이에서 골고루 나뉘어요.
 * 숫자를 바꾸면 난이도가 바뀝니다. (예: 최대를 7.5로 낮추면 사람이 이기기 쉬움)
 */
(function () {
  'use strict';

  var S100 = window.S100;
  var BOT_TPS_MIN = 4.2;
  var BOT_TPS_MAX = 8.6;

  S100.Bots = {
    /*
     * count명의 봇 레이서를 만든다.
     * usedChars: 이미 쓰인 캐릭터들(봇끼리 겹치지 않게)
     * startColorIndex: 봇에게 배정할 첫 번째 레인 색 번호
     */
    makeRacers: function (count, usedChars, startColorIndex) {
      count = Math.max(0, Math.min(S100.LANE_COUNT - 1, count || 0));
      var used = (usedChars || []).slice();
      startColorIndex = startColorIndex || 0;

      // 봇 속도: 최소~최대를 count개 구간으로 균등하게 나눈 뒤 섞기 → 매번 다채롭고 공정
      var speeds = [];
      for (var i = 0; i < count; i++) {
        var t = (i + 0.5) / count;
        var jitter = (Math.random() - 0.5) * (BOT_TPS_MAX - BOT_TPS_MIN) / Math.max(1, count);
        speeds.push(Math.max(BOT_TPS_MIN, Math.min(BOT_TPS_MAX, BOT_TPS_MIN + (BOT_TPS_MAX - BOT_TPS_MIN) * t + jitter)));
      }
      for (var s = speeds.length - 1; s > 0; s--) {
        var j = Math.floor(Math.random() * (s + 1));
        var tmp = speeds[s]; speeds[s] = speeds[j]; speeds[j] = tmp;
      }

      var names = S100.BOT_NAMES.slice();
      for (var n = names.length - 1; n > 0; n--) {
        var k = Math.floor(Math.random() * (n + 1));
        var tn = names[n]; names[n] = names[k]; names[k] = tn;
      }

      var racers = [];
      for (var b = 0; b < count; b++) {
        var charPool = S100.CHARACTERS.filter(function (c) { return used.indexOf(c.emoji) === -1; });
        if (!charPool.length) charPool = S100.CHARACTERS;
        var pick = charPool[Math.floor(Math.random() * charPool.length)];
        used.push(pick.emoji);

        racers.push({
          id: 'bot-' + (b + 1),
          name: names[b % names.length],
          char: pick.emoji,
          colorIndex: startColorIndex + b,
          isBot: true,
          isMe: false,
          tps: speeds[b],
          taps: 0, progress: 0,
          finished: false, timeSec: null
        });
      }
      return racers;
    },

    /* 매 프레임(dt초)마다 봇들의 연타 수를 늘림. 결승 판정은 호출하는 쪽에서 해요. */
    step: function (racers, dt) {
      for (var i = 0; i < racers.length; i++) {
        var r = racers[i];
        if (!r.isBot || r.finished) continue;
        var wobble = 0.88 + Math.random() * 0.24; // 살짝 기복 있게
        r.taps += r.tps * wobble * dt;
        r.progress = Math.min(100, r.taps * 100 / S100.TAPS_TO_FINISH);
      }
    }
  };
})();
