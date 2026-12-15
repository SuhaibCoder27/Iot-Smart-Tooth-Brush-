# Project status

**Updated:** 2026-12-15
**Phase:** 10, Dashboard Development
**Step:** 421, Stage A (deployed, waiting for iPhone test)
**Test page:** https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/bluetooth-test.html

## Completed before this stage
ESP32, MPU6050, FSR, timer, pressure detection, motor feedback (separate firmware),
BLE notifications verified with nRF Connect, Bluefy installed with permission on.

## Completed in Stage A
- Test page, packet parser, connection manager
- Automated tests
- Deployment and iPhone test instructions
- Uploaded to GitHub (main branch) and published with GitHub Pages

## Files created
`bluetooth-test.html`, `style.css`, `js/parser.js`, `js/bluetooth.js`, `js/bluetooth-test.js`,
`tests/parser.test.js`, `tests/bluetooth.test.js`, `tests/browser-check.js`,
`docs/BLUETOOTH_SETUP.md`, `docs/IPHONE_TESTING.md`, `docs/DEPLOYMENT.md`, `README.md`, `PROJECT_STATUS.md`,
`.gitignore`, `.nojekyll`

No Arduino sketch was modified.

## Automated test results (computer only, fake data)
- Parser and connection tests: 24 passed, 0 failed
- Headless browser check at 320, 390 and 1280 px: passed (no sideways scrolling, stale warning works, no script errors)
- Live HTTPS page: all 5 page files match the local copies; browser check with a fake device passed
- Not yet tested: session calculations (Stage B)

## Hardware verification
| Test | Status |
|------|--------|
| nRF Connect receives data | Passed (earlier, by owner) |
| Page hosted on HTTPS | Passed (checked from laptop) |
| Page opens in Bluefy | **Not tested** |
| Bluefy connects to ESP32 | **Not tested** |
| Bluefy receives live data | **Not tested** |

## Pending
1. iPhone test (`docs/IPHONE_TESTING.md`)
2. Stage B, only after the owner confirms real data arrives

## Known limitations
- Packets over 20 bytes might be cut off (not verified)
- No packets if the MPU6050 fails
- Official Bluefy API documentation was not found; support is confirmed only by the real test

## Next step
Open the test page in Bluefy and follow `docs/IPHONE_TESTING.md`.
