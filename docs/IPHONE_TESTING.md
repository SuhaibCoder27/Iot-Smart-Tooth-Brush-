# iPhone test (Stage A)

## Get ready
1. Power the ESP32 with the tested sketch `Smart_Toothbrush_BLE_Live_Data` (do not change it).
2. Keep everything dry, on the table. Never put it in your mouth.
3. **Close nRF Connect completely** (or disconnect in it). The ESP32 accepts one phone app at a time.
4. iPhone Bluetooth on. You do **not** need to pair in iPhone Settings.

## Test
| # | Do this | You should see |
|---|---------|----------------|
| 1 | Open your https link in **Bluefy** | "Web Bluetooth found" or "Bluetooth available" |
| 2 | Tap **Connect Bluetooth**, pick `Smart_Toothbrush` | "Connected" |
| 3 | Wait a few seconds | "LIVE", notification count rising about 2 per second |
| 4 | Press the FSR gently, then harder | FSR number changes; HIGH at 2200 or more |
| 5 | Move the sensor | Movement events and time go up; ACTIVE |
| 6 | Hold it still for 2 seconds | PAUSED |
| 7 | Keep testing for over 2 minutes | "Rejected packets" stays 0 |
| 8 | Tap **Disconnect** | "OLD DATA - not live" |
| 9 | Tap **Connect Bluetooth** again | LIVE again |
| 10 | Unplug the ESP32 | Disconnected message (may take some seconds) |

Step 7 matters: longer numbers make longer packets, and Bluetooth may cut them off.

## Report back
Send a screenshot after step 7, or tap **Copy** on the debug log and paste it.

## If something fails
| Problem | Try |
|---------|-----|
| "Not supported" | Use Bluefy, not Safari |
| Device not in list | Close nRF Connect, press the ESP32 reset (EN) button, try again |
| Connected but no data | Check Arduino Serial Monitor (115200). "Motion sensor ERROR" means nothing is sent |
| Rejected packets | Send the log. It shows what arrived |
| Page looks old | Reload in Bluefy a few minutes after uploading |

---

# Dashboard test (Stage B)

Address: https://suhaibcoder27.github.io/Iot-Smart-Tooth-Brush-/

Same preparation as above (close nRF Connect, ESP32 powered, everything dry).

| # | Do this | You should see |
|---|---------|----------------|
| 1 | Open the address in Bluefy | Dashboard with dashes (no fake numbers) |
| 2 | Tap **Connect**, pick `Smart_Toothbrush` | Green "Connected", then "LIVE" |
| 3 | Press the FSR hard | HIGH PRESSURE tile turns red with a warning icon and the graph passes the dashed line |
| 4 | Release | "Below threshold" |
| 5 | Tap **Start**, move the sensor for about 20 seconds | Timer and movement events count up, ring fills, ACTIVE |
| 6 | Keep it still for 2 seconds | PAUSED, timer stops |
| 7 | Tap **End**, then **Save session** | Message "Session saved" |
| 8 | Open **History**, tap the session | Details and a small graph |
| 9 | Tap **CSV** (or **Copy**) | A file downloads, or the text is copied |
| 10 | Switch off the ESP32 | "OLD DATA" warning and a disconnected message. The values go pale |
| 11 | Open **Settings** | Rejected packets, and "Longest packet seen" |

Please tell me: what "Longest packet seen" says, and whether "Rejected packets" stayed at 0.
