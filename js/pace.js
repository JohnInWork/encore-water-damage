/* Темп страницы: все объёмные сцены просят кадр здесь, а не у браузера напрямую.
   Пока человек двигает мышью, листает или нажимает - до 60 кадров в секунду, даже если экран умеет 120.
   Замер на несколько секунд - 30 кадров: капли и вентилятор этого не замечают, а видеокарта отдыхает.
   Минуту никто ничего не трогал - полная пауза. Первое же движение всё возвращает. */
(function () {
  'use strict';
  var raf = window.requestAnimationFrame.bind(window),
    now = function () {
      return performance.now();
    };
  var FAST = 12.5,
    LAZY = 29,
    SLEEP = 60000,
    q = [],
    seen = new WeakMap(),
    armed = false,
    timer = 0,
    touch = now(),
    asleep = false,
    weak = false,
    sumT = 0,
    sumN = 0,
    bad = 0;
  function gap(e, idle) {
    return weak || idle > e.rest ? LAZY : FAST;
  }
  function arm() {
    if (armed || timer || !q.length) return;
    var t = now(),
      idle = t - touch,
      w = 1e9,
      i,
      e;
    if (idle > SLEEP) {
      asleep = true;
      return;
    }
    for (i = 0; i < q.length; i++) {
      e = q[i];
      w = Math.min(w, gap(e, idle) === FAST ? 0 : LAZY - 8 - (t - (seen.get(e.f) || 0)));
    }
    if (w > 5) {
      timer = setTimeout(function () {
        timer = 0;
        armed = true;
        raf(tick);
      }, w);
      return;
    }
    armed = true;
    raf(tick);
  }
  function tick(t) {
    armed = false;
    var list = q,
      idle = now() - touch,
      i,
      e,
      g,
      d;
    q = [];
    for (i = 0; i < list.length; i++) {
      e = list[i];
      g = gap(e, idle);
      d = t - (seen.get(e.f) || 0);
      if (d < g) {
        q.push(e);
        continue;
      }
      if (g === FAST && !e.lazy && d < 200) watch(d);
      Pace.low = g === LAZY || e.lazy === true;
      seen.set(e.f, t);
      try {
        e.f(t);
      } catch (x) {
        setTimeout(
          function (x) {
            throw x;
          },
          0,
          x,
        );
      }
    }
    Pace.low = false;
    idle = now() - touch;
    for (i = 0; i < q.length; i++) q[i].lazy = gap(q[i], idle) === LAZY;
    arm();
  }
  // сцена уже убавила чёткость, а кадры всё равно не успевают: ровные 30 лучше рваных 40
  function watch(d) {
    sumT += d;
    if (++sumN < 90) return;
    bad = sumT / sumN > 25 ? bad + 1 : 0;
    sumT = sumN = 0;
    if (bad >= 5) weak = true;
  }
  function woke() {
    touch = now();
    if (asleep) {
      asleep = false;
      arm();
    }
  }
  ['pointermove', 'pointerdown', 'pointerup', 'touchmove', 'wheel', 'scroll', 'keydown', 'focusin'].forEach(
    function (n) {
      window.addEventListener(n, woke, { passive: true, capture: true });
    },
  );
  window.addEventListener('resize', woke);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) woke();
  });
  var Pace = (window.Pace = {
    low: false, // кадр был длинным нарочно: сцене не надо из-за этого снижать чёткость
    frame: function (f, rest) {
      q.push({ f: f, rest: rest || 4000, lazy: false });
      arm();
      return 1;
    },
    drop: function (f) {
      q = q.filter(function (e) {
        return e.f !== f;
      });
    },
    info: function () {
      return { queue: q.length, asleep: asleep, weak: weak, idle: Math.round(now() - touch) };
    },
    test: function (ms) {
      SLEEP = ms;
    },
  });
})();
