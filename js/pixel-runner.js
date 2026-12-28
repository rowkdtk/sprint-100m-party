/*
 * pixel-runner.js — 레트로 도트(픽셀아트) 육상 선수 스프라이트 (V2)
 * ------------------------------------------------------------
 * 외부 이미지 없이 20×23 픽셀 맵(문자 배열)을 SVG Data URL로 만들어
 * TV 전광판(track.js variant:'full')과 폰 미니 트랙(variant:'mini')에 꽂아 줍니다.
 *
 *  V2 변경점
 *  - 레이서당 7프레임(ready, run0~3, win0~1)을 가로 1장으로 합친 **단일 스프라이트 시트**
 *    (viewBox 0 0 140 23, 고유 크기 1400×230 = 10배 정수, crispEdges)
 *    → 런타임에 img.src를 바꾸지 않고 CSS transform으로 프레임만 넘김 (Safari 깜빡임 0)
 *  - 캔버스 높이 23px(여유 1px) + HEAD_DY ≥ 0 → run3/win1 정수리 외곽선 잘림 없음
 *  - 땀방울 좌표(SWEAT_POS)와 색(SWEAT_COLOR) 분리 — run0~3 전부에서 파란 땀방울 표시
 *  - 머리 중심축을 몸통(x=9.5)과 정렬(HEAD_DX), 만세 팔을 어깨에 붙여 재작성
 *  - HEADS.band 눈가 피부색, win 표정(웃는 눈 ^ ^ + 큰 웃음), ready 크라우칭 스타트 정리
 *  - colorIndex 정규화(normalizeColorIndex): null/""/false/NaN → 레인 번호(idx) 폴백
 *
 * 사용법:
 *   var info = S100.PixelRunner.framesFor(racer, idx);
 *   info.sheetUrl    → 7프레임 가로 스프라이트 시트 data URL
 *   info.frameIndex  → { ready:0, run:[1,2,3,4], win:[5,6] }
 *   info.dust        → 먼지 퍼프 data URL
 */
