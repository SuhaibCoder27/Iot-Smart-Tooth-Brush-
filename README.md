# Smart Toothbrush Dashboard

A web page that shows live ESP32 sensor readings on an iPhone (Bluefy browser) over Bluetooth Low Energy.

**Stage A (now):** Bluetooth connection test, `bluetooth-test.html`.
**Stage B (later):** full dashboard, after the real iPhone test passes.

| Path | What it is |
|------|------------|
| `bluetooth-test.html`, `style.css` | Test page |
| `js/parser.js` | Checks and reads packets |
| `js/bluetooth.js` | Connect, disconnect, notifications |
| `js/bluetooth-test.js` | Updates the screen |
| `tests/` | Automated tests (fake data only) |
| `docs/` | Deployment, iPhone test, Bluetooth details |

## Run the tests (Node.js, nothing to install)

    node --test tests/parser.test.js tests/bluetooth.test.js
    node tests/browser-check.js

Dry tabletop prototype only. Not waterproof, not clinically validated, not for use in the mouth.
The FSR threshold (2200) is experimental, and movement events are not true brush strokes.
