// All packets here are SYNTHETIC test data, not real hardware readings.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePacket, isCounterReset } = require('../js/parser.js');

test('parses the paused example', () => {
  const result = parsePacket('F142,P0,S0,T0,A0');
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { fsr: 142, highPressure: false, events: 0, seconds: 0, active: false });
  assert.deepEqual(result.warnings, []);
});

test('parses the high-pressure active example', () => {
  const result = parsePacket('F2450,P1,S27,T45,A1');
  assert.deepEqual(result.data, { fsr: 2450, highPressure: true, events: 27, seconds: 45, active: true });
});

test('accepts limits and trailing terminators', () => {
  assert.equal(parsePacket('F0,P0,S0,T0,A0').ok, true);
  assert.equal(parsePacket('F4095,P1,S4294967295,T4294967,A1').ok, true);
  assert.equal(parsePacket('F142,P0,S0,T0,A0\0').ok, true);
  assert.equal(parsePacket('F142,P0,S0,T0,A0\r\n').ok, true);
});

test('rejects missing fields and every truncation of a packet', () => {
  const full = 'F4095,P1,S100,T120,A1';
  for (let length = 0; length < full.length; length++) {
    assert.equal(parsePacket(full.slice(0, length)).ok, false, `length ${length}`);
  }
  assert.equal(parsePacket('F142,P0,S0,A0').ok, false);
});

test('mentions truncation for a cut 20-character packet', () => {
  const cut = 'F4095,P1,S100,T120,A1'.slice(0, 20);
  assert.match(parsePacket(cut).error, /cut off/);
});

test('rejects invalid field values', () => {
  [
    'F4096,P1,S0,T0,A0', 'F-1,P0,S0,T0,A0', 'F1.5,P0,S0,T0,A0', 'Fabc,P0,S0,T0,A0',
    'F100,P2,S0,T0,A0', 'F100,P0,S0,T0,A2', 'F100,P0,S-3,T0,A0',
    'F100,P0,S4294967296,T0,A0', 'F100,P0,S0,T99999999999,A0'
  ].forEach((packet) => assert.equal(parsePacket(packet).ok, false, packet));
});

test('rejects unexpected data', () => {
  [
    '', 'hello', 'P0,F142,S0,T0,A0', 'F142,P0,S0,T0,A0,X1', ' F142,P0,S0,T0,A0',
    'F142,P0,S0,T0,A0F142,P0,S0,T0,A0'
  ].forEach((packet) => assert.equal(parsePacket(packet).ok, false, packet));
  [undefined, null, 42, {}].forEach((value) => assert.equal(parsePacket(value).ok, false));
});

test('warns when pressure flag disagrees with the threshold', () => {
  const result = parsePacket('F100,P1,S0,T0,A0');
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.equal(parsePacket('F2200,P1,S0,T0,A0').warnings.length, 0);
});

test('duplicate packets give the same result and are not a reset', () => {
  const first = parsePacket('F100,P0,S5,T9,A0').data;
  const second = parsePacket('F100,P0,S5,T9,A0').data;
  assert.deepEqual(first, second);
  assert.equal(isCounterReset(first, second), false);
});

test('detects counter resets', () => {
  const before = { events: 27, seconds: 45 };
  assert.equal(isCounterReset(before, { events: 0, seconds: 0 }), true);
  assert.equal(isCounterReset(before, { events: 28, seconds: 2 }), true);
  assert.equal(isCounterReset(before, { events: 30, seconds: 46 }), false);
  assert.equal(isCounterReset(null, before), false);
});