(function () {
  'use strict';

  var S100 = window.S100 = window.S100 || {};

  var W = 20, H = 23;
  var FRAME_COUNT = 7;
  var FRAME_INDEX = { ready: 0, run: [1, 2, 3, 4], win: [5, 6] };
  var SHEET_SCALE = 10;                 // SVG 고유 크기 배수 (140×23 → 1400×230)
  var COLOR_SLOTS = 8;

  var POSES = ["ready", "run0", "run1", "run2", "run3", "win0", "win1"];
  var HEAD_DX = {"ready": 2, "run0": 2, "run1": 2, "run2": 2, "run3": 2, "win0": 2, "win1": 2};
  var HEAD_DY = {"ready": 2, "run0": 0, "run1": 1, "run2": 0, "run3": 1, "win0": 2, "win1": 1};
  var SWEAT_POS = {"run0": [[1, 0], [2, 0], [1, 1], [2, 1], [2, 2]], "run1": [[0, 1], [1, 1], [0, 2], [1, 2], [1, 3]], "run2": [[2, 0], [3, 0], [2, 1], [3, 1], [3, 2]], "run3": [[1, 0], [2, 0], [1, 1], [2, 1], [1, 2]]};
  var BODIES = {
    "ready": [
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
      '.......oooooo.......',
      '......ouuuuuuo......',
      '......ouuwuuuo......',
      '....ooouulluuooo....',
      '...ossouuuuuuosso...',
      '..osooddddddooosso..',
      '..osodddooddddooso..',
      '.ossoossso.osssoosso',
      '..ossso......ossso..',
      '.ollllo......ollllo.',
      '.owwwwo......owwwwo.',
      '....................'
    ],
    "run0": [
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
      '...............osso.',
      '......ouuuuuo..osso.',
      '......ouuuuuuo.osso.',
      '....ossouwwuuoossso.',
      '...ossouuwwuuossso..',
      '..ossouuuuuuuuo.....',
      '.ossooddddddddo.....',
      'osso.oddddddddo.....',
      '......osso.osso.....',
      '.....osoo...ooso....',
      '.ooooso......osooo..',
      'olllllo.....olllllo.',
      'owwwwwo.....owwwwwo.'
    ],
    "run1": [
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
      '...osso.............',
      '...ossouuuuuo.......',
      '...ossouuuuuuo......',
      '...ossouuwwuuoosso..',
      '.....oouuwwuuosso...',
      '.....ouuuuuuosso....',
      '.....odddddosso.....',
      '.....oddddossoo.....',
      '........osooosso....',
      '.......oso...osoooo.',
      '.....oooso....ollllo',
      '....olllllo...owwwwo',
      '....owwwwwo....oooo.'
    ],
    "run2": [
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
      '...............osso.',
      '......ouuuuuo..osso.',
      '......ouuuuuuo.osso.',
      '....ossouwwuuoossso.',
      '...ossouuwwuuossso..',
      '..ossouuuuuuuuo.....',
      '.ossooddddddddo.....',
      'osso.oddddddddo.....',
      '....ossooo.oosso....',
      'oooosoo......ooso...',
      'lllllo........osooo.',
      'wwwwwo.......olllllo',
      'ooooo........owwwwwo'
    ],
    "run3": [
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
      '...osso.............',
      '...ossouuuuuo.......',
      '...ossouuuuuuo......',
      '...ossouuwwuuoosso..',
      '.....oouuwwuuosso...',
      '.....ouuuuuuosso....',
      '.....odddddosso.....',
      '.....oddddossoo.....',
      '.......oso.oosso....',
      '.......oso...oosoooo',
      '....oooso......ollll',
      '...olllllo.....owwww',
      '...owwwwwo......oooo'
    ],
    "win0": [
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
      '......ouuuuuo.......',
      '......ouuuuuuo......',
      '......ouuwwuuo......',
      '.....oouuwwuuoo.....',
      '.....ouuuuuuuuo.....',
      '.....oddddddddo.....',
      '.....oddddddddo.....',
      '........ososo.......',
      '.......oso.oso......',
      '......oosooosooo....',
      '.....ollllllllllo...',
      '.....owwwwwwwwwwo...'
    ],
    "win1": [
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
      '......ouuuuuo.......',
      '......ouuuuuuo......',
      '......ouuwwuuo......',
      '.....oouuwwuuoo.....',
      '.....ouuuuuuuuo.....',
      '.....oddddddddo.....',
      '.....oddddddddo.....',
      '........ososo.......',
      '.......oso.oso......',
      '......oosooosooo....',
      '.....ollllllllllo...',
      '.....owwwwwwwwwwo...'
    ],
  };
  var HEADS = {
    "band": {
      "run": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ollllllllllllo.',
        'dduuuuuuuuuuuuuo',
        'dosssesssssesso.',
        'dosssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "ready": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ollllllllllllo.',
        'dduuuuuuuuuuuuuo',
        'dosssesssssesso.',
        'dosssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "win": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ollllllllllllo.',
        'dduuuuuuuuuuuuuo',
        'dosssesssssesso.',
        'dossesessesesso.',
        '.ossssmmmmsssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
    },
    "cap": {
      "run": [
        '.....oooooo.....',
        '....ouuuuuuo....',
        '...oulluuuuuo...',
        '..ouuuuuuuuuuo..',
        '.ouuuuuuuuuuuuuu',
        '..ohhhhlllllllll',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "ready": [
        '.....oooooo.....',
        '....ouuuuuuo....',
        '...oulluuuuuo...',
        '..ouuuuuuuuuuo..',
        '.ouuuuuuuuuuuuuu',
        '..ohhhhlllllllll',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "win": [
        '.....oooooo.....',
        '....ouuuuuuo....',
        '...oulluuuuuo...',
        '..ouuuuuuuuuuo..',
        '.ouuuuuuuuuuuuuu',
        '..ohhhhlllllllll',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.ossesessesesso.',
        '.ossssmmmmsssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
    },
    "pony": {
      "run": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ohhhhhhhhhhhho.',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "ready": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ohhhhhhhhhhhho.',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "win": [
        '.....oooooo.....',
        '....ohhhhhho....',
        '...ohHHhhhhho...',
        '..ohhHHHhhhhho..',
        '.ohhhhhhhhhhhho.',
        '.ohhhhhhhhhhhho.',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.ossesessesesso.',
        '.ossssmmmmsssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
    },
    "afro": {
      "run": [
        '...oooooooooo...',
        '.oohhhhhhhhhhoo.',
        'ohhhHHhhhhhhhhho',
        'ohhHHHhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "ready": [
        '...oooooooooo...',
        '.oohhhhhhhhhhoo.',
        'ohhhHHhhhhhhhhho',
        'ohhHHHhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.osssssssssssso.',
        '.osssssmmssssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
      "win": [
        '...oooooooooo...',
        '.oohhhhhhhhhhoo.',
        'ohhhHHhhhhhhhhho',
        'ohhHHHhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        'ohhhhhhhhhhhhhho',
        '.ohhsssssssshho.',
        '.osssesssssesso.',
        '.ossesessesesso.',
        '.ossssmmmmsssso.',
        '..oskkkkkkkkso..',
        '....oooooooo....'
      ],
    },
  };
  var STYLE_OVER = {
    "cap": [
      '....................',
      '....................',
      '....................',
      '....................',
      '..................uo',
      '..................lo',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    "pony": [
      '....................',
      '....................',
      '.ooo................',
      'ohhho...............',
      'ohhuuo..............',
      'ohhuuo..............',
      'ohhhuo..............',
      '.ohhho..............',
      '..ohho..............',
      '...oo...............',
      '....................',
      '....................'
    ],
  };
  var OVERLAYS = {
    "win0": [
      '....................',
      '..oo............oo..',
      '.osso..........osso.',
      'osso............osso',
      'osso............osso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      '.oss............sso.',
      '.osso..........osso.',
      '..osso........osso..',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................',
      '....................'
    ],
    "win1": [
      '....................',
      '..oo............oo..',
      '.osso..........osso.',
      'osso............osso',
      'osso............osso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      'oss..............sso',
      '.oss............sso.',
      '.osso..........osso.',
      '..osso........osso..',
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
  /* ---------- 색 팔레트 ---------- */
  var OUTLINE = '#1b1024';
  var WHITE = '#ffffff';
  var EYE = '#1b1024';
  var MOUTH = '#7a2434';
  var SWEAT_COLOR = '#a9e4ff';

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
  /* colorIndex(0~7) → 헤어스타일 / 피부톤 / 머리색 (8명 모두 다른 조합)
   *  ci=2(pony·피부2·남색)와 ci=6(pony·피부0·금발)이 겹쳐 보이지 않게 조합 교체 */
  var STYLE_BY_CI = ['band', 'cap', 'pony', 'afro', 'cap', 'band', 'pony', 'afro'];
  var SKIN_BY_CI = [1, 0, 2, 1, 3, 0, 0, 3];
  var HAIR_BY_CI = [3, 0, 4, 1, 2, 4, 2, 3];

  var DUST = [
    '....1122.....',
    '..11222211.1.',
    '.1122233222..',
    '112233333221.',
    '.122333322...',
    '..112221.....'
  ];
  var DUST_PAL = { '1': '#fff6e4', '2': '#f0d6ae', '3': '#d0ad80' };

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

  /* ---------- colorIndex 정규화 ----------
   * null / '' / '  ' / false / true / NaN / Infinity 는 전부 레인 번호(idx) 폴백.
   * 숫자(또는 숫자 문자열)만 0~7로 감쌉니다. track.js 레인색과 유니폼 색이 같은 함수를 씁니다. */
  function normalizeColorIndex(racer, idx) {
    var c = racer ? racer.colorIndex : null;
    var n = null;
    if (c != null && typeof c !== 'boolean') {
      if (typeof c === 'string') {
        if (c.trim() !== '') { n = Number(c); if (!isFinite(n)) n = null; }
      } else {
        n = Number(c);
        if (!isFinite(n)) n = null;
      }
    }
    var i = (n == null) ? Number(idx) : n;
    if (!isFinite(i)) i = 0;
    i = Math.floor(i);
    return ((i % COLOR_SLOTS) + COLOR_SLOTS) % COLOR_SLOTS;
  }

  /* ---------- 레이서 특성 ---------- */
  function traitsFor(racer, idx) {
    var ci = normalizeColorIndex(racer, idx);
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
      e: EYE, m: MOUTH, c: SWEAT_COLOR
    };
    return { key: t.ci + ':' + t.style + ':' + t.skin + ':' + t.hair + ':' + base, pal: pal, traits: t };
  }

  /* ---------- 포즈 → 20×23 문자 그리드 합성 ---------- */
  function exprFor(pose) {
    if (pose === 'ready') return 'ready';
    if (pose.indexOf('win') === 0) return 'win';
    return 'run';
  }

  function gridForTraits(t, pose) {
    var body = BODIES[pose];
    var head = HEADS[t.style][exprFor(pose)];
    var dx = HEAD_DX[pose] || 0;
    var dy = HEAD_DY[pose] || 0;
    var g = [];
    var y, x;
    for (y = 0; y < H; y++) g.push(body[y].split(''));

    for (y = 0; y < head.length; y++) {
      var yy = dy + y;
      if (yy < 0 || yy >= H) continue;
      var hrow = head[y];
      for (x = 0; x < hrow.length && dx + x < W; x++) {
        var hc = hrow.charAt(x);
        if (hc !== '.') g[yy][dx + x] = hc;
      }
    }

    var so = STYLE_OVER[t.style];
    if (so) {
      for (y = 0; y < so.length; y++) {
        var yy2 = dy + y;
        if (yy2 < 0 || yy2 >= H) continue;
        var srow = so[y];
        for (x = 0; x < W && x < srow.length; x++) {
          var sc = srow.charAt(x);
          if (sc !== '.') g[yy2][x] = sc;
        }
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

    var sw = SWEAT_POS[pose];
    if (sw) for (var i = 0; i < sw.length; i++) g[sw[i][1]][sw[i][0]] = 'c';

    return g;
  }

  /* ---------- 프레임 그리드 → 가로 스프라이트 시트 SVG ---------- */
  function sheetSvg(traits, pal) {
    var sheetW = W * FRAME_COUNT;
    var out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + sheetW + ' ' + H +
      '" width="' + (sheetW * SHEET_SCALE) + '" height="' + (H * SHEET_SCALE) +
      '" preserveAspectRatio="none" shape-rendering="crispEdges">'];
    for (var f = 0; f < POSES.length; f++) {
      var g = gridForTraits(traits, POSES[f]);
      var ox = f * W;
      for (var y = 0; y < g.length; y++) {
        var row = g[y];
        var x = 0;
        while (x < row.length) {
          var ch = row[x];
          if (!ch || ch === '.' || !pal[ch]) { x++; continue; }
          var x2 = x + 1;
          while (x2 < row.length && row[x2] === ch) x2++;
          out.push('<rect x="' + (ox + x) + '" y="' + y + '" width="' + (x2 - x) + '" height="1" fill="' + pal[ch] + '"/>');
          x = x2;
        }
      }
    }
    out.push('</svg>');
    return out.join('');
  }

  function dataUrl(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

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

  var dustCache = null;
  function dustUrl() {
    if (!dustCache) dustCache = dataUrl(gridToSvg(DUST, DUST_PAL));
    return dustCache;
  }

  /* ---------- 레이서별 스프라이트 시트 (캐시) ---------- */
  var frameCache = {};

  function framesFor(racer, idx) {
    var info = paletteFor(racer, idx);
    if (frameCache[info.key]) return frameCache[info.key];
    var frames = {
      key: info.key,
      traits: info.traits,
      sheetUrl: dataUrl(sheetSvg(info.traits, info.pal)),
      frameCount: FRAME_COUNT,
      frameIndex: FRAME_INDEX,
      width: W,
      height: H,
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
    FRAME_COUNT: FRAME_COUNT,
    POSES: POSES,
    FRAME_INDEX: FRAME_INDEX,
    normalizeColorIndex: normalizeColorIndex,
    framesFor: framesFor,
    traitsFor: traitsFor,
    paletteFor: paletteFor,
    gridFor: gridFor,
    dustUrl: dustUrl
  };
})();
