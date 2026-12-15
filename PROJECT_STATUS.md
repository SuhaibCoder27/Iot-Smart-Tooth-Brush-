# Project status

**Updated:** 2026-12-15
**Phase:** 10, Dashboard Development
**Step:** 429, Stage B (professional dashboard) built and deployed, waiting for the iPhone test
**Dashboard:** https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/
**Diagnostic page:** https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/bluetooth-test.html

## Stage A (Bluetooth connection test): verified on real hardware
Reported by the owner on an iPhone with Bluefy 3.9.3 and the physical ESP32 circuit:
- GitHub Pages page loads, Web Bluetooth available, `Smart_Toothbrush` found, connection succeeds
- Live notifications received and parsed. One screenshot showed 16 received, 16 valid, 0 rejected
- FSR reading changes with pressure, motion values change with movement, pressure warning responds
- Continuous operation was reported working (verbal report)

Not recorded, so not claimed: final packet counts, longest packet length, detailed timer measurements.

## Stage B features implemented (software)
- Four sections: Dashboard, Analytics, History, Settings. Bottom tab bar on phones, sidebar on desktop
- Connect and disconnect, device name, status, LIVE / OLD DATA badge, last received time, stale-data banner
- Circular timer ring with configurable goal (default 2 minutes), progress percentage
- FSR reading, pressure warning (icon + text + colour), movement events, ACTIVE / PAUSED
- Live pressure graph (60 s) with the 2200 threshold line. Gaps drawn as gaps
- Session start, end, reset, save, discard. Dashboard side only (cannot control the ESP32)
- Max FSR, average FSR (estimate), high-pressure episodes, high-pressure time (estimate), start and end times
- Counter baselines, ESP32 restart handling, disconnect and missing-data handling, incomplete-session labels
- A session still running when the page closes is saved as incomplete
- LocalStorage history with delete (asks first), CSV export and copy, safe against spreadsheet formulas
- Light, dark and system themes, remembered. iPhone safe-area spacing, no sideways scrolling
- Settings diagnostics: notification, valid and rejected counters, longest packet seen, debug log
- Placeholders (dashes) until real data arrives. No simulated data in the app

## Files
Created: `index.html`, `dashboard.css`, `js/dashboard.js`, `js/analytics.js`, `js/storage.js`, `js/chart.js`,
`package.json`, `tests/analytics.test.js`, `tests/storage.test.js`, `tests/dashboard-check.js`, `tests/lib/cdp.js`.
Modified: `README.md`, `PROJECT_STATUS.md`, `docs/IPHONE_TESTING.md`, `bluetooth-test.html` (one link to the dashboard added), `style.css` (one link style).
Unchanged: `js/parser.js`, `js/bluetooth.js`, `js/bluetooth-test.js`. No Arduino sketch was touched.

## Automated test results (computer only, fake data and a fake Bluetooth device)
| Test | Result |
|------|--------|
| Unit tests: parser, Bluetooth connection (mocked), session maths, storage, CSV | 55 passed, 0 failed |
| Diagnostic page in a headless browser (320, 390, 1280 px) | Passed |
| Dashboard in a headless browser: placeholders, navigation, connect, session baseline, pressure warning, stale data, missing data, bad packets, save, CSV, confirmed delete, disconnect and reconnect, page-reload recovery, themes, goal setting, four layouts | 16 checks passed |
| Same browser checks against the live HTTPS site | Passed |

## Deployment
- Pushed to `main` (no force push), GitHub Pages from `main`, root folder
- Live files compared with local copies: all identical, all served over HTTPS

## Hardware verification of Stage B
| Test | Status |
|------|--------|
| Dashboard opens in Bluefy | **Not tested** |
| Dashboard shows live ESP32 data | **Not tested** |
| Session start, end, save on the iPhone | **Not tested** |
| Pressure warning on the dashboard | **Not tested** |
| LocalStorage and CSV in Bluefy | **Not tested** (CSV download in Bluefy is unknown; Copy is the fallback) |

## Known limitations
- Packets longer than 20 characters may be cut off by Bluetooth. Not observed or ruled out. Cut packets are rejected. Settings shows the longest packet seen. Do not change firmware in this stage
- If the MPU6050 fails, the firmware sends nothing at all
- Time while disconnected or with missing packets is not counted in a session, even though the ESP32 keeps counting
- Session trend is saved as the highest FSR per 5 seconds, up to 1 hour
- History lives only in the browser on that phone (Bluefy and Safari do not share it)
- Bluefy API support is confirmed only by real tests. Official documentation was not found
- Reconnecting always needs a button press (a browser rule)

## Pending
1. iPhone test of the dashboard (`docs/IPHONE_TESTING.md`)
2. Fix anything found. Then Phase 11 (analytics and warnings) and Phase 12 (combined BLE and motor firmware)

## Next step
Open the dashboard in Bluefy and follow the Stage B checklist in `docs/IPHONE_TESTING.md`.
