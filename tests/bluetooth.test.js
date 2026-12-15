// Uses a FAKE Bluetooth device. These tests do not prove real hardware works.
const test = require('node:test');
const assert = require('node:assert/strict');
const { CONFIG, createConnection } = require('../js/bluetooth.js');

function domError(name) {
  const error = new Error('fake ' + name);
  error.name = name;
  return error;
}

function fakeBluetooth(failures = {}) {
  const characteristic = new EventTarget();
  characteristic.startNotifications = async () => {
    if (failures.notify) throw domError('NotSupportedError');
  };
  characteristic.send = (text) => {
    characteristic.value = new DataView(new TextEncoder().encode(text).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  };

  const service = {
    getCharacteristic: async (uuid) => {
      assert.equal(uuid, CONFIG.dataUuid);
      if (failures.characteristic) throw domError('NotFoundError');
      return characteristic;
    }
  };
  const server = {
    getPrimaryService: async (uuid) => {
      assert.equal(uuid, CONFIG.serviceUuid);
      if (failures.service) throw domError('NotFoundError');
      return service;
    }
  };

  const device = new EventTarget();
  device.name = 'Smart_Toothbrush';
  device.gatt = {
    connected: false,
    connect: async () => {
      if (failures.hang) return new Promise(() => {});
      if (failures.connect) throw domError('NetworkError');
      device.gatt.connected = true;
      return server;
    },
    disconnect: () => {
      if (!device.gatt.connected) return;
      device.gatt.connected = false;
      device.dispatchEvent(new Event('gattserverdisconnected'));
    }
  };

  let requests = 0;
  return {
    characteristic,
    device,
    get requests() { return requests; },
    requestDevice: async (options) => {
      requests++;
      assert.ok(options.optionalServices.includes(CONFIG.serviceUuid));
      if (failures.select) throw domError(failures.select);
      return device;
    }
  };
}

function setup(failures, extra = {}) {
  const bluetooth = fakeBluetooth(failures);
  const seen = { packets: [], states: [], errors: [] };
  const connection = createConnection({
    bluetooth,
    onPacket: (text) => seen.packets.push(text),
    onState: (state) => seen.states.push(state),
    onError: (message) => seen.errors.push(message),
    ...extra
  });
  return { bluetooth, connection, seen };
}

test('connects and decodes notifications', async () => {
  const { bluetooth, connection, seen } = setup();
  assert.equal(await connection.connect(), true);
  bluetooth.characteristic.send('F142,P0,S0,T0,A0');
  assert.deepEqual(seen.states, ['selecting', 'connecting', 'connected']);
  assert.deepEqual(seen.packets, ['F142,P0,S0,T0,A0']);
});

test('a second connect while busy is ignored', async () => {
  const { bluetooth, connection } = setup();
  const first = connection.connect();
  assert.equal(await connection.connect(), false);
  await first;
  assert.equal(await connection.connect(), false);
  assert.equal(bluetooth.requests, 1);
});

test('reconnecting does not add duplicate listeners', async () => {
  const { bluetooth, connection, seen } = setup();
  await connection.connect();
  connection.disconnect();
  await connection.connect();
  connection.disconnect();
  await connection.connect();
  bluetooth.characteristic.send('F1,P0,S0,T0,A0');
  assert.equal(seen.packets.length, 1);
});

test('manual disconnect stops data and raises no error', async () => {
  const { bluetooth, connection, seen } = setup();
  await connection.connect();
  connection.disconnect();
  bluetooth.characteristic.send('F1,P0,S0,T0,A0');
  assert.equal(connection.getState(), 'disconnected');
  assert.equal(bluetooth.device.gatt.connected, false);
  assert.equal(seen.packets.length, 0);
  assert.equal(seen.errors.length, 0);
});

test('unexpected disconnect is reported once', async () => {
  const { bluetooth, connection, seen } = setup();
  await connection.connect();
  bluetooth.device.gatt.disconnect();
  assert.equal(connection.getState(), 'disconnected');
  assert.equal(seen.errors.length, 1);
  assert.match(seen.errors[0], /unexpectedly/);
});

for (const [name, failures, pattern] of [
  ['user cancels', { select: 'NotFoundError' }, /No device was chosen/],
  ['permission denied', { select: 'SecurityError' }, /permission/],
  ['connection failure', { connect: true }, /Could not connect/],
  ['missing service', { service: true }, /service was not found/],
  ['missing characteristic', { characteristic: true }, /characteristic was not found/],
  ['notification failure', { notify: true }, /notifications/]
]) {
  test(`handles ${name}`, async () => {
    const { bluetooth, connection, seen } = setup(failures);
    assert.equal(await connection.connect(), false);
    assert.equal(connection.getState(), 'disconnected');
    assert.equal(bluetooth.device.gatt.connected, false);
    assert.equal(seen.errors.length, 1);
    assert.match(seen.errors[0], pattern);
  });
}

test('gives up if the connection hangs', async () => {
  const { connection, seen } = setup({ hang: true }, { stepTimeoutMs: 20 });
  assert.equal(await connection.connect(), false);
  assert.match(seen.errors[0], /did not answer/);
});

test('Disconnect cancels a connection in progress', async () => {
  const { connection, seen } = setup({ hang: true }, { stepTimeoutMs: 20 });
  const pending = connection.connect();
  await new Promise((resolve) => setImmediate(resolve));
  connection.disconnect();
  assert.equal(await pending, false);
  assert.equal(connection.getState(), 'disconnected');
  assert.equal(seen.errors.length, 0);
});

test('reports when Web Bluetooth is missing', async () => {
  const errors = [];
  const connection = createConnection({ bluetooth: undefined, onError: (m) => errors.push(m) });
  assert.equal(await connection.connect(), false);
  assert.match(errors[0], /Bluefy/);
});
