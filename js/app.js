/* Unlimited Krillion - game controller / UI. */
(function () {
  'use strict';

  var E = window.UKEngine;
  var bank = E.buildBank(window.UK_BANK);
  var TIERS = E.TIERS;
  var MAX_DEPTH = 7000;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function fmtM(m) { return E.formatMetres(m); }

  /* ------------------------------------------------------------------ */
  /* storage                                                             */
  /* ------------------------------------------------------------------ */
  var KEY = 'ukr.v1';

  function defaults() {
    var reduce = false;
    try { reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    return {
      settings: { timer: 25, sound: true, motion: !reduce },
      stats: { dives: 0, answers: 0, scored: 0, points: 0, bestDive: 0, bestEndless: 0, tiers: [0, 0, 0, 0, 0, 0, 0], finds: [] },
      recent: [],
      missing: []
    };
  }

  function loadStore() {
    var d = defaults(), raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) {}
    if (!raw) return d;
    try {
      var p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        if (p.settings) {
          if ([15, 25, 40].indexOf(p.settings.timer) >= 0) d.settings.timer = p.settings.timer;
          if (typeof p.settings.sound === 'boolean') d.settings.sound = p.settings.sound;
          if (typeof p.settings.motion === 'boolean') d.settings.motion = p.settings.motion;
        }
        if (p.stats) {
          ['dives', 'answers', 'scored', 'points', 'bestDive', 'bestEndless'].forEach(function (k) {
            if (typeof p.stats[k] === 'number' && isFinite(p.stats[k])) d.stats[k] = p.stats[k];
          });
          if (Array.isArray(p.stats.tiers) && p.stats.tiers.length === 7) d.stats.tiers = p.stats.tiers.map(function (n) { return +n || 0; });
          if (Array.isArray(p.stats.finds)) d.stats.finds = p.stats.finds.slice(0, 40);
        }
        if (Array.isArray(p.recent)) d.recent = p.recent.slice(0, 12);
        if (Array.isArray(p.missing)) d.missing = p.missing.slice(0, 300);
      }
    } catch (e) {}
    return d;
  }

  var store = loadStore();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }

  /* ------------------------------------------------------------------ */
  /* sound (tiny WebAudio synth, no files)                               */
  /* ------------------------------------------------------------------ */
  var actx = null;
  function audio() {
    if (!store.settings.sound) return null;
    try {
      if (!actx) {
        var C = window.AudioContext || window.webkitAudioContext;
        if (C) actx = new C();
      }
      if (actx && actx.state === 'suspended') actx.resume();
    } catch (e) { actx = null; }
    return actx;
  }
  function tone(freq, at, dur, type, vol) {
    var a = audio(); if (!a) return;
    try {
      var o = a.createOscillator(), g = a.createGain(), t0 = a.currentTime + at;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) {}
  }
  var SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
  function sfx(kind, tier) {
    if (!store.settings.sound) return;
    if (kind === 'hit') {
      var n = Math.max(1, tier);
      for (var i = 0; i < n; i++) tone(SCALE[i], i * 0.075, 0.28, tier >= 5 ? 'triangle' : 'sine', 0.1);
      if (tier === 6) { tone(1318.5, n * 0.075, 0.6, 'triangle', 0.09); tone(1568, n * 0.075 + 0.08, 0.7, 'sine', 0.07); }
    } else if (kind === 'miss') {
      tone(220, 0, 0.18, 'sawtooth', 0.06); tone(165, 0.14, 0.3, 'sawtooth', 0.06);
    } else if (kind === 'record') {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone(f, i * 0.11, 0.4, 'triangle', 0.1); });
    } else if (kind === 'tick') {
      tone(900, 0, 0.05, 'square', 0.03);
    }
  }

  /* ------------------------------------------------------------------ */
  /* background: gets darker the deeper you go                           */
  /* ------------------------------------------------------------------ */
  var STOPS = [
    [0,    '#0f6a9a', '#07334f'],
    [1500, '#0b4f7a', '#052a42'],
    [3000, '#073a5c', '#031c2e'],
    [4500, '#052a44', '#02121f'],
    [6000, '#1a1038', '#05030f'],
    [7000, '#2a0f4a', '#06020f']
  ];
  var ZONES = [[0, 'Sunlit waters'], [1000, 'Twilight zone'], [2500, 'Midnight zone'], [4500, 'Abyssal plain'], [6500, 'Hadal trench']];
  function hex(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }); }
  function mix(a, b, t) {
    var A = hex(a), B = hex(b);
    return 'rgb(' + A.map(function (v, i) { return Math.round(v + (B[i] - v) * t); }).join(',') + ')';
  }
  function paintDepth(m) {
    m = Math.max(0, Math.min(MAX_DEPTH, m));
    var i = 0;
    while (i < STOPS.length - 2 && m > STOPS[i + 1][0]) i++;
    var s0 = STOPS[i], s1 = STOPS[i + 1];
    var t = (m - s0[0]) / (s1[0] - s0[0]);
    var root = document.documentElement.style;
    root.setProperty('--bg-top', mix(s0[1], s1[1], t));
    root.setProperty('--bg-bottom', mix(s0[2], s1[2], t));
    document.body.setAttribute('data-deep', m > 2500 ? '1' : '0');
  }
  function zoneName(m) {
    var z = ZONES[0][1];
    for (var i = 0; i < ZONES.length; i++) if (m >= ZONES[i][0]) z = ZONES[i][1];
    return z;
  }

  function buildBubbles() {
    var host = $('bubbles'); clear(host);
    for (var i = 0; i < 18; i++) {
      var b = document.createElement('span'), s = 6 + Math.random() * 18;
      b.style.width = b.style.height = s.toFixed(1) + 'px';
      b.style.left = (Math.random() * 100).toFixed(1) + '%';
      b.style.animationDuration = (10 + Math.random() * 12).toFixed(1) + 's';
      b.style.animationDelay = (-Math.random() * 20).toFixed(1) + 's';
      b.style.setProperty('--drift', ((Math.random() - 0.5) * 70).toFixed(0) + 'px');
      host.appendChild(b);
    }
  }

  /* ------------------------------------------------------------------ */
  /* helpers                                                             */
  /* ------------------------------------------------------------------ */
  function animateNumber(node, from, to, ms, fmt) {
    fmt = fmt || function (v) { return String(Math.round(v)); };
    if (!store.settings.motion || from === to) { node.textContent = fmt(to); return; }
    var start = nowMs();
    (function step() {
      var t = Math.min(1, (nowMs() - start) / ms), e = 1 - Math.pow(1 - t, 3);
      node.textContent = fmt(from + (to - from) * e);
      if (t < 1) requestAnimationFrame(step);
    })();
  }
  var commas = function (v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  function linkFor(code) {
    var base = location.href.split('#')[0];
    return code ? base + '#' + code : base;
  }

  /* ------------------------------------------------------------------ */
  /* screens                                                             */
  /* ------------------------------------------------------------------ */
  var SCREENS = ['home', 'game', 'results'];
  function show(name) {
    SCREENS.forEach(function (s) { $('screen-' + s).hidden = (s !== name); });
    document.body.setAttribute('data-screen', name);
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------------ */
  /* game state                                                          */
  /* ------------------------------------------------------------------ */
  var G = null;                // current game, or null on home/results
  var LAST = null;             // last finished game summary (for replay / share)

  var MODES = {
    dive:    { name: 'Quick Dive',      total: 7,    timed: true,  oxygen: false },
    endless: { name: 'Endless Descent', total: 0,    timed: true,  oxygen: true  },
    chill:   { name: 'Chill Mode',      total: 7,    timed: false, oxygen: false }
  };

  function timeFor(g) {
    var base = store.settings.timer;
    if (g.mode !== 'endless') return base;
    return Math.max(8, base - Math.floor(g.n / 3) * 2);
  }

  function startGame(mode, code) {
    audio(); // unlock audio on the user gesture
    var cfg = MODES[mode];
    code = E.cleanCode(code) || E.randomCode();
    G = {
      mode: mode, cfg: cfg, code: code, n: 0, points: 0, answers: [],
      oxygen: 3, q: null, locked: false, limit: null, deadline: 0, raf: 0, paused: null, shown: 0
    };
    if (mode === 'endless') G.stream = E.makeStream(bank, code);
    else G.list = E.pickDive(bank, code, cfg.total);
    G.total = mode === 'endless' ? 0 : G.list.length;

    $('hud-mode').textContent = cfg.name;
    var codeBtn = $('hud-code');
    codeBtn.hidden = (mode === 'endless');
    codeBtn.textContent = code;
    $('hud-oxygen').hidden = !cfg.oxygen;
    $('hud-depth').textContent = '0';
    $('btn-finish').hidden = (mode !== 'endless');
    $('gauge-fill').style.height = '0%';
    $('gauge-sub').style.top = '0%';
    $('gauge-zone').textContent = zoneName(0);
    buildPips(); buildOxygen();
    paintDepth(0);
    show('game');
    var g0 = G;
    playDescent(function () { if (G === g0) nextPrompt(); });
  }

  /* descent intro: a short black "Descending..." beat before the first prompt.
     Skipped entirely when motion is reduced. */
  function playDescent(done) {
    var box = $('descend');
    if (!store.settings.motion) { done(); return; }
    box.hidden = false;
    box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
    var finished = false;
    var end = function () { if (finished) return; finished = true; box.hidden = true; done(); };
    setTimeout(end, 2000);
    box.addEventListener('animationend', function once(e) {
      if (e.animationName === 'descend-out') { box.removeEventListener('animationend', once); end(); }
    });
  }

  /* a sonar ping where the player taps or clicks */
  function ping(x, y) {
    if (!store.settings.motion) return;
    var layer = $('ping-layer');
    var p = el('span', 'ping');
    p.style.left = x + 'px'; p.style.top = y + 'px';
    layer.appendChild(p);
    setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 700);
  }

  function buildPips() {
    var host = $('pips'); clear(host);
    if (!G.total) return;
    for (var i = 0; i < G.total; i++) host.appendChild(el('span', 'pip'));
  }
  function updatePips() {
    var pips = $('pips').children;
    for (var i = 0; i < pips.length; i++) {
      var a = G.answers[i];
      pips[i].className = 'pip' + (i === G.n && !G.locked ? ' now' : '');
      pips[i].style.background = a ? TIERS[a.tier].color : '';
    }
  }
  function buildOxygen() {
    var host = $('hud-oxygen'); clear(host);
    if (!G.cfg.oxygen) return;
    for (var i = 0; i < 3; i++) host.appendChild(el('span', 'tank' + (i >= G.oxygen ? ' gone' : '')));
    host.setAttribute('aria-label', G.oxygen + ' oxygen tanks left');
  }

  function nextPrompt() {
    G.q = G.mode === 'endless' ? G.stream() : G.list[G.n];
    G.locked = false;
    G.shown = nowMs();
    if (G.mode === 'endless') $('hud-mode').textContent = 'Endless · #' + (G.n + 1);

    $('cat').textContent = G.q.category;
    $('prompt').textContent = G.q.prompt;
    var card = $('prompt-card');
    card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');

    $('reveal').hidden = true; clear($('reveal'));
    $('retry').hidden = true;
    $('answer-form').hidden = false;
    $('answer-tools').hidden = false;
    var input = $('answer'); input.value = ''; input.disabled = false;
    $('btn-submit').disabled = false;
    updatePips();

    if (G.cfg.timed) { G.limit = timeFor(G); startTimer(G.limit * 1000); }
    else { G.limit = null; $('timer').classList.add('off'); }
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  /* ---- timer ---- */
  function startTimer(ms) {
    stopTimer();
    var t = $('timer'); t.classList.remove('off', 'warn', 'danger');
    G.totalMs = ms;
    G.deadline = nowMs() + ms;
    G.lastSec = -1;
    tick();
  }
  function stopTimer() { if (G && G.raf) { cancelAnimationFrame(G.raf); G.raf = 0; } }
  function tick() {
    if (!G || G.locked || G.paused != null) return;
    var left = G.deadline - nowMs();
    if (left <= 0) { paintTimer(0); submit({ auto: true }); return; }
    paintTimer(left);
    G.raf = requestAnimationFrame(tick);
  }
  function paintTimer(left) {
    var frac = Math.max(0, Math.min(1, left / G.totalMs));
    $('timer-fill').style.transform = 'scaleX(' + frac.toFixed(4) + ')';
    var sec = Math.ceil(left / 1000);
    if (sec !== G.lastSec) {
      G.lastSec = sec;
      $('timer-text').textContent = String(sec);
      if (sec <= 5 && sec > 0 && left > 0) sfx('tick');
    }
    var t = $('timer');
    t.classList.toggle('warn', frac <= 0.4 && frac > 0.2);
    t.classList.toggle('danger', frac <= 0.2);
  }
  function pauseTimer() {
    if (!G || G.locked || !G.cfg.timed || G.paused != null) return;
    G.paused = Math.max(0, G.deadline - nowMs());
    stopTimer();
  }
  function resumeTimer() {
    if (!G || G.paused == null) return;
    var left = G.paused; G.paused = null;
    G.deadline = nowMs() + left;
    tick();
  }

  /* ---- answering ---- */
  // A wrong try clears the box and shows "No answer" - the prompt stays open.
  function retry() {
    var input = $('answer');
    input.value = '';
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
    var msg = $('retry');
    msg.hidden = false;
    msg.classList.remove('pop'); void msg.offsetWidth; msg.classList.add('pop');
    sfx('miss');
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  function submit(opts) {
    opts = opts || {};
    if (!G || G.locked) return;

    var said = opts.skip ? '' : $('answer').value.trim();
    var m = said ? E.matchAnswer(G.q, said) : null;
    // a wrong try (not a timeout or a skip) lets them go again
    if (said && !m && !opts.auto && !opts.skip) { addMissing(G.q.prompt, said); retry(); return; }

    G.locked = true;
    stopTimer();
    $('retry').hidden = true;
    var tier = m ? m.tier : 0;
    var pts = E.pointsFor(tier);
    var rec = {
      q: G.q, said: said, tier: tier, pts: pts, name: m ? m.name : '', how: m ? m.how : '',
      timedOut: !!opts.auto, skipped: !!opts.skip
    };
    G.answers.push(rec);
    G.points += pts;
    G.n++;
    if (said && !m && !opts.skip) addMissing(G.q.prompt, said);
    if (G.cfg.oxygen && !m) { G.oxygen = Math.max(0, G.oxygen - 1); buildOxygen(); }

    $('answer').disabled = true;
    $('btn-submit').disabled = true;
    $('answer-form').hidden = true;
    $('answer-tools').hidden = true;

    sfx(m ? 'hit' : 'miss', tier);
    updatePips();
    setDepth(G.points * E.METRES_PER_POINT, true);
    renderReveal(rec);
  }

  function addMissing(prompt, answer) {
    var key = (prompt + '|' + answer).toLowerCase();
    for (var i = 0; i < store.missing.length; i++) {
      if ((store.missing[i].p + '|' + store.missing[i].a).toLowerCase() === key) return;
    }
    store.missing.push({ p: prompt, a: answer });
    if (store.missing.length > 300) store.missing.shift();
    save();
  }

  var shownMetres = 0;
  function setDepth(m, animate) {
    var from = shownMetres;
    shownMetres = m;
    animateNumber($('hud-depth'), from, m, animate ? 900 : 0, commas);
    var pct = Math.min(100, m / Math.max(MAX_DEPTH, m) * 100);
    $('gauge-fill').style.height = pct + '%';
    $('gauge-sub').style.top = pct + '%';
    $('gauge-zone').textContent = zoneName(m);
    paintDepth(m);
  }

  /* ---- reveal ---- */
  function gameIsOver() {
    return (G.mode === 'endless' && G.oxygen <= 0) || (G.mode !== 'endless' && G.n >= G.total);
  }

  function tierBlock(q, t, rec, full) {
    var T = TIERS[t];
    var wrap = el('div', 'tier-block');
    wrap.style.setProperty('--tc', T.color);
    var head = el('div', 'tier-head');
    head.appendChild(el('i'));
    head.appendChild(document.createTextNode(T.name + ' '));
    head.appendChild(el('span', null, '· ' + T.points + ' pts'));
    wrap.appendChild(head);
    var pills = el('div', 'pills');
    var list = q.tiers[t - 1], cap = full ? Infinity : 14;
    for (var i = 0; i < list.length && i < cap; i++) {
      pills.appendChild(el('span', 'pill' + (rec.name && rec.name === list[i].name ? ' yours' : ''), list[i].name));
    }
    if (list.length > cap) pills.appendChild(el('span', 'pill', '+' + (list.length - cap) + ' more'));
    wrap.appendChild(pills);
    return wrap;
  }

  var FLAVOUR = {
    0: ['the water swallowed it', 'nothing but silt', 'the clock beat you to it'],
    1: ['a shallow find', 'you skimmed the surface'],
    2: ['a common catch', 'the sun still reaches here'],
    3: ['a good find on the reef', 'a respectable depth'],
    4: ['the light is fading', 'few divers get this far'],
    5: ['deep, cold and rare', 'almost nobody names this one'],
    6: ['the trench gives up its secret', 'a true find']
  };
  function flavourFor(tier, timedOut) {
    if (timedOut && tier === 0) return 'the clock beat you to it';
    var list = FLAVOUR[tier] || FLAVOUR[0];
    return list[Math.floor(Math.random() * list.length)];
  }

  function renderReveal(rec) {
    var box = $('reveal');
    clear(box);
    var T = TIERS[rec.tier];

    // big tracked stamp first: the word, the points and a flavour line
    var stamp = el('div', 'stamp');
    stamp.style.setProperty('--tc', T.color);
    stamp.appendChild(el('span', 'stamp-word', rec.skipped ? 'Skipped' : (rec.tier === 0 ? 'Nothing landed' : T.name)));
    stamp.appendChild(el('span', 'stamp-flavour', flavourFor(rec.tier, rec.timedOut)));
    box.appendChild(stamp);

    var verdict = el('div', 'verdict');
    var badge = el('span', 'badge t' + rec.tier, T.name);
    badge.style.setProperty('--tc', T.color);
    verdict.appendChild(badge);
    var gain = el('span', 'gain', '+' + rec.pts + ' ');
    gain.appendChild(el('small', null, 'pts · +' + fmtM(E.metresFor(rec.pts))));
    verdict.appendChild(gain);
    box.appendChild(verdict);

    var said = el('p', 'said');
    if (rec.skipped) said.textContent = 'You skipped this one.';
    else if (!rec.said) said.textContent = rec.timedOut ? "Time's up with nothing typed." : 'No answer.';
    else {
      said.appendChild(document.createTextNode(rec.timedOut ? "Time's up! You had " : 'You said '));
      said.appendChild(el('b', null, rec.said));
      if (rec.name && E.normalize(rec.name) !== E.normalize(rec.said)) {
        said.appendChild(document.createTextNode(' (counted as ' + rec.name + ')'));
      }
    }
    box.appendChild(said);
    if (rec.said && !rec.tier) {
      box.appendChild(el('p', 'note', 'Not in my list. If it should have counted, it’s saved under Settings so you can send it to be added.'));
    }

    var blocks = el('div', 'blocks');
    box.appendChild(blocks);
    var expanded = false;
    var fill = function () {
      clear(blocks);
      var tiers = expanded ? [6, 5, 4, 3, 2, 1] : [6, 5, 4];
      if (!expanded && rec.tier >= 1 && rec.tier <= 3) tiers.push(rec.tier);
      tiers.forEach(function (t) { blocks.appendChild(tierBlock(rec.q, t, rec, expanded)); });
    };
    fill();
    var more = el('button', 'btn btn-ghost more-btn', 'Show every answer');
    more.type = 'button';
    more.addEventListener('click', function () {
      expanded = !expanded; fill();
      more.textContent = expanded ? 'Show fewer' : 'Show every answer';
    });
    box.appendChild(more);

    var row = el('div', 'next-row');
    var next = el('button', 'btn btn-primary', gameIsOver() ? 'See results' : 'Next prompt');
    next.type = 'button'; next.id = 'btn-next';
    next.addEventListener('click', function () {
      if (nowMs() - G.revealedAt < 350) return;   // guard against a double Enter
      if (gameIsOver()) finish(false); else nextPrompt();
    });
    row.appendChild(next);
    box.appendChild(row);

    box.hidden = false;
    G.revealedAt = nowMs();
    try { next.focus({ preventScroll: true }); } catch (e) {}
    box.scrollIntoView({ block: 'nearest', behavior: store.settings.motion ? 'smooth' : 'auto' });
  }

  /* ------------------------------------------------------------------ */
  /* finishing + results                                                 */
  /* ------------------------------------------------------------------ */
  function finish(manual) {
    if (!G) return;
    stopTimer();
    var g = G; G = null;
    var depth = g.points * E.METRES_PER_POINT;

    // stats
    var s = store.stats;
    s.dives++;
    g.answers.forEach(function (a) {
      s.answers++;
      s.tiers[a.tier]++;
      if (a.tier > 0) s.scored++;
      s.points += a.pts;
      if (a.tier >= 5) {
        var dup = s.finds.some(function (f) { return f.n === a.name && f.p === a.q.prompt; });
        if (!dup) s.finds.push({ n: a.name, p: a.q.prompt, t: a.tier });
      }
    });
    s.finds.sort(function (a, b) { return b.t - a.t; });
    s.finds = s.finds.slice(0, 40);

    var record = false, prevBest = 0;
    if (g.mode === 'dive') { prevBest = s.bestDive; if (depth > s.bestDive) { s.bestDive = depth; record = depth > 0 && prevBest > 0; } }
    if (g.mode === 'endless') { prevBest = s.bestEndless; if (depth > s.bestEndless) { s.bestEndless = depth; record = depth > 0 && prevBest > 0; } }
    store.recent.unshift({ d: Date.now(), m: g.mode, depth: depth, code: g.code });
    store.recent = store.recent.slice(0, 12);
    save();

    LAST = { mode: g.mode, code: g.code, depth: depth, answers: g.answers, record: record, prevBest: prevBest, manual: !!manual, oxygenOut: g.oxygen <= 0 };
    renderResults(LAST);
    if (record) sfx('record');
    show('results');
    paintDepth(depth);
  }

  function verdictLine(r) {
    var n = r.answers.length || 1;
    var avg = r.depth / E.METRES_PER_POINT / n;
    if (r.depth === 0) return 'Nothing scored this time. Shake it off and dive again.';
    if (avg >= 75) return 'Trench diver. That is seriously deep.';
    if (avg >= 55) return 'Excellent. You went past where most people stop.';
    if (avg >= 35) return 'Solid dive. A few more deep cuts and you are there.';
    if (avg >= 18) return 'Decent depth. Try the second or third thing that comes to mind.';
    return 'You surfaced fast. The rarer answers are further down.';
  }

  function renderResults(r) {
    var kicker = r.mode === 'endless' ? (r.oxygenOut ? 'Out of oxygen' : 'Surfaced') : 'Dive complete';
    $('res-kicker').textContent = kicker;
    $('res-title').textContent = r.mode === 'endless' ? 'You descended to' : 'You reached';

    var depthNode = $('res-depth');
    depthNode.textContent = '0';
    animateNumber(depthNode, 0, r.depth, 1300, commas);

    var sub = $('res-sub'); clear(sub);
    if (r.record) {
      sub.appendChild(el('span', 'record', 'New record!'));
      sub.appendChild(document.createTextNode('Previous best ' + fmtM(r.prevBest) + '. '));
    }
    var extra = r.mode === 'endless' ? 'You answered ' + r.answers.length + ' prompts. ' : '';
    sub.appendChild(document.createTextNode(extra + verdictLine(r)));

    var grid = $('res-grid'); clear(grid);
    r.answers.slice(0, 40).forEach(function (a) {
      var c = el('span', 'cell t' + a.tier, a.pts ? String(a.pts) : '–');
      c.style.setProperty('--tc', TIERS[a.tier].color);
      c.title = a.q.prompt + ': ' + (a.said || 'no answer');
      grid.appendChild(c);
    });

    var list = $('res-list'); clear(list);
    r.answers.forEach(function (a, i) {
      var li = el('li');
      li.style.setProperty('--tc', TIERS[a.tier].color);
      li.appendChild(el('span', 'rn', String(i + 1)));
      var mid = el('span');
      mid.appendChild(el('span', 'rp', a.q.prompt));
      mid.appendChild(document.createElement('br'));
      var txt = a.said ? (a.name && E.normalize(a.name) !== E.normalize(a.said) ? a.name + ' (' + a.said + ')' : a.name || a.said) : (a.skipped ? 'Skipped' : 'No answer');
      mid.appendChild(el('span', 'ra', txt + (a.tier ? ' · ' + TIERS[a.tier].name : '')));
      li.appendChild(mid);
      li.appendChild(el('span', 'rs', '+' + a.pts));
      list.appendChild(li);
    });

    $('share-msg').textContent = '';
    $('btn-replay').textContent = r.mode === 'endless' ? 'Replay these prompts' : 'Replay this dive';
  }

  function shareText(r) {
    var tiles = r.answers.slice(0, 21).map(function (a) { return TIERS[a.tier].emoji; }).join('');
    if (r.answers.length > 21) tiles += '…';
    var head = 'Unlimited Krillion 🌊 ' + (r.mode === 'endless' ? 'Endless ' : '') + fmtM(r.depth);
    var url = r.mode === 'endless' ? linkFor('') : linkFor(r.code);
    return head + '\n' + tiles + '\n' + (r.mode === 'endless' ? 'Play: ' : 'Same prompts, beat my depth: ') + url;
  }

  function doShare() {
    if (!LAST) return;
    var text = shareText(LAST), msg = $('share-msg');
    if (navigator.share) {
      navigator.share({ text: text }).catch(function () {});
      return;
    }
    copyText(text).then(function (ok) {
      msg.textContent = ok ? 'Copied to your clipboard.' : 'Could not copy. Long-press the result to copy it manually.';
    });
  }

  /* ------------------------------------------------------------------ */
  /* home                                                                */
  /* ------------------------------------------------------------------ */
  function goHome() {
    if (G) { stopTimer(); G = null; }
    shownMetres = 0;
    paintDepth(0);
    refreshHome();
    show('home');
  }
  function refreshHome() {
    var best = Math.max(store.stats.bestDive, store.stats.bestEndless);
    $('best-card').hidden = !(best > 0);
    $('best-value').textContent = fmtM(best);
    $('bank-count').textContent = bank.length + ' prompts and counting.';
  }

  function confirmLeave() {
    if (G && G.answers.length > 0) return window.confirm('Leave this dive? Your progress will be lost.');
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* dialogs                                                             */
  /* ------------------------------------------------------------------ */
  function openDlg(d) {
    pauseTimer();
    if (d.showModal) { if (!d.open) d.showModal(); } else d.setAttribute('open', '');
  }
  function bindDialog(d) {
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
    d.addEventListener('close', function () { resumeTimer(); });
  }

  function buildHelp() {
    var t = $('tier-table');
    for (var i = 1; i <= 6; i++) {
      var T = TIERS[i], tr = document.createElement('tr');
      tr.style.setProperty('--tc', T.color);
      var td0 = document.createElement('td'); td0.appendChild(el('i')); tr.appendChild(td0);
      tr.appendChild(el('td', null, T.name));
      tr.appendChild(el('td', null, T.points + ' pts'));
      tr.appendChild(el('td', null, fmtM(T.points * 10)));
      t.appendChild(tr);
    }
  }

  function fillStats() {
    var s = store.stats, grid = $('stat-grid'); clear(grid);
    var avg = s.answers ? Math.round(s.points / s.answers) : 0;
    var rate = s.answers ? Math.round(s.scored / s.answers * 100) : 0;
    [
      [String(s.dives), 'Dives'], [String(s.answers), 'Answers'],
      [fmtM(s.bestDive), 'Best Quick Dive'], [fmtM(s.bestEndless), 'Best Endless'],
      [avg + ' pts', 'Average per answer'], [rate + '%', 'Answers that scored']
    ].forEach(function (p) {
      var d = el('div', 'stat'); d.appendChild(el('b', null, p[0])); d.appendChild(el('span', null, p[1])); grid.appendChild(d);
    });

    var bars = $('stat-bars'); clear(bars);
    var max = Math.max.apply(null, s.tiers.concat([1]));
    for (var t = 6; t >= 0; t--) {
      var row = el('div', 'bar-row'); row.style.setProperty('--tc', TIERS[t].color);
      row.appendChild(el('span', null, TIERS[t].short));
      var bar = el('div', 'bar'), i = el('i'); i.style.width = (s.tiers[t] / max * 100) + '%'; bar.appendChild(i); row.appendChild(bar);
      row.appendChild(el('b', null, String(s.tiers[t])));
      bars.appendChild(row);
    }

    var finds = $('stat-finds'); clear(finds);
    if (!s.finds.length) finds.appendChild(el('li', 'empty', 'Land an Abyss or Trench answer and it will show up here.'));
    s.finds.slice(0, 6).forEach(function (f) {
      var li = el('li'); li.appendChild(el('span', null, f.n + ' · ' + TIERS[f.t].name)); li.appendChild(el('span', null, f.p.replace(/^Name (a |an |one of the )?/i, '')));
      finds.appendChild(li);
    });

    var rec = $('stat-recent'); clear(rec);
    if (!store.recent.length) rec.appendChild(el('li', 'empty', 'No dives yet.'));
    store.recent.slice(0, 8).forEach(function (r) {
      var li = el('li');
      var when = '';
      try { when = new Date(r.d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (e) {}
      li.appendChild(el('span', null, when + ' · ' + (MODES[r.m] ? MODES[r.m].name : r.m)));
      li.appendChild(el('span', null, fmtM(r.depth)));
      rec.appendChild(li);
    });
  }

  function fillSettings() {
    $('set-timer').value = String(store.settings.timer);
    $('set-sound').checked = store.settings.sound;
    $('set-motion').checked = store.settings.motion;
    $('missing-count').textContent = String(store.missing.length);
    $('missing-msg').textContent = '';
  }

  function applyMotion() { document.body.classList.toggle('calm', !store.settings.motion); }

  /* ------------------------------------------------------------------ */
  /* wiring                                                              */
  /* ------------------------------------------------------------------ */
  function init() {
    buildBubbles();
    buildHelp();
    applyMotion();
    refreshHome();

    ['dlg-help', 'dlg-stats', 'dlg-settings'].forEach(function (id) { bindDialog($(id)); });

    $('btn-brand').addEventListener('click', function () { if (confirmLeave()) goHome(); });
    $('btn-help').addEventListener('click', function () { openDlg($('dlg-help')); });
    $('btn-stats').addEventListener('click', function () { fillStats(); openDlg($('dlg-stats')); });
    $('btn-settings').addEventListener('click', function () { fillSettings(); openDlg($('dlg-settings')); });

    Array.prototype.forEach.call(document.querySelectorAll('.mode-card'), function (b) {
      b.addEventListener('click', function () { startGame(b.getAttribute('data-mode'), E.randomCode()); });
    });

    $('code-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('code-input'), code = E.cleanCode(input.value);
      if (!code) {
        input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
        input.focus(); return;
      }
      input.value = code;
      startGame('dive', code);
    });
    $('btn-today').addEventListener('click', function () {
      var code = E.dateCode(); $('code-input').value = code; startGame('dive', code);
    });

    document.addEventListener('pointerdown', function (e) { ping(e.clientX, e.clientY); }, { passive: true });
    $('answer-form').addEventListener('submit', function (e) { e.preventDefault(); submit({}); });
    $('btn-skip').addEventListener('click', function () { submit({ skip: true }); });
    $('btn-finish').addEventListener('click', function () {
      if (G && window.confirm('Surface now and bank your depth?')) finish(true);
    });
    $('hud-code').addEventListener('click', function () {
      if (!G) return;
      var b = $('hud-code'), code = G.code;
      copyText(linkFor(code)).then(function (ok) {
        b.textContent = ok ? 'Link copied' : code;
        setTimeout(function () { if (G) b.textContent = G.code; }, 1400);
      });
    });

    $('btn-again').addEventListener('click', function () { if (LAST) startGame(LAST.mode, E.randomCode()); });
    $('btn-replay').addEventListener('click', function () { if (LAST) startGame(LAST.mode, LAST.code); });
    $('btn-share').addEventListener('click', doShare);
    $('btn-home').addEventListener('click', goHome);

    $('set-timer').addEventListener('change', function (e) { store.settings.timer = parseInt(e.target.value, 10) || 25; save(); });
    $('set-sound').addEventListener('change', function (e) { store.settings.sound = e.target.checked; save(); if (e.target.checked) sfx('hit', 3); });
    $('set-motion').addEventListener('change', function (e) { store.settings.motion = e.target.checked; save(); applyMotion(); });
    $('btn-copy-missing').addEventListener('click', function () {
      var msg = $('missing-msg');
      if (!store.missing.length) { msg.textContent = 'Nothing to copy yet.'; return; }
      var text = store.missing.map(function (m) { return m.p + ': ' + m.a; }).join('\n');
      copyText(text).then(function (ok) { msg.textContent = ok ? 'Copied ' + store.missing.length + ' entries.' : 'Could not copy.'; });
    });
    $('btn-clear-missing').addEventListener('click', function () {
      store.missing = []; save(); fillSettings(); $('missing-msg').textContent = 'Cleared.';
    });
    $('btn-reset').addEventListener('click', function () {
      if (!window.confirm('Reset all stats, records and saved answers? This cannot be undone.')) return;
      var keep = store.settings; store = defaults(); store.settings = keep; save();
      fillSettings(); refreshHome();
    });

    // opening a shared link starts that dive straight away
    var openFromHash = function () {
      var h = E.cleanCode((location.hash || '').replace(/^#/, ''));
      if (!h || (G && G.code === h && G.mode !== 'endless')) return;
      $('code-input').value = h;
      startGame('dive', h);
    };
    if (location.hash) openFromHash();
    window.addEventListener('hashchange', openFromHash);

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // tiny hook so tests can look inside
  window.__UK = { get game() { return G; }, bank: bank, store: function () { return store; } };
})();
