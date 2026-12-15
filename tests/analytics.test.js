// All packets and times here are SYNTHETIC test data, not real hardware readings.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePacket } = require('../js/parser.js');
const A = require('../js/analytics.js');

const pkt = (text) => parsePacket(text).data;
const newSession = (baseline = null, target = 120) =>
  A.createSession({ id: 'x', now: 0, targetSeconds: target, baseline });

test('counters are measured from the baseline, not from ESP32 start', () => {
  const s = newSession({ data: pkt('F100,P0,S50,T200,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S53,T201,A1'), 500);
  A.addSample(s, pkt('F100,P0,S60,T203,A1'), 1000);
  assert.equal(s.events, 10);
  assert.equal(s.activeSeconds, 3);
});

test('without a baseline the first packet becomes the starting point', () => {
  const s = newSession();
  A.addSample(s, pkt('F100,P0,S50,T200,A1'), 500);
  assert.equal(s.events, 0);
  A.addSample(s, pkt('F100,P0,S52,T201,A1'), 1000);
  assert.equal(s.events, 2);
  assert.equal(s.samples, 2);
});

test('identical consecutive packets are kept as real samples', () => {
  const s = newSession({ data: pkt('F300,P0,S1,T1,A0'), t: 0 });
  for (let i = 1; i <= 4; i++) A.addSample(s, pkt('F300,P0,S1,T1,A0'), i * 500);
  assert.equal(s.samples, 4);
  assert.equal(s.observedMs, 2000);
  assert.equal(s.events, 0);
});

test('an ESP32 restart adds the new counters and marks the session incomplete', () => {
  const s = newSession({ data: pkt('F100,P0,S27,T45,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S28,T46,A1'), 500);
  A.addSample(s, pkt('F100,P0,S2,T1,A1'), 1000); // counters went backwards
  A.addSample(s, pkt('F100,P0,S5,T2,A1'), 1500);
  assert.equal(s.resets, 1);
  assert.equal(s.events, 1 + 2 + 3);
  assert.equal(s.activeSeconds, 1 + 1 + 1);
  A.finalize(s, 2000);
  assert.equal(s.status, 'incomplete');
  assert.match(s.reasons.join(), /counter reset/);
});

test('missing notifications: nothing from the gap is counted', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S1,T1,A1'), 500);
  A.addSample(s, pkt('F100,P0,S40,T30,A1'), 9500); // 9 s of silence
  A.addSample(s, pkt('F100,P0,S41,T31,A1'), 10000);
  assert.equal(s.gaps, 1);
  assert.equal(s.gapMs, 9000);
  assert.equal(s.events, 2);
  assert.equal(s.activeSeconds, 2);
  assert.equal(s.observedMs, 1000);
  A.finalize(s, 11000);
  assert.equal(s.status, 'incomplete');
});

test('disconnect then reconnect: unobserved time is excluded and counted once', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S2,T1,A1'), 500);
  A.markDisconnected(s);
  A.markDisconnected(s); // repeated event must not double count
  A.addSample(s, pkt('F100,P0,S90,T60,A1'), 30000);
  A.addSample(s, pkt('F100,P0,S92,T61,A1'), 30500);
  assert.equal(s.disconnections, 1);
  assert.equal(s.events, 2 + 2);
  assert.equal(s.activeSeconds, 1 + 1);
  A.finalize(s, 31000);
  assert.equal(s.status, 'incomplete');
  assert.match(s.reasons[0], /disconnected 1 time$/);
});

test('high-pressure episodes are counted per rise, not per packet', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  const feed = ['F2300,P1', 'F2400,P1', 'F100,P0', 'F100,P0', 'F2500,P1', 'F100,P0'];
  feed.forEach((p, i) => A.addSample(s, pkt(p + ',S0,T0,A1'), (i + 1) * 500));
  assert.equal(s.highEpisodes, 2);
});

test('a session that starts during high pressure counts that episode', () => {
  const s = newSession({ data: pkt('F2400,P1,S0,T0,A1'), t: 0 });
  assert.equal(s.highEpisodes, 1);
  A.addSample(s, pkt('F2400,P1,S0,T0,A1'), 500);
  assert.equal(s.highEpisodes, 1);
});

