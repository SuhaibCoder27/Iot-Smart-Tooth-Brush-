/*
 * Tiny helper that drives headless Edge/Chrome through the DevTools protocol.
 * No installs needed (Node 22+). Used only by the browser checks.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A FAKE Bluetooth device, clearly named. Not real hardware.
const FAKE_BLUETOOTH = `
  const characteristic = new EventTarget();
  characteristic.startNotifications = async () => {};
  window.fakeSend = (text) => {
    characteristic.value = new DataView(new TextEncoder().encode(text).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  };
  const device = new EventTarget();
  device.name = 'FAKE_TEST_DEVICE';
  device.gatt = {
    connected: false,
    disconnect() { if (!this.connected) return; this.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); },
    async connect() {
      this.connected = true;
      return { getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) };
    }
  };
  window.fakeDrop = () => device.gatt.disconnect(); // simulates the ESP32 going away
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
`;

async function launch(options = {}) {
  const browserPath = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'
  ].find((candidate) => fs.existsSync(candidate));
  if (!browserPath) throw new Error('Edge or Chrome not found');

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toothbrush-check-'));
  const browser = spawn(browserPath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', 'about:blank'
  ], { stdio: 'ignore' });

  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));

  let id = 0;
  const waiting = new Map();
  const problems = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      problems.push(message.params.exceptionDetails.exception.description);
    }
    if (waiting.has(message.id)) waiting.get(message.id)(message);
  });
  const send = (method, params = {}) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.result.exceptionDetails) throw new Error('Page script error: ' + reply.result.exceptionDetails.text + ' ' + expression);
    return reply.result.result.value;
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: options.fakeBluetooth === false ? '' : FAKE_BLUETOOTH });

  return {
    send, run, problems, sleep,
    text: (selector) => run(`document.querySelector(${JSON.stringify(selector)}).textContent`),
    click: (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`),
    async open(url, width, height = 844) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
      await send('Page.navigate', { url });
      await sleep(900);
    },
    async screenshot(file) {
      const shot = await send('Page.captureScreenshot', { captureBeyondViewport: true });
      fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
    },
    async close() {
      try { await send('Browser.close'); socket.close(); } catch (error) { /* already closed */ }
      browser.kill();
      await sleep(500);
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch (error) { /* still locked */ }
    }
  };
}

module.exports = { launch, sleep };
