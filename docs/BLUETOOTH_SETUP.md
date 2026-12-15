# Bluetooth details

| Item | Value |
|------|-------|
| Device name | `Smart_Toothbrush` |
| Service UUID | `12345678-1234-1234-1234-1234567890ab` |
| Data characteristic UUID | `12345678-1234-1234-1234-1234567890ac` |
| Properties | READ, NOTIFY |
| Interval | about 500 ms |
| Packet | `F<fsr>,P<0/1>,S<events>,T<seconds>,A<0/1>` |

## How the page behaves
- It uses only notifications. It does not read the stored value, because the firmware
  starts with a fixed placeholder (`F367,P0,S0,T0,A0`) that is not a real reading.
- It never writes to the ESP32. It cannot reset counters or drive the motor.
- Data counts as old after 2 seconds of silence or after disconnecting.

## Possible limit: 20-byte packets
A basic BLE connection carries 20 bytes per notification. A packet such as
`F4095,P1,S100,T120,A1` is 21. iPhones normally agree a larger size, but this is
**not yet verified** on this hardware. A cut packet is rejected, never guessed.
If it happens, we will handle it without changing your tested sketches.

## Other limits from the current firmware
- If the MPU6050 is not working, no packets are sent at all, including FSR readings.
- The motor stays off in this sketch.
