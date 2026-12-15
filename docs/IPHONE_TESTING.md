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
