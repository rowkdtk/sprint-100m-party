/*
 * pixel-runner.js — 레트로 도트(픽셀아트) 육상 선수 스프라이트
 * ------------------------------------------------------------
 * 외부 이미지 없이 20×22 픽셀 맵(문자 배열)을 그때그때 SVG Data URL로 만들어
 * TV 전광판(track.js variant:'full')과 폰 미니 트랙(variant:'mini')에 꽂아 줍니다.
 *
 *  - 포즈: ready(크라우칭 스타트) / run0~run3(4프레임 스프린트) / win0~win1(만세 2프레임)
 *  - 레인 색(S100.TEAM_COLORS)에 맞춰 유니폼(싱글렛·바지·머리띠·신발)이 자동 배색
 *  - colorIndex에 따라 헤어스타일 4종(머리띠 리본·모자·포니테일·아프로),
 *    피부톤 4종, 머리색 5종을 조합해 8명이 한눈에 구분됨
 *  - 모든 SVG는 shape-rendering="crispEdges", <img> 쪽은 CSS image-rendering:pixelated
 *
 * 사용법:
 *   var fr = S100.PixelRunner.framesFor(racer, idx);
 *   fr.ready, fr.run[0..3], fr.win[0..1], fr.dust  →  data:image/svg+xml... URL
 */
