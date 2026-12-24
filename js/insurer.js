/* #insurer: пять листов на алюминиевом планшете. Лист тянется за рукой, гнётся, уходит через зажим и ложится под планшет.
   Слова из абзаца открывают свой лист. */
(function () {
  'use strict';
  var K = window.Desk,
    sec = document.getElementById('insurer');
  if (!sec) return;
  var cv = sec.querySelector('.ins__cv'),
    stage = sec.querySelector('.ins__stage'),
    lede = sec.querySelector('.lede');
  if (!K || !K.ok || !cv.getContext) {
    sec.classList.add('is-flat');
    return;
  }
  var clamp = K.clamp,
    ss = K.ss,
    lerp = K.lerp,
    place = K.place,
    calm = K.calm,
    PI = Math.PI,
    abs = Math.abs,
    min = Math.min,
    max = Math.max,
    sin = Math.sin,
    cos = Math.cos;
  var FAM = getComputedStyle(document.body).fontFamily || 'sans-serif',
    INK = '#1c1e37',
    BLUE = '#0a4e7b',
    QUIET = '#616273',
    TINT = '#e9f0f4',
    PEN = '#16358f';
  var WORDS = [
      'photos',
      'moisture readings',
      'notes on affected materials',
      'contents inventories',
      'equipment and progress details',
    ],
    N = 5;
  var S,
    L = null,
    M = {},
    T = [],
    U = [],
    cur = 0,
    held = null,
    hover = false,
    LIFT = new K.Sp(120, 17, 0),
    IN = new K.Sp(34, 9.5, calm ? 1 : 0),
    PEN_R = new K.Sp(60, 9, 0),
    mark = null,
    photo = null,
    spans = [],
    orig = lede.innerHTML;
  for (var n = 0; n < N; n++) U.push(new K.Sp(44, 12.4, 0));
  function go(s, t) {
    s.t = t;
    if (calm) {
      s.x = t;
      s.v = 0;
    }
  }

  // ───────── слова и рука ─────────
  function dom() {
    var h = orig;
    WORDS.forEach(function (w) {
      h = h.replace(
        w,
        '<span class="ins__w" role="button" tabindex="0" aria-pressed="false">' + w + '</span>',
      );
    });
    lede.innerHTML = h;
    spans = [].slice.call(lede.querySelectorAll('.ins__w'));
    spans.forEach(function (s, i) {
      s.addEventListener('click', function () {
        open(i);
      });
      s.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open(i);
        }
      });
    });
    stage.addEventListener('pointerdown', function (e) {
      if (e.button || !L) return;
      var p = loc(e);
      if (!p.on) return;
      held = { x: e.clientX, y: e.clientY, id: e.pointerId, mouse: e.pointerType === 'mouse', k: 0, d: 0 };
      if (held.mouse) {
        try {
          stage.setPointerCapture(e.pointerId);
        } catch (x) {}
        stage.style.cursor = 'grabbing';
      }
    });
    stage.addEventListener('pointermove', function (e) {
      if (held && e.pointerId === held.id) {
        var d = held.mouse ? held.y - e.clientY : held.x - e.clientX;
        if (!held.k && abs(d) > 6) {
          held.k = d > 0 ? 1 : -1;
          if ((held.k > 0 && cur >= N - 1) || (held.k < 0 && cur < 1)) held.k = 0;
          held.s = d;
        }
        held.d = d;
        if (held.k) {
          var q = clamp(((d - held.s) * held.k) / (L.sh * (held.mouse ? 1.25 : 0.8)), 0, 1),
            u = held.k > 0 ? U[cur] : U[cur - 1];
          go(u, held.k > 0 ? 0.03 + q * 0.97 : 1 - q);
          held.q = q;
          S.wake();
        }
        return;
      }
      if (e.pointerType !== 'mouse' || !L) return;
      var p = loc(e);
      point(p.on);
      go(PEN_R, abs(p.px) < 26 && abs(p.py) < L.pl / 2 ? (p.px > 0 ? -1 : 1) : 0);
      if (PEN_R.t !== PEN_R.x) S.wake();
    });
    function up(e) {
      if (!held || e.pointerId !== held.id) return;
      var h = held;
      held = null;
      stage.style.cursor = hover ? 'grab' : '';
      if (h.k) {
        if (h.q > 0.2) open(cur + h.k);
        else open(cur);
      } else if (e.type === 'pointerup' && abs(h.d) < 6) open(cur < N - 1 ? cur + 1 : 0);
    }
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('pointerleave', function () {
      if (!held) {
        point(false);
        go(PEN_R, 0);
        S.wake();
      }
    });
  }
  function point(h) {
    if (h === hover) return;
    hover = h;
    stage.style.cursor = h ? 'grab' : '';
    go(LIFT, h ? 1 : 0);
    S.wake();
  }
  function loc(e) {
    var r = cv.getBoundingClientRect(),
      x = e.clientX - r.left - L.W / 2 - L.x,
      y = L.H / 2 - (e.clientY - r.top) - L.y,
      c = cos(-L.a),
      s = sin(-L.a),
      lx = x * c - y * s,
      ly = x * s + y * c,
      pc = cos(-L.pa),
      ps = sin(-L.pa),
      qx = x + L.x - L.px,
      qy = y + L.y - L.py;
    return {
      on: abs(lx) < L.sw / 2 && ly < L.top && ly > L.top - L.sh,
      px: qx * pc - qy * ps,
      py: qx * ps + qy * pc,
    };
  }
  function open(i) {
    i = clamp(i, 0, N - 1);
    var from = cur;
    cur = i;
    U.forEach(function (u, k) {
      var t = k < i ? 1 : 0;
      if (u.t !== t) {
        var wait = calm ? 0 : abs(i - from) > 1 ? 95 * (t ? k - min(from, k) : from - 1 - k) : 0;
        clearTimeout(u.w);
        if (wait > 0)
          u.w = setTimeout(function () {
            go(u, t);
            S.wake();
          }, wait);
        else go(u, t);
      }
    });
    spans.forEach(function (s, k) {
      s.setAttribute('aria-pressed', k === i);
    });
    S.wake();
  }

  // ───────── листы ─────────
  function f(w, z) {
    return w + ' ' + z + 'px ' + FAM;
  }
  function head(x, t) {
    x.fillStyle = '#fdfdfb';
    x.fillRect(0, 0, 612, 792);
    x.textBaseline = 'alphabetic';
    x.textAlign = 'left';
    if (mark) x.drawImage(mark, 44, 92, 128, (128 * mark.height) / mark.width);
    x.fillStyle = INK;
    x.font = f(700, 43);
    x.fillText(t, 42, 212);
  }
  function foot(x, i) {
    x.fillStyle = QUIET;
    x.font = f(500, 19);
    x.textAlign = 'left';
    x.fillText('Sample page', 44, 758);
    x.textAlign = 'right';
    x.fillText(i + 1 + ' of 5', 568, 758);
    x.textAlign = 'left';
  }
  function tick(x, a, b, k) {
    x.strokeStyle = PEN;
    x.lineCap = x.lineJoin = 'round';
    x.lineWidth = 5;
    x.beginPath();
    x.moveTo(a - 12 * k, b - 1);
    x.quadraticCurveTo(a - 6 * k, b + 4, a - 3 * k, b + 11 * k);
    x.quadraticCurveTo(a + 4 * k, b - 8 * k, a + 17 * k, b - 19 * k);
    x.stroke();
  }
  var PAGES = [
    function (x) {
      head(x, 'Photos');
      function ph(r, a, b, w, h, t) {
        x.fillStyle = '#dbe4ea';
        x.fillRect(a, b, w, h);
        if (photo) {
          var W = photo.naturalWidth,
            H = photo.naturalHeight,
            sw = r[2] * W,
            sh = (sw * h) / w;
          x.drawImage(photo, r[0] * W, r[1] * H, sw, sh, a, b, w, h);
        }
        x.fillStyle = INK;
        x.font = f(500, 21);
        x.fillText(t, a, b + h + 28);
      }
      ph([0.12, 0.165, 0.7], 44, 236, 524, 218, 'Air movers drying the slab');
      ph([0, 0.1, 0.36], 44, 502, 254, 172, 'Wall opened at the base');
      ph([0.545, 0, 0.3], 314, 502, 254, 172, 'Plastic containment');
    },
    function (x) {
      head(x, 'Moisture readings');
      var X = 106,
        Y = 262,
        W = 440,
        H = 370,
        i;
      x.fillStyle = TINT;
      x.fillRect(X, Y, W, H);
      x.fillStyle = '#cfe2ec';
      x.fillRect(X, Y + H - 62, W, 62);
      x.fillStyle = '#fdfdfb';
      for (i = 1; i < 5; i++) x.fillRect(X + (W * i) / 5 - 1.5, Y, 3, H);
      x.fillStyle = INK;
      x.font = f(500, 21);
      x.textAlign = 'right';
      x.fillText('Wet', X - 12, Y + 34);
      x.fillText('Dry', X - 12, Y + H - 24);
      x.textAlign = 'center';
      for (i = 0; i < 5; i++) x.fillText(i ? i + 1 : 'Day 1', X + (W * (i + 0.5)) / 5, Y + H + 34);
      x.textAlign = 'left';
      [
        ['Carpet and pad', [0.13, 0.42, 0.74, 0.9], BLUE],
        ['Drywall', [0.2, 0.38, 0.6, 0.79, 0.92], '#5a93b5'],
        ['Oak floor', [0.07, 0.19, 0.37, 0.59, 0.87], INK],
      ].forEach(function (s, k) {
        x.strokeStyle = x.fillStyle = s[2];
        x.lineWidth = 4.5;
        x.lineJoin = x.lineCap = 'round';
        x.beginPath();
        s[1].forEach(function (v, i) {
          var a = X + (W * (i + 0.5)) / 5,
            b = Y + H * v;
          if (i) x.lineTo(a, b);
          else x.moveTo(a, b);
        });
        x.stroke();
        s[1].forEach(function (v, i) {
          x.beginPath();
          x.arc(X + (W * (i + 0.5)) / 5, Y + H * v, 7.5, 0, 7);
          x.fill();
        });
        var lx = 44 + [0, 204, 338][k];
        x.fillRect(lx, 700, 20, 7);
        x.fillStyle = INK;
        x.font = f(500, 20);
        x.fillText(s[0], lx + 28, 711);
      });
    },
    function (x) {
      head(x, 'Affected materials');
      x.fillStyle = QUIET;
      x.font = f(500, 20);
      x.textAlign = 'center';
      x.fillText('Dried', 408, 262);
      x.fillText('Removed', 514, 262);
      x.textAlign = 'left';
      [
        ['Carpet and pad', 1],
        ['Oak floor', 0],
        ['Drywall, lower part', 1],
        ['Drywall, upper part', 0],
        ['Baseboard', 1],
        ['Wall framing', 0],
      ].forEach(function (r, i) {
        var y = 284 + i * 70;
        x.fillStyle = i % 2 ? '#fdfdfb' : TINT;
        x.fillRect(44, y, 524, 70);
        x.fillStyle = INK;
        x.font = f(500, 25);
        x.fillText(r[0], 62, y + 44);
        [408, 514].forEach(function (c, k) {
          x.fillStyle = i % 2 ? TINT : '#fdfdfb';
          x.fillRect(c - 17, y + 18, 34, 34);
          if (k === r[1]) tick(x, c - 1 + ((i * 7) % 5) - 2, y + 37, 0.98 + ((i * 5) % 4) * 0.05);
        });
      });
    },
    function (x) {
      head(x, 'Contents inventory');
      x.fillStyle = QUIET;
      x.font = f(500, 20);
      [
        ['Item', 62],
        ['Room', 268],
        ['Status', 428],
      ].forEach(function (c) {
        x.fillText(c[0], c[1], 262);
      });
      [
        ['Area rug', 'Living room', 'Cleaned'],
        ['Armchair', 'Living room', 'Drying'],
        ['Bookcase', 'Hallway', 'Moved'],
        ['Boxes', 'Closet', 'Moved'],
        ['Floor lamp', 'Living room', 'No damage'],
        ['Side table', 'Hallway', 'Cleaned'],
      ].forEach(function (r, i) {
        var y = 284 + i * 70;
        x.fillStyle = i % 2 ? '#fdfdfb' : TINT;
        x.fillRect(44, y, 524, 70);
        x.fillStyle = INK;
        x.font = f(500, 23);
        x.fillText(r[0], 62, y + 43);
        x.fillStyle = '#555665';
        x.fillText(r[1], 268, y + 43);
        x.fillStyle = PEN;
        x.fillText(r[2], 428, y + 43);
      });
    },
    function (x) {
      head(x, 'Equipment and');
      x.fillText('progress', 42, 260);
      x.fillStyle = QUIET;
      x.font = f(500, 20);
      x.textAlign = 'center';
      for (var i = 0; i < 5; i++) x.fillText(i ? i + 1 : 'Day 1', 290 + i * 62, 316);
      x.textAlign = 'left';
      [
        ['Air movers', 5],
        ['Dehumidifier', 5],
        ['Readings taken', 5],
      ].forEach(function (r, k) {
        var y = 336 + k * 62;
        x.fillStyle = INK;
        x.font = f(500, 23);
        x.fillText(r[0], 44, y + 36);
        for (i = 0; i < 5; i++) {
          x.fillStyle = k < 2 ? BLUE : TINT;
          x.fillRect(262 + i * 62, y + 4, 56, 50);
          if (k > 1) tick(x, 288 + i * 62, y + 32, 0.95);
        }
      });
      ['Water extracted', 'Wet materials removed', 'Equipment picked up'].forEach(function (t, k) {
        var y = 566 + k * 50;
        x.fillStyle = TINT;
        x.fillRect(44, y - 25, 34, 34);
        tick(x, 60, y - 6, 1);
        x.fillStyle = INK;
        x.font = f(500, 23);
        x.fillText(t, 96, y);
      });
    },
  ];
  function draw() {
    PAGES.forEach(function (p, i) {
      var w = Math.round(L.sw * L.q),
        t = (T[i] = K.print(w, Math.round((w * 792) / 612), T[i] && T[i].t));
      t.x.scale(w / 612, w / 612);
      p(t.x);
      foot(t.x, i);
      t.up(true);
    });
  }

  // ───────── вещи ─────────
  function box(s, b, st, warp, c) {
    return new K.Geo().box(c || [0, 0, 0], s, b, st, warp).mesh();
  }
  function layout() {
    var W = S.W,
      H = S.H,
      c = cv.getBoundingClientRect(),
      r = stage.getBoundingClientRect(),
      key = [W, H, r.width, r.height, r.left - c.left, r.top - c.top].map(Math.round).join();
    if (key === (L && L.key)) return;
    var ph = r.width < 560,
      sw = ph ? min(r.width - 34, 420) : min(r.width - 120, (r.height - 130) / 1.294, 446),
      sh = (sw * 792) / 612,
      z = sw / 446,
      cx = r.left - c.left + r.width / 2 - W / 2;
    L = {
      key: key,
      W: W,
      H: H,
      ph: ph,
      sw: sw,
      sh: sh,
      z: z,
      a: ph ? -0.018 : -0.045,
      q: min(2, window.devicePixelRatio || 1) * 1.05,
    };
    L.x = cx - (ph ? 0 : 34 * z);
    L.y = H / 2 - (r.top - c.top + r.height / 2) - 8 * z;
    L.top = sh / 2 - 6 * z;
    L.bz = 13;
    L.bt = 7;
    L.clip = L.top - 40 * z;
    L.edge = sh / 2 + 34 * z;
    L.pl = 286 * z;
    L.px = L.x + sw / 2 + (ph ? -30 : 74) * z;
    L.py = L.y - sh * 0.12;
    L.pa = -0.16;
    Object.keys(M).forEach(function (k) {
      K.free(M[k]);
    });
    M = {};
    M.board = box([sw + 34 * z, sh + 62 * z, L.bt], 3, 3);
    M.page = new K.Geo()
      .grid(8, 150, function (u, v) {
        var s = v * sh - (L.top - L.clip);
        return [
          [(u - 0.5) * sw, s, 0],
          [0, 0, 1],
          [u, v],
        ];
      })
      .mesh();
    // зажим: пластина, прижимной валик, изогнутый рычаг, заклёпки
    var cw = sw * 0.47;
    L.cw = cw;
    M.plate = box([cw, 50 * z, 3], 1.4, 3);
    M.lever = new K.Geo()
      .grid(4, 26, function (u, v) {
        var y = lerp(-13, 38, v),
          q = v,
          zz = 7 + 13 * sin(min(1, q * 1.35) * PI * 0.62) - 9 * q * q,
          dz =
            (7 + 13 * sin(min(1, (q + 0.01) * 1.35) * PI * 0.62) - 9 * (q + 0.01) * (q + 0.01) - zz) /
            0.01 /
            51,
          l = Math.sqrt(1 + dz * dz),
          hw = cw * (0.4 - 0.1 * ss(0.55, 1, q));
        return [
          [(u - 0.5) * 2 * hw, y * z, zz * z],
          [0, -dz / l, 1 / l],
          [0, 0],
        ];
      })
      .mesh();
    M.roll = new K.Geo()
      .tube(
        [
          [-cw / 2, 0, 0],
          [-cw * 0.2, 0, 0],
          [cw * 0.2, 0, 0],
          [cw / 2, 0, 0],
        ],
        5.4 * z,
        18,
      )
      .mesh();
    M.lip = new K.Geo()
      .tube(
        [
          [-cw * 0.3, 0, 0],
          [0, 0, 0],
          [cw * 0.3, 0, 0],
        ],
        2.6 * z,
        12,
      )
      .mesh();
    M.riv = new K.Geo()
      .tube(
        [
          [0, 0, 0],
          [0, 0.01, 2.2 * z],
          [0, 0.02, 3 * z],
        ],
        function (t) {
          return (6 - 2.4 * t * t) * z;
        },
        18,
      )
      .mesh();
    var P = [],
      i,
      R = 8.4 * z;
    for (i = 0; i <= 40; i++) P.push([0, -L.pl / 2 + (L.pl * i) / 40, 0]);
    M.pen = new K.Geo()
      .tube(
        P,
        function (t) {
          return (
            R *
            (t < 0.13
              ? lerp(0.2, 0.86, Math.pow(t / 0.13, 0.8))
              : t > 0.97
                ? 0.86
                : 0.86 + 0.14 * ss(0.13, 0.4, t))
          );
        },
        24,
      )
      .mesh();
    M.ring = new K.Geo()
      .tube(
        [
          [0, -2.5 * z, 0],
          [0, 0, 0],
          [0, 2.5 * z, 0],
        ],
        R * 1.05,
        24,
      )
      .mesh();
    M.tip = new K.Geo()
      .tube(
        [
          [0, -L.pl * 0.525, 0],
          [0, -L.pl * 0.5, 0],
          [0, -L.pl * 0.43, 0],
        ],
        function (t) {
          return R * lerp(0.12, 0.66, t);
        },
        20,
      )
      .mesh();
    M.but = new K.Geo()
      .tube(
        [
          [0, L.pl * 0.49, 0],
          [0, L.pl * 0.52, 0],
          [0, L.pl * 0.545, 0],
        ],
        R * 0.5,
        18,
      )
      .mesh();
    M.pclip = box([4.6 * z, L.pl * 0.27, 2.2 * z], 1, 3, null, [0, L.pl * 0.345, R * 1.32]);
    draw();
  }
  function page(i, o, base) {
    var u = U[i].x,
      z = L.z,
      H = L.sh - (L.top - L.clip),
      top = L.edge - L.clip,
      h = i === cur && !held ? LIFT.x * (i < N - 1 ? 1 : 0) : 0,
      v = max(u, 0.055 * h),
      arc = sin(clamp(v, 0, 1) * PI),
      k = clamp(v, 0, 1),
      done = ss(0.72, 1, k),
      z0 = L.bz + L.bt + 1 + (N - i) * 0.9,
      r = lerp(lerp(20, 50, ss(0, 0.35, k)), 17, done) * z,
      un = 2 + i * 1.1,
      r2 = lerp(46 * z, (z0 + 2 * r - un) / 2, done);
    o.push({
      mesh: M.page,
      m: K.mul(base, place(0, L.clip, z0, 0)),
      g: 2,
      f: [
        lerp(H, 6 * z, k) - (u <= 0 ? h * 10 * z : 0),
        PI * ss(0, 0.26, k) * (u <= 0 ? 0.5 : 1) + (u <= 0 && h ? 0.5 * h : 0),
        PI * ss(0.35, 0.7, k),
        (0.3 * arc + (u <= 0 ? 0.42 * h : 0)) * (1 - done),
      ],
      f2: [r, r2, top, L.sw],
      k: 5,
      tex: T[i].t,
      noShadow: k > 0.995 && i < cur - 1,
    });
  }
  function list() {
    var o = [],
      z = L.z,
      inn = IN.x,
      bx = L.x,
      by = L.y - (1 - inn) * 46,
      base = place(bx, by, (1 - inn) * 60, L.a + (1 - inn) * 0.05),
      i,
      steel = [0.74, 0.76, 0.78],
      T0 = L.bz + L.bt + 1 + N * 0.9;
    function st(m, x, y, zz, a, q) {
      q = q || {};
      q.mesh = M[m];
      q.m = K.mul(base, place(x, y, zz, a || 0, q.tx || 0));
      q.c = q.c || steel;
      q.met = q.met == null ? 1 : q.met;
      q.ro = q.ro || 0.26;
      o.push(q);
    }
    var y0 = L.clip + 26 * z;
    st('plate', 0, y0 + 10 * z, T0 + 1.6, 0, { k: 6, ro: 0.3 });
    st('lever', 0, y0, T0 + 1, 0, { ro: 0.22 });
    st('roll', 0, L.clip + 9 * z, T0 + 5 * z, 0, { ro: 0.2 });
    st('lip', 0, y0 - 13 * z, T0 + 8.5 * z, 0, { ro: 0.2 });
    [-1, 1].forEach(function (s) {
      st('riv', s * L.cw * 0.44, y0 + 18 * z, T0 + 3, 0, { ro: 0.24 });
    });
    if (!L.ph) {
      var pr = PEN_R.x,
        R = 8.4 * z,
        pb = K.mul(
          place(
            L.px + pr * 22 * z * cos(L.pa),
            L.py + (1 - inn) * -30 + pr * 22 * z * sin(L.pa),
            R + 0.5 + (1 - inn) * 30,
            L.pa,
          ),
          place(0, 0, 0, 0, 0, (pr * 22) / 8.4 + 0.5),
        );
      [
        ['pen', [0.012, 0.075, 0.165], 0, 0.3],
        ['tip', steel, 1, 0.24],
        ['but', steel, 1, 0.24],
        ['pclip', steel, 1, 0.26],
      ].forEach(function (p) {
        o.push({ mesh: M[p[0]], m: pb, c: p[1], met: p[2], ro: p[3] });
      });
      o.push({ mesh: M.ring, m: K.mul(pb, place(0, L.pl * 0.03, 0, 0)), c: steel, met: 1, ro: 0.24 });
    }
    for (i = 0; i < N; i++)
      if ((i >= cur - 2 && i <= cur + 1) || (U[i].x > 0.001 && U[i].x < 0.999) || (i && U[i - 1].x > 0.001))
        page(i, o, base);
    o.push({
      mesh: M.board,
      m: K.mul(base, place(0, L.top - L.sh / 2 + 8 * z, L.bz + L.bt / 2, 0)),
      k: 6,
      c: [0.66, 0.69, 0.72],
      met: 1,
      ro: 0.42,
    });
    return o;
  }
  function step(dt) {
    var m = !!held;
    if (S.seen) go(IN, 1);
    [IN, LIFT, PEN_R].concat(U).forEach(function (s) {
      if (s.step(dt)) m = true;
    });
    return m;
  }
  S = K.scene({
    name: 'insurer',
    sec: sec,
    cv: cv,
    watch: [stage],
    build: function () {
      var a = new Image(),
        b = new Image();
      a.onload = function () {
        var c = document.createElement('canvas'),
          x = c.getContext('2d');
        c.width = 400;
        c.height = Math.round((400 * a.height) / a.width);
        x.drawImage(a, 0, 0, c.width, c.height);
        mark = c;
        if (L) {
          draw();
          S.wake();
        }
      };
      b.onload = function () {
        photo = b;
        if (L) {
          draw();
          S.wake();
        }
      };
      a.src = 'img/encore-logo-1.svg';
      b.src = 'img/drying.jpg';
    },
    layout: layout,
    ready: function () {
      sec.classList.add('is-live');
      dom();
      open(0);
    },
    step: step,
    list: list,
    fail: function () {
      sec.classList.remove('is-live');
      sec.classList.add('is-flat');
      lede.innerHTML = orig;
    },
  });
  new IntersectionObserver(
    function (es, ob) {
      if (es[0].isIntersecting) {
        S.seen = true;
        ob.disconnect();
        S.wake();
      }
    },
    { threshold: 0.25 },
  ).observe(stage);
})();
