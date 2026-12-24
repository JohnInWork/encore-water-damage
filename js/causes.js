// Блок «The source of the water decides the plan»: дом в разрезе, по которому течёт вода.
(function () {
  'use strict';
  // ── вода: частицы с давлением, вязкостью и сцеплением (PBF). Работает в отдельном потоке, дом — те же стены и ступени, что на картинке. Метры, секунды
  function FloodSim(opt) {
    var D0 = opt.d,
      H = D0 * 2.55,
      H2 = H * H,
      MAX = opt.max,
      DP = 3.6,
      floor = Math.floor,
      sqrt = Math.sqrt,
      min = Math.min,
      max = Math.max,
      abs = Math.abs,
      rnd = Math.random;
    var RECT = [
        [-60, -30, -7, 0],
        [7, -30, 60, 0],
        [-60, -30, 60, -2.35],
        [-7.25, -2.4, -7, 5.72],
        [7, -2.4, 7.25, 5.72],
        [-3.3, 0.07, 7, 0.35],
        [-7, 2.85, -1.9, 3.13],
        [1.2, 2.85, 7, 3.13],
        [-7, 5.53, -4.78, 5.73],
        [-4.56, 5.53, 7, 5.73],
        [-2.75, 2.42, -2.6, 2.86],
        [2.7, 2.42, 2.85, 2.86],
        [-2.6, 5.14, -2.45, 5.54],
        [1.32, 5.14, 1.47, 5.54],
        [4.2, 3.12, 4.25, 4.12],
        [4.2, 4.3, 4.25, 5.54],
        [4.47, 3.12, 4.52, 5.54],
        [0.6, -0.33, 0.75, 0.08],
        [-5.62, 5.7, -5.54, 5.86],
        [-3.76, 5.7, -3.68, 5.86],
      ],
      i,
      j;
    [
      [-1.9, 3.13, 1, 2.78 / 14],
      [-3.3, 0.35, -1, 2.7 / 14],
    ].forEach(function (s) {
      for (var k = 0; k < 12; k++) {
        var a = s[0] + s[2] * (k * 0.25 - 0.03),
          b = s[0] + s[2] * (k + 1) * 0.25,
          t = s[1] - s[3] * (k + 1);
        RECT.push([min(a, b), t - (k > 9 ? 0.13 : 0.2), max(a, b), t]);
      }
    });
    function rc(x, y, r) {
      var qx = abs(x - (r[0] + r[2]) / 2) - (r[2] - r[0]) / 2,
        qy = abs(y - (r[1] + r[3]) / 2) - (r[3] - r[1]) / 2;
      return Math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0);
    }
    function sd(x, y) {
      var d = 1e5,
        k,
        S = sqrt(1 + 0.34 * 0.34),
        ax = abs(x),
        dn = (y - (5.72 + (7.25 - ax) * 0.34)) / S,
        r;
      for (k = 0; k < RECT.length; k++) d = min(d, rc(x, y, RECT[k]));
      r = max(max(-dn, dn - 0.2), ax - 7.85);
      r = max(r, -max(-5.05 - x, x + 4.4));
      d = min(d, r);
      d = max(d, -rc(x, y, [3.89, -2.95, 4.11, -2.2]));
      return max(d, -rc(x, y, [3.89, -3.06, 60, -2.84]));
    }
    // сетка расстояний до стен
    var GX = -8.2,
      GY = -3.3,
      GS = 0.04,
      GW = Math.ceil(16.4 / GS) + 1,
      GH = Math.ceil(12 / GS) + 1,
      SD = new Float32Array(GW * GH);
    for (j = 0; j < GH; j++) for (i = 0; i < GW; i++) SD[j * GW + i] = sd(GX + i * GS, GY + j * GS);
    var sN = 0,
      sX = 0,
      sY = 0;
    function dist(x, y) {
      var u = (x - GX) / GS,
        v = (y - GY) / GS;
      if (!(u >= 0 && v >= 0 && u < GW - 1 && v < GH - 1)) {
        sX = 0;
        sY = 1;
        return 1;
      }
      var a = floor(u),
        b = floor(v),
        q = b * GW + a,
        A = SD[q],
        B = SD[q + 1],
        C = SD[q + GW],
        E = SD[q + GW + 1];
      u -= a;
      v -= b;
      sX = (B - A) * (1 - v) + (E - C) * v;
      sY = (C - A) * (1 - u) + (E - B) * u;
      sN = sqrt(sX * sX + sY * sY) || 1;
      sX /= sN;
      sY /= sN;
      return (A * (1 - u) + B * u) * (1 - v) + (C * (1 - u) + E * u) * v;
    }

    var n = 0,
      F = function () {
        return new Float32Array(MAX);
      },
      X = F(),
      Y = F(),
      VX = F(),
      VY = F(),
      PX = F(),
      PY = F(),
      Z = F(),
      C = F(),
      A = F(),
      T = F(),
      L = F(),
      DX = F(),
      DY = F(),
      RH = F(),
      CT = F(),
      dead = new Uint8Array(MAX);
    var CW = Math.ceil(16.6 / H) + 2,
      CH = Math.ceil(12.2 / H) + 2,
      head = new Int32Array(CW * CH + 1),
      cell = new Int32Array(MAX),
      ord = new Int32Array(MAX),
      NB = 40,
      nb = new Int32Array(MAX * NB),
      nc = new Uint8Array(MAX);
    // плотность покоя: решётка с шагом D0
    var rho0 = 0,
      sp0 = 0;
    (function () {
      for (var a = -4; a <= 4; a++)
        for (var b = -4; b <= 4; b++) {
          var r = sqrt(a * a + b * b + a * b) * D0 * 1.04;
          if (r < H) {
            var q = 1 - r / H;
            rho0 += q * q;
          }
        }
    })();
    var QC = 1 - (0.9 * D0) / H;
    sp0 = QC * QC;

    function add(x, y, vx, vy, z, c) {
      if (n >= MAX) recycle();
      if (n >= MAX) return;
      X[n] = x;
      Y[n] = y;
      VX[n] = vx;
      VY[n] = vy;
      Z[n] = z;
      C[n] = c;
      A[n] = 0.2;
      T[n] = 0;
      dead[n] = 0;
      n++;
    }
    function drop(k) {
      n--;
      if (k === n) return;
      X[k] = X[n];
      Y[k] = Y[n];
      VX[k] = VX[n];
      VY[k] = VY[n];
      Z[k] = Z[n];
      C[k] = C[n];
      A[k] = A[n];
      T[k] = T[n];
      dead[k] = dead[n];
    }
    function recycle() {
      var best = -1,
        bv = 1e9,
        k,
        q,
        s;
      for (k = 0; k < 24; k++) {
        q = floor(rnd() * n);
        s = (Y[q] + 3) * 3 + VX[q] * VX[q] + VY[q] * VY[q] - T[q] * 0.06 - (abs(X[q] - 4) > 1.2 ? 0 : -2);
        if (s < bv) {
          bv = s;
          best = q;
        }
      }
      if (best >= 0) drop(best);
    }

    // источники
    var src = -1,
      acc = 0,
      time = 0,
      purge = 0,
      pour = null,
      hand = null,
      ramp = 0;
    var SRC = [
        function (g) {
          var v = 3.9 * g + 0.3;
          add(
            4.17 - rnd() * 0.03,
            4.21 + (rnd() - 0.5) * 0.06,
            -v * (1 + rnd() * 0.05),
            0.55 * g + (rnd() - 0.5) * 0.16,
            0.15,
            0,
          );
          if (rnd() < 0.16) add(4.32, 4.1, -0.1, -1.2, 0.16, 0);
        },
        function (g) {
          add(5.98 + rnd() * 0.1, 0.41 + rnd() * 0.05, -1.5 * g - rnd() * 0.3, 0.1, 0.9, 0);
        },
        function () {
          var x = -5.02 + rnd() * 0.56;
          add(x, 7.3 + rnd() * 0.3, 0.35 + rnd() * 0.2, -6.5 - rnd(), 0.3 + rnd() * 1.4, 0);
        },
        function (g) {
          add(7.72 + rnd() * 0.08, -2.95 + (rnd() - 0.5) * 0.13, -2.6 - 0.6 * g, 0, 0.22, 1);
        },
      ],
      RATE = [128, 100, 100, 215];

    function step(dt) {
      var i, j, k, a, b, c, d, r, q, w, e, m;
      time += dt;
      ramp = min(1, ramp + dt * 0.9);
      if (src >= 0 && !purge) {
        acc +=
          dt *
          RATE[src] *
          opt.rate *
          (0.35 + 0.65 * ramp) *
          (src === 0 ? 0.85 + 0.15 * Math.sin(time * 23) : 1);
        while (acc > 1) {
          acc--;
          SRC[src](ramp);
        }
      }
      if (pour) {
        pour.a = (pour.a || 0) + dt * 170 * opt.rate;
        while (pour.a > 1) {
          pour.a--;
          if (dist(pour.x, pour.y) > 0.05)
            add(
              pour.x + (rnd() - 0.5) * 0.09,
              pour.y + (rnd() - 0.5) * 0.05,
              pour.vx * 0.4,
              -0.6,
              0.2,
              src === 3 ? 1 : 0,
            );
        }
      }
      if (purge) {
        purge -= dt;
        a = (n * dt) / max(0.03, purge);
        while (a > 0 && n) {
          if (a < 1 && rnd() > a) break;
          drop(floor(rnd() * n));
          a--;
        }
        if (purge <= 0) {
          purge = 0;
          n = 0;
          ramp = 0;
        }
      }
      // разгон, рука, стены
      for (i = 0; i < n; i++) {
        VY[i] -= 9.8 * dt;
        if (hand) {
          a = X[i] - hand.x;
          b = Y[i] - hand.y;
          r = a * a + b * b;
          if (r < 0.16) {
            w = 1 - sqrt(r) / 0.4;
            q = min(1, dt * 26 * w);
            VX[i] += (hand.vx - VX[i]) * q;
            VY[i] += (hand.vy - VY[i]) * q;
          }
        }
        r = VX[i] * VX[i] + VY[i] * VY[i];
        if (r > 100) {
          r = 10 / sqrt(r);
          VX[i] *= r;
          VY[i] *= r;
        }
        PX[i] = X[i] + VX[i] * dt;
        PY[i] = Y[i] + VY[i] * dt;
        T[i] += dt;
        CT[i] = 0;
      }
      walls();
      // соседи
      head.fill(0);
      for (i = 0; i < n; i++) {
        a = floor((PX[i] + 8.3) / H);
        b = floor((PY[i] + 3.4) / H);
        if (!(a >= 0 && b >= 0 && a < CW && b < CH)) {
          cell[i] = 0;
          dead[i] = 1;
        } else cell[i] = b * CW + a;
        head[cell[i]]++;
      }
      for (i = 1; i < head.length; i++) head[i] += head[i - 1];
      for (i = n - 1; i >= 0; i--) ord[--head[cell[i]]] = i;
      for (i = 0; i < n; i++) {
        m = 0;
        c = cell[i];
        if (!dead[i])
          for (b = -1; b <= 1; b++) {
            a = c + b * CW;
            if (a - 1 < 0 || a + 2 >= head.length) continue;
            e = head[a + 2];
            for (k = head[a - 1]; k < e; k++) {
              j = ord[k];
              if (j === i) continue;
              q = PX[i] - PX[j];
              w = PY[i] - PY[j];
              if (q * q + w * w < H2 && m < NB) nb[i * NB + m++] = j;
            }
          }
        nc[i] = m;
      }
      for (var it = 0; it < 3; it++) {
        for (i = 0; i < n; i++) {
          r = 1;
          a = b = d = 0;
          m = nc[i];
          k = i * NB;
          for (j = 0; j < m; j++) {
            c = nb[k + j];
            q = PX[i] - PX[c];
            w = PY[i] - PY[c];
            e = sqrt(q * q + w * w) + 1e-6;
            if (e < H) {
              c = 1 - e / H;
              r += c * c;
              e = (2 * c) / (H * e * rho0);
              a += q * e;
              b += w * e;
              d += (q * q + w * w) * e * e;
            }
          }
          r /= rho0;
          RH[i] = r;
          L[i] =
            r > 1
              ? -(r - 1) / (d + a * a + b * b + 60)
              : m > 5
                ? (-(r - 1) * 0.035) / (d + a * a + b * b + 60)
                : 0;
        }
        for (i = 0; i < n; i++) {
          a = b = 0;
          m = nc[i];
          k = i * NB;
          for (j = 0; j < m; j++) {
            c = nb[k + j];
            q = PX[i] - PX[c];
            w = PY[i] - PY[c];
            e = sqrt(q * q + w * w) + 1e-6;
            if (e < H) {
              r = 1 - e / H;
              d = (r * r) / sp0;
              d = d * d;
              r = ((L[i] + L[c] - 4e-5 * d) * 2 * r) / (H * e * rho0);
              a -= r * q;
              b -= r * w;
            }
          }
          r = a * a + b * b;
          e = D0 * 0.35;
          if (r > e * e) {
            r = e / sqrt(r);
            a *= r;
            b *= r;
          }
          DX[i] = a;
          DY[i] = b;
        }
        for (i = 0; i < n; i++) {
          PX[i] += DX[i];
          PY[i] += DY[i];
        }
        walls();
      }
      // скорость, вязкость, ширина струи вглубь дома
      for (i = 0; i < n; i++) {
        VX[i] = (PX[i] - X[i]) / dt;
        VY[i] = (PY[i] - Y[i]) / dt;
      }
      for (i = 0; i < n; i++) {
        a = b = d = 0;
        e = 0;
        m = nc[i];
        k = i * NB;
        var za = 0;
        for (j = 0; j < m; j++) {
          c = nb[k + j];
          q = PX[i] - PX[c];
          w = PY[i] - PY[c];
          r = max(0, 1 - sqrt(q * q + w * w) / H);
          a += (VX[c] - VX[i]) * r;
          b += (VY[c] - VY[i]) * r;
          e += r;
          q = abs(VX[c] - VX[i]) + abs(VY[c] - VY[i]);
          d += q * r;
          za += Z[c] * r;
        }
        DX[i] = DY[i] = 0;
        if (e > 0) {
          r = (m > 6 ? 0.06 : 0.05) / max(1, e);
          DX[i] = a * r;
          DY[i] = b * r;
          A[i] += min(1.5, d / max(1, e)) * dt * 2.2;
          L[i] = za / e;
        } else L[i] = Z[i];
      }
      for (i = 0; i < n; i++) {
        VX[i] += DX[i];
        VY[i] += DY[i];
        A[i] = min(1, A[i] * (1 - 1.5 * dt));
        r = CT[i];
        if (r > 0) {
          q = 1 - 0.22 * dt;
          VX[i] *= q;
        }
        if (nc[i] > 9) {
          q = 1 - 0.3 * dt;
          VX[i] *= q;
          VY[i] *= q;
        }
        if (nc[i] < 5 && abs(VX[i]) + abs(VY[i]) < 0.06 && r > 0) {
          VX[i] *= 0.9;
        }
        c = Z[i] + (L[i] - Z[i]) * min(1, dt * 5);
        a = X[i];
        b = Y[i];
        var lim = DP;
        if ((a > -1.95 && a < 1.25 && b > 0.4 && b < 3.2) || (a < -3.3 && b < 0.5 && b > -2)) lim = 1.12;
        if (a > 4.25 && a < 4.47 && b > 3.1) lim = 0.3;
        if (b < -2.36) lim = 0.22;
        if (r > 0 && lim > 2) c += dt * (1.1 + abs(VX[i]) * 0.7);
        if (nc[i] < 5 && r <= 0 && c > 0.22) c = max(0.22, c - dt * 9);
        if (c > lim) c = max(lim, c - dt * 7);
        Z[i] = c;
        X[i] = PX[i];
        Y[i] = PY[i];
      }
      for (i = n - 1; i >= 0; i--) if (dead[i] || X[i] > 7.9 || X[i] < -7.9 || X[i] !== X[i]) drop(i);
      if (++wt % 4 === 0) wet(dt * 4);
    }
    function walls() {
      var R = D0 * 0.5,
        i,
        d,
        x,
        k;
      for (i = 0; i < n; i++) {
        for (k = 0; k < 2; k++) {
          d = dist(PX[i], PY[i]);
          if (d >= R) break;
          x = R - d;
          PX[i] += sX * x;
          PY[i] += sY * x;
          if (sY > 0.6) CT[i] = max(CT[i], 1);
          else if (abs(sX) > 0.6) CT[i] = max(CT[i], 0.5);
        }
      }
    }

    // сырость: стены и перекрытия впитывают воду и передают её дальше
    var WS = 0.1,
      WW = 164,
      WH = 118,
      WX = -8.2,
      WY = -3.3,
      W = new Float32Array(WW * WH),
      W2 = new Float32Array(WW * WH),
      SO = new Uint8Array(WW * WH),
      WB = new Uint8Array(WW * WH),
      wt = 0;
    for (j = 0; j < WH; j++)
      for (i = 0; i < WW; i++)
        SO[j * WW + i] =
          sd(WX + (i + 0.5) * WS, WY + (j + 0.5) * WS) < 0.03 &&
          abs(WX + (i + 0.5) * WS) < 7.3 &&
          WY + (j + 0.5) * WS > -2.72
            ? 1
            : 0;
    function wet(dt) {
      var i,
        x,
        y,
        q,
        a,
        s,
        k,
        dry = purge ? 1 - min(1, dt * 3.2) : 1;
      for (i = (wt >> 2) & 3; i < n; i += 4) {
        x = X[i];
        y = Y[i];
        if (dist(x, y) < D0) {
          x -= sX * (D0 + 0.03);
          y -= sY * (D0 + 0.03);
          q = floor((y - WY) / WS) * WW + floor((x - WX) / WS);
          if (SO[q]) W[q] = min(1, W[q] + dt * 1.6);
        }
      }
      k = min(0.22, dt * 0.55);
      for (y = 1; y < WH - 1; y++)
        for (x = 1, q = y * WW + 1; x < WW - 1; x++, q++) {
          if (!SO[q]) {
            W2[q] = 0;
            continue;
          }
          a = W[q];
          s = 0;
          if (SO[q - 1]) s += W[q - 1] - a;
          if (SO[q + 1]) s += W[q + 1] - a;
          if (SO[q - WW]) s += W[q - WW] - a;
          if (SO[q + WW]) s += W[q + WW] - a;
          W2[q] = (a + s * k) * (1 - dt * 0.035) * dry;
        }
      var t = W;
      W = W2;
      W2 = t;
    }
    // воздуху даём среднее от соседей, чтобы край сырости на картинке не темнел
    function wetOut() {
      var q, x, y, a, s;
      for (y = 1; y < WH - 1; y++)
        for (x = 1, q = y * WW + 1; x < WW - 1; x++, q++) {
          if (SO[q]) a = W[q];
          else {
            s =
              SO[q - 1] +
              SO[q + 1] +
              SO[q - WW] +
              SO[q + WW] +
              SO[q - WW - 1] +
              SO[q - WW + 1] +
              SO[q + WW - 1] +
              SO[q + WW + 1];
            a = s
              ? (W[q - 1] +
                  W[q + 1] +
                  W[q - WW] +
                  W[q + WW] +
                  W[q - WW - 1] +
                  W[q - WW + 1] +
                  W[q + WW - 1] +
                  W[q + WW + 1]) /
                s
              : 0;
          }
          WB[q] = min(255, a * 255);
        }
      return WB;
    }

    this.step = step;
    this.set = function (s) {
      if (s === src) return;
      if (n || src >= 0) purge = n ? 0.85 : 0;
      src = s;
      acc = 0;
      ramp = 0;
    };
    this.hand = function (h) {
      hand = h;
    };
    this.pour = function (p) {
      if (p && pour) p.a = pour.a;
      pour = p;
    };
    this.count = function () {
      return n;
    };
    this.wet = wetOut;
    this.dist = dist;
    this.WW = WW;
    this.WH = WH;
    this.out = function (B) {
      var i,
        o = 0;
      for (i = 0; i < n; i++) {
        B[o++] = X[i];
        B[o++] = Y[i];
        B[o++] = Z[i];
        B[o++] = (C[i] > 0.5 ? 2 : 0) + min(0.99, A[i]);
      }
      return n;
    };
    this.V = function () {
      return [X, Y, VX, VY, RH, Z];
    };
  }
  // ── поток с физикой ──
  function workerMain() {
    var S,
      O,
      wetN = 0;
    onmessage = function (e) {
      var m = e.data;
      if (m.init) {
        O = m.init;
        S = new FloodSim(O);
        return;
      }
      if (m.reset) S = new FloodSim(O);
      if (m.src !== undefined) S.set(m.src);
      if (m.hand !== undefined) S.hand(m.hand);
      if (m.pour !== undefined) S.pour(m.pour);
      for (var i = 0; i < m.n; i++) S.step(1 / 120);
      var B = m.buf,
        n = S.out(B),
        r = { buf: B, n: n };
      if (m.wet && (++wetN % 4 === 0 || m.n > 9)) {
        m.wet.set(S.wet());
        r.fresh = 1;
      }
      r.wet = m.wet;
      postMessage(r, r.wet ? [B.buffer, r.wet.buffer] : [B.buffer]);
    };
  }

  var sec = document.getElementById('causes');
  if (!sec) return;
  var flood = sec.querySelector('.flood'),
    items = [].slice.call(sec.querySelectorAll('.cause')),
    calm = matchMedia('(prefers-reduced-motion: reduce)').matches,
    small = matchMedia('(max-width: 700px)'),
    min = Math.min,
    max = Math.max,
    cur = -1,
    api = null;

  // ── четыре источника: заголовки становятся кнопками ──
  items.forEach(function (it, i) {
    var h = it.querySelector('h3'),
      b = document.createElement('button');
    b.type = 'button';
    b.className = 'cause__b';
    while (h.firstChild) b.appendChild(h.firstChild);
    h.appendChild(b);
    it.addEventListener('click', function () {
      pick(i, true);
    });
    b.addEventListener('focus', function () {
      if (small.matches && b.matches(':focus-visible')) toItem(i);
    });
  });
  function pick(i, go) {
    if (go && small.matches) toItem(i);
    if (i === cur) return;
    cur = i;
    items.forEach(function (it, k) {
      it.classList.toggle('is-cur', k === i);
      it.querySelector('.cause__b').setAttribute('aria-pressed', k === i);
    });
    if (api) api.source(i);
  }
  function toItem(i) {
    var r = items[i].getBoundingClientRect(),
      f = flood.getBoundingClientRect();
    scrollBy({ top: r.top - (60 + f.height) - 18, behavior: calm ? 'auto' : 'smooth' });
  }
  sec.classList.add('is-ready');
  function gh() {
    sec.style.setProperty(
      '--gh',
      Math.round(
        sec.getBoundingClientRect().bottom -
          flood.getBoundingClientRect().bottom +
          flood.offsetHeight * 0.288,
      ) + 'px',
    );
  }
  gh();
  if (window.ResizeObserver) new ResizeObserver(gh).observe(sec);
  // на телефоне дом держится сверху, пункты едут под ним: источник включает тот пункт, что вышел из-под земли
  function byScroll() {
    if (!small.matches) return;
    var line = flood.getBoundingClientRect().bottom,
      best = 0,
      i;
    if (line < 0) return;
    for (i = 0; i < items.length; i++)
      if (items[i].getBoundingClientRect().top < line + (innerHeight - line) * 0.5) best = i;
    if (near) pick(best);
  }
  addEventListener('scroll', byScroll, { passive: true });

  var near = false,
    seen = false,
    started = false;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      function (es, o) {
        if (es[0].isIntersecting) {
          o.disconnect();
          start();
        }
      },
      { rootMargin: '900px' },
    ).observe(flood);
    new IntersectionObserver(
      function (es) {
        seen = es[es.length - 1].intersectionRatio >= 0.12;
        if (api) api.wake();
      },
      { threshold: [0, 0.12, 0.2] },
    ).observe(flood);
    new IntersectionObserver(
      function (es) {
        if (!es[0].isIntersecting) return;
        near = true;
        if (cur < 0) {
          pick(0);
          byScroll();
        }
      },
      { threshold: 0.42 },
    ).observe(flood);
  } else pick(0);

  var VS = '#version 300 es\nin vec2 q; out vec2 uv; void main(){ uv=q*.5+.5; gl_Position=vec4(q,0.,1.); }';
  var PV =
    '#version 300 es\nlayout(location=0) in vec2 q; layout(location=1) in vec4 p; uniform vec4 uF; uniform float uR; out vec2 c; flat out vec4 v; void main(){ c=q*3.; v=vec4(1.,p.z,step(1.5,p.w),fract(p.w)); vec2 w=p.xy+q*uR*3.; gl_Position=vec4((w-uF.xy)/(uF.zw-uF.xy)*2.-1.,0.,1.); }';
  var PF =
    '#version 300 es\nprecision highp float; in vec2 c; flat in vec4 v; out vec4 o; void main(){ float w=exp(-.5*dot(c,c)); if(w<.012) discard; o=v*w; }';
  var FS =
    '#version 300 es\nprecision highp float; in vec2 uv; out vec4 o; uniform vec4 uWin,uF; uniform sampler2D tH,tA,tP,tW; uniform float uT,uRain,uPx,uC,uLod; uniform vec3 uFog;\n' +
    'const vec2 E=vec2(0.,3.7); const float T=.55;\n' +
    'float h2(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); } float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }\n' +
    'vec2 hu(vec2 p){ return vec2((p.x+14.5)/29.,(8.9-p.y)/12.5); } vec3 H(vec2 p){ return textureLod(tH,hu(p),uLod).rgb; } vec4 P(vec2 p){ return texture(tP,(p-uF.xy)/(uF.zw-uF.xy)); } float W(vec2 p){ return texture(tW,vec2((p.x+8.2)/16.4,(p.y+3.3)/11.8)).r; }\n' +
    'void main(){ vec2 p=mix(uWin.xy,uWin.zw,uv); vec4 a=texture(tA,hu(p)); vec3 c=H(p); if(p.y>8.86) { c=uFog; a=vec4(1.,0.,0.,1.); }\n' +
    // дождь идёт только снаружи дома
    ' if(uRain>.003){ float ax=abs(p.x), top=5.93+(7.25-ax)*.34; bool out_=p.y>top||ax>7.86||(ax>7.25&&p.y<top-.3); float hv=1.; if(p.x>-5.06&&p.x<-4.39&&p.y>5.95){ out_=true; hv=smoothstep(top-.55,top-.02,p.y); } if(out_&&a.g<.5){ float g=0.; for(int l=0;l<3;l++){ float fl=float(l); vec2 q=p; q.x+=q.y*(.10+.02*fl); float w=.17-.035*fl; float k=floor(q.x/w); float r=h2(vec2(k,fl*7.+3.)); float len=1.5+1.4*r; float y=fract((q.y+uT*(9.5-1.8*fl)+r*19.)/len); float on=step(.42,h2(vec2(k,floor((q.y+uT*(9.5-1.8*fl)+r*19.)/len)+fl*31.))); float dx=abs(fract(q.x/w)-.5)*w; float s=smoothstep(.0,.02,y)*(1.-smoothstep(.12,.34-.05*fl,y)); g+=on*s*(1.-smoothstep(uPx*.4,uPx*1.3,dx))*(.5-.12*fl); }\n' +
    '   float ed=smoothstep(uWin.w,uWin.w-1.2,p.y); float gl=ed*uRain; c=mix(c,vec3(.60,.70,.77),gl*hv*.34*(1.-.35*a.b)); c=mix(c,vec3(.36,.53,.65),min(1.,g)*gl*(.35+.65*hv)*.75);\n' +
    '   float d=p.y-top; if(ax<7.86&&d>-.01&&d<.2){ float tk=floor(uT*11.); float cx=floor(p.x/.055); float r=h2(vec2(cx,tk)); if(r>.80){ float fx=abs(fract(p.x/.055)-.5)*.055; float hh=.03+.13*h2(vec2(cx,tk+9.)); c=mix(c,vec3(1.),uRain*.85*step(d,hh)*step(hh*.45,d)*smoothstep(uPx*1.1,uPx*.4,fx)); } } } }\n' +
    // сырость в срезе стен и перекрытий
    ' float w0=W(p); vec3 dc=c; if(a.g>.003){ float n=vn(p*7.)*.6+vn(p*21.)*.4; float w=smoothstep(.02,.95,w0*(.62+.62*n)); vec3 dm=mix(mix(vec3(.030,.235,.36),vec3(.075,.345,.495),w),mix(vec3(.085,.215,.27),vec3(.20,.29,.28),w),uC); c=mix(c,dm,min(1.,w*1.5)*a.g); dc=c; }\n' +
    ' if(a.g<.997&&a.b>.02&&abs(p.x)<8.1&&p.y<7.4){ float zs=min(a.r*4.,3.6); vec2 dir=(p-E)/19.; vec2 q=p+dir*zs; float t=uT;\n' +
    // мокрый пол и кромка на стене там, где вода уже была
    '  float yf=q.y>3.05?3.13:q.y>.28?.35:-2.35, hf=q.y-yf; float ww=smoothstep(.04,.6,W(vec2(q.x,yf-.07))), hg=(.10+.26*vn(vec2(q.x*2.3+zs,3.))+.07*vn(vec2(q.x*13.+zs*5.,7.)))*ww; float fl=ww*(1.-smoothstep(.02,.05,hf)), wk=ww*(1.-smoothstep(hg*.45,hg+.01,hf))*(1.-.35*smoothstep(0.,.3,hf)); c*=mix(vec3(1.),vec3(.70,.73,.76),max(fl*.55,wk*.5)*(1.-a.g));\n' +
    // луч через комнату: где он входит в воду и сколько в ней идёт. Рябь вглубь разбивает брызги на капли
    '  const int N=24; bool in0=false; float L=0.,zi=-1.,cn=0.,fo=0.,dz=zs/float(N),pr=0.; vec2 qi=p; vec4 f0=P(p); for(int i=0;i<=N;i++){ float z=i==N?max(0.,zs-.004):dz*float(i); vec2 r=p+dir*z; vec4 f=i==0?f0:P(r); if(f.r<.2){ pr=-T; continue; } float m=f.a/f.r; float nz=vn(vec2(r.x*3.1+r.y*2.+t*.35,z*4.6-t*.55))-.5; float thin=1.-smoothstep(1.2,4.2,f.r); float s=min(f.r*(1.+nz*(.35+1.7*thin)*smoothstep(0.,.25,z))-T,(f.g/f.r*(1.+nz*.5)-z)*3.); if(s>0.){ if(zi<0.){ in0=i==0; float k=i==0?0.:clamp(s/(s-pr+1e-4),0.,1.); zi=max(0.,z-k*dz); qi=p+dir*zi; cn=f.b/f.r; fo=m; L+=k*dz; } else L+=dz; } pr=s; }\n' +
    '  if(zi>=0.){ float e=.02; float fx=P(qi+vec2(e,0.)).r-P(qi-vec2(e,0.)).r, fy=P(qi+vec2(0.,e)).r-P(qi-vec2(0.,e)).r; vec2 g=vec2(fx,fy)/(2.*e); float gm=length(g); vec2 n=-g/max(gm,1e-3); bool fr=in0; vec3 sg=mix(vec3(.80,.245,.095),vec3(.75,1.0,1.75),cn), sc=mix(vec3(.035,.235,.40),vec3(.27,.225,.13),cn), w; float al;\n' +
    '   vec2 rp=vec2(vn(vec2(qi.x*7.+t*1.1,zi*5.-t*.7))-.5,vn(vec2(qi.x*6.-t*.9,zi*6.+t*.8+9.))-.5); float act=.3+1.5*fo;\n' +
    // срез: тонкая струя — выпуклая, глубокая вода — стеклянная плита
    '   if(fr){ al=max(clamp(.5+(f0.r-T)/max(gm,1.)/uPx,0.,1.),smoothstep(0.,.13,L)); float k=max(f0.r-T,0.); float body=smoothstep(1.6,4.6,max(f0.r,P(p-vec2(0.,.10)).r)); vec2 fn=vec2(vn(qi*vec2(17.,11.)+vec2(0.,t*4.))-.5,vn(qi*vec2(13.,15.)+vec2(7.,t*3.4))-.5)*(.25+1.1*fo)*(1.-.75*body); vec3 Nn=normalize(vec3(n*min(2.4,gm*.045)*exp(-k*.85)*(1.-.85*body)+fn,1.)); float thk=min(p.y<-2.38?L*14.:L,2.4)*(.4+.6*(1.-exp(-k*1.4))); vec2 pp=p-Nn.xy*(.05+.05*min(1.,L)); if(texture(tA,hu(pp)).g>.4) pp=p; vec3 bg=pp==p?c:H(pp); bg=mix(bg,c,.25);\n' +
    '    vec3 tr=exp(-sg*thk); w=bg*tr+sc*(1.-tr); w*=mix(1.,.80,(1.-Nn.z)*(1.-body)); float F=.03+.75*pow(1.-Nn.z,2.2); vec3 en=mix(vec3(.20,.30,.38),vec3(.93,.965,1.),smoothstep(-.35,.75,Nn.y-Nn.x*.35)); w=mix(w,mix(en,en*vec3(.86,.80,.62),cn),F*(1.-.55*body)); vec3 h1=normalize(vec3(-.42,.62,1.)); float sp=pow(max(dot(Nn,h1),0.),70.); w+=vec3(1.,.985,.95)*sp*(.75-.35*cn)*(1.-body*.8);\n' +
    '    float ds=(f0.r-T)/max(gm,1.); w+=mix(vec3(.55,.66,.72),vec3(.32,.28,.18),cn)*exp(-ds*ds/(uPx*uPx*2.2))*max(n.y,0.)*body*.5; }\n' +
    // зеркало воды: отражает заднюю стену, под ним виден пол
    '   else { al=smoothstep(0.,.13,L)*smoothstep(-.02,.05,L); vec2 pp=p+rp*.045*act; if(texture(tA,hu(pp)).g>.4) pp=p; vec3 bg=pp==p?c:H(pp); vec3 tr=exp(-sg*min(L,2.4)*.62); w=bg*tr+sc*(1.-tr); float cs=clamp(abs(dir.y)*1.5+.05+rp.y*.16*act,.02,1.); float F=pow(1.-cs,5.)*.72; vec2 b=qi+(3.6-zi)*vec2(dir.x+rp.x*.30*act,-dir.y+rp.y*.14*act); vec2 mm=E+(b-E)*19./22.6; vec3 re=texture(tA,hu(mm)).g>.5?w:H(mm); w=mix(w,re,F); w+=vec3(1.,.98,.94)*pow(max(0.,.5+rp.x*.7+rp.y*.75),9.)*.55*act; }\n' +
    '   float fm=smoothstep(.42,1.02,fo+(vn(qi*17.+vec2(0.,t*3.))*.65+vn(qi*41.+vec2(3.,t*4.))*.35-.5)*.6); w=mix(w,mix(vec3(.90,.95,.975),vec3(.66,.60,.46),cn),fm*(fr?.55:.35)); c=mix(c,w,al); } c=mix(c,dc,a.g); }\n' +
    ' o=vec4(c,1.); }';

  function start() {
    if (started) return;
    started = true;
    var cv = document.createElement('canvas'),
      gl = cv.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        failIfMajorPerformanceCaveat: true,
      });
    if (
      !gl ||
      (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
    )
      return;
    var lite = small.matches || (navigator.hardwareConcurrency || 8) < 6,
      D = lite ? 0.062 : 0.045,
      MAX = lite ? 2600 : 5000,
      WW = 164,
      WH = 118;
    cv.className = 'flood__cv';
    cv.setAttribute('aria-hidden', 'true');
    function load(u) {
      return new Promise(function (ok, no) {
        var im = new Image();
        im.onload = function () {
          ok(im);
        };
        im.onerror = no;
        im.src = u;
      });
    }
    var s = small.matches ? '-s' : '';
    Promise.all([load('img/house' + s + '.webp'), load('img/house-map' + s + '.webp')]).then(
      function (I) {
        try {
          boot(I);
        } catch (e) {
          cv.remove();
        }
      },
      function () {},
    );

    function boot(I) {
      function sh(t, s) {
        var o = gl.createShader(t);
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
        return o;
      }
      function pr(v, f) {
        var p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, v));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f));
        gl.bindAttribLocation(p, 0, 'q');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        return p;
      }
      var P1 = pr(PV, PF),
        P2 = pr(VS, FS),
        u = function (p, n) {
          return gl.getUniformLocation(p, n);
        },
        U = {};
      ['uWin', 'uF', 'uT', 'uRain', 'uPx', 'uFog', 'uC', 'uLod', 'tH', 'tA', 'tP', 'tW'].forEach(
        function (n) {
          U[n] = u(P2, n);
        },
      );
      var quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      var pb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.bufferData(gl.ARRAY_BUFFER, MAX * 16, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.enableVertexAttribArray(1);
      gl.bindBuffer(gl.ARRAY_BUFFER, pb);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(1, 1);
      function tex(f) {
        var t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
        return t;
      }
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      var mt = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if (I[0].naturalWidth > mt) throw new Error('texture');
      var tH = tex(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, I[0]);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      var tA = tex(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, I[1]);
      var tW = tex(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, WW, WH, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(WW * WH));
      var FWn = [-8.2, -3.3, 8.2, 7.9],
        fs = lite ? 34 : 46,
        fw = Math.round(16.4 * fs),
        fh = Math.round(11.2 * fs),
        tP = tex(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
      var fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tP, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('fbo');
      var iw = I[0].naturalWidth;
      I = null;

      var win = [0, 0, 1, 1],
        m = 50,
        cw = 0,
        ch = 0,
        dpr = 1,
        rain = 0,
        T = 0,
        n = 0,
        busy = false,
        buf = new Float32Array(MAX * 4),
        wetB = new Uint8Array(WW * WH),
        hand,
        pour,
        src,
        handT = 0,
        last = 0,
        raf = 0,
        acc = 0,
        fog = [0.847, 0.89, 0.918],
        foul = 0,
        wk = null,
        S = null,
        dirty = true,
        fine = 1,
        seenF = 0,
        slowF = 0,
        above = document.getElementById('hidden');
      function place() {
        var host = small.matches ? flood : sec;
        if (cv.parentNode !== host) host.insertBefore(cv, host.firstChild);
        var fr = flood.getBoundingClientRect(),
          sr = host.getBoundingClientRect(),
          w = fr.width,
          h = Math.round(fr.bottom - sr.top);
        m = small.matches ? w / 16.6 : fr.height / 12.5;
        dpr = min(devicePixelRatio || 1, 2);
        dpr = min(dpr, Math.sqrt(4.2e6 / (w * h))) * fine;
        cv.style.height = h + 'px';
        cw = Math.round(w * dpr);
        ch = Math.round(h * dpr);
        if (cv.width !== cw || cv.height !== ch) {
          cv.width = cw;
          cv.height = ch;
        }
        var y0 = small.matches ? -3.25 : -3.6;
        win = [-w / m / 2, y0, w / m / 2, y0 + h / m];
        dirty = true;
      }
      function got(r) {
        busy = false;
        buf = r.buf;
        n = r.n;
        if (r.wet) wetB = r.wet;
        gl.bindBuffer(gl.ARRAY_BUFFER, pb);
        if (n) gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf, 0, n * 4);
        if (r.fresh) {
          gl.bindTexture(gl.TEXTURE_2D, tW);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WW, WH, gl.RED, gl.UNSIGNED_BYTE, wetB);
        }
        dirty = true;
      }
      var opt = { d: D, max: MAX, rate: Math.pow(0.055 / D, 2) },
        wc = 0,
        again = false;
      try {
        wk = new Worker(
          URL.createObjectURL(
            new Blob([FloodSim.toString() + ';(' + workerMain.toString() + ')();'], {
              type: 'text/javascript',
            }),
          ),
        );
        wk.onmessage = function (e) {
          got(e.data);
          if (calm) {
            if (again) {
              again = false;
              still();
            } else draw();
          }
        };
        wk.onerror = function () {
          wk = null;
          buf = new Float32Array(MAX * 4);
          wetB = new Uint8Array(WW * WH);
          S = new FloodSim(opt);
          if (cur >= 0) S.set(cur);
          busy = false;
          if (calm && cur >= 0) still();
        };
        wk.postMessage({ init: opt });
      } catch (e) {
        wk = null;
      }
      if (!wk) S = new FloodSim(opt);
      function sim(k) {
        if (busy) return false;
        if (wk) {
          var g = { n: k, buf: buf, wet: wetB };
          if (src !== undefined) g.src = src;
          if (hand !== undefined) g.hand = hand;
          if (pour !== undefined) g.pour = pour;
          src = hand = pour = undefined;
          busy = true;
          wk.postMessage(g, [buf.buffer, wetB.buffer]);
          return true;
        }
        if (src !== undefined) S.set(src);
        if (hand !== undefined) S.hand(hand);
        if (pour !== undefined) S.pour(pour);
        src = hand = pour = undefined;
        for (var i = 0; i < k; i++) S.step(1 / 120);
        var f = ++wc % 4 === 0 || k > 4;
        if (f) wetB.set(S.wet());
        got({ buf: buf, n: S.out(buf), wet: wetB, fresh: f });
        return true;
      }
      function draw() {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.viewport(0, 0, fw, fh);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (n) {
          gl.useProgram(P1);
          gl.uniform4fv(u(P1, 'uF'), FWn);
          gl.uniform1f(u(P1, 'uR'), D * 0.92);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
          gl.disable(gl.BLEND);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, cw, ch);
        gl.useProgram(P2);
        gl.uniform4fv(U.uWin, win);
        gl.uniform4fv(U.uF, FWn);
        gl.uniform1f(U.uT, T);
        gl.uniform1f(U.uRain, rain);
        gl.uniform1f(U.uPx, 1 / (m * dpr));
        gl.uniform3fv(U.uFog, fog);
        gl.uniform1f(U.uC, foul);
        gl.uniform1f(U.uLod, max(0, Math.log(iw / (29 * m * dpr)) / Math.LN2 - 0.35));
        [
          [tH, 'tH'],
          [tA, 'tA'],
          [tP, 'tP'],
          [tW, 'tW'],
        ].forEach(function (t, i) {
          gl.activeTexture(gl.TEXTURE0 + i);
          gl.bindTexture(gl.TEXTURE_2D, t[0]);
          gl.uniform1i(U[t[1]], i);
        });
        gl.activeTexture(gl.TEXTURE0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      function frame(t) {
        raf = 0;
        if (!seen || document.hidden || gl.isContextLost()) {
          last = 0;
          return;
        }
        if (cur < 0 && !dirty) {
          last = 0;
          return;
        }
        // пока сверху ещё виден разрез пола (#hidden, тоже объёмная сцена), рисуем через кадр; window.Pace.turn - общий счётчик кадров, чтобы не попадать в один
        var q = window.Pace.turn || (window.Pace.turn = { t: 0, n: 0 }),
          two = above && above.getBoundingClientRect().bottom > 0;
        if (q.t !== t) {
          q.t = t;
          q.n++;
        }
        q.flood = t;
        if (two && !(q.n % 2)) {
          wake();
          return;
        }
        // видеокарта не успевает: рисуем воду чуть мельче, физика та же
        if (last && t - last < 200 && !two && !window.Pace.low) {
          seenF++;
          if (t - last > 25) slowF++;
          if (seenF >= 120) {
            if (slowF > 60 && fine > 0.6) {
              fine = max(0.6, fine - 0.2);
              place();
            }
            seenF = slowF = 0;
          }
        }
        dirty = false;
        var dt = last ? min(0.034, (t - last) / 1000) : 0.016;
        last = t;
        T += dt;
        rain += ((cur === 2 ? 1 : 0) - rain) * min(1, dt * 2.4);
        foul += ((cur === 3 ? 1 : 0) - foul) * min(1, dt * 1.6);
        if (handT && t - handT > 60) {
          handT = 0;
          hand = null;
        }
        acc = min(acc + dt * 120, 5);
        if (cur >= 0 && acc >= 1) {
          var k = Math.floor(acc);
          if (sim(k)) acc -= k;
        }
        draw();
        wake();
      }
      function wake() {
        if (!raf && seen && !calm) raf = window.Pace.frame(frame, 20000);
      }
      // спокойный режим: вода уже растеклась, движения нет
      function still() {
        rain = cur === 2 ? 1 : 0;
        foul = cur === 3 ? 1 : 0;
        T = 4;
        if (busy) {
          again = true;
          return;
        }
        if (wk) {
          busy = true;
          wk.postMessage({ reset: 1, src: cur, n: 1600, buf: buf, wet: wetB }, [buf.buffer, wetB.buffer]);
        } else {
          S = new FloodSim(opt);
          src = cur;
          sim(1600);
          draw();
        }
      }
      api = {
        source: function (i) {
          src = i;
          if (calm) still();
          else wake();
        },
        wake: function () {
          if (calm) draw();
          else wake();
        },
      };

      // ── рука: вода расступается, источник включается нажатием на него, по комнате можно лить ──
      function world(e) {
        var r = cv.getBoundingClientRect();
        return {
          x: win[0] + ((e.clientX - r.left) / r.width) * (win[2] - win[0]),
          y: win[3] - ((e.clientY - r.top) / r.height) * (win[3] - win[1]),
        };
      }
      function what(p) {
        var ax = Math.abs(p.x),
          top = 5.93 + (7.25 - ax) * 0.34;
        if (p.x > 3.95 && p.x < 4.75 && p.y > 3.1 && p.y < 5.55) return 0;
        if (p.x > 5.7 && p.x < 7 && p.y > 0.33 && p.y < 1.4) return 1;
        if ((p.x > -5.4 && p.x < -4.1 && p.y > 5.75) || (p.y > top && ax < 9 && p.y < 9.4)) return 2;
        if (p.x > 3.6 && p.x < 8.2 && p.y < -2.36 && p.y > -3.2) return 3;
        return ax < 7 && p.y > -2.35 && p.y < top - 0.3 ? 'in' : -1;
      }
      var pv = null,
        down = false;
      function lit(k) {
        items.forEach(function (it, i) {
          it.classList.toggle('is-hot', i === k);
        });
        cv.style.cursor = k >= 0 ? 'pointer' : '';
      }
      if (!calm) {
        cv.addEventListener('pointermove', function (e) {
          var p = world(e),
            t = performance.now(),
            w = what(p);
          if (e.pointerType === 'mouse') lit(typeof w === 'number' ? w : -1);
          if (pv && t > pv.t) {
            var d = max(0.008, (t - pv.t) / 1000),
              vx = max(-7, min(7, (p.x - pv.x) / d)),
              vy = max(-7, min(7, (p.y - pv.y) / d));
            hand = { x: p.x, y: p.y, vx: vx, vy: vy };
            handT = t;
            if (down) pour = w === 'in' ? { x: p.x, y: p.y, vx: vx } : null;
          }
          pv = { x: p.x, y: p.y, t: t };
          wake();
        });
        cv.addEventListener('pointerleave', function () {
          pv = null;
          hand = null;
          lit(-1);
        });
        cv.addEventListener('pointerdown', function (e) {
          if (e.button) return;
          var p = world(e),
            w = what(p);
          if (w === 'in' && cur >= 0) {
            down = true;
            pour = { x: p.x, y: p.y, vx: 0 };
            try {
              cv.setPointerCapture(e.pointerId);
            } catch (x) {}
          }
        });
        var up = function () {
          if (down) {
            down = false;
            pour = null;
          }
        };
        cv.addEventListener('pointerup', up);
        cv.addEventListener('pointercancel', up);
      }
      cv.addEventListener('click', function (e) {
        var w = what(world(e));
        if (typeof w === 'number' && w >= 0) pick(w, true);
      });
      cv.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        cv.remove();
        api = null;
      });

      place();
      if (window.ResizeObserver)
        new ResizeObserver(function () {
          place();
          if (calm && cur >= 0) draw();
          else draw();
        }).observe(sec);
      else addEventListener('resize', place);
      small.addEventListener && small.addEventListener('change', place);
      document.addEventListener('visibilitychange', wake);
      draw();
      if (cur >= 0) api.source(cur);
      wake();
    }
  }
})();
