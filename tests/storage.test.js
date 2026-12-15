// Uses a FAKE storage and SYNTHETIC sessions. Not real hardware data.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore, toCsv, csvCell, KEYS, MAX_SESSIONS } = require('../js/storage.js');
const A = require('../js/analytics.js');
const { parsePacket } = require('../js/parser.js');

function fakeStorage(options = {}) {
  const data = {};
  return {
    data,
    getItem: (k) => { if (options.broken) throw new Error('blocked'); return k in data ? data[k] : null; },
    setItem: (k, v) => {
      if (options.broken) throw new Error('blocked');
      if (options.full && k !== 'smartbrush.probe') throw new Error('QuotaExceededError');
      data[k] = String(v);
    },
    removeItem: (k) => { delete data[k]; }
  };
}

function makeSession(id = 'a', startedAt = Date.UTC(2026, 11, 15, 10, 0, 0)) {
  const s = A.createSession({ id, now: startedAt, targetSeconds: 120,
    baseline: { data: parsePacket('F100,P0,S0,T0,A1').data, t: startedAt } });
  A.addSample(s, parsePacket('F2300,P1,S4,T1,A1').data, startedAt + 500);
  A.addSample(s, parsePacket('F100,P0,S6,T2,A1').data, startedAt + 1000);
  A.finalize(s, startedAt + 2000);
  return s;
}

test('saves, lists newest first, and deletes one session', () => {
  const store = createStore(fakeStorage());
  assert.deepEqual(store.loadSessions().sessions, []);
  assert.equal(store.addSession(makeSession('a')).ok, true);
  assert.equal(store.addSession(makeSession('b')).ok, true);
  assert.deepEqual(store.loadSessions().sessions.map((s) => s.id), ['b', 'a']);
  store.removeSession('b');
  assert.deepEqual(store.loadSessions().sessions.map((s) => s.id), ['a']);
  store.clearSessions();
  assert.equal(store.loadSessions().sessions.length, 0);
});

test('saving the same session twice does not duplicate it', () => {
  const store = createStore(fakeStorage());
  store.addSession(makeSession('a'));
  store.addSession(makeSession('a'));
  assert.equal(store.loadSessions().sessions.length, 1);
});

test('history is capped', () => {
  const store = createStore(fakeStorage());
  for (let i = 0; i < MAX_SESSIONS + 5; i++) store.addSession(makeSession('s' + i));
  assert.equal(store.loadSessions().sessions.length, MAX_SESSIONS);
});

test('survives blocked storage by keeping data in memory and saying so', () => {
  const store = createStore(fakeStorage({ broken: true }));
  assert.equal(store.isPersistent(), false);
  const result = store.addSession(makeSession('a'));
  assert.equal(result.ok, false);
  assert.match(result.error, /unavailable/);
  assert.equal(store.loadSessions().sessions.length, 1);
});

test('survives a full storage', () => {
  const store = createStore(fakeStorage({ full: true }));
  const result = store.addSession(makeSession('a'));
  assert.equal(result.ok, false);
  assert.match(result.error, /full or blocked/);
});

test('works with no storage object at all', () => {
  const store = createStore(null);
  assert.equal(store.addSession(makeSession('a')).ok, false);
  assert.equal(store.loadSessions().sessions.length, 1);
});

test('damaged history is reported and backed up, not silently erased', () => {
  const storage = fakeStorage();
  storage.data[KEYS.sessions] = '{not json';
  const store = createStore(storage);
  const result = store.loadSessions();
  assert.equal(result.sessions.length, 0);
  assert.match(result.error, /damaged/);
  assert.equal(storage.data[KEYS.corrupt], '{not json');
});

test('invalid saved entries are ignored', () => {
  const storage = fakeStorage();
  storage.data[KEYS.sessions] = JSON.stringify([{ id: 'ok', startedAt: 1, activeSeconds: 1, events: 1 }, { id: 5 }, null, 'x']);
  assert.deepEqual(createStore(storage).loadSessions().sessions.map((s) => s.id), ['ok']);
});

test('draft session round trip', () => {
  const store = createStore(fakeStorage());
  assert.equal(store.loadDraft(), null);
  store.saveDraft(makeSession('draft'));
  assert.equal(store.loadDraft().id, 'draft');
  store.clearDraft();
  assert.equal(store.loadDraft(), null);
});

test('settings are validated', () => {
  const storage = fakeStorage();
  const store = createStore(storage);
  assert.deepEqual(store.loadSettings(), { theme: 'system', targetSeconds: 120 });
  store.saveSettings({ theme: 'dark', targetSeconds: 180 });
  assert.deepEqual(store.loadSettings(), { theme: 'dark', targetSeconds: 180 });
  storage.data[KEYS.settings] = JSON.stringify({ theme: 'pink', targetSeconds: 5 });
  assert.deepEqual(store.loadSettings(), { theme: 'system', targetSeconds: 120 });
  storage.data[KEYS.settings] = 'garbage';
  assert.deepEqual(store.loadSettings(), { theme: 'system', targetSeconds: 120 });
});

test('CSV has a header, one row per session, and estimates are labelled in the header', () => {
  const rows = toCsv([makeSession('a'), makeSession('b')]).trim().split('\r\n');
  assert.equal(rows.length, 3);
  const header = rows[0].split(',');
  assert.ok(header.includes('high_pressure_seconds_estimate'));
  assert.ok(header.includes('avg_fsr_raw_adc_estimate'));
  assert.ok(header.includes('active_seconds_device_timer'));
  assert.equal(rows[1].split(',').length, header.length);
  assert.match(rows[1], /2026-12-15T10:00:00\.000Z/);
});

test('CSV of no sessions is just the header', () => {
  assert.equal(toCsv([]).trim().split('\r\n').length, 1);
});

test('CSV escapes quotes and blocks spreadsheet formulas', () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+1'), `"'+1"`);
  assert.equal(csvCell('@sum'), `"'@sum"`);
  assert.equal(csvCell(-5), '-5');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(NaN), '');
  assert.equal(csvCell('a,b'), '"a,b"');
});

test('CSV shows incomplete status and reasons; empty values stay empty', () => {
  const s = A.createSession({ id: 'e', now: 0, targetSeconds: 120 });
  A.finalize(s, 1000);
  const row = toCsv([s]).trim().split('\r\n')[1];
  assert.match(row, /"incomplete","No data received"/);
  assert.match(row, /,,0,/); // max FSR and average FSR left empty, not invented
});
