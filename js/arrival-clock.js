/* Перекидное табло первого экрана: время в Эверетте + 30 минут, обещанных Encore.
   Каждый листок — маятник на оси: толчок мотора, падение под своим весом, отскок от стопки. */
(function () {
  'use strict';
  var board = document.getElementById('board'),
    word = document.getElementById('arrive-word'),
    live = document.getElementById('arrive-live');
  if (!board || !window.Intl) return;
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches,
    PI = Math.PI,
    fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch (e) {
    return;
  }
  function arrival() {
    // округляем вверх: обещать на минуту раньше нельзя
    var t = {},
      p = fmt.formatToParts(new Date(Math.ceil(Date.now() / 60000) * 60000 + 30 * 60000));
    p.forEach(function (x) {
      t[x.type] = x.value;
    });
    return [t.hour, t.minute[0], t.minute[1], t.dayPeriod.toUpperCase()];
  }
  function seq(a, b) {
    var r = [];
    for (; a <= b; a++) r.push(String(a));
    return r;
  }

  function Cell(cls, chars) {
    var el = (this.el = document.createElement('span'));
    el.className = 'flap ' + cls;
    el.innerHTML =
      '<i class="t"><b></b></i><i class="d"><b></b></i><span class="flap__leaf"><i class="t"><b></b></i><i class="d"><b></b></i></span>';
    var b = el.querySelectorAll('b');
    this.b = { top: b[0], bot: b[1], front: b[2], back: b[3] };
    this.leaf = el.querySelector('.flap__leaf');
    this.chars = chars;
    this.i = 0;
    this.left = 0;
    this.a = 0;
    this.v = 0;
    this.bend = 0;
    this.fall = false;
    this.wait = 0;
    this.draw();
    var me = this;
    el.addEventListener('pointermove', function (e) {
      if (calm || e.pointerType !== 'mouse') return;
      var r = el.getBoundingClientRect();
      me.bend = 0.62 * Math.max(0, 1 - Math.abs((e.clientY - r.top) / r.height - 0.22) / 0.62);
      kick();
    }); // палец отгибает верхний листок
    el.addEventListener('pointerleave', function () {
      me.bend = 0;
      kick();
    });
    el.addEventListener('click', function () {
      if (calm || me.left) return;
      me.bend = 0;
      me.left = chars.length;
      kick();
    }); // прокрутить барабан целиком
  }
  Cell.prototype.draw = function () {
    // за верхним листком всегда уже стоит следующий знак
    var c = this.chars,
      n = c[this.i],
      m = c[(this.i + 1) % c.length],
      b = this.b;
    b.front.textContent = b.bot.textContent = n;
    b.top.textContent = b.back.textContent = m;
    this.pose();
  };
  Cell.prototype.pose = function () {
    var a = Math.max(0, Math.min(PI, this.a)),
      q = a / PI,
      L = this.leaf.children,
      H = this.el.children;
    this.leaf.style.setProperty('--a', ((a * 180) / PI).toFixed(2));
    L[0].style.setProperty('--s', (0.72 * Math.min(1, q * 2)).toFixed(3));
    L[1].style.setProperty('--s', (0.6 * Math.max(0, 2 - q * 2)).toFixed(3));
    H[0].style.setProperty('--s', (0.6 * Math.max(0, 1 - q * 2.4)).toFixed(3));
    H[1].style.setProperty(
      '--s',
      (q > 0.3 ? 0.5 * Math.min(1, (q - 0.3) * 1.6) * (a < PI ? 1 : 0) : 0).toFixed(3),
    );
  };
  Cell.prototype.go = function (ch, wait) {
    var n = this.chars.length,
      at = (this.i + this.left) % n;
    this.left += (this.chars.indexOf(ch) - at + n) % n;
    this.wait = wait || 0;
    if (calm) {
      this.i = (this.i + this.left) % n;
      this.left = 0;
      this.draw();
    }
  };
  Cell.prototype.step = function (dt) {
    if (this.wait > 0) {
      this.wait -= dt;
      return true;
    }
    var h = dt / 4,
      k,
      fast = this.left > 1;
    if (!this.fall && this.left > 0) {
      this.fall = true;
      this.v = Math.max(this.v, fast ? 15 : 6.5);
    }
    for (k = 0; k < 4; k++) {
      if (this.fall) {
        this.v += ((fast ? 620 : 175) * Math.sin(Math.max(this.a, 0.05)) - 1.4 * this.v) * h;
        this.a += this.v * h;
        if (this.a >= PI) {
          this.a = PI;
          if (fast || this.v < 3) {
            this.i = (this.i + 1) % this.chars.length;
            this.left--;
            this.fall = false;
            this.a = 0;
            this.v = 0;
            this.draw();
            break;
          }
          this.v *= -0.2;
        }
      } else {
        this.v += (-210 * (this.a - this.bend) - 13 * this.v) * h;
        this.a += this.v * h;
        if (this.a < 0) {
          this.a = 0;
          this.v *= -0.25;
        }
      }
    }
    this.pose();
    return this.fall || this.left > 0 || Math.abs(this.v) > 0.01 || Math.abs(this.a - this.bend) > 0.002;
  };

  var cells = [
      new Cell('flap--h', seq(1, 12)),
      new Cell('', seq(0, 5)),
      new Cell('', seq(0, 9)),
      new Cell('flap--ap', ['AM', 'PM']),
    ],
    running = false,
    prev = 0,
    shown = '';
  function advance(dt) {
    var on = false;
    cells.forEach(function (c) {
      if (c.step(dt)) on = true;
    });
    return on;
  }
  function loop(now) {
    var dt = Math.min(0.034, (now - prev) / 1000 || 0.016);
    prev = now;
    if (advance(dt)) requestAnimationFrame(loop);
    else running = false;
  }
  function kick() {
    if (running) return;
    running = true;
    prev = performance.now();
    requestAnimationFrame(loop);
  }
  function set(first) {
    var t = arrival(),
      s = t[0] + ':' + t[1] + t[2] + ' ' + t[3];
    if (s === shown) return;
    shown = s;
    live.textContent = s;
    cells.forEach(function (c, i) {
      if (first) {
        var n = c.chars.length;
        c.i = calm ? 0 : (c.chars.indexOf(t[i]) - [5, 4, 9, 1][i] + n) % n;
        c.draw();
      }
      c.go(t[i], first ? 0.35 + i * 0.12 : i * 0.05);
    });
    kick();
  }
  board.textContent = '';
  board.classList.remove('board--0');
  cells.forEach(function (c, i) {
    board.appendChild(c.el);
    if (!i) {
      var d = document.createElement('span');
      d.className = 'board__c';
      board.appendChild(d);
    }
  });
  word.textContent = 'by';
  set(true);
  (function tick() {
    setTimeout(
      function () {
        set(false);
        tick();
      },
      60000 - (Date.now() % 60000) + 40,
    );
  })();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) set(false);
  });
  // наводишь на звонок — по табло пробегает волна
  var call = document.querySelector('.arrive__call');
  if (call && !calm)
    call.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse') return;
      cells.forEach(function (c, i) {
        setTimeout(function () {
          if (!c.left) {
            c.v += 8;
            kick();
          }
        }, i * 60);
      });
    });
})();