(function () {
  'use strict';

  var S100 = window.S100 = window.S100 || {};

  var W = 20, H = 22;

  var HEAD_DY = {"run0": 0, "run1": 1, "run2": 0, "run3": -1, "ready": 2, "win0": 0, "win1": -1};

  /* 바디(머리 제외) 20×22 — 상태별 */
  var BODIES = {
    ready: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo......',
      '.......ouuuuuuo.....',
      '.......ouuwuuuo.....',
      '.....ooouulluuooo...',
      '....ossouuuuuuosso..',
      '...osooddddddooosso.',
      '...osodddooddddooso.',
      '..ossssoo..ossssoso.',
      'ooossso.....ossssso.',
      'lllllo......ollwswwo'
    ],
    run0: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo..oo..',
      '.......ouuuuuuoosso.',
      '......oouuwuuuoosso.',
      '.....osouulluuossso.',
      '...oossouuuuuuosso..',
      '..osssooddddddooo...',
      '...oooodddoodddo....',
      '.....ossso..ossso...',
      '....ossso....ossso..',
      '..oossso......osssoo',
      '.ollllo.......olllll',
      '.owwwwo.......owwwww'
    ],
    run1: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo......',
      '.......ouuuuuuo.....',
      '......oouuwuuuoo....',
      '.....osouulluuoso...',
      '....ossouuuuuuosso..',
      '....osooddddddooso..',
      '.....ooddddddo..o...',
      '.....odddoodddo.....',
      '....ossso..ossso....',
      '..oossso....osssoo..',
      '.ollllo......ollllo.',
      '.owwwwo......owwwwo.'
    ],
    run2: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '..oo....oooooo......',
      '.osso..ouuuuuuo.....',
      '.osso..ouuwuuuoo....',
      '.ossso.ouulluuoso...',
      '..oossoouuuuuuosso..',
      '....oo.oddddddoosso.',
      '......odddoodddooo..',
      '.....ossso..ossso...',
      '....ossso....ossso..',
      '.ooossso......osssoo',
      'olllloo.......olllll',
      'owwwwo........owwwww'
    ],
    run3: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo......',
      '.......ouuuuuuo.....',
      '......oouuwuuuoo....',
      '.....osouulluuoso...',
      '....ossouuuuuusso...',
      '....osooddddddso....',
      '.....ooddddddoo.....',
      '.....odddoodddo.....',
      '....ossso..ossso....',
      '...oossso..osssooo..',
      '..ollloo....oollllo.',
      '..owwwo......owwwwo.'
    ],
    win0: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo......',
      '.......ouuuuuuo.....',
      '.......ouuwuuuo.....',
      '.......ouulluuo.....',
      '.......ouuuuuuo.....',
      '.......oddddddo.....',
      '......odddodddo.....',
      '......osso.osso.....',
      '......osso.osso.....',
      '.....oosso.ossoo....',
      '....olllo...olllo...',
      '....owwwo...owwwo...'
    ],
    win1: [
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '........oooooo......',
      '.......ouuuuuuo.....',
      '.......ouuwuuuo.....',
      '.......ouulluuo.....',
      '.......ouuuuuuo.....',
      '.......oddddddo.....',
      '......odddodddo.....',
      '......osso.osso.....',
      '......osso.osso.....',
      '.....osso...osso....',
      '....olllo...olllo...',
      '....owwwo...owwwo...'
    ],
  };

  /* 만세 팔 오버레이 (머리 위에 덧그림) */
  var OVERLAYS = {
    win0: [
      '....................',
      '....................',
      '....................',
      '....................',
      'osso............osso',
      'osso............osso',
      'osso............osso',
      '.oso............oso.',
      '.oso............oso.',
      '.oso............oso.',
      '..oso..........oso..',
      '..oso..........oso..',
      '..osso........osso..',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    win1: [
      '....................',
      '....................',
      '....................',
      'osso............osso',
      'osso............osso',
      'osso............osso',
      '.oso............oso.',
      '.oso............oso.',
      '.oso............oso.',
      '..oso..........oso..',
      '..oso..........oso..',
      '..osso........osso..',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
  };

  /* 머리 16×12 — 스타일 × 표정 */
  var HEADS = {
    band: {
      run: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohHHhhhhho...',
      '..ohHHHhhhhhho..',
      '.oddhhhhhhhhhoo.',
      'oduuuuuuuuuuuuuo',
      'oulllllllllllllo',
      '.oddhhuuuueueuo.',
      'oddhhssssseseo..',
      '.oohkssssssmmo..',
      '...oskkkkkkmo...',
      '....oooooooo....'
    ],
      ready: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohHHhhhhho...',
      '..ohHHHhhhhhho..',
      '.oddhhhhhhhhhoo.',
      'oduuuuuuuuuuuuuo',
      'oulllllllllllllo',
      '.oddhhuuuheueho.',
      'oddhhssssheseho.',
      '.oohkssssssmmo..',
      '...oskkkkkkso...',
      '....oooooooo....'
    ],
      win: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohHHhhhhho...',
      '..ohHHHhhhhhho..',
      '.oddhhhhhhhhhoo.',
      'oduuuuuuuuuuuuuo',
      'oulllllllllllllo',
      '.oddhhuuuueuueo.',
      'oddhhsssseseeoeo',
      '.oohksssssmwmoo.',
      '...oskkkkkkmmo..',
      '....ooooooooo...'
    ],
    },
    cap: {
      run: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohuuuuuuho...',
      '..ohuuuuuuuuho..',
      '..ouuuuuuuuuuo..',
      '..olllllllllloo.',
      '..oddddddddddddo',
      '..ohhhsssseseoo.',
      '..ohhssssseseo..',
      '..ohkssssssmmo..',
      '...oskkkkkkmo...',
      '....oooooooo....'
    ],
      ready: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohuuuuuuho...',
      '..ohuuuuuuuuho..',
      '..ouuuuuuuuuuo..',
      '..olllllllllloo.',
      '..oddddddddddddo',
      '..ohhhsssheseho.',
      '..ohhssssheseho.',
      '..ohkssssssmmo..',
      '...oskkkkkkso...',
      '....oooooooo....'
    ],
      win: [
      '.....oooooo.....',
      '....ohhhhhho....',
      '...ohuuuuuuho...',
      '..ohuuuuuuuuho..',
      '..ouuuuuuuuuuo..',
      '..olllllllllloo.',
      '..oddddddddddddo',
      '..ohhhssssesseo.',
      '..ohhsssseseeoeo',
      '..ohksssssmwmoo.',
      '...oskkkkkkmmo..',
      '....ooooooooo...'
    ],
    },
    pony: {
      run: [
      '.....oooooo.....',
      '...oohhhhhho....',
      '..ohhhHhhhhho...',
      '.ohhhhHhhhhhho..',
      '.ohhhhhhhhhhhoo.',
      '.ohuuuuuuuuuuuuo',
      '.ohllllllllllllo',
      '..ohhhsssseseoo.',
      '..ohhssssseseo..',
      '..ohkssssssmmo..',
      '...oskkkkkkmo...',
      '....oooooooo....'
    ],
      ready: [
      '.....oooooo.....',
      '...oohhhhhho....',
      '..ohhhHhhhhho...',
      '.ohhhhHhhhhhho..',
      '.ohhhhhhhhhhhoo.',
      '.ohuuuuuuuuuuuuo',
      '.ohllllllllllllo',
      '..ohhhsssheseho.',
      '..ohhssssheseho.',
      '..ohkssssssmmo..',
      '...oskkkkkkso...',
      '....oooooooo....'
    ],
      win: [
      '.....oooooo.....',
      '...oohhhhhho....',
      '..ohhhHhhhhho...',
      '.ohhhhHhhhhhho..',
      '.ohhhhhhhhhhhoo.',
      '.ohuuuuuuuuuuuuo',
      '.ohllllllllllllo',
      '..ohhhssssesseo.',
      '..ohhsssseseeoeo',
      '..ohksssssmwmoo.',
      '...oskkkkkkmmo..',
      '....ooooooooo...'
    ],
    },
    afro: {
      run: [
      '...ohhhhhhhho...',
      '..ohhhhhhhhhho..',
      '.ohhhhhhhhhhhho.',
      '.ohhHHhhhhhhhho.',
      '.ohhhhhhhhhhhho.',
      '.ohhhuuuuuuuuuo.',
      '.ohhhlllllllllo.',
      '.ohhhssssseseo..',
      '.ohhhssssseseo..',
      '..ohkssssssmmo..',
      '...osssssssmo...',
      '....oooooooo....'
    ],
      ready: [
      '...ohhhhhhhho...',
      '..ohhhhhhhhhho..',
      '.ohhhhhhhhhhhho.',
      '.ohhHHhhhhhhhho.',
      '.ohhhhhhhhhhhho.',
      '.ohhhuuuuuuuuuo.',
      '.ohhhlllllllllo.',
      '.ohhhssssheseho.',
      '.ohhhssssheseho.',
      '..ohkssssssmmo..',
      '...osssssssso...',
      '....oooooooo....'
    ],
      win: [
      '...ohhhhhhhho...',
      '..ohhhhhhhhhho..',
      '.ohhhhhhhhhhhho.',
      '.ohhHHhhhhhhhho.',
      '.ohhhhhhhhhhhho.',
      '.ohhhuuuuuuuuuo.',
      '.ohhhlllllllllo.',
      '.ohhhsssssesseo.',
      '.ohhhsssseseeoeo',
      '..ohksssssmwmoo.',
      '...osssssssmmo..',
      '....ooooooooo...'
    ],
    },
  };

  /* 땀방울 [x, y] — 달리기 프레임마다 하나씩 */
  var SWEAT = {"run0": [[1, 2]], "run1": [[2, 1]], "run2": [[0, 2]], "run3": [[1, 1]]};

  var DUST = [
      '....1122.....',
      '..11222211.1.',
      '.1122233222..',
      '112233333221.',
      '.122333322...',
      '..112221.....'
    ];

  /* ---------- 색 팔레트 ---------- */
  var OUTLINE = '#1b1024';
  var WHITE = '#ffffff';
  var EYE = '#1b1024';
  var MOUTH = '#7a2434';
  var SWEAT = '#a9e4ff';

  var SKINS = [
    { s: '#ffd6ae', k: '#e3a97c' },
    { s: '#f7bf92', k: '#d6935f' },
    { s: '#dfa070', k: '#b97a4c' },
    { s: '#b07a52', k: '#8a5734' }
  ];
  var HAIRS = [
    { h: '#2b1b16', H: '#523629' },
    { h: '#5a3318', H: '#8d5428' },
    { h: '#c08a2e', H: '#efc05e' },
    { h: '#7c2530', H: '#b3454f' },
    { h: '#2d3159', H: '#50568f' }
  ];
  /* colorIndex(0~7) → 헤어스타일 / 피부톤 / 머리색 (레인마다 겹치지 않게 섞음) */
  var STYLE_BY_CI = ['band', 'cap', 'pony', 'afro', 'cap', 'band', 'pony', 'afro'];
  var SKIN_BY_CI = [1, 0, 2, 1, 3, 0, 2, 3];
  var HAIR_BY_CI = [3, 0, 4, 1, 2, 4, 0, 3];

  var DUST_PAL = { '1': '#fff0d6', '2': '#e9cda1', '3': '#c3a073' };

  /* ---------- 색 계산 도우미 ---------- */
  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var n = parseInt(h, 16);
    if (isNaN(n)) return [255, 89, 94];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(r, g, b) {
    function c(v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }
    return '#' + c(r) + c(g) + c(b);
  }
  function mix(hexA, hexB, t) {
    var a = hexToRgb(hexA), b = hexToRgb(hexB);
    return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  }
  function shade(hex, t) { return mix(hex, '#140c24', t); }
  function tint(hex, t) { return mix(hex, '#ffffff', t); }

  /* ---------- 레이서 특성 ---------- */
  function traitsFor(racer, idx) {
    var ci = Number(racer && racer.colorIndex);
    if (!isFinite(ci)) ci = idx || 0;
    ci = ((Math.floor(ci) % 8) + 8) % 8;
    return { ci: ci, style: STYLE_BY_CI[ci], skin: SKIN_BY_CI[ci], hair: HAIR_BY_CI[ci] };
  }

  function paletteFor(racer, idx) {
    var t = traitsFor(racer, idx);
    var base = (S100.colorFor ? S100.colorFor(t.ci) : null) || '#ff595e';
    var sk = SKINS[t.skin], hr = HAIRS[t.hair];
    var pal = {
      o: OUTLINE,
      u: base,
      d: shade(base, 0.32),
      l: tint(base, 0.42),
      w: WHITE,
      s: sk.s, k: sk.k,
      h: hr.h, H: hr.H,
      e: EYE, m: MOUTH, c: SWEAT
    };
    return { key: t.ci + ':' + t.style + ':' + t.skin + ':' + t.hair + ':' + base, pal: pal, traits: t };
  }

  /* ---------- 포즈 → 20×22 문자 그리드 합성 ---------- */
  function exprFor(pose) {
    if (pose === 'ready') return 'ready';
    if (pose.indexOf('win') === 0) return 'win';
    return 'run';
  }

  function gridForTraits(t, pose) {
    var body = BODIES[pose];
    var head = HEADS[t.style][exprFor(pose)];
    var dy = HEAD_DY[pose] || 0;
    var g = [];
    var y, x;
    for (y = 0; y < H; y++) g.push(body[y].split(''));

    for (y = 0; y < head.length; y++) {
      var yy = dy + y;
      if (yy < 0 || yy >= H) continue;
      var hrow = head[y];
      for (x = 0; x < hrow.length && x < W; x++) {
        var hc = hrow.charAt(x);
        if (hc !== '.') g[yy][x] = hc;
      }
    }

    var ov = OVERLAYS[pose];
    if (ov) {
      for (y = 0; y < H; y++) {
        var orow = ov[y];
        for (x = 0; x < W; x++) {
          var oc = orow.charAt(x);
          if (oc !== '.') g[y][x] = oc;
        }
      }
    }

    var sw = SWEAT[pose];
    if (sw) for (var i = 0; i < sw.length; i++) g[sw[i][1]][sw[i][0]] = 'c';

    return g;
  }

  /* ---------- 문자 그리드 → 가로 런(run-length) SVG ---------- */
  function gridToSvg(g, pal) {
    var gh = g.length;
    var gw = 0;
    var i;
    for (i = 0; i < gh; i++) if (g[i].length > gw) gw = g[i].length;
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + gw + ' ' + gh +
      '" width="' + gw + '" height="' + gh + '" shape-rendering="crispEdges">'];
    for (var y = 0; y < gh; y++) {
      var row = (typeof g[y] === 'string') ? g[y] : g[y].join('');
      var x = 0;
      while (x < row.length) {
        var ch = row.charAt(x);
        if (!ch || ch === '.' || !pal[ch]) { x++; continue; }
        var x2 = x + 1;
        while (x2 < row.length && row.charAt(x2) === ch) x2++;
        out.push('<rect x="' + x + '" y="' + y + '" width="' + (x2 - x) + '" height="1" fill="' + pal[ch] + '"/>');
        x = x2;
      }
    }
    out.push('</svg>');
    return out.join('');
  }

  function dataUrl(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  var dustCache = null;
  function dustUrl() {
    if (!dustCache) dustCache = dataUrl(gridToSvg(DUST, DUST_PAL));
    return dustCache;
  }

  /* ---------- 레이서별 프레임 묶음 (캐시) ---------- */
  var frameCache = {};
  var RUN_POSES = ['run0', 'run1', 'run2', 'run3'];
  var WIN_POSES = ['win0', 'win1'];

  function framesFor(racer, idx) {
    var info = paletteFor(racer, idx);
    if (frameCache[info.key]) return frameCache[info.key];

    function url(pose) {
      return dataUrl(gridToSvg(gridForTraits(info.traits, pose), info.pal));
    }
    var frames = {
      key: info.key,
      traits: info.traits,
      ready: url('ready'),
      run: RUN_POSES.map(url),
      win: WIN_POSES.map(url),
      dust: dustUrl()
    };
    frameCache[info.key] = frames;
    return frames;
  }

  /* 테스트·디버그용: 레이서의 특정 포즈 픽셀 그리드(문자 배열) */
  function gridFor(racer, pose, idx) {
    var info = paletteFor(racer, idx);
    return gridForTraits(info.traits, pose);
  }

  S100.PixelRunner = {
    W: W,
    H: H,
    framesFor: framesFor,
    traitsFor: traitsFor,
    paletteFor: paletteFor,
    gridFor: gridFor,
    dustUrl: dustUrl
  };
})();
