/* #cost: одно пятно воды на трёх материалах. Корпус рулетки едет вправо и открывает дни, каждый материал сохнет со своей скоростью.
   Кнопки списка меняют картину: грязная вода, выборочный демонтаж, ремонт после. */
(function () {
  'use strict';
  var K = window.Desk,
    sec = document.getElementById('cost');
  if (!sec) return;
  var q = function (s) {
      return sec.querySelector(s);
    },
    cv = q('.cost__cv'),
    stage = q('.cost__stage'),
    tz = q('.cost__tape'),
    notes = [].slice.call(sec.querySelectorAll('.cost__notes p')),
    lis = [].slice.call(sec.querySelectorAll('.cost__keys li')),
    tl = q('.tl');
  if (!K || !K.ok || !cv.getContext) {
    sec.classList.add('is-flat');
    return;
  }
  var clamp = K.clamp,
    ss = K.ss,
    lerp = K.lerp,
    place = K.place,
    calm = K.calm,
    abs = Math.abs,
    min = Math.min,
    max = Math.max;
  var FAM = getComputedStyle(document.body).fontFamily || 'sans-serif',
    INK = '#1c1e37',
    BLUE = '#0a4e7b';

  // ───────── состояние ─────────
  var P = new K.Sp(150, 22, 1),
    MU = new K.Sp(18, 8.2, 0),
    CUT = new K.Sp(24, 9.8, 0),
    REP = new K.Sp(17, 8.4, 0),
    LIFT = [0, 1, 2].map(function () {
      return new K.Sp(190, 20, 0);
    }),
    WOB = 0,
    wobT = 0;
  var on = { murk: false, cut: false },
    held = false,
    touched = false,
    hover = -1,
    born = 0,
    S,
    L = null,
    M = {},
    T = {},
    logo = null;
  function go(sp, t) {
    sp.t = t;
    if (calm) {
      sp.x = t;
      sp.v = 0;
    }
  }
  var ENDS = { rug: 3.5, oak: 5, dry: 4.1 },
    SLOW = { rug: 0.7, oak: 0, dry: 0.7 },
    FAST = { rug: 0.4, oak: 0.8, dry: 0.9 };
  function left(k) {
    var e = ENDS[k] + SLOW[k] * MU.x - FAST[k] * CUT.x;
    return clamp((e - P.x) / (e - 1), 0, 1);
  }
  function wetOf(k) {
    var a = left(k),
      R = L.R0 * (0.3 + 0.7 * Math.sqrt(a));
    return [L.wx, L.wy, R, ss(0, 0.24, a) * (0.52 + 0.48 * a)];
  }

  // ───────── кнопки, метки, ползунок ─────────
  var NAMES = ['Carpet and pad', 'Oak floor', 'Drywall'],
    KEYS = ['rug', 'oak', 'dry'],
    btn = [],
    mats = [],
    grab;
  function dom() {
    lis.forEach(function (li, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = li.textContent;
      b.setAttribute('aria-pressed', 'false');
      li.textContent = '';
      li.appendChild(b);
      btn.push(b);
      b.addEventListener('click', function () {
        press(i);
      });
    });
    NAMES.forEach(function (n) {
      var p = document.createElement('p'),
        b = document.createElement('b'),
        s = document.createElement('span');
      p.className = 'cost__mat';
      b.textContent = n;
      p.appendChild(b);
      p.appendChild(s);
      stage.appendChild(p);
      mats.push({ p: p, s: s, v: '' });
    });
    grab = document.createElement('div');
    grab.className = 'cost__grab';
    grab.tabIndex = 0;
    grab.setAttribute('role', 'slider');
    grab.setAttribute('aria-label', 'Drying time');
    grab.setAttribute('aria-valuemin', 1);
    grab.setAttribute('aria-valuemax', 6);
    tz.appendChild(grab);
    tl.removeAttribute('role');
    tl.removeAttribute('aria-label');
    var gx = 0;
    function mv(e) {
      if (!held) return;
      set(pAt(e.clientX - gx), true);
    }
    function up() {
      if (!held) return;
      held = false;
      grab.classList.remove('is-held');
      set(Math.round(P.t));
      window.removeEventListener('pointermove', mv);
    }
    tz.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      touched = true;
      var r = tz.getBoundingClientRect(),
        c = r.left + L.tx0 + mouth(P.x);
      if (e.target !== grab) {
        if (e.clientX < r.left + L.tx0 - 8) return;
        set(pAt(e.clientX - L.cw * 0.5));
        gx = L.cw * 0.5;
        if (e.pointerType !== 'mouse') return;
      } else gx = e.clientX - c;
      held = true;
      grab.classList.add('is-held');
      try {
        tz.setPointerCapture(e.pointerId);
      } catch (x) {}
      window.addEventListener('pointermove', mv);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) {
      tz.addEventListener(n, up);
    });
    window.addEventListener('pointerup', up);
    grab.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 1, PageDown: -1 }[e.key],
        t = Math.round(P.t);
      if (d) t += d;
      else if (e.key === 'Home') t = 1;
      else if (e.key === 'End') t = 6;
      else return;
      e.preventDefault();
      touched = true;
      set(clamp(t, 1, 6));
    });
    stage.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      look(at(e));
    });
    stage.addEventListener('pointerleave', function () {
      look(-1);
    });
    stage.addEventListener('click', function (e) {
      var i = at(e);
      if (i === 0 || i === 2) press(1);
      else if (i === 1) {
        LIFT[1].v -= 260;
        S.wake();
      }
    });
  }
  function at(e) {
    var r = cv.getBoundingClientRect(),
      x = e.clientX - r.left - L.W / 2,
      y = L.H / 2 - (e.clientY - r.top),
      k = -1;
    L.t.forEach(function (b, i) {
      if (abs(x - b.x) < b.w / 2 && abs(y - b.y) < b.h / 2) k = i;
    });
    return k;
  }
  function look(i) {
    if (i === hover) return;
    hover = i;
    stage.style.cursor = i === 0 || i === 2 ? 'pointer' : '';
    LIFT.forEach(function (s, k) {
      go(s, k === i ? 1 : 0);
    });
    S.wake();
  }
  function mouth(p) {
    return p <= 5 ? L.u * p + L.lip : L.u * 5 + L.lip + (p - 5) * L.after;
  }
  function pAt(cx) {
    var x = cx - tz.getBoundingClientRect().left - L.tx0 - L.lip,
      p = x / L.u;
    if (p > 5) p = 5 + (x - 5 * L.u) / L.after;
    return clamp(p, 1, 6);
  }
  function set(p) {
    go(P, p);
    if (p > 5.45) go(REP, on.cut ? 1 : 0);
    else go(REP, 0);
    show();
    S.wake();
  }
  function press(i) {
    touched = true;
    if (i === 0) {
      on.murk = !on.murk;
      go(MU, on.murk ? 1 : 0);
    }
    if (i === 1) {
      on.cut = !on.cut;
      go(CUT, on.cut ? 1 : 0);
      if (!on.cut) go(REP, 0);
      else if (P.t > 5.45) set(5);
    }
    if (i === 2) {
      if (P.t > 5.45) set(5);
      else {
        if (!on.cut) {
          on.cut = true;
          go(CUT, 1);
        }
        set(6);
      }
    }
    show();
    S.wake();
  }
  function show() {
    var d = Math.round(P.t),
      a = P.t > 5.45;
    btn[0].setAttribute('aria-pressed', on.murk);
    btn[1].setAttribute('aria-pressed', on.cut);
    btn[2].setAttribute('aria-pressed', a);
    grab.setAttribute('aria-valuenow', d);
    grab.setAttribute('aria-valuetext', a ? 'After drying' : 'Day ' + d);
    notes[0].classList.toggle('is-on', !a);
    notes[1].classList.toggle('is-on', a);
  }
  function words() {
    KEYS.forEach(function (k, i) {
      var a = left(k),
        back = REP.x > 0.6,
        dirty = MU.x > 0.5 && !(P.x > 5.5),
        s = a > 0.62 ? 'Wet' : a > 0 ? 'Drying' : dirty ? 'Dry, needs cleaning' : 'Dry';
      if (i !== 1 && CUT.x > 0.5)
        s = back ? (i ? 'New piece in' : 'Back in place') : i ? 'Wet part cut out' : 'Rolled back';
      if (mats[i].v !== s) {
        mats[i].v = s;
        mats[i].s.textContent = s;
      }
    });
  }

  // ───────── печать на ленте ─────────
  function drawTape() {
    var k = 2,
      W = Math.round(L.len * k),
      H = Math.round(L.th * k),
      t = (T.tape = K.print(W, H, T.tape && T.tape.t)),
      x = t.x,
      u = L.u * k,
      i,
      j,
      big = Math.round(H * 0.46),
      small = L.th < 60;
    x.fillStyle = '#f3c62c';
    x.fillRect(0, 0, W, H);
    x.fillStyle = INK;
    for (i = 0; i < 5 * 8; i++) {
      j = i % 8;
      var h = j === 0 ? 0 : j === 4 ? 0.26 : j % 2 ? 0.11 : 0.17;
      if (h) {
        x.fillRect((i * u) / 8 - 1.2, 0, 2.4, H * h);
      }
    }
    x.textBaseline = 'alphabetic';
    for (i = 1; i <= 5; i++) {
      x.font = '700 ' + big + 'px ' + FAM;
      x.textAlign = 'right';
      x.fillText(i, i * u - H * 0.09, H * 0.66);
      x.fillRect(i * u - 1.8, 0, 3.6, H);
      if (i === 1 && !small) {
        var w = x.measureText('1').width;
        x.font = '600 ' + Math.round(big * 0.5) + 'px ' + FAM;
        x.fillText('Day', i * u - H * 0.17 - w, H * 0.66);
      }
    }
    x.fillStyle = BLUE;
    x.fillRect(0, H * 0.8, u * 3, H * 0.2);
    for (i = 0; i < (2 * u) / (H * 0.13); i++) {
      var x0 = u * 3 + i * H * 0.13;
      x.beginPath();
      x.moveTo(x0, H);
      x.lineTo(x0 + H * 0.12, H * 0.8);
      x.lineTo(x0 + H * 0.19, H * 0.8);
      x.lineTo(x0 + H * 0.07, H);
      x.fill();
    }
    x.fillStyle = '#f3c62c';
    x.fillRect(u * 5 - 1.8 + 3.6, H * 0.79, u, H * 0.21);
    x.fillStyle = INK;
    x.fillRect(u * 5 - 1.8, 0, 3.6, H);
    if (!small) {
      x.fillStyle = '#fff';
      x.textAlign = 'left';
      x.font = '600 ' + Math.round(H * 0.135) + 'px ' + FAM;
      x.fillText('Active drying', H * 0.3, H * 0.945);
    }
    x.fillStyle = INK;
    x.textAlign = 'left';
    if (small) {
      x.font = '700 ' + Math.round(H * 0.3) + 'px ' + FAM;
      x.fillText('After', u * 5 + H * 0.17, H * 0.42);
      x.fillText('drying', u * 5 + H * 0.17, H * 0.74);
    } else {
      x.font = '700 ' + Math.round(H * 0.31) + 'px ' + FAM;
      x.fillText('After drying', u * 5 + H * 0.2, H * 0.5);
      x.font = '500 ' + Math.round(H * 0.2) + 'px ' + FAM;
      x.fillText('Repairs', u * 5 + H * 0.2, H * 0.78);
    }
    t.up(true);
  }
  function drawLogo() {
    var t = (T.logo = K.print(512, 192, T.logo && T.logo.t)),
      x = t.x;
    if (logo) {
      var r = logo.width / logo.height,
        w = min(500, 184 * r),
        h = w / r;
      x.drawImage(logo, (512 - w) / 2, (192 - h) / 2, w, h);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 512, 192);
    }
    t.up(true);
  }

  // ───────── вещи ─────────
  function rug(w, h, th) {
    var N = 170;
    function face(o, z, t) {
      return new K.Geo().grid(N, 2, function (u, v) {
        return [
          [(u - 0.5) * w, (v - 0.5) * h, o],
          [0, 0, z],
          [t, 0],
        ];
      });
    }
    var g = face(th / 2, 1, 1),
      b = face(-th / 2, -1, 0);
    function add(a) {
      var n = g.n;
      g.v = g.v.concat(a.v);
      a.i.forEach(function (i) {
        g.i.push(i + n);
      });
      g.n += a.n;
    }
    add(b);
    [-1, 1].forEach(function (s) {
      add(
        new K.Geo().grid(N, 1, function (u, v) {
          return [
            [(u - 0.5) * w, (s * h) / 2, (v - 0.5) * th],
            [0, s, 0],
            [v, 0],
          ];
        }),
      );
      add(
        new K.Geo().grid(1, 1, function (u, v) {
          return [
            [(s * w) / 2, (u - 0.5) * h, (v - 0.5) * th],
            [s, 0, 0],
            [v, 0],
          ];
        }),
      );
    });
    return g.mesh();
  }
  function box(s, b, st, warp) {
    return new K.Geo().box([0, 0, 0], s, b, st, warp).mesh();
  }
  function layout() {
    var W = S.W,
      H = S.H,
      c = cv.getBoundingClientRect(),
      r = stage.getBoundingClientRect(),
      t = tz.getBoundingClientRect(),
      key = [W, H, r.width, r.height, r.top - c.top, t.width, t.top - c.top].map(Math.round).join();
    if (key === (L && L.key)) return;
    var ph = r.width < 560,
      g = ph ? 5 : 9,
      lab = ph ? 58 : 60,
      sw = r.width,
      sh = r.height - lab,
      x0 = r.left - c.left - W / 2,
      yT = H / 2 - (r.top - c.top),
      fr = ph ? [0.335, 0.33, 0.335] : [0.325, 0.365, 0.31],
      hh = [0.9, 1, 0.93],
      dy = [-0.05, 0, 0.035],
      x = x0,
      tt = [];
    fr.forEach(function (f, i) {
      var w = (sw - 2 * g) * f,
        h = sh * hh[i];
      tt.push({ x: x + w / 2, y: yT - sh / 2 + dy[i] * sh, w: w, h: h });
      x += w + g;
    });
    L = { key: key, W: W, H: H, t: tt, ph: ph, k: ph ? 0.62 : 1 };
    L.as = ph ? [0.86, 1.02, 0.6] : [0.82, 1.08, min(1.15, sw / 740)];
    L.R0 = ph ? 236 : 236;
    L.wx = tt[1].x - sw * 0.025;
    L.wy = tt[1].y - sh * 0.07;
    // рулетка
    var cw = clamp(t.width * 0.135, 82, 168);
    L.cw = cw;
    L.ch = cw * 0.64;
    L.th = clamp(cw * 0.5, 44, 82);
    L.tx0 = ph ? 2 : 6;
    L.lip = ph ? 5 : 12;
    var len = t.width - L.tx0 - L.lip - cw * (ph ? 0.86 : 1);
    L.u = len / 6.75;
    L.after = L.u * 1.75;
    L.len = L.u * 6.75 + 90;
    L.hx = t.left - c.left - W / 2 + L.tx0;
    L.ty = H / 2 - (t.top - c.top + t.height * 0.44);
    // образцы
    Object.keys(M).forEach(function (k) {
      K.free(M[k]);
    });
    M = {};
    var a = tt[0],
      o = tt[1],
      d = tt[2],
      z = L.k,
      i;
    M.rug = rug(a.w, a.h, 9 * z);
    M.pad = box([a.w - 5, a.h - 5, 9 * z], 2, 2);
    var rows = ph ? 7 : 6,
      rh = o.h / rows,
      seed = [0.62, 0.3, 0.74, 0.46, 0.2, 0.66, 0.38],
      tone = [1.02, 0.92, 1.1, 0.98, 1.06, 0.9, 1.04];
    L.pl = [];
    for (i = 0; i < rows; i++) {
      var y = o.y + o.h / 2 - rh * (i + 0.5),
        cut = o.w * seed[i];
      [
        [0, cut],
        [cut, o.w],
      ].forEach(function (s, j) {
        var w = s[1] - s[0],
          n = 'p' + i + j;
        M[n] = box([w - 0.9, rh - 0.9, 15 * z], 1.5, 2);
        L.pl.push({
          m: n,
          x: o.x - o.w / 2 + (s[0] + s[1]) / 2,
          y: y,
          c: tone[(i * 2 + j * 3) % 7],
          sd: (i * 0.137 + j * 0.41 + 0.05) % 1,
        });
      });
    }
    var cutY = 0.46;
    L.dt = 12 * z;
    L.sz = 17 * z;
    L.dh = [d.h * cutY, d.h * (1 - cutY)];
    M.top = box([d.w, L.dh[0] - 1.2, L.dt], 0.8, 1);
    M.low = box([d.w, L.dh[1] - 1.2, L.dt], 0.8, 1);
    M.stud = box([ph ? 17 : 34, d.h - 8, L.sz], 1.4, 2);
    M.mud = box([d.w - 1, ph ? 13 : 24, 1.6], 0.5, 1);
    // корпус
    var C = L.cw,
      D = L.ch,
      Z = C * 0.46;
    function dee(p) {
      var k = p[0] / (C / 2);
      return [p[0], p[1] * (1 - 0.1 * max(0, k) * max(0, k) - 0.05 * k * k), p[2]];
    }
    M.body = box([C, D, Z], C * 0.15, 6, dee);
    M.foot = box([C * 1.035, D * 1.05, Z * 0.36], C * 0.06, 4, dee);
    M.grip = box([C * 0.46, D * 0.1, Z * 0.72], C * 0.03, 3);
    M.lock = box([C * 0.17, D * 0.34, C * 0.055], C * 0.02, 3);
    M.rib = box([C * 0.018, D * 0.26, C * 0.02], C * 0.008, 2);
    M.lipb = box([C * 0.06, L.th * 1.12, Z * 0.3], C * 0.015, 3);
    M.hook = box([L.th * 0.12, L.th * 0.94, 10 * z], 1, 2);
    M.hook2 = box([L.th * 0.44, L.th * 0.52, 1.6], 0.7, 2);
    M.rivet = box([5.2 * z, 5.2 * z, 2], 1, 3);
    L.Z = Z;
    M.tape =
      M.tape ||
      new K.Geo()
        .grid(240, 8, function (u, v) {
          return [
            [u, v - 0.5, 0],
            [0, 0, 1],
            [0, 0],
          ];
        })
        .mesh();
    drawTape();
    mats.forEach(function (m, i) {
      var b = tt[i];
      m.p.style.left = (b.x - b.w / 2 - x0 + (ph ? 1 : 2)).toFixed(1) + 'px';
      m.p.style.top = (yT - (b.y - b.h / 2) + (ph ? 11 : 14)).toFixed(1) + 'px';
      m.p.style.width = (b.w + g - 4).toFixed(1) + 'px';
    });
    grab.style.width = (C * 1.06).toFixed(1) + 'px';
    grab.style.height = Math.max(48, D * 1.12).toFixed(1) + 'px';
    L.gy = t.height * 0.44 - Math.max(48, D * 1.12) / 2;
    show();
  }
  function wide(m, k) {
    m[0] *= k;
    m[1] *= k;
    m[2] *= k;
    return m;
  }
  function list() {
    var o = [],
      a = L.t[0],
      d = L.t[2],
      z = L.k,
      i,
      cut = CUT.x,
      r = REP.x,
      mu = MU.x * (1 - ss(5.1, 5.9, P.x)),
      as = L.as,
      k2 = [0, 0, 0, L.R0],
      rot = [-0.012, 0.004, 0.014];
    function add(m, mt, q) {
      q.mesh = M[m];
      q.m = mt;
      o.push(q);
      return q;
    }
    // ковёр и подложка
    var wr = wetOf('rug'),
      l0 = LIFT[0].x,
      roll = ss(0, 1, cut) * (1 - ss(0.1, 0.95, r)),
      off = [a.x, a.y],
      th = 9 * z;
    add('pad', place(a.x, a.y, th / 2, rot[0]), {
      k: 7,
      off: off,
      wet: [wr[0], wr[1], wr[2] * 0.94, wr[3] * 0.9],
      as: as,
      murk: mu * 0.8,
      k2: k2,
    });
    add('rug', place(a.x, a.y, l0 * 3 * z, rot[0]), {
      g: 3,
      f: [a.w * (1 - 0.66 * roll) - l0 * 5 * z * (1 - roll), a.w, th * 1.35, 9 * z],
      f2: [th * 1.55, 0, 0, 0],
      k: 2,
      off: off,
      wet: wr,
      as: as,
      murk: mu,
      k2: k2,
      c: [1, 1, 1],
    });
    // дубовые доски
    var wo = wetOf('oak'),
      l1 = LIFT[1].x;
    L.pl.forEach(function (p, i) {
      add(p.m, place(p.x, p.y, 7.5 * z + max(-3, l1 * (3 + ((i * 37) % 5)) * 0.8) * z, 0), {
        k: 1,
        c: [1.16 * p.c, 1.14 * p.c, 1.1 * p.c],
        sd: p.sd,
        off: [p.x, p.y],
        wet: wo,
        as: as,
        murk: mu,
        k2: k2,
      });
    });
    // гипсокартон на стойках
    var wd = wetOf('dry'),
      l2 = LIFT[2].x,
      zt = L.sz + L.dt / 2,
      paint = [0.6, 0.575, 0.5],
      kk = [L.ph ? 0.5 : 0.7, L.dt, 0, L.R0],
      yl = d.y - d.h / 2 + L.dh[1] / 2,
      yu = d.y + d.h / 2 - L.dh[0] / 2;
    [-1, 1].forEach(function (s, i) {
      add('stud', wide(place(d.x + s * d.w * 0.31, d.y, L.sz / 2, rot[2] * 0 + Math.PI), 1), {
        k: 9,
        sd: 0.2 + i * 0.37,
        off: [d.x + s * d.w * 0.31, d.y],
        wet: [wd[0], wd[1], wd[2] * 0.9, wd[3] * 0.8],
        as: as,
        murk: mu * 0.7,
        k2: k2,
      });
    });
    add('top', place(d.x, yu, zt, 0), { k: 3, c: paint, off: [d.x, yu], wet: wd, as: as, murk: mu, k2: kk });
    var c1 = ss(0, 0.45, cut),
      c2 = ss(0.18, 1, cut),
      ex = ss(0.02, 0.5, r),
      away = L.W / 2 - d.x + d.w * 0.75;
    if (ex < 1)
      add(
        'low',
        place(
          lerp(d.x, d.x + d.w * 0.05, c2) + ex * away,
          lerp(yl, d.y + d.h * 0.16, c2) + ex * 26,
          zt + (c1 * (L.dt + 3) + Math.sin(c2 * Math.PI) * 46 + (cut < 0.02 ? l2 * 5 : 0)) * 1 + ex * 14,
          lerp(0, -0.1, c2) - ex * 0.1,
          0,
          l2 * 0.012 * (1 - c1),
        ),
        {
          k: 3,
          c: paint,
          off: [d.x, yl],
          wet: [wd[0], wd[1], max(wd[2], L.R0 * cut), max(wd[3], cut * 0.9)],
          as: as,
          murk: MU.x,
          k2: kk,
        },
      );
    var inn = ss(0.34, 0.84, r),
      dn = ss(0.62, 0.98, r);
    if (inn > 0) {
      add('low', place(d.x + (1 - inn) * away, yl, zt + (1 - dn) * 42, (1 - inn) * 0.16), {
        k: 3,
        c: [0.8, 0.8, 0.785],
        k2: [0.3, L.dt, 0, 0],
      });
      var mw = ss(0.9, 1, r);
      if (mw > 0.01)
        add(
          'mud',
          wide(place(d.x - ((d.w - 1) * (1 - mw)) / 2, yl + L.dh[1] / 2, zt + L.dt / 2 + 0.3, 0), mw),
          { c: [0.9, 0.9, 0.885], ro: 0.85 },
        );
    }
    // рулетка
    var m = L.hx + mouth(P.x),
      C = L.cw,
      yaw = clamp(P.v * 0.0045, -0.05, 0.05),
      lift = L.Z * 0.16,
      cx = m + C * 0.5,
      ty = L.ty;
    add('tape', place(0, ty, 0, 0), {
      g: 1,
      k: 4,
      tex: T.tape.t,
      f: [L.hx, m, L.th, L.ph ? 2.6 : 4.4],
      f2: [L.hx, L.len, lift, WOB * Math.sin(wobT * 30)],
    });
    add('hook', place(L.hx - L.th * 0.03, ty, 5 * z, 0), { k: 6, c: [0.72, 0.74, 0.76], met: 1, ro: 0.3 });
    add('hook2', place(L.hx + L.th * 0.17, ty, 3.2 * z, 0), { k: 6, c: [0.72, 0.74, 0.76], met: 1, ro: 0.3 });
    [-1, 1].forEach(function (s) {
      add('rivet', place(L.hx + L.th * 0.24, ty + s * L.th * 0.13, 4.6 * z, 0), {
        c: [0.75, 0.76, 0.78],
        met: 1,
        ro: 0.28,
      });
    });
    var base = place(cx, ty, 0, yaw),
      Z = L.Z,
      dark = [0.022, 0.028, 0.045],
      bl = [0.01, 0.112, 0.245];
    function part(n, x, y, zz, q, a) {
      add(n, K.mul(base, place(x, y, zz, a || 0)), q);
    }
    part('body', 0, 0, Z * 0.5 + 2, {
      k: 8,
      c: bl,
      ro: 0.36,
      tex: T.logo.t,
      k2: [C * 0.115, 0, C * 0.56, (C * 0.56 * 192) / 512],
    });
    part('foot', 0, 0, Z * 0.19, { k: 8, c: dark, ro: 0.72 });
    [-1, 1].forEach(function (s) {
      part('grip', C * 0.06, s * L.ch * 0.475, Z * 0.44, { k: 8, c: dark, ro: 0.72 });
    });
    part('lipb', -C * 0.47, 0, Z * 0.26, { k: 8, c: dark, ro: 0.6 });
    part('lock', -C * 0.31, 0, Z + 1, { k: 8, c: dark, ro: 0.6 });
    for (i = -1; i <= 1; i++)
      part('rib', -C * 0.31 + i * C * 0.042, 0, Z + C * 0.03, { k: 8, c: [0.035, 0.042, 0.062], ro: 0.5 });
    return o;
  }
  function step(dt, t) {
    if (!born) {
      born = t;
      if (calm) {
        P.x = P.t = 3;
        show();
      }
    }
    if (!touched && !calm) {
      var e = ss(0.5, 2.3, t - born);
      P.t = 1 + 2 * e;
      if (e === 1) touched = true;
      if (e === 0 || e === 1) show();
    }
    var go2 = !touched && !calm,
      v0 = P.v;
    [P, MU, CUT, REP].concat(LIFT).forEach(function (s) {
      if (s.step(dt)) go2 = true;
    });
    WOB = max(WOB * Math.exp(-dt * 5.2), min(7, abs(P.v - v0) * 0.55) * L.k);
    wobT += dt;
    if (WOB > 0.05) go2 = true;
    else WOB = 0;
    words();
    grab.style.transform =
      'translate(' + (L.tx0 + mouth(P.x) - L.cw * 0.03).toFixed(1) + 'px,' + L.gy.toFixed(1) + 'px)';
    return go2 || held;
  }
  dom();
  S = K.scene({
    name: 'cost',
    sec: sec,
    cv: cv,
    watch: [stage, tz],
    build: function () {
      drawLogo();
      var im = new Image();
      im.onload = function () {
        logo = im;
        drawLogo();
        S.wake();
      };
      im.src = 'img/encore-logo-1.svg';
    },
    layout: layout,
    ready: function () {
      sec.classList.add('is-live');
    },
    step: step,
    list: list,
    fail: function () {
      sec.classList.remove('is-live');
      sec.classList.add('is-flat');
      lis.forEach(function (li, i) {
        li.textContent = btn[i].textContent;
      });
      grab.remove();
      mats.forEach(function (m) {
        m.p.remove();
      });
    },
  });
})();
