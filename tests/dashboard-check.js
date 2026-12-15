/*
 * Drives the real dashboard (index.html) in headless Edge/Chrome with a FAKE
 * Bluetooth device. Checks navigation, theme, sessions, stale data, disconnects,
 * storage, CSV and layouts at iPhone and desktop sizes.
 *
 * Run:  node tests/dashboard-check.js [screenshot-folder]
 * Set PAGE_URL to test the deployed page instead of the local file.
 * This is NOT a real iPhone or ESP32 test.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch, sleep } = require('./lib/cdp.js');

const URL_UNDER_TEST = process.env.PAGE_URL ||
  pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const shotDir = process.argv[2];
const VIEWS = ['dashboard', 'analytics', 'history', 'settings'];

let passed = 0;
function ok(name) { passed++; console.log('PASS ' + name); }

async function main() {
  const page = await launch();
  const { run, text, click } = page;
  const attr = (selector, name) => run(`document.querySelector(${JSON.stringify(selector)}).getAttribute(${JSON.stringify(name)})`);
  const visibleViews = () => run(`Array.from(document.querySelectorAll('.view')).filter(v => !v.hidden).map(v => v.id.replace('view-',''))`);
  const send = (packet) => run(`fakeSend(${JSON.stringify(packet)})`);
  const go = async (view) => { await click(`.tab[data-view="${view}"]`); await sleep(150); };
  const freshPage = async (width) => {
    await page.open(URL_UNDER_TEST, width);
    await run('localStorage.clear()');
    await page.open(URL_UNDER_TEST, width);
  };
  const shot = async (name) => { if (shotDir) await page.screenshot(path.join(shotDir, name)); };

  try {
    /* ---------- 1. First look: placeholders, navigation ---------- */
    await freshPage(390);
    assert.equal(await text('#t-fsr'), '—');
    assert.equal(await text('#timer-text'), '--:--');
    assert.equal(await text('#t-pressure-text'), '—');
    assert.equal(await text('#c-live'), 'No data yet');
    assert.equal(await run(`document.getElementById('banner-error').hidden`), true);
    assert.equal(await run(`document.getElementById('btn-start').disabled`), true, 'cannot start before connecting');
    assert.equal(await run(`document.querySelector('[data-bind="max"]').textContent`), '—');
    ok('placeholders before any data');

    const bar = await run(`(() => { const r = document.querySelector('.tabs').getBoundingClientRect(); return {bottom: r.bottom, h: innerHeight, pos: getComputedStyle(document.querySelector('.tabs')).position}; })()`);
    assert.equal(bar.pos, 'fixed');
    assert.equal(Math.round(bar.bottom), bar.h, 'tab bar sits at the bottom on a phone');
    for (const view of VIEWS) {
      await go(view);
      assert.deepEqual(await visibleViews(), [view]);
      assert.equal(await run(`document.querySelector('.tab[aria-current="page"]').dataset.view`), view);
    }
    await go('dashboard');
    ok('mobile navigation (4 sections)');

    /* ---------- 2. Connect, live data, session ---------- */
    await click('#btn-connect');
    await sleep(250);
    assert.equal(await text('#c-status'), 'Connected');
    assert.equal(await text('#c-device'), 'FAKE_TEST_DEVICE');
    assert.equal(await run(`document.getElementById('btn-connect').disabled`), true, 'no duplicate connect');
    await send('F142,P0,S10,T5,A0');
    await sleep(200);
    assert.equal(await text('#t-fsr'), '142');
    assert.match(await text('#c-live'), /LIVE/);
    assert.match(await text('#t-pressure-text'), /Below threshold/);
    assert.equal(await attr('#tile-pressure', 'data-state'), 'good');
    assert.match(await text('#t-active-text'), /PAUSED/);
    assert.equal(await text('#t-events'), '—', 'no session yet, no fake session count');
    ok('connect and live packet');

    await click('#btn-start');
    await sleep(150);
    assert.equal(await run(`document.getElementById('btn-end').disabled`), false);
    await send('F300,P0,S12,T6,A1');
    await sleep(300);
    await send('F2450,P1,S14,T7,A1');
    await sleep(200);
    assert.equal(await text('#t-events'), '4', 'events counted from the session baseline (14-10)');
    assert.equal(await text('#timer-text'), '00:02', 'active time from baseline (7-5)');
    assert.match(await text('#t-pressure-text'), /HIGH PRESSURE/);
    assert.equal(await attr('#tile-pressure', 'data-state'), 'bad');
    assert.match(await text('#t-active-text'), /ACTIVE/);
    assert.equal(await run(`document.querySelector('[data-bind="max"]').textContent`), '2450');
    assert.equal(await run(`document.querySelector('[data-bind="avg"]').textContent`), '≈ 1375');
    assert.equal(await run(`document.querySelector('[data-bind="episodes"]').textContent`), '1');
    assert.equal(await text('#timer-pct'), '1% of goal');
    await shot('dashboard-390-high-pressure.png');
    ok('session baseline, pressure warning (text + state), summary');

    /* ---------- 3. Stale data, gaps, bad packets ---------- */
    await page.sleep(2800);
    assert.match(await text('#c-live'), /OLD DATA/);
    assert.equal(await run(`document.getElementById('banner-stale').hidden`), false);
    assert.equal(await run(`document.getElementById('view-dashboard').classList.contains('is-stale')`), true);
    assert.match(await text('#t-pressure-text'), /\(old\)/);
    await shot('dashboard-390-stale.png');
    await send('F100,P0,S50,T40,A1'); // arrives after a 3 s silence
    await sleep(200);
    assert.match(await text('#c-live'), /LIVE/);
    assert.equal(await text('#t-events'), '4', 'events during the gap are not counted');
    await send('garbage');
    await send('F100,P0,S5');
    await sleep(100);
    assert.equal(await text('#t-fsr'), '100', 'bad packets change nothing');
    assert.match(await text('#banner-error'), /Invalid packet/);
    ok('stale warning, missing data gap, malformed and truncated packets');

    /* ---------- 4. End, analytics, save ---------- */
    await click('#btn-end');
    await sleep(150);
    assert.equal(await run(`document.getElementById('ended-panel').hidden`), false);
    await go('analytics');
    assert.equal(await text('#a-status'), 'Incomplete');
    assert.match(await text('#a-reasons'), /Missing notifications \(1 gap\)/);
    assert.equal(await text('#a-events'), '4');
    assert.equal(await text('#a-max'), '2450');
    assert.equal(await text('#a-gaps'), '1');
    assert.match(await text('#a-avg'), /^≈ /);
    assert.match(await text('#a-high'), /^≈ /);
    await shot('analytics-390.png');
    await go('settings');
    assert.equal(await text('#d-invalid'), '2');
    assert.equal(await text('#d-total'), '6');
    assert.equal(await text('#d-valid'), '4');
    assert.equal(await text('#d-maxlen'), '18 chars');
    assert.match(await text('.big-number'), /2200/);
    await go('dashboard');
    await click('#btn-save');
    await sleep(150);
    await go('history');
    assert.equal(await text('#h-count'), '1');
    assert.match(await text('#history-list'), /Incomplete/);
    await run(`document.querySelector('.session').open = true`);
    await sleep(200);
    await shot('history-390.png');
    ok('analytics, diagnostics counters, save to history');

    /* ---------- 5. CSV export and delete confirmation ---------- */
    await run(`window.__csv = null; const make = URL.createObjectURL; URL.createObjectURL = (blob) => { blob.text().then(t => window.__csv = t); return make.call(URL, blob); };`);
    await click('#btn-export');
    await sleep(400);
    const csv = await run('window.__csv');
    const rows = csv.replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(rows.length, 2);
    assert.match(rows[0], /^session_id,started_at/);
    assert.match(rows[1], /"incomplete"/);
    assert.match(rows[1], /Missing notifications/);
    ok('CSV export');

    await run('window.confirm = () => false');
    await click('#btn-clear-history');
    assert.equal(await text('#h-count'), '1', 'declining the confirmation keeps history');
    await run('window.confirm = () => true');
    await click('#btn-clear-history');
    await sleep(150);
    assert.equal(await text('#h-count'), '0');
    assert.equal(await run(`document.getElementById('h-empty').hidden`), false);
    ok('delete history asks for confirmation');

    /* ---------- 6. Unexpected disconnect and reconnect ---------- */
    await go('dashboard');
    await click('#btn-connect');
    await sleep(250);
    await send('F100,P0,S1,T1,A0');
    await sleep(150);
    await click('#btn-start');
    await send('F100,P0,S2,T2,A1');
    await sleep(150);
    await run('fakeDrop()');
    await sleep(250);
    assert.equal(await text('#c-status'), 'Disconnected');
    assert.match(await text('#banner-error'), /disconnected unexpectedly/);
    assert.match(await text('#c-live'), /OLD DATA/);
    assert.match(await text('#banner-stale'), /Not connected/);
    await click('#btn-connect'); // manual reconnect
    await sleep(250);
    assert.equal(await text('#c-status'), 'Connected');
    assert.equal(await run(`document.getElementById('banner-error').hidden`), true);
    assert.match(await text('#c-live'), /OLD DATA|No data/, 'old data is not live after reconnect until a new packet');
    await send('F100,P0,S3,T3,A1');
    await sleep(150);
    assert.match(await text('#c-live'), /LIVE/);
    await click('#btn-end');
    await go('analytics');
    assert.match(await text('#a-reasons'), /Bluetooth disconnected 1 time/);
    assert.equal(await text('#a-disc'), '1');
    ok('unexpected disconnect, stale marking, manual reconnect, incomplete session');

    /* ---------- 7. Running session survives a page reload as incomplete ---------- */
    await click('.tab[data-view="dashboard"]');
    await click('#btn-discard').catch(() => {});
    await run('window.confirm = () => true');
    await click('#btn-discard');
    await click('#btn-disconnect');
    await sleep(150);
    await click('#btn-connect');
    await sleep(250);
    await send('F100,P0,S1,T1,A0');
    await sleep(150);
    await click('#btn-start');
    await send('F100,P0,S3,T2,A1');
    await sleep(200);
    await page.send('Page.navigate', { url: 'about:blank' }); // leave the page without ending the session
    await sleep(300);
    await page.open(URL_UNDER_TEST + '#history', 390);
    assert.equal(await text('#h-count'), '1');
    assert.match(await text('#history-list'), /Incomplete/);
    assert.match(await text('#banner-notice'), /saved as incomplete/);
    ok('interrupted session recovered as incomplete');

    /* ---------- 8. Theme and settings ---------- */
    await go('dashboard');
    await click('#theme-toggle');
    const first = await run(`document.documentElement.getAttribute('data-theme')`);
    await click('#theme-toggle');
    const second = await run(`document.documentElement.getAttribute('data-theme')`);
    assert.deepEqual([first, second].sort(), ['dark', 'light']);
    await go('settings');
    await click('[data-theme-choice="dark"]');
    assert.equal(await attr('[data-theme-choice="dark"]', 'aria-pressed'), 'true');
    const bg = await run(`getComputedStyle(document.body).backgroundColor`);
    assert.notEqual(bg, 'rgb(238, 244, 246)', 'dark theme changes the colours');
    await shot('settings-390-dark.png');
    await page.open(URL_UNDER_TEST, 390);
    assert.equal(await run(`document.documentElement.getAttribute('data-theme')`), 'dark', 'theme is remembered');
    await go('settings');
    await click('[data-theme-choice="light"]');
    await run(`(() => { const i = document.getElementById('target-minutes'); i.value = '1'; i.dispatchEvent(new Event('change')); })()`);
    await go('dashboard');
    assert.equal(await text('#timer-goal'), 'Goal 01:00');
    await go('settings');
    await run(`(() => { const i = document.getElementById('target-minutes'); i.value = '99'; i.dispatchEvent(new Event('change')); })()`);
    assert.match(await text('#target-msg'), /0\.5 to 30/);
    ok('theme switching and saving, configurable goal, invalid goal rejected');

    /* ---------- 9. Layouts ---------- */
    for (const [label, width] of [['small iPhone', 320], ['iPhone', 390], ['iPad portrait', 768], ['desktop', 1280]]) {
      await freshPage(width);
      await click('#btn-connect');
      await sleep(250);
      await send('F2450,P1,S27,T45,A1');
      await sleep(100);
      for (const view of VIEWS) {
        await go(view);
        const overflow = await run('document.documentElement.scrollWidth - document.documentElement.clientWidth');
        assert.ok(overflow <= 0, `${label} ${view}: horizontal scrolling (${overflow}px)`);
      }
      await go('dashboard');
      if (width >= 900) {
        const side = await run(`(() => { const r = document.querySelector('.tabs').getBoundingClientRect(); return {left: r.left, w: r.width}; })()`);
        assert.equal(side.left, 0);
        assert.ok(side.w < 260, 'sidebar on desktop');
        const columns = await run(`(() => { const c = document.querySelectorAll('#view-dashboard .col'); return c[1].getBoundingClientRect().left > c[0].getBoundingClientRect().left + 100; })()`);
        assert.equal(columns, true, 'two columns on desktop');
        await shot('dashboard-1280.png');
      }
      const buttons = await run(`Array.from(document.querySelectorAll('.btn, .tab, .icon-btn')).filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).length`);
      assert.equal(buttons, 0, 'touch targets are at least 44px high');
      ok(`layout ${label} (${width}px)`);
    }

    assert.deepEqual(page.problems, [], 'no JavaScript errors');
    ok('no JavaScript errors');
  } finally {
    await page.close();
  }
  console.log(`\n${passed} checks passed`);
}

main().catch((error) => {
  console.error('FAIL', error.message);
  process.exitCode = 1;
});
