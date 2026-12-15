/*
 * Bluetooth connection manager for the Smart Toothbrush.
 * Only READS notifications. It never writes to the ESP32, so it cannot
 * control the motor or reset anything on the device.
 */
(function (root) {
  'use strict';

  var CONFIG = {
    deviceName: 'Smart_Toothbrush',
    serviceUuid: '12345678-1234-1234-1234-1234567890ab',
    dataUuid: '12345678-1234-1234-1234-1234567890ac',
    stepTimeoutMs: 15000
  };

  function describeError(step, error) {
    var name = (error && error.name) || 'Error';
    var detail = (error && error.message) || String(error);
    var message;

    if (name === 'TimeoutError') {
      message = 'The ESP32 did not answer in time.';
    } else if (step === 'select') {
      if (name === 'NotFoundError') {
        message = 'No device was chosen. Either you cancelled, or the ESP32 was not found.';
      } else if (name === 'SecurityError' || name === 'NotAllowedError') {
        message = 'Bluetooth permission was denied or blocked.';
      } else {
        message = 'Could not open the device list. Check that Bluetooth is turned on.';
      }
    } else if (step === 'connect') {
      message = 'Could not connect to the ESP32.';
    } else if (step === 'service') {
      message = 'Connected, but the toothbrush service was not found.';
    } else if (step === 'characteristic') {
      message = 'Service found, but the data characteristic was not found.';
    } else if (step === 'notify') {
      message = 'Could not turn on live notifications.';
    } else {
      message = 'Bluetooth error.';
    }

    return message + ' [' + name + ': ' + detail + ']';
  }

  /*
   * options.bluetooth : navigator.bluetooth (or a fake one in tests)
   * options.onState(state, deviceName)  state: disconnected | selecting | connecting | connected
   * options.onPacket(text)              one call per notification
   * options.onLog(message)
   * options.onError(message)
   */
  function createConnection(options) {
    var bluetooth = options.bluetooth;
    var timeoutMs = options.stepTimeoutMs || CONFIG.stepTimeoutMs;
    var decoder = new TextDecoder('utf-8');
    var noop = function () {};
    var onState = options.onState || noop;
    var onPacket = options.onPacket || noop;
    var onLog = options.onLog || noop;
    var onError = options.onError || noop;

    var state = 'disconnected';
    var device = null;
    var characteristic = null;
    var attempt = 0; // increases every time an older connection must be ignored

    function setState(next) {
      state = next;
      onState(next, device ? device.name || CONFIG.deviceName : '');
    }

    // Named functions so the same listener can be removed (no duplicates).
    function handleValue(event) {
      var value = event.target.value;
      if (!value) return;
      onPacket(decoder.decode(value));
    }

    function handleDisconnected(event) {
      if (event.target !== device || state === 'disconnected') return;
      attempt++;
      release();
      onError('The ESP32 disconnected unexpectedly. Press Connect to try again.');
      setState('disconnected');
    }

    function release() {
      if (characteristic) {
        characteristic.removeEventListener('characteristicvaluechanged', handleValue);
        characteristic = null;
      }
      if (device) {
        device.removeEventListener('gattserverdisconnected', handleDisconnected);
        if (device.gatt && device.gatt.connected) device.gatt.disconnect();
      }
    }

    function withTimeout(promise) {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          var error = new Error('No reply after ' + timeoutMs / 1000 + ' seconds');
          error.name = 'TimeoutError';
          reject(error);
        }, timeoutMs);
        promise.then(
          function (value) { clearTimeout(timer); resolve(value); },
          function (error) { clearTimeout(timer); reject(error); }
        );
      });
    }

    async function connect() {
      if (!bluetooth || typeof bluetooth.requestDevice !== 'function') {
        onError('Web Bluetooth is not available in this browser. On iPhone, open this page in Bluefy.');
        return false;
      }
      if (state !== 'disconnected') {
        onLog('Connect ignored: already ' + state);
        return false;
      }

      var myAttempt = ++attempt;
      var step = 'select';
      var cancelled = function () { return myAttempt !== attempt; };

      try {
        release();
        device = null;
        setState('selecting');
        onLog('Opening device list...');

        // Must be the first await, so it still counts as a button press.
        var selected = await bluetooth.requestDevice({
          filters: [{ services: [CONFIG.serviceUuid] }, { name: CONFIG.deviceName }],
          optionalServices: [CONFIG.serviceUuid]
        });
        if (cancelled()) return false;

        device = selected;
        device.addEventListener('gattserverdisconnected', handleDisconnected);
        setState('connecting');
        onLog('Selected: ' + (device.name || '(no name)'));

        step = 'connect';
        var server = await withTimeout(device.gatt.connect());
        if (cancelled()) { selected.gatt.disconnect(); return false; }
        onLog('GATT server connected');

        step = 'service';
        var service = await withTimeout(server.getPrimaryService(CONFIG.serviceUuid));
        if (cancelled()) return false;
        onLog('Service found');

        step = 'characteristic';
        var found = await withTimeout(service.getCharacteristic(CONFIG.dataUuid));
        if (cancelled()) return false;
        onLog('Data characteristic found');

        step = 'notify';
        characteristic = found;
        characteristic.addEventListener('characteristicvaluechanged', handleValue);
        await withTimeout(characteristic.startNotifications());
        if (cancelled()) return false;

        onLog('Notifications started');
        setState('connected');
        return true;
      } catch (error) {
        if (cancelled()) return false;
        attempt++;
        release();
        onError(describeError(step, error));
        setState('disconnected');
        return false;
      }
    }

    function disconnect() {
      if (state === 'disconnected') return;
      attempt++;
      release();
      onLog('Disconnected by user');
      setState('disconnected');
    }

    return {
      connect: connect,
      disconnect: disconnect,
      getState: function () { return state; }
    };
  }

  var api = { CONFIG: CONFIG, createConnection: createConnection, describeError: describeError };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ToothbrushBluetooth = api;
})(typeof window !== 'undefined' ? window : globalThis);
