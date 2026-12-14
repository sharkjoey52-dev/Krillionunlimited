/* Unlimited Krillion - game engine.
 * Pure logic, no DOM, so it can be unit tested in Node.
 */
(function (root) {
  'use strict';

  var POINTS = [0, 10, 25, 45, 65, 85, 100];
  var METRES_PER_POINT = 10;
  var TIERS = [
    { id: 0, name: 'Lost at sea', short: 'Miss',    points: 0,   emoji: '⬛', color: '#59606b' },
    { id: 1, name: 'Surface',     short: 'Surface', points: 10,  emoji: '⬜', color: '#a9bdd0' },
    { id: 2, name: 'Shallows',    short: 'Shallows',points: 25,  emoji: '🟦', color: '#4fb3ff' },
    { id: 3, name: 'Reef',        short: 'Reef',    points: 45,  emoji: '🟩', color: '#3ddc97' },
    { id: 4, name: 'Twilight',    short: 'Twilight',points: 65,  emoji: '🟨', color: '#ffd166' },
    { id: 5, name: 'Abyss',       short: 'Abyss',   points: 85,  emoji: '🟧', color: '#ff8c42' },
    { id: 6, name: 'The Trench',  short: 'Trench',  points: 100, emoji: '🟪', color: '#c77dff' }
  ];

  /* ---------- text normalisation ---------- */

  function normalize(str) {
    if (str == null) return '';
    var s = String(str).toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    s = s.replace(/&/g, ' and ');
    s = s.replace(/\+\+/g, ' plus plus ');      // c++ must not collapse into c
    s = s.replace(/#/g, ' sharp ');             // c# / f#
    s = s.replace(/['’`]/g, '');          // don't -> dont
    s = s.replace(/[^a-z0-9]+/g, ' ');          // punctuation -> space
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/^(the|a|an) /, '');
    return s;
  }

  function squash(norm) { return norm.replace(/ /g, ''); }

  function singular(norm) {
    if (norm.length > 4 && /ies$/.test(norm)) return norm.slice(0, -3) + 'y';
    if (norm.length > 4 && /(ches|shes|sses|xes|zes)$/.test(norm)) return norm.slice(0, -2);
    if (norm.length > 3 && /[^s]s$/.test(norm)) return norm.slice(0, -1);
    return norm;
  }

  function levenshtein(a, b, max) {
    if (a === b) return 0;
    // Optimal string alignment distance (Levenshtein + adjacent swaps).
    var al = a.length, bl = b.length, i, j;
    if (Math.abs(al - bl) > max) return max + 1;
    var d = [];
    for (i = 0; i <= al; i++) {
      d.push(new Array(bl + 1));
      d[i][0] = i;
    }
    for (j = 0; j <= bl; j++) d[0][j] = j;
    for (i = 1; i <= al; i++) {
      for (j = 1; j <= bl; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 &&
            a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
            a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          v = Math.min(v, d[i - 2][j - 2] + 1);
        }
        d[i][j] = v;
      }
    }
    return d[al][bl];
  }

  /* ---------- question parsing ---------- */

  function slug(s) { return normalize(s).replace(/ /g, '-'); }

  function parseQuestion(raw) {
    var q = {
      id: slug(raw.prompt),
      category: raw.category,
      prompt: raw.prompt,
      tiers: [],          // tiers[0..5] -> array of {name, aliases:[]}
      index: Object.create(null),   // normalized key -> {tier, name}
      keys: []
    };
    for (var t = 0; t < 6; t++) {
      var list = [];
      var chunk = (raw.tiers[t] || '').trim();
      if (chunk) {
        chunk.split(',').forEach(function (item) {
          item = item.trim();
          if (!item) return;
          var parts = item.split('/').map(function (p) { return p.trim(); }).filter(Boolean);
          list.push({ name: parts[0], aliases: parts });
        });
      }
      q.tiers.push(list);
      for (var i = 0; i < list.length; i++) {
        for (var a = 0; a < list[i].aliases.length; a++) {
          var key = normalize(list[i].aliases[a]);
          if (!key) continue;
          if (!q.index[key]) {
            q.index[key] = { tier: t + 1, name: list[i].name };
            q.keys.push(key);
          }
        }
      }
    }
    return q;
  }

  function buildBank(rawList) {
    var out = [], seen = Object.create(null);
    rawList.forEach(function (raw) {
      var q = parseQuestion(raw);
      if (seen[q.id]) return;
      seen[q.id] = true;
      out.push(q);
    });
    out.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return out;
  }

  /* ---------- answer matching ---------- */

  // Returns {tier, name, how} or null.
  function matchAnswer(q, input) {
    var norm = normalize(input);
    if (!norm) return null;
    var hit = q.index[norm];
    if (hit) return { tier: hit.tier, name: hit.name, how: 'exact' };

    var sing = singular(norm);
    if (sing !== norm && q.index[sing]) {
      hit = q.index[sing];
      return { tier: hit.tier, name: hit.name, how: 'plural' };
    }
    // the bank may hold a plural where the player typed the singular
    for (var p = 0; p < 2; p++) {
      var plural = p === 0 ? norm + 's' : norm + 'es';
      if (q.index[plural]) { hit = q.index[plural]; return { tier: hit.tier, name: hit.name, how: 'plural' }; }
    }
    var sq = squash(norm);
    for (var k = 0; k < q.keys.length; k++) {
      if (squash(q.keys[k]) === sq) {
        hit = q.index[q.keys[k]];
        return { tier: hit.tier, name: hit.name, how: 'spacing' };
      }
    }

    // typo tolerance - only for reasonably long words and only if unambiguous
    if (norm.length < 4) return null;
    var best = null, bestDist = 99, tie = false;
    for (var i = 0; i < q.keys.length; i++) {
      var key = q.keys[i];
      // how many letters may be wrong, scaled to the length of the real answer
      var allowed = key.length <= 3 ? 0 : key.length <= 6 ? 1 : key.length <= 11 ? 2 : 3;
      if (allowed === 0) continue;
      var d = Math.min(levenshtein(norm, key, allowed), levenshtein(sing, key, allowed));
      if (d <= allowed) {
        if (d < bestDist) { best = key; bestDist = d; tie = false; }
        else if (d === bestDist && q.index[key].name !== q.index[best].name) { tie = true; }
      }
    }
    if (best && !tie) {
      hit = q.index[best];
      return { tier: hit.tier, name: hit.name, how: 'fuzzy' };
    }
    return null;
  }

  function pointsFor(tier) { return POINTS[tier] || 0; }
  function metresFor(points) { return points * METRES_PER_POINT; }

  /* ---------- seeded randomness ---------- */

  function hashString(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFromCode(code) { return mulberry32(hashString(String(code).toUpperCase())); }

  function shuffle(arr, rand) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  function randomCode(len) {
    len = len || 6;
    var s = '';
    for (var i = 0; i < len; i++) s += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    return s;
  }

  function cleanCode(code) {
    return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  }

  // Deterministic list of question objects for a dive code.
  function pickDive(bank, code, count) {
    var rand = rngFromCode(code);
    return shuffle(bank, rand).slice(0, Math.min(count, bank.length));
  }

  // Endless mode: an infinite-ish stream, reshuffled when exhausted.
  function makeStream(bank, code) {
    var rand = rngFromCode(code);
    var queue = [], last = null;
    return function next() {
      if (!queue.length) {
        queue = shuffle(bank, rand);
        if (last && queue.length > 1 && queue[queue.length - 1] === last) {
          var t = queue[0]; queue[0] = queue[queue.length - 1]; queue[queue.length - 1] = t;
        }
      }
      last = queue.pop();
      return last;
    };
  }

  function dateCode(d) {
    d = d || new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return 'D' + d.getFullYear() + m + day;
  }

  function formatMetres(m) {
    return String(Math.round(m)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' m';
  }

  var api = {
    POINTS: POINTS, TIERS: TIERS, METRES_PER_POINT: METRES_PER_POINT,
    normalize: normalize, levenshtein: levenshtein,
    parseQuestion: parseQuestion, buildBank: buildBank, matchAnswer: matchAnswer,
    pointsFor: pointsFor, metresFor: metresFor,
    hashString: hashString, mulberry32: mulberry32, rngFromCode: rngFromCode,
    shuffle: shuffle, randomCode: randomCode, cleanCode: cleanCode,
    pickDive: pickDive, makeStream: makeStream, dateCode: dateCode,
    formatMetres: formatMetres
  };

  root.UKEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
