/* Browser end-to-end test. Needs Playwright and a server:  python3 -m http.server 8765  then  npm run test:e2e */
const { chromium } = require('playwright');
const OUT = require('os').tmpdir() + '/';
const URL = process.env.BASE || 'http://localhost:8765/index.html';

let fails = 0;
const ok = (c, msg) => { if (c) console.log('  ok   ' + msg); else { fails++; console.log('  FAIL ' + msg); } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  // the Google Fonts stylesheet is an optional external request: if the network
  // blocks it the page falls back to a system monospace, so don't count it as an error
  const fontFail = { n: 0 };
  page.on('requestfailed', r => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) fontFail.n++; });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource/.test(m.text()) && fontFail.n > 0) return;
    errors.push('console: ' + m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('dialog', d => d.accept());

  await page.goto(URL);
  await page.waitForSelector('#screen-home:not([hidden])');
  ok((await page.textContent('h1')).includes('Krillion'), 'home renders');
  ok((await page.textContent('#bank-count')).includes('prompts'), 'prompt count shown');
  await page.screenshot({ path: OUT + 'shot-home.png' });

  /* ---------- Quick Dive via a code ---------- */
  await page.fill('#code-input', 'test1');
  await page.click('#btn-code-play');
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  ok((await page.textContent('#hud-code')) === 'TEST1', 'dive code shown in HUD');

  const picks = [6, 5, 4, 3, 2, 1, 0];       // tier to aim for on each prompt
  let expectedPts = 0;
  const seenPrompts = [];
  for (let i = 0; i < 7; i++) {
    const info = await page.evaluate(() => {
      const g = window.__UK.game; return { prompt: g.q.prompt, tiers: g.q.tiers.map(t => t.map(x => x.name)), n: g.n };
    });
    seenPrompts.push(info.prompt);
    ok(info.n === i, 'prompt ' + (i + 1) + ' is index ' + i + ': ' + info.prompt);
    const want = picks[i];
    let answer = 'zzzxqv notathing';
    if (want > 0) answer = info.tiers[want - 1][0];
    // type with odd casing/spacing so normalisation is exercised
    if (want > 0) {
      await page.fill('#answer', '  ' + answer.toUpperCase() + ' ');
      if (i === 0) await page.screenshot({ path: OUT + 'shot-game.png' });
      await page.press('#answer', 'Enter');
    } else {
      await page.click('#btn-skip');   // a deliberate miss: skip scores the lowest tier
    }
    await page.waitForSelector('#reveal:not([hidden])');
    const badge = (await page.textContent('#reveal .badge')).trim();
    const pts = [0, 10, 25, 45, 65, 85, 100][want];
    expectedPts += pts;
    ok(badge === ['Lost at sea', 'Surface', 'Shallows', 'Reef', 'Twilight', 'Abyss', 'The Trench'][want], 'tier badge "' + badge + '" for aimed tier ' + want);
    if (i === 0) await page.screenshot({ path: OUT + 'shot-reveal.png', fullPage: true });
    if (i === 3) { await page.click('.more-btn'); ok((await page.$$('#reveal .tier-block')).length === 6, 'show-every-answer expands to 6 tiers'); }
    await page.waitForTimeout(400);
    await page.click('#btn-next');
  }
  await page.waitForSelector('#screen-results:not([hidden])');
  await page.waitForTimeout(1500);
  const depthTxt = (await page.textContent('#res-depth')).replace(/,/g, '');
  ok(depthTxt.startsWith(String(expectedPts * 10)), 'results depth ' + depthTxt + ' == ' + expectedPts * 10 + ' m');
  ok((await page.$$('#res-list li')).length === 7, 'results list has 7 rows');
  ok((await page.$$('#res-grid .cell')).length === 7, 'results grid has 7 cells');
  ok(new Set(seenPrompts).size === 7, 'seven distinct prompts');
  await page.screenshot({ path: OUT + 'shot-results.png', fullPage: true });

  /* same code => same prompts */
  await page.click('#btn-replay');
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  const firstAgain = await page.evaluate(() => window.__UK.game.q.prompt);
  ok(firstAgain === seenPrompts[0], 'replay gives the same first prompt');

  /* timer expiry auto-submits what is typed */
  const t1 = await page.evaluate(() => window.__UK.game.q.tiers[0][0].name);
  await page.fill('#answer', t1);
  await page.evaluate(() => { window.__UK.game.deadline = performance.now() + 250; });
  await page.waitForSelector('#reveal:not([hidden])', { timeout: 3000 });
  ok((await page.textContent('#reveal .badge')).trim() === 'Surface', 'time-out submits the typed answer');
  ok((await page.textContent('#reveal .said')).includes("Time's up"), 'time-out is flagged');

  /* leave via brand (confirm auto-accepted) */
  await page.click('#btn-brand');
  await page.waitForSelector('#screen-home:not([hidden])');

  /* ---------- Endless Descent ---------- */
  await page.click('#mode-endless');
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  ok(await page.isVisible('#hud-oxygen'), 'oxygen tanks visible in endless');
  ok((await page.$$('#hud-oxygen .tank')).length === 3, 'three tanks');
  // one good answer first
  const good = await page.evaluate(() => window.__UK.game.q.tiers[4][0].name);
  await page.fill('#answer', good);
  await page.press('#answer', 'Enter');
  await page.waitForSelector('#reveal:not([hidden])');
  await page.waitForTimeout(400); await page.click('#btn-next');
  for (let i = 0; i < 3; i++) {
    await page.click('#btn-skip');
    await page.waitForSelector('#reveal:not([hidden])');
    await page.waitForTimeout(400);
    const label = (await page.textContent('#btn-next')).trim();
    if (i < 2) { ok(label === 'Next prompt', 'miss ' + (i + 1) + ' keeps going'); await page.click('#btn-next'); await page.waitForSelector('#answer:not([disabled])'); }
    else { ok(label === 'See results', 'third miss ends the run'); await page.click('#btn-next'); }
  }
  await page.waitForSelector('#screen-results:not([hidden])');
  ok((await page.textContent('#res-kicker')).includes('Out of oxygen'), 'endless ends with "Out of oxygen"');
  ok((await page.$$('#res-list li')).length === 4, 'endless results list has 4 answers');

  /* ---------- Chill mode: no timer ---------- */
  await page.click('#btn-home');
  await page.click('#mode-chill');
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  ok(await page.evaluate(() => document.getElementById('timer').classList.contains('off')), 'chill mode hides the timer');
  // a wrong try does not reveal: the box clears and "No answer" shows, so they go again
  await page.fill('#answer', 'qqqq wrong');
  await page.press('#answer', 'Enter');
  await page.waitForFunction(() => document.getElementById('retry') && !document.getElementById('retry').hidden);
  ok(await page.isHidden('#reveal'), 'a wrong answer does not reveal the result');
  ok((await page.inputValue('#answer')) === '', 'a wrong answer clears the box');
  ok((await page.textContent('#retry')).trim() === 'No answer', 'a wrong answer says "No answer"');
  ok(await page.evaluate(() => window.__UK.game.locked === false), 'the prompt stays open for another try');
  await page.fill('#answer', await page.evaluate(() => window.__UK.game.q.tiers[0][0].name));
  await page.press('#answer', 'Enter');
  await page.waitForSelector('#reveal:not([hidden])');
  ok((await page.textContent('#reveal .badge')).trim() === 'Surface', 'a correct retry is accepted');
  await page.click('#btn-next');
  await page.waitForSelector('#answer:not([disabled])');
  await page.click('#btn-skip');
  await page.waitForSelector('#reveal:not([hidden])');
  ok((await page.textContent('#reveal .said')).includes('skipped'), 'skip works and scores 0');
  await page.click('#btn-brand');
  await page.waitForSelector('#screen-home:not([hidden])');

  /* ---------- dialogs ---------- */
  await page.click('#btn-help'); await page.waitForSelector('#dlg-help[open]');
  ok((await page.$$('#tier-table tr')).length === 6, 'help lists 6 tiers');
  await page.screenshot({ path: OUT + 'shot-help.png' });
  await page.keyboard.press('Escape');
  await page.click('#btn-stats'); await page.waitForSelector('#dlg-stats[open]');
  ok((await page.textContent('#stat-grid')).includes('Dives'), 'stats dialog renders');
  await page.screenshot({ path: OUT + 'shot-stats.png' });
  await page.keyboard.press('Escape');
  await page.click('#btn-settings'); await page.waitForSelector('#dlg-settings[open]');
  ok(parseInt(await page.textContent('#missing-count'), 10) >= 1, 'unrecognised answers were logged for review');
  await page.selectOption('#set-timer', '40');
  await page.keyboard.press('Escape');
  ok(await page.evaluate(() => window.__UK.store().settings.timer === 40), 'timer setting saved');

  /* ---------- persistence + shared link ---------- */
  await page.goto(URL + '#abc123');   // same document: exercises the hashchange path
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  ok((await page.textContent('#hud-code')) === 'ABC123', 'pasting a #code link into an open tab starts that dive');
  await page.reload();                // full load with the hash: exercises the init path
  await page.waitForSelector('#screen-game:not([hidden])'); await page.waitForFunction(() => window.__UK.game && window.__UK.game.q);
  ok((await page.textContent('#hud-code')) === 'ABC123', 'a #code link on a fresh load starts that dive');
  ok(await page.evaluate(() => window.__UK.store().stats.dives === 2), 'stats persisted across reload');
  await page.screenshot({ path: OUT + 'shot-deep-start.png' });

  /* ---------- desktop layout ---------- */
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  desk.on('pageerror', e => errors.push('desk pageerror: ' + e.message));
  await desk.goto(URL);
  await desk.screenshot({ path: OUT + 'shot-desktop-home.png' });
  await desk.click('#mode-dive');
  await desk.waitForSelector('#screen-game:not([hidden])');
  await desk.screenshot({ path: OUT + 'shot-desktop-game.png' });

  /* horizontal overflow check on phone */
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(overflow <= 1, 'no horizontal overflow on phone (' + overflow + 'px)');

  ok(errors.length === 0, 'no console / page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAILED' : '\nE2E all good');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
