/* Screen logic for the Stage A Bluetooth test page. */
(function () {
  'use strict';

  var STALE_AFTER_MS = 2000; // ESP32 sends about every 500 ms
  var NO_DATA_HINT_MS = 4000;
  var MAX_LOG_LINES = 200;

  var parser = window.ToothbrushParser;
  var byId = function (id) { return document.getElementById(id); };

  var total = 0, valid = 0, invalid = 0;
  var lastData = null;
  var lastValidAt = 0;
  var connectedAt = 0;
  var attemptStartedAt = 0; // data older than this belongs to an earlier connection
  var noDataWarned = false;
  var state = 'disconnected';
  var logLines = [];

  function log(message) {
    logLines.push(new Date().toLocaleTimeString() + '  ' + message);
    if (logLines.length > MAX_LOG_LINES) logLines.shift();
    var box = byId('log');
    box.textContent = logLines.join('\n');
    box.scrollTop = box.scrollHeight;
  }

  function showError(message) {
    var box = byId('error');
    box.textContent = message ? '⚠ ' + message : '';
    box.hidden = !message;
    if (message) log('ERROR: ' + message);
  }

  function setText(id, text) { byId(id).textContent = text; }

  function showValues(data) {
    setText('v-fsr', data.fsr);
    setText('v-pressure', data.highPressure ? '⚠ HIGH' : '✓ Below threshold');
    byId('v-pressure').className = data.highPressure ? 'value bad' : 'value good';
    setText('v-events', data.events);
    setText('v-seconds', data.seconds + ' s');
    setText('v-active', data.active ? '▶ ACTIVE' : '⏸ PAUSED');
  }

  function updateFreshness() {
    var badge = byId('freshness');
    var age = lastValidAt ? Date.now() - lastValidAt : Infinity;
    var live = state === 'connected' && lastValidAt >= attemptStartedAt && age <= STALE_AFTER_MS;

    if (!lastData) badge.textContent = 'No data yet';
    else if (live) badge.textContent = '● LIVE';
    else badge.textContent = '⚠ OLD DATA - not live';
    badge.className = 'badge ' + (live ? 'good' : lastData ? 'bad' : '');
    byId('readings').classList.toggle('stale', !!lastData && !live);

    if (state === 'connected' && !noDataWarned && lastValidAt < attemptStartedAt &&
        Date.now() - connectedAt > NO_DATA_HINT_MS) {
      noDataWarned = true;
      showError('Connected, but no valid data is arriving. Check the Arduino Serial Monitor: ' +
        'if it says "Motion sensor ERROR", the ESP32 sends nothing.');
    }
  }

  function onPacket(text) {
    total++;
    byId('raw').textContent = text;
    setText('count', total);

    var result = parser.parsePacket(text);
    if (!result.ok) {
      invalid++;
      setText('invalid', invalid);
      if (invalid <= 10 || invalid % 50 === 0) {
        log('Rejected packet "' + text + '": ' + result.error);
      }
      showError('Invalid packet: ' + result.error);
      return;
    }

    valid++;
    lastValidAt = Date.now();
    setText('valid', valid);
    setText('time', new Date(lastValidAt).toLocaleTimeString());
    if (!byId('error').hidden) showError('');

    if (parser.isCounterReset(lastData, result.data)) {
      log('Counters went backwards: the ESP32 probably restarted');
    }
    result.warnings.forEach(function (warning) { log('WARNING: ' + warning); });
    if (valid <= 3) log('Packet: ' + text);

    lastData = result.data;
    showValues(lastData);
    updateFreshness();
  }

  function onState(next, name) {
    state = next;
    var labels = {
      disconnected: '○ Disconnected',
      selecting: '… Choosing device',
      connecting: '… Connecting',
      connected: '● Connected'
    };
    setText('status', labels[next]);
    byId('status').className = 'value ' + (next === 'connected' ? 'good' : '');
    setText('device', name || '—');
    byId('connect').disabled = next !== 'disconnected';
    byId('disconnect').disabled = next === 'disconnected';
    if (next === 'connecting') attemptStartedAt = Date.now();
    if (next === 'connected') {
      connectedAt = Date.now();
      noDataWarned = false;
    }
    log('State: ' + next);
    updateFreshness();
  }

  var connection = window.ToothbrushBluetooth.createConnection({
    bluetooth: navigator.bluetooth,
    onState: onState,
    onPacket: onPacket,
    onLog: log,
    onError: showError
  });

  function checkAvailability() {
    var box = byId('available');
    var set = function (text, kind) {
      box.textContent = text;
      box.className = 'value ' + kind;
    };

    if (!window.isSecureContext) {
      set('✗ Page is not secure (needs HTTPS)', 'bad');
      showError('Open this page using an https:// address.');
      return;
    }
    if (!navigator.bluetooth || typeof navigator.bluetooth.requestDevice !== 'function') {
      set('✗ Not supported in this browser', 'bad');
      byId('connect').disabled = true;
      showError('Web Bluetooth is not available. On iPhone, open this page in Bluefy (not Safari).');
      return;
    }
    set('✓ Web Bluetooth found', 'good');

    if (typeof navigator.bluetooth.getAvailability === 'function') {
      navigator.bluetooth.getAvailability().then(function (on) {
        if (on) set('✓ Bluetooth available', 'good');
        else set('⚠ Bluetooth reports off / unavailable', 'bad');
      }).catch(function (error) {
        log('getAvailability failed: ' + error.message);
      });
    }
  }

  byId('connect').addEventListener('click', function () {
    showError('');
    connection.connect();
  });
  byId('disconnect').addEventListener('click', function () {
    connection.disconnect();
  });
  byId('copy').addEventListener('click', function () {
    var text = logLines.join('\n');
    if (!navigator.clipboard) {
      log('Copy not supported here. Take a screenshot instead.');
      return;
    }
    navigator.clipboard.writeText(text).then(
      function () { log('Log copied'); },
      function () { log('Copy failed. Take a screenshot instead.'); }
    );
  });

  log('Page loaded. Browser: ' + navigator.userAgent);
  checkAvailability();
  setInterval(updateFreshness, 500);
})();
