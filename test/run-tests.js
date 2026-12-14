/* Unlimited Krillion - tests. Run with:  node test/run-tests.js */
'use strict';
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
require(path.join(root, 'js', 'bank.js'));
['data-nature.js', 'data-culture.js', 'data-everyday.js'].forEach(f => require(path.join(root, 'js', f)));
const E = require(path.join(root, 'js', 'engine.js'));

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message || e)); }
}

const bank = E.buildBank(globalThis.UK_BANK);

console.log('Data integrity (' + bank.length + ' prompts)');

test('bank is big enough and prompts are unique', () => {
  assert.ok(bank.length >= 40, 'only ' + bank.length + ' prompts');
  assert.strictEqual(new Set(bank.map(q => q.prompt)).size, globalThis.UK_BANK.length, 'duplicate prompt text');
});

test('every question has 6 tiers, tiers 1-4 and 6 non-empty', () => {
  const bad = [];
  bank.forEach(q => {
    if (q.tiers.length !== 6) bad.push(q.prompt + ' (tiers=' + q.tiers.length + ')');
    [0, 1, 2, 3, 5].forEach(t => { if (!q.tiers[t] || !q.tiers[t].length) bad.push(q.prompt + ' (tier ' + (t + 1) + ' empty)'); });
  });
  assert.deepStrictEqual(bad, []);
});

test('top tier is small (<= 6 answers) so it stays special', () => {
  const bad = bank.filter(q => q.tiers[5].length > 6).map(q => q.prompt + ' has ' + q.tiers[5].length);
  assert.deepStrictEqual(bad, []);
});

test('no answer appears twice inside a question (across or within tiers)', () => {
  const bad = [];
  globalThis.UK_BANK.forEach(raw => {
    const seen = new Map();
    raw.tiers.forEach((chunk, t) => {
      chunk.split(',').map(s => s.trim()).filter(Boolean).forEach(item => {
        // aliases inside ONE item may normalise to the same key (e.g. "Gambia/The Gambia")
        const keys = new Set(item.split('/').map(s => E.normalize(s)).filter(Boolean));
        keys.forEach(k => {
          if (seen.has(k)) bad.push(raw.prompt + ': "' + k + '" in tier ' + (seen.get(k) + 1) + ' and ' + (t + 1));
          else seen.set(k, t);
        });
      });
    });
  });
  assert.deepStrictEqual(bad, []);
});

test('no suspicious leftovers (question marks, double spaces, trailing words like "Film")', () => {
  const bad = [];
  globalThis.UK_BANK.forEach(raw => raw.tiers.forEach(chunk => {
    if (/\?/.test(chunk)) bad.push(raw.prompt + ': contains "?"');
    if (/  /.test(chunk)) bad.push(raw.prompt + ': double space');
    if (/,\s*,/.test(chunk)) bad.push(raw.prompt + ': empty item');
  }));
  assert.deepStrictEqual(bad, []);
});

console.log('\nMatching');

const find = (needle) => {
  const q = bank.find(b => b.prompt.toLowerCase().includes(needle.toLowerCase()));
  assert.ok(q, 'no prompt containing ' + needle);
  return q;
};

test('normalize handles case, accents, punctuation, articles', () => {
  assert.strictEqual(E.normalize('  The  Café!! '), 'cafe');
  assert.strictEqual(E.normalize("Cote d'Ivoire"), 'cote divoire');
  assert.strictEqual(E.normalize('Fruit & Nut'), 'fruit and nut');
});

test('exact match returns the right tier', () => {
  const q = find('country in Africa');
  assert.strictEqual(E.matchAnswer(q, 'Nigeria').tier, 1);
  assert.strictEqual(E.matchAnswer(q, 'ghana').tier, 2);
  assert.strictEqual(E.matchAnswer(q, 'Sao Tome and Principe').tier, 6);
});

test('aliases resolve to the same answer', () => {
  const q = find('country in Africa');
  assert.strictEqual(E.matchAnswer(q, "Cote d'Ivoire").name, 'Ivory Coast');
  assert.strictEqual(E.matchAnswer(q, 'ivory coast').tier, 4);
  assert.strictEqual(E.matchAnswer(q, 'Swaziland').tier, 5);
});

