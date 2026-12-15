# SmartBrush IoT Dashboard

A web page that shows live ESP32 smart-toothbrush readings on an iPhone (Bluefy browser) over Bluetooth Low Energy.
It only listens. It never writes to the ESP32 and never drives the motor.

**Open it (in Bluefy):** https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/
**Diagnostic page (kept for troubleshooting):** https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/bluetooth-test.html

## Sections
| Section | What it shows |
|---------|---------------|
| Dashboard | Connect, live status, brushing timer ring, FSR reading, pressure warning, movement events, live graph, session summary |
| Analytics | Session numbers (marked exact or estimate), trend graph, data quality |
| History | Saved sessions, details, delete, CSV export |
| Settings | Theme, goal time, the 2200 threshold (information only), Bluetooth diagnostics, data management |

## Files
| Path | What it is |
|------|------------|
| `index.html`, `dashboard.css` | Main dashboard |
| `js/dashboard.js` | Connects everything to the screen |
| `js/analytics.js` | Session maths (pure functions) |
| `js/storage.js` | LocalStorage history, settings, CSV |
| `js/chart.js` | Canvas graph |
| `js/parser.js`, `js/bluetooth.js` | Packet checking and Bluetooth (from Stage A, unchanged) |
| `bluetooth-test.html`, `style.css`, `js/bluetooth-test.js` | Stage A diagnostic page |
| `tests/` | Automated tests (fake data only) |
| `docs/` | Deployment, iPhone testing, Bluetooth details |

## Run the tests (Node.js 22+, nothing to install)

    npm test

or one by one:

    node --test tests/*.test.js
    node tests/browser-check.js
    node tests/dashboard-check.js

The two browser checks need Microsoft Edge or Chrome. They use a clearly named fake Bluetooth device.
They are not a real iPhone or ESP32 test.

## How sessions are measured
The ESP32 counters count up since the ESP32 started. A session adds up only the changes seen between packets
that arrived one after another. If Bluetooth drops, or more than 2 seconds pass without a packet, nothing from that
time is counted and the session is marked **incomplete**. If a counter goes backwards (ESP32 restart), the session is
also marked incomplete.

## Honest limits
- FSR is a raw ADC value, not force in newtons. The 2200 threshold is experimental and fixed in the ESP32 firmware.
- Movement events are not validated brush strokes. The 2-minute goal is a progress target only.
- High-pressure time and average FSR are estimates from received packets.
- No brushing score and no health advice, on purpose.
- Dry tabletop prototype. Not waterproof, not medically calibrated, not clinically validated, not for use in the mouth.
