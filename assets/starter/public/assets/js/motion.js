/* motion.js — a small, dependency-free motion toolkit. Pairs with motion.css.
   Everything is switched on with data attributes in the HTML; see the comment
   above each block here and the matching block in motion.css.

   How it stays smooth:
   - One scroll listener, one requestAnimationFrame. Every scene reads its
     position first, then all of them write, so layout is measured once a frame.
   - Scenes only update while they are near the screen.
   - Loops stop when off screen, when the visitor presses a pause control and
     under prefers-reduced-motion (which shows each finished state instead). */
(function () {
  'use strict';
  var w = window, d = document, root = d.documentElement;
  function mq(q) { try { return w.matchMedia(q); } catch (e) { return { matches: false }; } }
  function onMq(m, fn) { if (m.addEventListener) m.addEventListener('change', fn); else if (m.addListener) m.addListener(fn); }
  function $(sel, el) { return Array.prototype.slice.call((el || d).querySelectorAll(sel)); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, fallback) { v = parseFloat(v); return isNaN(v) ? fallback : v; }

  /* Test hooks: add ?motion=off to any page address to see the reduced-motion version,
     or ?motion=none to see the page as if this script had failed to load. */
  var mode = null;
  try { mode = new URLSearchParams(w.location.search).get('motion'); } catch (e) {}
  if (mode === 'none') return;
  var reduce = mode === 'off' || mq('(prefers-reduced-motion: reduce)').matches;
  var fine = mq('(hover: hover) and (pointer: fine)').matches;
  var hasIO = 'IntersectionObserver' in w;
  var paused = false;
  root.classList.add('motion');
  if (reduce) root.classList.add('motion-reduce');

  /* ---------- Frame loop: all reads, then all writes ---------- */
  var jobs = [], ticking = false;
  function frame() {
    ticking = false;
    var i;
    for (i = 0; i < jobs.length; i++) if (jobs[i].read) jobs[i].read();
    for (i = 0; i < jobs.length; i++) if (jobs[i].write) jobs[i].write();
  }
  function kick() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  w.addEventListener('scroll', kick, { passive: true });
  w.addEventListener('resize', kick);
  w.addEventListener('load', kick);

  /* near(el, cb): tells cb(true/false) when el comes within a screen of the viewport */
  function near(el, cb, margin) {
    if (!hasIO) { cb(true); return; }
    new IntersectionObserver(function (es) { cb(es[es.length - 1].isIntersecting); }, { rootMargin: margin || '50% 0px' }).observe(el);
  }

  /* ---------- Split text (S2, S3) ----------
     Wraps each word in <span class="w">, keeping any markup inside the element. */
  function split(el) {
    var walker = d.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), nodes = [], n, i = 0;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      var frag = d.createDocumentFragment();
      node.nodeValue.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(d.createTextNode(' ')); return; }
        var s = d.createElement('span');
        s.className = 'w'; s.style.setProperty('--i', i++); s.textContent = part;
        frag.appendChild(s);
      });
      node.parentNode.replaceChild(frag, node);
    });
    return $('.w', el);
  }
  $('[data-split]').forEach(function (el) {
    var words = split(el);
    if (!el.hasAttribute('data-scrub')) return;
    if (reduce) { words.forEach(function (x) { x.classList.add('lit'); }); return; }
    var vis = false, lit = -1, next = 0;
    near(el, function (v) { vis = v; if (v) kick(); });
    jobs.push({
      read: function () {
        if (!vis) return;
        var r = el.getBoundingClientRect(), vh = w.innerHeight;
        // starts as the paragraph passes 85% of the screen, done by the time it reaches 35%
        next = Math.round(clamp((vh * 0.85 - r.top) / (vh * 0.5 + r.height), 0, 1) * words.length);
      },
      write: function () {
        if (!vis || next === lit) return;
        lit = next;
        words.forEach(function (x, i) { x.classList.toggle('lit', i < lit); });
      }
    });
  });

  /* ---------- Reveal on scroll (S1) and line draw (S10) ----------
     Elements that enter in the same moment inside a [data-stagger] parent are
     delayed one after another, so a row of cards arrives as a wave. */
  $('[data-stagger="children"]').forEach(function (g) {
    Array.prototype.forEach.call(g.children, function (k) { if (!k.hasAttribute('data-reveal')) k.setAttribute('data-reveal', ''); });
  });
  $('[data-draw]').forEach(function (p) { p.setAttribute('pathLength', '1'); });
  var reveals = $('[data-reveal], [data-split]:not([data-scrub])');
  // a line draws when its <svg> scrolls in (observing the svg is more reliable than observing a path)
  $('[data-draw]:not([data-scrub])').forEach(function (p) {
    var s = p.ownerSVGElement || p;
    if (reveals.indexOf(s) < 0) reveals.push(s);
  });
  if (!hasIO || reduce) {
    reveals.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    var rio = new IntersectionObserver(function (entries) {
      var order = 0;
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        rio.unobserve(el);
        if (el.closest('[data-stagger]')) el.style.setProperty('--i', order++);
        el.classList.add('is-in');
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0 });
    reveals.forEach(function (el) { rio.observe(el); });
  }

  /* ---------- Scroll progress scenes (S4, S6, S8, S10, S12, S13) ----------
     <div data-progress="pin|view|enter" data-progress-media="(min-width: 1000px)" data-steps="4">
       pin    0 → 1 while a tall wrapper scrolls past its sticky .pin__stage
       view   0 when the element's top enters the screen, 1 when its bottom leaves
       enter  0 when the top enters the screen, 1 when it reaches 30% from the top
     Writes --p on the element (and data-step="1..n" when data-steps is set).
     A <video data-scrub-video> inside is scrubbed to match (see S13). */
  $('[data-progress]').forEach(function (el) {
    var mode = el.getAttribute('data-progress') || 'view';
    var media = el.getAttribute('data-progress-media');
    var m = media ? mq(media) : null;
    var steps = parseInt(el.getAttribute('data-steps'), 10) || 0;
    var video = el.querySelector('[data-scrub-video]');
    var stage = el.querySelector('.pin__stage');
    var vis = false, live = false, p = 0, last = -1, stickyTop = 0;

    function measure() { stickyTop = stage ? num(getComputedStyle(stage).top, 0) : 0; }
    function setLive() {
      var on = !reduce && (!m || m.matches);
      if (on === live) return;
      live = on;
      el.classList.toggle('is-live', on);
      if (on) { measure(); last = -1; kick(); }
      else { el.style.removeProperty('--p'); el.removeAttribute('data-step'); }
    }
    jobs.push({
      read: function () {
        if (!live || !vis) return;
        var r = el.getBoundingClientRect(), vh = w.innerHeight;
        if (mode === 'pin' && stage) {
          var span = el.offsetHeight - stage.offsetHeight;
          p = span > 0 ? (stickyTop - r.top) / span : 1;
        } else if (mode === 'enter') {
          p = (vh - r.top) / (vh * 0.7);
        } else {
          p = (vh - r.top) / (vh + r.height);
        }
        p = clamp(p, 0, 1);
      },
      write: function () {
        if (!live || !vis || Math.abs(p - last) < 0.0005) return;
        last = p;
        el.style.setProperty('--p', p.toFixed(4));
        if (steps) {
          var s = String(Math.min(steps, Math.floor(p * steps) + 1));
          if (el.getAttribute('data-step') !== s) el.setAttribute('data-step', s);
        }
        if (video && video.duration) scrubVideo(video, p);
      }
    });
    near(el, function (v) { vis = v; if (v) kick(); });
    if (m) onMq(m, setLive);
    w.addEventListener('resize', function () { if (live) { measure(); last = -1; } });
    setLive();
  });

  /* S13 Scrubbed video: eased toward the scroll position so it never jumps.
     Needs a video encoded with a keyframe on every frame (see animation-recipes.md). */
  function scrubVideo(v, p) {
    v.pause();
    v._target = p * v.duration;
    if (v._raf) return;
    v._raf = requestAnimationFrame(function step() {
      var diff = v._target - v.currentTime;
      if (Math.abs(diff) < 0.02) { v._raf = 0; return; }
      v.currentTime += diff * 0.22;
      v._raf = requestAnimationFrame(step);
    });
  }

  /* ---------- Count up (S9) ----------
     <b data-count>4.4x</b>  <b data-count data-from="10 keep">Top 2 of 100</b>
     The HTML holds the real value (good for SEO and no-JS). data-from lists a
     start per number in the text: a number, or "keep" to leave that one alone. */
  var NUM = /\d[\d,]*(?:\.\d+)?/g;
  function counter(el) {
    var final = el.textContent, from = (el.getAttribute('data-from') || '').trim().split(/\s+/);
    var parts = [], last = 0, m, n = 0;
    NUM.lastIndex = 0;
    while ((m = NUM.exec(final))) {
      parts.push(final.slice(last, m.index));
      var raw = m[0], to = parseFloat(raw.replace(/,/g, '')), f = from[n++] || '0';
      parts.push({ to: to, from: f === 'keep' ? to : num(f, 0), dec: (raw.split('.')[1] || '').length, commas: raw.indexOf(',') > -1 });
      last = m.index + raw.length;
    }
    parts.push(final.slice(last));
    function paint(k) {
      el.textContent = parts.map(function (part) {
        if (typeof part === 'string') return part;
        var v = part.from + (part.to - part.from) * k;
        var s = part.dec ? v.toFixed(part.dec) : String(Math.round(v));
        return part.commas ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : s;
      }).join('');
    }
    return {
      start: function () { paint(0); },
      end: function () { el.textContent = final; },
      run: function (dur) {
        var t0 = 0; dur = dur || 1600;
        requestAnimationFrame(function step(t) {
          if (!t0) t0 = t;
          var k = Math.min(1, (t - t0) / dur);
          paint(1 - Math.pow(1 - k, 3));
          if (k < 1) requestAnimationFrame(step); else el.textContent = final;
        });
      }
    };
  }
  if (hasIO && !reduce) {
    var cio = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        cio.unobserve(en.target);
        var c = en.target._counter;
        // wait for a parent reveal to fade in, so the count is seen from its start
        setTimeout(function () { c.run(); }, en.target.closest('[data-reveal]') ? 420 : 120);
      });
    }, { threshold: 0.6 });
    $('[data-count]').forEach(function (el) {
      if (el.closest('[data-story]')) return;
      el._counter = counter(el); el._counter.start(); cio.observe(el);
    });
  }

  /* ---------- Looping UI story (A5) ----------
     A tiny timeline for product mockups: things appear, text types, numbers
     count, a button is pressed; it holds, fades and plays again while on screen.
       data-at="600"    start 600ms into the story
       data-at="+300"   start 300ms after the previous item has finished
       data-do="show|pop|slide|type|count|press"   (default show)
       data-speed="26"  ms per character for type
     On the root: data-hold="3200" (ms to rest on the final frame), data-loop="false",
     data-phases="800:scan, 2200:found" adds those classes to the root at those times,
     for anything the built-in steps cannot express. */
  var stories = [];
  function Story(el) {
    var self = this;
    this.el = el; this.run = 0; this.on = false; this.visible = false;
    this.hold = num(el.getAttribute('data-hold'), 3200);
    this.loop = el.getAttribute('data-loop') !== 'false';
    this.phases = (el.getAttribute('data-phases') || '').split(',').map(function (s) {
      var a = s.split(':'); return a.length === 2 ? { at: num(a[0], 0), cls: a[1].trim() } : null;
    }).filter(Boolean);
    this.items = $('[data-at]', el).map(function (node) {
      var it = { el: node, kind: node.getAttribute('data-do') || 'show', at: node.getAttribute('data-at') };
      if (it.kind === 'type') {
        var walker = d.createTreeWalker(node, NodeFilter.SHOW_TEXT, null), n; it.nodes = []; it.chars = 0;
        while ((n = walker.nextNode())) { it.nodes.push({ node: n, text: n.nodeValue }); it.chars += n.nodeValue.length; }
        it.speed = num(node.getAttribute('data-speed'), 26);
        if (node.offsetHeight) node.style.minHeight = node.offsetHeight + 'px';   // no jump while typing
      }
      if (it.kind === 'count') it.counter = counter(node);
      it.dur = it.kind === 'type' ? it.chars * it.speed : it.kind === 'count' ? 900 : it.kind === 'press' ? 360 : 450;
      return it;
    });
    // resolve start times once ("+n" is relative to the end of the previous item)
    var prevEnd = 0; this.end = 0;
    this.items.forEach(function (it) {
      var a = String(it.at).trim();
      it.start = a.charAt(0) === '+' ? prevEnd + num(a.slice(1), 0) : num(a, 0);
      prevEnd = it.start + it.dur;
      self.end = Math.max(self.end, prevEnd);
    });
    this.phases.forEach(function (ph) { self.end = Math.max(self.end, ph.at + 400); });
  }
  Story.prototype.reset = function () {
    var el = this.el;
    this.phases.forEach(function (ph) { el.classList.remove(ph.cls); });
    this.items.forEach(function (it) {
      it.el.classList.remove('on', 'is-typing');
      if (it.nodes) it.nodes.forEach(function (t) { t.node.nodeValue = ''; });
      if (it.counter) it.counter.start();
    });
  };
  Story.prototype.finish = function () {     // the finished frame, used for reduced motion and pause
    var el = this.el;
    this.run++; this.on = false;
    el.classList.remove('is-resetting');
    this.phases.forEach(function (ph) { el.classList.add(ph.cls); });
    this.items.forEach(function (it) {
      it.el.classList.remove('is-typing'); it.el.classList.add('on');
      if (it.nodes) it.nodes.forEach(function (t) { t.node.nodeValue = t.text; });
      if (it.counter) it.counter.end();
    });
  };
  Story.prototype.stop = function () { this.run++; this.on = false; };
  Story.prototype.play = function () {
    var self = this, id = ++this.run, el = this.el;
    this.on = true;
    el.classList.remove('is-resetting');
    this.reset();
    function later(ms, fn) { setTimeout(function () { if (self.run === id) fn(); }, ms); }
    this.phases.forEach(function (ph) { later(ph.at, function () { el.classList.add(ph.cls); }); });
    this.items.forEach(function (it) {
      later(it.start, function () {
        it.el.classList.add('on');
        if (it.kind === 'count') it.counter.run(900);
        if (it.kind === 'type') {
          var i = 0, j = 0;
          it.el.classList.add('is-typing');
          (function step() {
            if (self.run !== id) return;
            if (i >= it.nodes.length) { it.el.classList.remove('is-typing'); return; }
            var cur = it.nodes[i];
            cur.node.nodeValue = cur.text.slice(0, ++j);
            if (j >= cur.text.length) { i++; j = 0; }
            setTimeout(step, it.speed);
          })();
        }
      });
    });
    later(this.end + this.hold, function () {
      if (!self.loop) { self.on = false; return; }
      el.classList.add('is-resetting');
      later(380, function () {
        self.reset();
        later(500, function () { if (self.shouldPlay()) self.play(); else self.on = false; });
      });
    });
  };
  Story.prototype.shouldPlay = function () {
    return this.visible && !paused && !this.el.closest('[data-scene-panel]:not(.is-active)');
  };
  Story.prototype.sync = function () {
    if (this.shouldPlay()) { if (!this.on) this.play(); }
    else if (this.on) this.stop();
  };
  $('[data-story]').forEach(function (el) {
    var s = new Story(el);
    el._story = s; stories.push(s);
    if (reduce || !hasIO) { s.finish(); return; }
    s.reset();
    new IntersectionObserver(function (es) { s.visible = es[es.length - 1].isIntersecting; s.sync(); }, { threshold: 0.35 }).observe(el);
  });

  /* ---------- Sticky step scene (S5) ----------
     The step crossing the middle of the screen becomes active; the stage shows
     the matching panel and restarts any [data-story] inside it. Listen for
     "scene:step" (event.detail.step) to run a custom timeline of your own. */
  $('[data-scene]').forEach(function (scene) {
    var steps = $('[data-scene-step]', scene), panels = $('[data-scene-panel]', scene), cur = 0;
    var desk = mq('(min-width: 1000px)'), sio = null;
    function set(n) {
      if (n === cur) return;
      cur = n;
      scene.setAttribute('data-step', String(n));
      steps.forEach(function (s, i) { s.classList.toggle('is-active', i === n - 1); });
      panels.forEach(function (p) { p.classList.toggle('is-active', +p.getAttribute('data-scene-panel') === n); });
      stories.forEach(function (s) { if (scene.contains(s.el)) { s.stop(); if (reduce) s.finish(); else s.sync(); } });
      scene.dispatchEvent(new CustomEvent('scene:step', { bubbles: true, detail: { step: n } }));
    }
    function watch() {
      if (sio) sio.disconnect();
      // desktop: the middle band of the screen. phones: a band just under the pinned stage.
      sio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) set(steps.indexOf(e.target) + 1); });
      }, { rootMargin: desk.matches ? '-45% 0px -45% 0px' : '-62% 0px -22% 0px' });
      steps.forEach(function (s) { sio.observe(s); });
    }
    set(1);
    if (hasIO) { watch(); onMq(desk, watch); }
  });

  /* ---------- Marquee (A1, A2) ----------
     Repeats the items until the strip is twice as long as its window, then lets
     CSS loop it. data-speed is pixels per second, so every strip moves at the
     pace you set whatever its length. data-scroll-boost speeds it up for a
     moment when the page is scrolled quickly. */
  var boosted = [];
  $('[data-marquee]').forEach(function (box) {
    box.classList.add('marquee');
    var track = box.querySelector('.marquee__track');
    if (!track) {
      track = d.createElement('div'); track.className = 'marquee__track';
      while (box.firstChild) track.appendChild(box.firstChild);
      box.appendChild(track);
    }
    if (reduce) return;
    var dir = box.getAttribute('data-direction') || 'left', vert = dir === 'up' || dir === 'down';
    var originals = Array.prototype.slice.call(track.children);
    function size(node) { return vert ? node.offsetHeight : node.offsetWidth; }
    function build() {
      Array.prototype.slice.call(track.children).forEach(function (c) { if (c._clone) track.removeChild(c); });
      var need = size(box) * 2, guard = 0;
      if (!size(track)) return;
      var copies = 1;
      while ((size(track) < need || copies % 2) && guard++ < 40) {
        originals.forEach(function (o) {
          var c = o.cloneNode(true); c._clone = true; c.setAttribute('aria-hidden', 'true');
          $('a, button, input', c).forEach(function (f) { f.tabIndex = -1; });
          track.appendChild(c);
        });
        copies++;
      }
      box.style.setProperty('--mq-dur', (size(track) / 2 / num(box.getAttribute('data-speed'), 40)).toFixed(1) + 's');
    }
    build();
    w.addEventListener('load', build);
    if (d.fonts && d.fonts.ready) d.fonts.ready.then(build);
    // rebuild when the window it sits in changes size (rotation, breakpoint, a hidden column appearing)
    if ('ResizeObserver' in w) {
      var lastSize = size(box), timer = 0;
      new ResizeObserver(function () {
        if (size(box) === lastSize) return;
        lastSize = size(box);
        clearTimeout(timer); timer = setTimeout(build, 150);
      }).observe(box);
    }
    if (box.hasAttribute('data-scroll-boost') && track.getAnimations) boosted.push(track);
  });
  if (boosted.length) {
    var lastY = w.scrollY, lastT = performance.now(), rate = 1, target = 1, braf = 0;
    var tickBoost = function () {
      braf = 0;
      target += (1 - target) * 0.05; rate += (target - rate) * 0.12;
      var done = Math.abs(rate - 1) < 0.01 && Math.abs(target - 1) < 0.01;
      boosted.forEach(function (t) { var a = t.getAnimations()[0]; if (a) a.playbackRate = done ? 1 : rate; });
      if (!done) braf = requestAnimationFrame(tickBoost);
    };
    w.addEventListener('scroll', function () {
      var now = performance.now(), v = Math.abs(w.scrollY - lastY) / Math.max(16, now - lastT);
      lastY = w.scrollY; lastT = now;
      target = Math.min(4, Math.max(target, 1 + v * 1.4));
      if (!braf) braf = requestAnimationFrame(tickBoost);
    }, { passive: true });
  }

  /* ---------- Orbit (A3): number the items so CSS can place them on the ring ---------- */
  $('[data-orbit]').forEach(function (ring) {
    var items = Array.prototype.slice.call(ring.children);
    ring.style.setProperty('--n', items.length);
    items.forEach(function (it, i) { it.style.setProperty('--i', i); });
  });

  /* ---------- Contour lines (A7) ----------
     <svg class="bg-contours" data-contours viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
     Draws clusters of wobbly rings that slowly turn and breathe. */
  $('svg[data-contours]').forEach(function (svg) {
    var NS = 'http://www.w3.org/2000/svg';
    var blobs = [[1150, 330, 16, 18, 22, 0.4], [330, 120, 12, 24, 24, 1.9], [820, 900, 14, 20, 24, 3.1], [40, 650, 12, 20, 24, 4.6],
      [1440, 860, 12, 24, 24, 5.7], [620, 360, 10, 30, 26, 2.6], [1450, 40, 10, 20, 26, 6.3], [200, 880, 9, 24, 24, 8.2]];
    blobs.forEach(function (B, b) {
      var x = B[0], y = B[1], g = d.createElementNS(NS, 'g'), inner = d.createElementNS(NS, 'g');
      g.setAttribute('class', 'blob'); inner.setAttribute('class', 'breathe');
      g.style.transformOrigin = inner.style.transformOrigin = x + 'px ' + y + 'px';
      g.style.animationDuration = (140 + b * 23) + 's';
      g.style.animationDirection = b % 2 ? 'reverse' : 'normal';
      inner.style.animationDelay = (-b * 1.7) + 's';
      for (var i = 0; i < B[2]; i++) {
        var r = B[3] + i * B[4], pts = [], k, t, rr;
        for (k = 0; k < 360; k += 8) {
          t = k * Math.PI / 180;
          rr = r * (1 + 0.16 * Math.sin(2 * t + B[5] + i * 0.25) + 0.08 * Math.sin(3 * t + B[5] * 2 - i * 0.3) + 0.05 * Math.sin(5 * t + B[5]));
          pts.push([x + rr * Math.cos(t), y + rr * 0.78 * Math.sin(t)]);
        }
        var path = 'M' + ((pts[0][0] + pts[1][0]) / 2).toFixed(1) + ' ' + ((pts[0][1] + pts[1][1]) / 2).toFixed(1);
        for (var j = 1; j <= pts.length; j++) {
          var a = pts[j % pts.length], c = pts[(j + 1) % pts.length];
          path += ' Q' + a[0].toFixed(1) + ' ' + a[1].toFixed(1) + ' ' + ((a[0] + c[0]) / 2).toFixed(1) + ' ' + ((a[1] + c[1]) / 2).toFixed(1);
        }
        var el = d.createElementNS(NS, 'path');
        el.setAttribute('d', path + ' Z');
        el.setAttribute('stroke-opacity', Math.max(0.06, 0.26 - i * 0.014).toFixed(3));
        inner.appendChild(el);
      }
      g.appendChild(inner); svg.appendChild(g);
    });
  });

  /* ---------- Rotating words (A6) ---------- */
  $('[data-typer]').forEach(function (el) {
    var words = el.getAttribute('data-typer').split('|');
    if (reduce || words.length < 2) { el.textContent = words[0]; return; }
    var wi = 0, chars = words[0].length, phase = 'hold', hold = 0;
    el.textContent = words[0];
    el.setAttribute('aria-label', words.join(', '));
    setInterval(function () {
      if (paused || d.hidden) return;
      var full = words[wi].length;
      if (phase === 'type') { if (chars < full) chars++; else { phase = 'hold'; hold = 0; } }
      else if (phase === 'hold') { if (hold < 36) hold++; else phase = 'erase'; }
      else if (chars > 0) chars = Math.max(0, chars - 2);
      else { wi = (wi + 1) % words.length; phase = 'type'; }
      el.textContent = words[wi].slice(0, chars);
    }, 55);
  });
  $('[data-roll]').forEach(function (el) {
    var words = el.getAttribute('data-roll').split('|'), i = 0;
    if (reduce || words.length < 2) return;
    el.setAttribute('aria-label', words.join(', '));
    setInterval(function () {
      if (paused || d.hidden) return;
      el.classList.add('is-out');
      setTimeout(function () {
        i = (i + 1) % words.length;
        el.textContent = words[i];
        el.classList.remove('is-out'); el.classList.add('is-pre');
        void el.offsetWidth;                       // start the "in" move from below
        el.classList.remove('is-pre');
      }, 320);
    }, num(el.getAttribute('data-interval'), 2400));
  });

  /* ---------- Tabs, with optional auto-advance (A9) ---------- */
  $('[data-tabs]').forEach(function (rootEl) {
    var tabs = $('[role="tab"]', rootEl);
    var panels = tabs.map(function (t) { return d.getElementById(t.getAttribute('aria-controls')); });
    function select(i, focus) {
      tabs.forEach(function (t, j) {
        var on = i === j;
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.tabIndex = on ? 0 : -1;
        if (panels[j]) panels[j].hidden = !on;
      });
      if (focus) tabs[i].focus();
    }
    function current() { for (var k = 0; k < tabs.length; k++) if (tabs[k].getAttribute('aria-selected') === 'true') return k; return 0; }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(i, false); });
      t.addEventListener('keydown', function (e) {
        var n = tabs.length, next = null;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % n;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + n) % n;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = n - 1;
        if (next !== null) { e.preventDefault(); select(next, true); }
      });
    });
    select(current(), false);
    var secs = parseFloat(rootEl.getAttribute('data-autoplay'));
    if (!secs || reduce) return;
    rootEl.style.setProperty('--tab-dur', secs + 's');
    rootEl.classList.add('is-auto');
    rootEl.addEventListener('animationend', function (e) { if (e.animationName === 'm-tab-fill') select((current() + 1) % tabs.length, false); });
    // Hovering the tab buttons or tabbing into them pauses; a mouse click does not leave it stuck.
    var hover = false, focus = false, list = rootEl.querySelector('[role="tablist"]') || rootEl;
    var sync = function () { rootEl.classList.toggle('is-paused', hover || focus); };
    list.addEventListener('mouseenter', function () { hover = true; sync(); });
    list.addEventListener('mouseleave', function () { hover = false; sync(); });
    rootEl.addEventListener('focusin', function (e) { var kb = true; try { kb = e.target.matches(':focus-visible'); } catch (err) {} focus = kb; sync(); });
    rootEl.addEventListener('focusout', function (e) { if (!rootEl.contains(e.relatedTarget)) { focus = false; sync(); } });
    if (hasIO) {
      rootEl.classList.add('is-offscreen');
      // "on screen" = any part in the middle half of the viewport (a ratio fails on phones, where the block is taller than the screen)
      new IntersectionObserver(function (es) { rootEl.classList.toggle('is-offscreen', !es[0].isIntersecting); }, { rootMargin: '-25% 0px -25% 0px' }).observe(rootEl);
    }
  });

  /* ---------- Accordion (I4) ----------
     <div data-accordion="single"> <div class="acc__item"> <button class="acc__trigger">…</button> <div class="acc__panel"><div>…</div></div> </div> … */
  $('[data-accordion]').forEach(function (acc) {
    var single = acc.getAttribute('data-accordion') === 'single';
    var items = $('.acc__item', acc);
    function set(item, open) {
      var btn = item.querySelector('.acc__trigger'), panel = item.querySelector('.acc__panel');
      item.classList.toggle('is-open', open);
      if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (panel) panel.inert = !open;
    }
    items.forEach(function (item) {
      set(item, item.classList.contains('is-open'));
      var btn = item.querySelector('.acc__trigger');
      if (btn) btn.addEventListener('click', function () {
        var open = !item.classList.contains('is-open');
        if (single && open) items.forEach(function (o) { if (o !== item) set(o, false); });
        set(item, open);
      });
    });
  });

  /* ---------- Depth: scroll parallax and pointer lean (S11) ----------
     <section data-depth-scope>
       <img data-parallax="0.15" data-lean="12">   parallax: fraction of scroll it lags by (negative leads)
                                                   lean: pixels it shifts toward the far side of the cursor
     Uses the separate `translate` property, so it never fights an element's own transform. */
  if (!reduce) {
    var scopes = [];
    $('[data-parallax], [data-lean]').forEach(function (el) {
      var scopeEl = el.closest('[data-depth-scope]') || el.closest('section') || el.parentElement, sc = null;
      scopes.forEach(function (s) { if (s.el === scopeEl) sc = s; });
      if (!sc) { sc = { el: scopeEl, planes: [], mx: 0, my: 0, tx: 0, ty: 0, off: 0, vis: false, raf: 0 }; scopes.push(sc); }
      sc.planes.push({ el: el, k: num(el.getAttribute('data-parallax'), 0), px: num(el.getAttribute('data-lean'), 0) });
    });
    scopes.forEach(function (sc) {
      function paint() {
        sc.planes.forEach(function (pl) {
          // whole pixels: thin lines never land between pixels, so nothing shimmers
          pl.el.style.translate = Math.round(-sc.tx * pl.px) + 'px ' + Math.round(-sc.off * pl.k - sc.ty * pl.px) + 'px';
        });
      }
      function ease() {
        sc.raf = 0;
        sc.tx += (sc.mx - sc.tx) * 0.08; sc.ty += (sc.my - sc.ty) * 0.08;
        paint();
        if (Math.abs(sc.mx - sc.tx) > 0.002 || Math.abs(sc.my - sc.ty) > 0.002) sc.raf = requestAnimationFrame(ease);
      }
      jobs.push({
        read: function () { if (!sc.vis) return; var r = sc.el.getBoundingClientRect(); sc.off = r.top + r.height / 2 - w.innerHeight / 2; },
        write: function () { if (sc.vis) paint(); }
      });
      near(sc.el, function (v) { sc.vis = v; if (v) kick(); }, '20% 0px');
      if (fine) {
        sc.el.addEventListener('pointermove', function (e) {
          var r = sc.el.getBoundingClientRect();
          sc.mx = (e.clientX - r.left) / r.width - 0.5; sc.my = (e.clientY - r.top) / r.height - 0.5;
          if (!sc.raf) sc.raf = requestAnimationFrame(ease);
        });
        sc.el.addEventListener('pointerleave', function () { sc.mx = 0; sc.my = 0; if (!sc.raf) sc.raf = requestAnimationFrame(ease); });
      }
    });
  }

  /* ---------- Pointer effects, mouse only (I1, I2, I3, I4) ---------- */
  if (fine) {
    $('[data-glow]').forEach(function (c) {
      c.addEventListener('pointermove', function (e) {
        var r = c.getBoundingClientRect();
        c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        c.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });
    if (!reduce) {
      $('[data-tilt]').forEach(function (c) {
        var max = num(c.getAttribute('data-tilt'), 6);
        c.addEventListener('pointermove', function (e) {
          var r = c.getBoundingClientRect();
          c.classList.add('is-tilting');
          c.style.setProperty('--ry', (((e.clientX - r.left) / r.width - 0.5) * 2 * max).toFixed(2) + 'deg');
          c.style.setProperty('--rx', (-((e.clientY - r.top) / r.height - 0.5) * 2 * max).toFixed(2) + 'deg');
        });
        c.addEventListener('pointerleave', function () { c.classList.remove('is-tilting'); c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
      });
      $('[data-magnetic]').forEach(function (b) {
        var pull = num(b.getAttribute('data-magnetic'), 0.3);
        b.addEventListener('pointermove', function (e) {
          var r = b.getBoundingClientRect();
          b.classList.add('is-pulled');
          b.style.translate = ((e.clientX - r.left - r.width / 2) * pull).toFixed(1) + 'px ' + ((e.clientY - r.top - r.height / 2) * pull).toFixed(1) + 'px';
        });
        b.addEventListener('pointerleave', function () { b.classList.remove('is-pulled'); b.style.translate = ''; });
      });
      // A list whose rows show a floating image beside the cursor: <ul data-preview-list> <li data-preview="img.jpg">
      $('[data-preview-list]').forEach(function (list) {
        var img = d.createElement('img'), x = 0, y = 0, tx = 0, ty = 0, raf = 0;
        img.className = 'preview-float'; img.alt = ''; d.body.appendChild(img);
        function move() {
          raf = 0; x += (tx - x) * 0.18; y += (ty - y) * 0.18;
          img.style.transform = 'translate3d(' + Math.round(x + 24) + 'px,' + Math.round(y - 100) + 'px,0)';
          if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(move);
        }
        list.addEventListener('pointermove', function (e) {
          var row = e.target.closest('[data-preview]');
          tx = e.clientX; ty = e.clientY;
          if (row && img.getAttribute('src') !== row.getAttribute('data-preview')) img.src = row.getAttribute('data-preview');
          img.classList.toggle('is-on', !!row);
          if (!raf) raf = requestAnimationFrame(move);
        });
        list.addEventListener('pointerleave', function () { img.classList.remove('is-on'); });
      });
    }
  }

  /* ---------- Header and scroll bar (I6) ----------
     <header data-header>            gets .is-scrolled once the page has moved
     <header data-header="autohide"> also slides away on the way down and back on the way up
     <div data-scroll-bar></div>     a thin reading-progress line */
  (function () {
    var header = d.querySelector('[data-header]'), bar = d.querySelector('[data-scroll-bar]');
    if (!header && !bar) return;
    var auto = header && header.getAttribute('data-header') === 'autohide', y = 0, prev = w.scrollY, max = 1;
    jobs.push({
      read: function () { y = w.scrollY; max = Math.max(1, root.scrollHeight - w.innerHeight); },
      write: function () {
        if (header) {
          header.classList.toggle('is-scrolled', y > 8);
          if (auto) {
            if (y > prev + 4 && y > 300 && !d.body.classList.contains('nav-open')) header.classList.add('is-hidden');
            else if (y < prev - 4 || y < 300) header.classList.remove('is-hidden');
          }
        }
        if (bar) bar.style.transform = 'scaleX(' + clamp(y / max, 0, 1).toFixed(4) + ')';
        prev = y;
      }
    });
  })();

  /* ---------- Pausing: off screen, and a visitor-facing pause control ----------
     Any strip, orbit, flow diagram or [data-ambient] block stops while off screen.
     <button data-motion-toggle>Pause animations</button> stops every loop on the page
     (anything that moves on its own for more than five seconds needs one: WCAG 2.2.2). */
  var svgs = $('svg').filter(function (s) { return s.querySelector('animateMotion, animate, animateTransform') && s.pauseAnimations; });
  if (reduce) svgs.forEach(function (s) { s.pauseAnimations(); });
  if (hasIO) {
    var aio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        e.target.classList.toggle('is-offscreen', !e.isIntersecting);
        if (e.target.pauseAnimations && !reduce) { if (e.isIntersecting && !paused) e.target.unpauseAnimations(); else e.target.pauseAnimations(); }
      });
    }, { rootMargin: '10% 0px' });
    $('.marquee, .orbit, [data-ambient], .bg-aurora, .bg-contours').concat(svgs).forEach(function (el) { aio.observe(el); });
  }
  function setPaused(on) {
    paused = on;
    root.classList.toggle('motion-paused', on);
    svgs.forEach(function (s) { if (on) s.pauseAnimations(); else if (!s.classList.contains('is-offscreen')) s.unpauseAnimations(); });
    stories.forEach(function (s) { if (on) s.finish(); else s.sync(); });
    $('[data-motion-toggle]').forEach(function (b) {
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (b.hasAttribute('data-label-on')) b.textContent = on ? b.getAttribute('data-label-on') : b._label;
    });
  }
  $('[data-motion-toggle]').forEach(function (b) {
    b._label = b.textContent;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () { setPaused(!paused); });
  });

  w.Motion = { reduce: reduce, refresh: kick, pause: function () { setPaused(true); }, resume: function () { setPaused(false); } };
  kick();
})();