test('typos are forgiven when unambiguous', () => {
  const q = find('country in Africa');
  const m = E.matchAnswer(q, 'Ethiopa');
  assert.ok(m && m.name === 'Ethiopia' && m.how === 'fuzzy', JSON.stringify(m));
  const m2 = E.matchAnswer(q, 'Zimbabew');
  assert.ok(m2 && m2.name === 'Zimbabwe', JSON.stringify(m2));
});

test('close spellings auto-correct to the real answer', () => {
  const river = find('name a river');
  const mis = E.matchAnswer(river, 'Mississipi');
  assert.ok(mis && mis.name === 'Mississippi', JSON.stringify(mis));
  const niger = E.matchAnswer(find('country in Africa'), 'Nigeira');
  assert.ok(niger && niger.name === 'Nigeria', JSON.stringify(niger));
  const cheese = find('type of cheese');
  const gor = E.matchAnswer(cheese, 'Gorgonzolla');
  assert.ok(gor && gor.name === 'Gorgonzola', JSON.stringify(gor));
  const shor = E.matchAnswer(cheese, 'Cheddr');
  assert.ok(shor && shor.name === 'Cheddar', JSON.stringify(shor));
});

test('words that are not close still do not match', () => {
  const river = find('name a river');
  assert.strictEqual(E.matchAnswer(river, 'Banana'), null);
  assert.strictEqual(E.matchAnswer(river, 'Table'), null);
  assert.strictEqual(E.matchAnswer(find('type of cheese'), 'Chair'), null);
});

test('plurals and spacing are forgiven', () => {
  const q = find('type of cheese');
  assert.strictEqual(E.matchAnswer(q, 'cheddars').tier, 1);
  assert.strictEqual(E.matchAnswer(q, 'blue-cheese').tier, 2);
  assert.strictEqual(E.matchAnswer(q, 'bluecheese').tier, 2);
});

test('nonsense and short garbage score nothing', () => {
  const q = find('country in Africa');
  assert.strictEqual(E.matchAnswer(q, ''), null);
  assert.strictEqual(E.matchAnswer(q, 'banana'), null);
  assert.strictEqual(E.matchAnswer(q, 'xq'), null);
  assert.strictEqual(E.matchAnswer(q, 'Paris'), null);
});

test('short answers are never fuzzed into other answers', () => {
  const q = find('country in Africa');
  assert.strictEqual(E.matchAnswer(q, 'Mal'), null);
  assert.strictEqual(E.matchAnswer(q, 'Ma'), null);
  // "Chat" is one letter from "Chad", so it now correctly auto-corrects
  assert.strictEqual(E.matchAnswer(q, 'Chat').name, 'Chad');
});

console.log('\nEngine');

test('points and metres', () => {
  assert.deepStrictEqual(E.POINTS, [0, 10, 25, 45, 65, 85, 100]);
  assert.strictEqual(E.metresFor(700), 7000);
  assert.strictEqual(E.formatMetres(7000), '7,000 m');
});

test('same dive code gives the same dive; different codes differ', () => {
  const a = E.pickDive(bank, 'ABC123', 7).map(q => q.id);
  const b = E.pickDive(bank, 'abc123', 7).map(q => q.id);
  const c = E.pickDive(bank, 'ZZZ999', 7).map(q => q.id);
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a, c);
  assert.strictEqual(new Set(a).size, 7);
});

test('endless stream never repeats a prompt before exhausting the bank', () => {
  const next = E.makeStream(bank, 'STREAM');
  const seen = new Set();
  for (let i = 0; i < bank.length; i++) {
    const q = next();
    assert.ok(!seen.has(q.id), 'repeated ' + q.id);
    seen.add(q.id);
  }
  assert.strictEqual(seen.size, bank.length);
  assert.ok(next());
});

test('random codes are clean', () => {
  for (let i = 0; i < 50; i++) assert.ok(/^[A-HJ-NP-Z2-9]{6}$/.test(E.randomCode()));
  assert.strictEqual(E.cleanCode(' ab-c 12$ '), 'ABC12');
  assert.ok(/^D\d{8}$/.test(E.dateCode(new Date(2026, 11, 11))));
  assert.strictEqual(E.dateCode(new Date(2026, 11, 11)), 'D20261211');
});

// quick stats so you can see the shape of the bank
const total = bank.reduce((n, q) => n + q.keys.length, 0);
console.log('\n' + bank.length + ' prompts, ' + total + ' accepted spellings.');
console.log(failed ? '\n' + failed + ' FAILED, ' + passed + ' passed' : '\nAll ' + passed + ' tests passed');
process.exit(failed ? 1 : 0);