test('estimated high-pressure duration (trapezoid, only consecutive samples)', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  A.addSample(s, pkt('F2400,P1,S0,T0,A1'), 500);  // low -> high: half of 500
  A.addSample(s, pkt('F2400,P1,S0,T0,A1'), 1000); // high -> high: all 500
  A.addSample(s, pkt('F100,P0,S0,T0,A1'), 1500);  // high -> low: half of 500
  assert.equal(s.highMs, 250 + 500 + 250);
  A.markDisconnected(s);
  A.addSample(s, pkt('F2400,P1,S0,T0,A1'), 60000);
  assert.equal(s.highMs, 1000, 'disconnected time adds no pressure duration');
});

test('max and average use real samples only', () => {
  const s = newSession();
  assert.equal(A.summarize(s, 1000).avgFsr, null);
  assert.equal(A.summarize(s, 1000).maxFsr, null);
  [100, 200, 600].forEach((f, i) => A.addSample(s, pkt(`F${f},P0,S0,T0,A0`), i * 500));
  const summary = A.summarize(s, 1000);
  assert.equal(summary.maxFsr, 600);
  assert.equal(summary.avgFsr, 300);
});

test('progress is a percentage of a configurable target and is capped', () => {
  assert.equal(A.progressPercent(60, 120), 50);
  assert.equal(A.progressPercent(240, 120), 100);
  assert.equal(A.progressPercent(10, 0), 0);
  assert.equal(A.progressPercent(-5, 120), 0);
  assert.equal(A.progressPercent(90, 180), 50);
});

test('a session with no data is incomplete and invents nothing', () => {
  const s = newSession();
  A.finalize(s, 5000);
  assert.equal(s.status, 'incomplete');
  assert.deepEqual(s.reasons, ['No data received']);
  const summary = A.summarize(s, 9999);
  assert.equal(summary.maxFsr, null);
  assert.equal(summary.elapsedSeconds, 5);
});

test('a clean session is complete, and a finished session ignores late packets', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S3,T1,A1'), 500);
  A.finalize(s, 1000);
  assert.equal(s.status, 'complete');
  A.addSample(s, pkt('F100,P0,S9,T9,A1'), 1500);
  assert.equal(s.events, 3);
});

test('extra reasons (for example a reloaded page) mark a session incomplete', () => {
  const s = newSession({ data: pkt('F100,P0,S0,T0,A1'), t: 0 });
  A.addSample(s, pkt('F100,P0,S1,T1,A1'), 500);
  A.finalize(s, 1000, { extraReasons: ['Page was closed or reloaded'] });
  assert.equal(s.status, 'incomplete');
});

test('trend keeps the highest FSR of each 5 s bucket and is capped', () => {
  const s = newSession();
  A.addSample(s, pkt('F100,P0,S0,T0,A0'), 1000);
  A.addSample(s, pkt('F900,P0,S0,T0,A0'), 2000);
  A.addSample(s, pkt('F300,P0,S0,T0,A0'), 6000);
  assert.deepEqual(s.trend, [[0, 900], [1, 300]]);
  const long = newSession();
  for (let i = 0; i < A.TREND_MAX_POINTS + 50; i++) A.addSample(long, pkt('F1,P0,S0,T0,A0'), i * 5000);
  assert.equal(long.trend.length, A.TREND_MAX_POINTS);
});

test('freshness: none, live, stale, and stale after disconnect', () => {
  const base = { connected: true, attemptStartedAt: 1000 };
  assert.equal(A.freshness({ ...base, lastAt: 0, now: 5000 }), 'none');
  assert.equal(A.freshness({ ...base, lastAt: 4000, now: 5000 }), 'live');
  assert.equal(A.freshness({ ...base, lastAt: 4000, now: 6001 }), 'stale');
  assert.equal(A.freshness({ ...base, connected: false, lastAt: 4000, now: 4100 }), 'stale');
  assert.equal(A.freshness({ ...base, lastAt: 500, now: 1500 }), 'stale', 'data from an older connection');
});

test('duration formatting', () => {
  assert.equal(A.formatDuration(0), '00:00');
  assert.equal(A.formatDuration(125), '02:05');
  assert.equal(A.formatDuration(3725), '1:02:05');
  assert.equal(A.formatDuration(null), '—');
  assert.equal(A.formatDuration(NaN), '—');
});
