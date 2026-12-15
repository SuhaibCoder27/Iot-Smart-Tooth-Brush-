/*
 * Opens the test page in headless Edge/Chrome with a FAKE Bluetooth device
 * and checks the screen at iPhone and desktop widths, including stale data.
 * Run:  node tests/browser-check.js   (no installs needed, Node 22+)
 * Set PAGE_URL to check the deployed page instead of the local file.
 * This is NOT a real iPhone or ESP32 test.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const browserPath = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe'
].find((candidate) => fs.existsSync(candidate));

const fakeBluetooth = `
  const characteristic = new EventTarget();
  characteristic.startNotifications = async () => {};
  window.fakeSend = (text) => {
    characteristic.value = new DataView(new TextEncoder().encode(text).buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
  };
  const device = new EventTarget();
  device.name = 'FAKE_TEST_DEVICE';
  device.gatt = { connected: false, disconnect() { this.connected = false; }, async connect() {
    this.connected = true;
    return { getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }) };
  } };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => device } });
`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!browserPath) throw new Error('Edge or Chrome not found');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'toothbrush-check-'));
  const browser = spawn(browserPath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', 'about:blank'
  ], { stdio: 'ignore' });

  try {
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
      return reply.result.result.value;
    };
    const text = (elementId) => run(`document.getElementById('${elementId}').textContent`);

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: fakeBluetooth });

    for (const [label, width] of [['small iPhone', 320], ['iPhone', 390], ['desktop', 1280]]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width, height: 844, deviceScaleFactor: 1, mobile: width < 500
      });
      await send('Page.navigate', { url: process.env.PAGE_URL || pathToFileURL(path.join(__dirname, '..', 'bluetooth-test.html')).href });
      await sleep(process.env.PAGE_URL ? 2500 : 700);

      assert.equal(await text('v-fsr'), '—', 'placeholder before data');
      await run(`document.getElementById('connect').click()`);
      await sleep(100);
      await run(`fakeSend('F2450,P1,S27,T45,A1')`);
      assert.equal(await text('v-fsr'), '2450');
      assert.match(await text('v-pressure'), /HIGH/);
      assert.match(await text('freshness'), /LIVE/);

      await run(`fakeSend('garbage')`);
      assert.equal(await text('invalid'), '1');
      assert.equal(await text('v-fsr'), '2450', 'bad packet must not change values');

      await sleep(2800);
      assert.match(await text('freshness'), /OLD DATA/, 'stale after silence');
      await run(`fakeSend('F100,P0,S28,T46,A0')`);
      assert.match(await text('freshness'), /LIVE/);
      await run(`document.getElementById('disconnect').click()`);
      assert.match(await text('freshness'), /OLD DATA/, 'stale after disconnect');

      const overflow = await run('document.documentElement.scrollWidth - document.documentElement.clientWidth');
      assert.ok(overflow <= 0, `horizontal scrolling at ${width}px`);
      console.log(`PASS ${label} (${width}px)`);

      if (process.argv[2]) {
        const shot = await send('Page.captureScreenshot', { captureBeyondViewport: true });
        fs.writeFileSync(path.join(process.argv[2], `page-${width}.png`), Buffer.from(shot.result.data, 'base64'));
      }
    }
    assert.deepEqual(problems, [], 'no JavaScript errors');
    console.log('PASS no JavaScript errors');
    await send('Browser.close');
    socket.close();
  } finally {
    browser.kill();
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (error) { /* still locked */ }
  }
}

main().catch((error) => {
  console.error('FAIL', error.message);
  process.exitCode = 1;
});
