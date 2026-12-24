/* Карточка с открытой водой подтекает: капля копится на нижнем крае, вытягивается в шейку, отрывается и падает на следующий блок.
   Форма не нарисована: капля — столбик тонких слоёв воды, на них действуют тяжесть, натяжение поверхности и вязкость.
   Отрыв, дрожь в полёте и мелкие капельки-спутники получаются из расчёта. Закрыли вентиль — капать перестаёт. */
(function () {
  'use strict';
  var root = document.getElementById('first'),
    next = document.getElementById('process');
  if (!root || !next || !root.querySelector('.first__list')) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var PI = Math.PI,
    G = 1700,
    LC = 8.4,
    GAM = G * LC * LC,
    NU = 110,
    HALF = 66,
    TOP = 3,
    H = 1 / 9000;
  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }
  function ss(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // ───────── вода: слои с постоянным объёмом V, границы z, скорости v ─────────
  function Body(base) {
    this.base = base;
    this.V = [];
    this.z = [0];
    this.v = [0];
    this.x = 0;
    this.dead = false;
  }
  function rad(V, L) {
    return Math.sqrt(V / (PI * L));
  }
  function cone(a, b, d) {
    return PI * (a + b) * Math.sqrt(d * d + (a - b) * (a - b));
  }
  Body.prototype.area = function (i, L) {
    // площадь поверхности рядом со слоем i, если его толщина L
    var V = this.V,
      z = this.z,
      n = V.length,
      r = rad(V[i], L),
      A,
      l;
    if (i) {
      l = z[i] - z[i - 1];
      A = cone(rad(V[i - 1], l), r, (l + L) / 2);
    } else A = cone(this.base, r, L / 2);
    if (i < n - 1) {
      l = z[i + 2] - z[i + 1];
      A += cone(r, rad(V[i + 1], l), (l + L) / 2);
    } else A += cone(r, 0, L / 2);
    return A;
  };
  Body.prototype.step = function (h) {
    var V = this.V,
      z = this.z,
      v = this.v,
      n = V.length,
      i,
      L,
      e,
      dE = [],
      a = [],
      b = [],
      c = [],
      d = [],
      m,
      k,
      fix = this.base > 0;
    for (i = 0; i < n; i++) {
      L = z[i + 1] - z[i];
      e = L * 1e-3;
      dE[i] = (GAM * (this.area(i, L + e) - this.area(i, L - e))) / (2 * e);
    }
    for (i = 0; i <= n; i++) {
      // вязкость считаем неявно, поэтому тонкая шейка не взрывается
      m = ((i ? V[i - 1] : 0) + (i < n ? V[i] : 0)) / 2;
      a[i] = c[i] = 0;
      b[i] = m;
      d[i] = m * (v[i] + h * G) + h * ((i < n ? dE[i] : 0) - (i ? dE[i - 1] : 0));
      if (i) {
        L = z[i] - z[i - 1];
        k = ((3 * NU * V[i - 1]) / (L * L)) * h;
        b[i] += k;
        a[i] = -k;
      }
      if (i < n) {
        L = z[i + 1] - z[i];
        k = ((3 * NU * V[i]) / (L * L)) * h;
        b[i] += k;
        c[i] = -k;
      }
    }
    if (fix) {
      b[0] = 1;
      c[0] = 0;
      d[0] = 0;
    }
    for (i = 1; i <= n; i++) {
      k = a[i] / b[i - 1];
      b[i] -= k * c[i - 1];
      d[i] -= k * d[i - 1];
    }
    v[n] = d[n] / b[n];
    for (i = n - 1; i >= 0; i--) v[i] = (d[i] - c[i] * v[i + 1]) / b[i];
    for (i = fix ? 1 : 0; i <= n; i++) z[i] += v[i] * h;
    for (i = 0; i < n; i++) if (z[i + 1] < z[i] + 0.04) z[i + 1] = z[i] + 0.04;
  };
  Body.prototype.mesh = function () {
    // растянутый слой делим пополам, сплющенный отдаём соседу
    var V = this.V,
      z = this.z,
      v = this.v,
      i,
      L;
    for (i = 0; i < V.length; i++) {
      L = z[i + 1] - z[i];
      if (L > 1.5 && V.length < 60) {
        V.splice(i, 1, V[i] / 2, V[i] / 2);
        z.splice(i + 1, 0, z[i] + L / 2);
        v.splice(i + 1, 0, (v[i] + v[i + 1]) / 2);
        i++;
      } else if (L < 0.55 && V.length > 5) {
        var j = i ? i - 1 : 0;
        V[j] += V[j + 1];
        V.splice(j + 1, 1);
        z.splice(j + 1, 1);
        v.splice(j + 1, 1);
        i = Math.max(-1, i - 2);
      }
    }
  };
  Body.prototype.pinch = function () {
    // шейка стала тоньше волоса: рвётся
    var V = this.V,
      z = this.z,
      n = V.length,
      i,
      r,
      k = -1,
      lo = 0.42,
      b;
    for (i = this.base > 0 ? 3 : 4; i < n - 4; i++) {
      r = rad(V[i], z[i + 1] - z[i]);
      if (r < lo) {
        lo = r;
        k = i;
      }
    }
    if (k < 0) return null;
    b = new Body(0);
    b.V = V.splice(k);
    b.z = z.slice(k);
    b.v = this.v.slice(k);
    z.length = k + 1;
    this.v.length = k + 1;
    return b;
  };
  Body.prototype.vol = function () {
    for (var s = 0, i = 0; i < this.V.length; i++) s += this.V[i];
    return s;
  };

  // ───────── одно место, где подтекает ─────────
  function Leak(at, q, wait) {
    this.at = at;
    this.q = q;
    this.wait = wait;
    this.cv = document.createElement('canvas');
    this.cv.className = 'drip';
    this.cv.setAttribute('aria-hidden', 'true');
    this.c = this.cv.getContext('2d');
    root.appendChild(this.cv);
    this.rate = 1;
    this.fall = [];
    this.spl = [];
    this.pv = 0;
    this.pa = 0;
    this.pw = 0;
    this.acc = 0;
    this.tick = 0;
    this.reset();
  }
  Leak.prototype.reset = function () {
    var b = (this.hang = new Body(5)),
      i;
    for (i = 0; i < 6; i++) {
      b.V.push(44);
      b.z.push((i + 1) * 0.7);
      b.v.push(0);
    }
  };
  Leak.prototype.place = function (li, gap) {
    var x = 0,
      y = 0,
      e = li,
      k = Math.min(2, window.devicePixelRatio || 1);
    while (e && e !== root) {
      x += e.offsetLeft;
      y += e.offsetTop;
      e = e.offsetParent;
    }
    var w = HALF * 2,
      h = Math.ceil(gap + TOP + 14);
    this.gap = gap;
    this.k = k;
    this.cv.style.cssText =
      'left:' +
      Math.round(x + li.offsetWidth * this.at - HALF) +
      'px;top:' +
      (y + li.offsetHeight - TOP) +
      'px;width:' +
      w +
      'px;height:' +
      h +
      'px';
    if (this.cv.width !== w * k || this.cv.height !== h * k) {
      this.cv.width = w * k;
      this.cv.height = h * k;
      this.im = this.c.createImageData(w * k, h * k);
    }
  };
  Leak.prototype.hit = function (V, x, sp) {
    // удар о край блока: лужица расплывается, вверх летят брызги
    this.pv = Math.min(5200, this.pv + V);
    this.pw += 60 + V * 0.05;
    if (V < 160) return;
    var n = 3 + ((Math.random() * 3) | 0),
      i,
      s;
    for (i = 0; i < n; i++) {
      s = (i % 2 ? 1 : -1) * (0.35 + Math.random() * 0.8);
      this.spl.push({
        x: x + s * 7,
        y: this.gap - 2,
        vx: s * (34 + sp * 0.09),
        vy: -(0.16 + Math.random() * 0.22) * sp,
        r: 0.75 + Math.random() * 1.15,
      });
    }
  };
  Leak.prototype.step = function (dt, flow) {
    var i,
      b,
      s,
      hb = this.hang,
      n;
    this.rate += (flow - this.rate) * (1 - Math.exp(-dt / 1.6));
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    for (this.acc += dt; this.acc > 0; this.acc -= H) {
      hb.V[0] += this.q * this.rate * H * (0.75 + 0.25 * Math.sin(perf * 0.7 + this.at * 9));
      hb.step(H);
      if (++this.tick % 12 === 0) {
        hb.mesh();
        for (i = 0; i < this.fall.length; i++) if (!this.fall[i].dead) this.fall[i].mesh();
      }
      if (hb.V[0] > 110) {
        var L = hb.z[1];
        hb.V.splice(0, 1, hb.V[0] / 2, hb.V[0] / 2);
        hb.z.splice(1, 0, L / 2);
        hb.v.splice(1, 0, hb.v[1] / 2);
      }
      for (i = 0; i < this.fall.length; i++) {
        b = this.fall[i];
        b.step(H);
        while (b.V.length && b.z[b.V.length] > this.gap) {
          n = b.V.length;
          if (!b.hit) {
            b.hit = true;
            this.hit(b.vol(), 0, b.v[n]);
          }
          b.V.pop();
          b.z.pop();
          b.v.pop();
        }
        if (b.V.length < 3) b.dead = true;
      }
    }
    hb.mesh();
    if ((b = hb.pinch())) {
      if (b.vol() > 5) this.fall.push(b);
      if (hb.V.length < 4) this.reset();
    }
    for (i = 0; i < this.fall.length; i++) {
      b = this.fall[i];
      if (b.dead) continue;
      b.mesh();
      var c = b.hit ? null : b.pinch();
      if (c && c.vol() > 5) this.fall.push(c);
    }
    this.fall = this.fall.filter(function (f) {
      return !f.dead;
    });
    for (i = 0; i < this.spl.length; i++) {
      s = this.spl[i];
      s.vy += G * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y > this.gap - s.r * 0.4 && s.vy > 0) s.dead = true;
    }
    this.spl = this.spl.filter(function (q) {
      return !q.dead;
    });
    // лужица: держит форму натяжением, при ударе вздрагивает, потом впитывается
    this.pv *= Math.exp(-dt / 5.5);
    var ta = this.pv > 30 ? Math.min(30, 1.5 * Math.cbrt(this.pv)) : 0;
    this.pw += (260 * (ta - this.pa) - 15 * this.pw) * dt;
    this.pa = Math.max(0, this.pa + this.pw * dt);
  };

  // ───────── свет: через каплю мир виден вверх ногами ─────────
  var gapNow = 100;
  function env(y, o) {
    // что вокруг по высоте: стена и вода карточки, туманный фон с тенью, бумага следующего блока
    var a = ss(-5, 5, y),
      b = ss(gapNow - 7, gapNow + 7, y),
      w = ss(-62, -46, y),
      sh = 1 - 0.2 * Math.exp(-Math.max(0, y) / 26);
    for (var i = 0; i < 3; i++)
      o[i] = ((PAPER[i] * (1 - w) + SEA[i] * w) * (1 - a) + FOG[i] * sh * a) * (1 - b) + PAPER[i] * b;
  }
  function rgb(c, d) {
    var m = String(c).match(/\d+(\.\d+)?/g);
    return m && m.length > 2 ? [+m[0], +m[1], +m[2]] : d;
  }
  var PAPER = [255, 255, 255],
    SEA = [84, 146, 160],
    FOG = [216, 227, 234],
    RIM = [38, 78, 98],
    ev = [0, 0, 0];
  function shade(D, p, x, y, nx, ny, nz, th, cov) {
    // цвет точки воды: преломление, тёмный край, блик окна, светлое пятно напротив света
    env(y - ny * 62 + nx * 9, ev);
    var rim = Math.pow(1 - nz, 2.6) * 0.62,
      ca = Math.max(0, nx * 0.52 + ny * 0.6),
      h = Math.max(0, nx * -0.31 + ny * -0.43 + nz * 0.85),
      sp = Math.pow(h, 190) * 235 + Math.pow(h, 26) * 16,
      bx = (1 - ss(0.13, 0.2, Math.abs(nx + 0.36))) * (1 - ss(0.1, 0.17, Math.abs(ny + 0.42))) * 120,
      a0 = D[p + 3] / 255,
      i,
      c,
      al = cov * (0.9 + 0.1 * rim),
      out = al + a0 * (1 - al);
    if (out <= 0) return;
    for (i = 0; i < 3; i++) {
      c = ev[i] * (1 - th * (i === 0 ? 0.2 : i === 1 ? 0.075 : 0.05));
      c = c * (1 - rim) + RIM[i] * rim + ca * ca * 62 + sp + bx;
      D[p + i] = (clamp(c, 0, 255) * al + D[p + i] * a0 * (1 - al)) / out;
    }
    D[p + 3] = out * 255;
  }
  Leak.prototype.dark = function (cx, cy, rx, ry, a) {
    // мягкая тень на фоне
    var g = this.c,
      k = this.k,
      r;
    g.save();
    g.setTransform(k * rx, 0, 0, k * ry, k * cx, k * cy);
    r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    r.addColorStop(0, 'rgba(8,30,46,' + a + ')');
    r.addColorStop(0.45, 'rgba(8,30,46,' + a * 0.6 + ')');
    r.addColorStop(1, 'rgba(8,30,46,0)');
    g.fillStyle = r;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  Leak.prototype.body = function (D, b) {
    // тело вращения: по высоте интерполируем квадрат радиуса, тогда макушка круглая
    var V = b.V,
      z = b.z,
      n = V.length,
      ys = [],
      qs = [],
      i,
      t,
      k = this.k,
      W = this.cv.width,
      Hh = this.cv.height,
      j = 0,
      fix = b.base > 0;
    if (n < 3) return;
    var len = z[n] - z[0],
      N = Math.max(12, Math.round(len / 0.45)),
      dz = len / N,
      cum = [0],
      q0 = [],
      pre = 0,
      e,
      p = 0;
    for (i = 0; i < n; i++) cum.push(cum[i] + V[i]);
    for (i = 1; i <= N; i++) {
      e = z[0] + i * dz;
      while (p < n - 1 && z[p + 1] < e) p++;
      t = clamp((e - z[p]) / (z[p + 1] - z[p]), 0, 1);
      if (p === n - 1) t = 1 - (1 - t) * (1 - t);
      else if (!p && !fix) t *= t;
      t = cum[p] + V[p] * t;
      q0.push((t - pre) / (PI * dz));
      pre = t;
    }
    for (p = 0; p < 7; p++) {
      t = q0.slice();
      for (i = 0; i < N; i++)
        q0[i] = t[i] * 0.5 + ((i ? t[i - 1] : fix ? b.base * b.base : 0) + (i < N - 1 ? t[i + 1] : 0)) * 0.25;
    }
    ys.push(z[0]);
    qs.push(fix ? b.base * b.base : 0);
    for (i = 0; i < N; i++) {
      ys.push(z[0] + (i + 0.5) * dz);
      qs.push(q0[i]);
    }
    ys.push(z[n]);
    qs.push(0);
    var m = ys.length,
      y0 = Math.max(0, Math.floor((ys[0] + TOP) * k)),
      y1 = Math.min(Hh - 1, Math.ceil((Math.min(ys[m - 1], this.gap) + TOP) * k)),
      Y,
      X;
    for (Y = y0; Y <= y1; Y++) {
      var y = (Y + 0.5) / k - TOP;
      if (y < ys[0] || y > ys[m - 1]) continue;
      while (j < m - 2 && ys[j + 1] < y) j++;
      var d = ys[j + 1] - ys[j],
        t = (y - ys[j]) / d,
        s0 = j ? (qs[j + 1] - qs[j - 1]) / (ys[j + 1] - ys[j - 1]) : (qs[1] - qs[0]) / d,
        s1 = j < m - 2 ? (qs[j + 2] - qs[j]) / (ys[j + 2] - ys[j]) : (qs[m - 1] - qs[m - 2]) / d,
        t2 = t * t,
        t3 = t2 * t;
      var q =
          qs[j] * (2 * t3 - 3 * t2 + 1) +
          s0 * d * (t3 - 2 * t2 + t) +
          qs[j + 1] * (3 * t2 - 2 * t3) +
          s1 * d * (t3 - t2),
        dq =
          (qs[j] * (6 * t2 - 6 * t) + qs[j + 1] * (6 * t - 6 * t2)) / d +
          s0 * (3 * t2 - 4 * t + 1) +
          s1 * (3 * t2 - 2 * t);
      if (q <= 0.02) continue;
      var r = Math.sqrt(q),
        rp = dq / (2 * r),
        fl = fix ? 7.5 * Math.exp(-Math.max(0, y) / 1.7) : 0;
      r += fl;
      rp -= fl / 1.7;
      rp = clamp(rp, -14, 14);
      var il = 1 / Math.sqrt(1 + rp * rp),
        xa = Math.max(0, Math.floor((HALF - r - 1) * k)),
        xb = Math.min(W - 1, Math.ceil((HALF + r + 1) * k));
      for (X = xa; X <= xb; X++) {
        var x = (X + 0.5) / k - HALF,
          u = Math.abs(x) / r,
          cov = clamp((r - Math.abs(x)) * il * k + 0.5, 0, 1);
        if (cov <= 0) continue;
        u = Math.min(1, u);
        var cz = Math.sqrt(1 - u * u);
        shade(
          D,
          (Y * W + X) * 4,
          x,
          y,
          (x < 0 ? -u : u) * il,
          -rp * il,
          cz * il,
          cz * Math.min(1, r / 7),
          cov,
        );
      }
    }
  };
  Leak.prototype.ball = function (D, s) {
    // брызги
    var k = this.k,
      W = this.cv.width,
      Hh = this.cv.height,
      cx = s.x + HALF,
      cy = s.y + TOP,
      X,
      Y,
      r = s.r;
    for (
      Y = Math.max(0, Math.floor((cy - r - 1) * k));
      Y <= Math.min(Hh - 1, Math.ceil((cy + r + 1) * k));
      Y++
    )
      for (
        X = Math.max(0, Math.floor((cx - r - 1) * k));
        X <= Math.min(W - 1, Math.ceil((cx + r + 1) * k));
        X++
      ) {
        var dx = (X + 0.5) / k - cx,
          dy = (Y + 0.5) / k - cy,
          l = Math.sqrt(dx * dx + dy * dy),
          cov = clamp((r - l) * k + 0.5, 0, 1);
        if (cov > 0) {
          var u = Math.min(1, l / r),
            f = l > 1e-3 ? u / l : 0;
          shade(D, (Y * W + X) * 4, dx, s.y + dy, dx * f, dy * f, Math.sqrt(1 - u * u), 0.3, cov);
        }
      }
  };
  Leak.prototype.pool = function (D) {
    // лужица на краю блока: пологая линза
    var a = this.pa,
      k = this.k,
      W = this.cv.width,
      h = Math.min(5.5, (2 * this.pv) / (PI * Math.max(30, a * a))),
      X,
      Y,
      g = this.gap;
    if (a < 2 || h < 0.25) return;
    for (X = Math.max(0, Math.floor((HALF - a) * k)); X <= Math.min(W - 1, (HALF + a) * k); X++) {
      var x = (X + 0.5) / k - HALF,
        u = x / a,
        hh = h * Math.pow(Math.max(0, 1 - u * u), 0.72);
      if (hh < 0.12) continue;
      for (Y = Math.floor((g + TOP - hh - 1) * k); Y < (g + TOP + 0.5) * k; Y++) {
        var y = g - ((Y + 0.5) / k - TOP),
          cov = clamp((hh - y) * k + 0.5, 0, 1) * clamp(y * k + 1, 0, 1);
        if (cov <= 0) continue;
        var w = clamp(y / hh, 0, 1);
        shade(
          D,
          (Y * W + X) * 4,
          x,
          g - y,
          u * 0.55,
          -w * 0.8,
          Math.sqrt(Math.max(0.05, 1 - u * u * 0.3 - w * w * 0.64)),
          0.5,
          cov,
        );
      }
    }
  };
  var tmp = document.createElement('canvas');
  Leak.prototype.draw = function () {
    var g = this.c,
      D = this.im.data,
      i,
      n,
      r,
      self = this;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    D.fill(0);
    gapNow = this.gap;
    if (this.wait > 0) return;
    function sh(q, a) {
      n = q.V.length;
      if (n < 3) return;
      r = Math.cbrt(q.vol() * 0.24);
      var e = q.z[n],
        m = q.base > 0 ? Math.max(e * 0.6, e - r) : (q.z[0] + e) / 2;
      self.dark(HALF + 5, m + TOP + 7, r * 1.75, r * (q.base > 0 ? 1.7 : 1.9), a);
    }
    sh(this.hang, 0.13 * ss(150, 900, this.hang.vol()));
    this.fall.forEach(function (q) {
      sh(q, 0.12 * ss(60, 700, q.vol()) * (1 - ss(self.gap - 34, self.gap - 8, q.z[q.V.length])));
    });
    if (this.pa > 3) this.dark(HALF + 1, this.gap + TOP + 1, this.pa * 1.05, 2.4, 0.22);
    this.pool(D);
    this.body(D, this.hang);
    for (i = 0; i < this.fall.length; i++) this.body(D, this.fall[i]);
    for (i = 0; i < this.spl.length; i++) this.ball(D, this.spl[i]);
    if (tmp.width !== this.cv.width || tmp.height !== this.cv.height) {
      tmp.width = this.cv.width;
      tmp.height = this.cv.height;
    }
    tmp.getContext('2d').putImageData(this.im, 0, 0);
    g.drawImage(tmp, 0, 0);
  };

  // ───────── страница ─────────
  var leaks = [new Leak(0.735, 540, 0.6)],
    perf = 0,
    running = false,
    seen = false,
    prev = 0,
    valve = null;
  function place() {
    // на телефоне карточки стоят столбиком: подтекает нижняя
    FOG = rgb(getComputedStyle(document.body).backgroundColor, FOG);
    PAPER = rgb(getComputedStyle(root.querySelector('.first__list > li')).backgroundColor, PAPER);
    var li = [].slice.call(root.querySelectorAll('.first__list > li'));
    if (li.length < 2) return;
    var last = li[li.length - 1],
      host = Math.abs(li[1].offsetTop - last.offsetTop) < 8 ? li[1] : last;
    var gap =
      next.getBoundingClientRect().top -
      root.getBoundingClientRect().bottom +
      (root.offsetHeight -
        (function () {
          var y = 0,
            e = host;
          while (e && e !== root) {
            y += e.offsetTop;
            e = e.offsetParent;
          }
          return y + host.offsetHeight;
        })());
    if (gap < 24) return;
    leaks.forEach(function (l) {
      l.place(host, Math.min(260, gap));
    });
  }
  function flow() {
    valve = valve || root.querySelector('[role="slider"]');
    if (!valve) return 1;
    var k = (+valve.getAttribute('aria-valuenow') || 0) / 100;
    return clamp(1 - k * 1.05, 0, 1);
  }
  function advance(dt) {
    perf += dt;
    var f = flow();
    leaks.forEach(function (l) {
      if (l.im) l.step(dt, f);
    });
  }
  function draw() {
    leaks.forEach(function (l) {
      if (l.im) l.draw();
    });
  }
  function loop(now) {
    if (!seen || document.hidden) {
      running = false;
      return;
    }
    window.Pace.frame(loop, 20000);
    var dt = clamp((now - prev) / 1000, 0.001, 0.034);
    prev = now;
    advance(dt);
    draw();
  }
  function kick() {
    if (running || !seen || document.hidden) return;
    running = true;
    prev = performance.now();
    window.Pace.frame(loop, 20000);
  }
  root.addEventListener('pointermove', function (e) {
    // задели каплю мышкой — сорвалась
    if (e.pointerType !== 'mouse') return;
    leaks.forEach(function (l) {
      if (!l.im) return;
      var r = l.cv.getBoundingClientRect(),
        b = l.hang,
        n = b.V.length,
        x = e.clientX - r.left - HALF,
        y = e.clientY - r.top - TOP;
      if (Math.abs(x) < 13 && y > -2 && y < b.z[n] + 9 && b.vol() > 500 && !(l.cool > perf)) {
        l.cool = perf + 0.6;
        for (var i = 1; i <= n; i++) b.v[i] += (230 * i) / n;
      }
    });
  });
  place();
  if (window.ResizeObserver) new ResizeObserver(place).observe(root);
  window.addEventListener('resize', place);
  window.addEventListener('load', place);
  if (window.IntersectionObserver)
    new IntersectionObserver(
      function (e) {
        seen = e[e.length - 1].isIntersecting;
        kick();
      },
      { rootMargin: '-1px' },
    ).observe(leaks[0].cv);
  else {
    seen = true;
    kick();
  }
  document.addEventListener('visibilitychange', kick);
})();
