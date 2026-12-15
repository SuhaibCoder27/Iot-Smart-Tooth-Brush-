/*
 * Packet parser for the Smart Toothbrush.
 * Packet format sent by the ESP32:  F<fsr>,P<0|1>,S<events>,T<seconds>,A<0|1>
 * Works in the browser (window.ToothbrushParser) and in Node tests (require).
 */
(function (root) {
  'use strict';

  var PACKET_PATTERN = /^F(\d{1,4}),P([01]),S(\d{1,10}),T(\d{1,10}),A([01])$/;
  var FSR_MAX = 4095;          // 12-bit ADC
  var COUNTER_MAX = 4294967295; // ESP32 "unsigned long"
  var PRESSURE_THRESHOLD = 2200; // Experimental raw ADC value, not a medical limit

  // A default BLE connection can carry only 20 bytes per notification.
  var SMALL_BLE_PAYLOAD = 20;

  function fail(error) {
    return { ok: false, error: error };
  }

  /* Returns {ok:true, data, warnings} or {ok:false, error}. Never guesses values. */
  function parsePacket(text) {
    if (typeof text !== 'string') return fail('Packet is not text');

    // Only strip trailing string terminators / line endings.
    var packet = text.replace(/[\0\r\n]+$/, '');
    if (packet === '') return fail('Packet is empty');

    var match = PACKET_PATTERN.exec(packet);
    if (!match) {
      var hint = packet.length === SMALL_BLE_PAYLOAD
        ? ' (exactly 20 characters: it may have been cut off by Bluetooth)'
        : '';
      return fail('Malformed or incomplete packet' + hint);
    }

    var data = {
      fsr: Number(match[1]),
      highPressure: match[2] === '1',
      events: Number(match[3]),
      seconds: Number(match[4]),
      active: match[5] === '1'
    };

    if (data.fsr > FSR_MAX) return fail('FSR value is above ' + FSR_MAX);
    if (data.events > COUNTER_MAX) return fail('Movement count is too large');
    if (data.seconds > COUNTER_MAX) return fail('Brushing time is too large');

    var warnings = [];
    if (data.highPressure !== (data.fsr >= PRESSURE_THRESHOLD)) {
      warnings.push('Pressure flag does not match the ' + PRESSURE_THRESHOLD + ' threshold');
    }

    return { ok: true, data: data, warnings: warnings };
  }

  /* True when a device counter went backwards, which normally means the ESP32 restarted. */
  function isCounterReset(previous, next) {
    if (!previous || !next) return false;
    return next.events < previous.events || next.seconds < previous.seconds;
  }

  var api = {
    parsePacket: parsePacket,
    isCounterReset: isCounterReset,
    PRESSURE_THRESHOLD: PRESSURE_THRESHOLD
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ToothbrushParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
