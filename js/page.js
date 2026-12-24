/* Поведение шапки и блоков ниже первого экрана.
   Всё движение — на пружинах: у вещи есть масса, она догоняет цель и чуть перелетает.
   Общий цикл кадров работает только пока что-то движется. */
(function () {
  'use strict';
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(s, c) {
    return (c || document).querySelector(s);
  }
  function $$(s, c) {
    return Array.prototype.slice.call((c || document).querySelectorAll(s));
  }
  function clamp(x, a, b) {
    return x < a ? a : x > b ? b : x;
  }

  function Spring(k, c, x) {
    this.k = k;
    this.c = c;
    this.x = this.t = x || 0;
    this.v = 0;
  }
  Spring.prototype.step = function (dt) {
    var n = Math.max(1, Math.ceil(dt / 0.008)),
      h = dt / n;
    while (n--) {
      this.v += (this.k * (this.t - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  };
  Spring.prototype.idle = function (e) {
    return Math.abs(this.t - this.x) < e && Math.abs(this.v) < e * 30;
  };

  var subs = [],
    running = false,
    last = 0;
  function kick() {
    if (!running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(loop);
    }
  }
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000) || 0.016,
      busy = false,
      i;
    last = now;
    for (i = 0; i < subs.length; i++) if (subs[i](dt)) busy = true;
    if (busy) requestAnimationFrame(loop);
    else running = false;
  }
  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('resize', kick);

  // ───────── шапка: страница увлекает её за собой, пружина возвращает ─────────
  var top = $('#top'),
    glass = $('.top__glass');
  if (top && glass)
    (function () {
      var y = new Spring(150, 14, calm ? 0 : -96),
        light = new Spring(46, 13, 24),
        lastS = window.scrollY,
        speed = 0,
        darks = $$('[data-dark]'),
        dark = top.classList.contains('is-dark');
      y.t = 0;
      subs.push(function (dt) {
        var s = window.scrollY,
          i,
          r,
          d = false,
          mid = top.offsetTop + glass.offsetHeight / 2;
        speed += ((s - lastS) / dt - speed) * Math.min(1, dt * 12);
        lastS = s;
        if (Math.abs(speed) < 2) speed = 0;
        y.t = calm ? 0 : clamp(-speed / 95, -12, 16);
        y.step(dt);
        light.t = 50 + 34 * Math.sin(s / 430);
        light.step(dt);
        glass.style.setProperty('--ty', y.x.toFixed(2) + 'px');
        glass.style.setProperty('--lx', light.x.toFixed(1) + '%');
        for (i = 0; i < darks.length; i++) {
          r = darks[i].getBoundingClientRect();
          if (r.top <= mid && r.bottom >= mid) {
            d = true;
            break;
          }
        }
        if (d !== dark) {
          dark = d;
          top.classList.toggle('is-dark', d);
        } // над тёмным блоком стекло темнеет, текст и логотип светлеют
        return speed !== 0 || !y.idle(0.02) || !light.idle(0.05);
      });

      // подсветка пункта меню перетекает от ссылки к ссылке
      var nav = $('.top__nav'),
        hl = $('.top__hl');
      if (nav && hl) {
        var hx = new Spring(300, 25, 0),
          hw = new Spring(300, 25, 60),
          on = false;
        $$('a', nav).forEach(function (a) {
          function go() {
            hx.t = a.offsetLeft;
            hw.t = a.offsetWidth;
            if (!on) {
              on = true;
              hx.x = hx.t;
              hw.x = hw.t;
              hx.v = hw.v = 0;
              hl.style.opacity = 1;
            }
            if (calm) {
              hx.x = hx.t;
              hw.x = hw.t;
            }
            kick();
          }
          a.addEventListener('pointerenter', go);
          a.addEventListener('focus', go);
        });
        var off = function () {
          on = false;
          hl.style.opacity = 0;
        };
        nav.addEventListener('pointerleave', off);
        nav.addEventListener('focusout', function (e) {
          if (!nav.contains(e.relatedTarget)) off();
        });
        subs.push(function (dt) {
          hx.step(dt);
          hw.step(dt);
          hl.style.transform = 'translateX(' + hx.x.toFixed(1) + 'px)';
          hl.style.width = Math.max(8, hw.x).toFixed(1) + 'px';
          return !(hx.idle(0.05) && hw.idle(0.05));
        });
      }
    })();

  // ───────── ход работ: номер шага загорается, когда до него дочитали ─────────
  var steps = $$('.pstep'),
    stepsBox = $('.process__list');
  if (steps.length)
    subs.push(function () {
      var b = stepsBox.getBoundingClientRect(),
        vh = window.innerHeight,
        mid = vh * 0.46,
        best = 0,
        bd = 1e9;
      if (b.bottom < -100 || b.top > vh + 100) return false;
      steps.forEach(function (el, i) {
        var r = el.getBoundingClientRect(),
          d = Math.abs((r.top + r.bottom) / 2 - mid);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      steps.forEach(function (el, i) {
        el.classList.toggle('is-on', i === best);
        el.classList.toggle('is-done', i < best);
      });
      return false;
    });

  // ───────── пол в разрезе: слои расходятся по мере прокрутки, модель поворачивается за курсором ─────────
  var xr = $('#xray');
  if (xr)
    (function () {
      var e = new Spring(60, 13, calm ? 1 : 0),
        rx = new Spring(70, 14, 58),
        rz = new Spring(70, 14, -38),
        items = $$('.hitem'),
        box = $('.hidden__items');
      if (calm) xr.style.setProperty('--e', 1);
      xr.addEventListener('pointermove', function (ev) {
        if (ev.pointerType === 'touch' || calm) return;
        var r = xr.getBoundingClientRect();
        rz.t = -38 + ((ev.clientX - r.left) / r.width - 0.5) * 24;
        rx.t = 58 - ((ev.clientY - r.top) / r.height - 0.5) * 12;
        kick();
      });
      xr.addEventListener('pointerleave', function () {
        rx.t = 58;
        rz.t = -38;
        kick();
      });
      subs.push(function (dt) {
        var r = xr.getBoundingClientRect(),
          vh = window.innerHeight;
        if (r.bottom < -200 || r.top > vh + 200) return false;
        e.t = calm ? 1 : clamp((vh * 0.98 - (r.top + r.height * 0.45)) / (vh * 0.5), 0, 1);
        e.step(dt);
        rx.step(dt);
        rz.step(dt);
        xr.style.setProperty('--e', clamp(e.x, 0, 1.06).toFixed(3));
        xr.style.setProperty('--rx', rx.x.toFixed(2) + 'deg');
        xr.style.setProperty('--rz', rz.x.toFixed(2) + 'deg');
        return !(e.idle(0.002) && rx.idle(0.02) && rz.idle(0.02));
      });
      function focus(it) {
        items.forEach(function (o) {
          o.classList.toggle('is-on', o === it);
        });
        if (it) xr.dataset.focus = it.dataset.focus;
        else delete xr.dataset.focus;
      }
      items.forEach(function (it) {
        it.addEventListener('pointerenter', function (ev) {
          if (ev.pointerType !== 'touch') focus(it);
        });
        it.addEventListener('focusin', function () {
          focus(it);
        });
        it.addEventListener('click', function () {
          focus(it);
        });
      });
      if (box)
        box.addEventListener('pointerleave', function (ev) {
          if (ev.pointerType !== 'touch') focus(null);
        });
    })();

  // ───────── фото компании: едет чуть медленнее страницы ─────────
  var ph = $('.company__photo'),
    phImg = ph && $('img', ph);
  if (phImg && !calm)
    subs.push(function () {
      var r = ph.getBoundingClientRect(),
        vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) return false;
      phImg.style.setProperty(
        '--py',
        (((r.top + r.height / 2) / vh - 0.5) * -r.height * 0.08).toFixed(1) + 'px',
      );
      return false;
    });

  // ───────── карта: маршрут от базы до Эверетта ─────────
  var map = $('#map');
  function buildMap() {
    var M = window.MAPDATA;
    if (!M || map.dataset.done) return;
    map.dataset.done = 1;
    var g = M.geo,
      NS = 'http://www.w3.org/2000/svg',
      svg = $('svg', map),
      i,
      d = '',
      p;
    function P(lon, lat) {
      return [((lon - g.L) / (g.R - g.L)) * g.W, ((g.N - lat) / (g.N - g.S)) * g.H];
    }
    function el(tag, at, txt) {
      var n = document.createElementNS(NS, tag),
        k;
      for (k in at) n.setAttribute(k, at[k]);
      if (txt) n.textContent = txt;
      svg.appendChild(n);
      return n;
    }
    svg.textContent = '';
    el('image', { href: 'img/map.jpg', x: 0, y: 0, width: g.W, height: g.H, preserveAspectRatio: 'none' });
    var rp = [],
      j,
      near,
      q;
    for (i = 0; i < M.route.length; i += 2) {
      p = P(M.route[i], M.route[i + 1]);
      rp.push(p);
      d += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
    }
    for (i = 0; i < M.places.length; i++) {
      p = P(M.places[i][1], M.places[i][2]);
      if (
        M.places[i][0] === 'Everett' ||
        M.places[i][0] === 'Arlington' ||
        p[0] < 1380 ||
        p[0] > 2320 ||
        p[1] < 190 ||
        p[1] > 1200
      )
        continue;
      near = null;
      for (j = 0; j < rp.length; j++) {
        q = rp[j];
        if (
          Math.abs(q[1] - p[1]) < 26 &&
          Math.abs(q[0] - p[0]) < 110 &&
          (!near || Math.abs(q[0] - p[0]) < Math.abs(near[0] - p[0]))
        )
          near = q;
      }
      el(
        'text',
        near
          ? {
              x: near[0] - 26,
              y: p[1],
              'text-anchor': 'end',
              'font-size': 25,
              'font-weight': 500,
              fill: 'rgba(198,224,244,.6)',
            }
          : {
              x: p[0],
              y: p[1],
              'text-anchor': 'middle',
              'font-size': 25,
              'font-weight': 500,
              fill: 'rgba(198,224,244,.6)',
            },
        M.places[i][0],
      );
    }
    el('path', {
      d: d,
      fill: 'none',
      stroke: '#fff',
      'stroke-width': 15,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      pathLength: 1,
      class: 'map__route',
    });
    el('path', {
      d: d,
      fill: 'none',
      stroke: '#f40000',
      'stroke-width': 8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      pathLength: 1,
      class: 'map__route',
    });
    function pin(pt, title, sub, delay, dy) {
      var grp = el('g', { class: 'map__pt', style: '--d:' + delay + 's' });
      svg.appendChild(grp);
      function add(tag, at, txt) {
        var n = document.createElementNS(NS, tag),
          k;
        for (k in at) n.setAttribute(k, at[k]);
        if (txt) n.textContent = txt;
        grp.appendChild(n);
      }
      add('circle', { cx: pt[0], cy: pt[1], r: 22, fill: 'rgba(244,0,0,.4)' });
      add('circle', { cx: pt[0], cy: pt[1], r: 11, fill: '#fff' });
      add(
        'text',
        {
          x: pt[0] - 34,
          y: pt[1] + dy,
          'text-anchor': 'end',
          'font-size': 40,
          'font-weight': 700,
          fill: '#fff',
          'font-family':
            getComputedStyle(document.documentElement).getPropertyValue('--disp').trim() || 'sans-serif',
          'letter-spacing': -0.8,
          stroke: 'rgba(7,30,49,.8)',
          'stroke-width': 8,
          'paint-order': 'stroke',
          'stroke-linejoin': 'round',
        },
        title,
      );
      add(
        'text',
        {
          x: pt[0] - 34,
          y: pt[1] + dy + 36,
          'text-anchor': 'end',
          'font-size': 26,
          'font-weight': 500,
          fill: 'rgba(226,238,248,.9)',
          stroke: 'rgba(7,30,49,.8)',
          'stroke-width': 7,
          'paint-order': 'stroke',
          'stroke-linejoin': 'round',
        },
        sub,
      );
    }
    pin(P(M.base[0], M.base[1]), 'Arlington', 'Encore warehouse', 0.2, 2);
    pin(P(M.dest[0], M.dest[1]), 'Everett', M.miles + ' miles by road', 2.1, 2);
  }

  // ───────── появление блоков ─────────
  var seen = $$('.rv, .tl, .stack, .map');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(
      function (es) {
        es.forEach(function (en) {
          if (!en.isIntersecting) return;
          en.target.classList.add('in');
          io.unobserve(en.target);
        });
      },
      { threshold: 0.22, rootMargin: '0px 0px -6% 0px' },
    );
    seen.forEach(function (n) {
      io.observe(n);
    });
    if (map)
      new IntersectionObserver(
        function (es, o) {
          if (es[0].isIntersecting) {
            buildMap();
            o.disconnect();
          }
        },
        { rootMargin: '700px' },
      ).observe(map);
    var hero = $('#hero'),
      mcall = $('.mcall');
    if (hero && mcall)
      new IntersectionObserver(function (es) {
        var past = !es[0].isIntersecting;
        mcall.classList.toggle('is-on', past);
        document.documentElement.classList.toggle('past-hero', past);
      }).observe(hero);
  } else {
    seen.forEach(function (n) {
      n.classList.add('in');
    });
    if (map) buildMap();
  }

  // ───────── вопросы ─────────
  $$('.faq__q').forEach(function (b) {
    b.addEventListener('click', function () {
      var it = b.closest('.faq__item'),
        open = !it.classList.contains('is-open');
      it.classList.toggle('is-open', open);
      b.setAttribute('aria-expanded', open);
    });
  });

  // ───────── заявка: проверка полей и ответ; отправку подключать здесь ─────────
  var form = $('#assessment-form');
  if (form)
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var st = $('.form__st', form);
      st.textContent = 'Got it. This is a design prototype, so nothing was sent.';
      st.style.color = 'var(--ink)';
    });

  kick();
})();
