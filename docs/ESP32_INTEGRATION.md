# WorkWell — ESP32 integration

What the ESP32 sketch must send so the web app accepts it. The sketch itself lives outside this repo.
The ranges and rules below come from the app's validator, `frontend/src/lib/payloads.js`, and are covered by `npm test`.

```
ESP32 ──MQTT/TLS :8883──▶ EMQX Cloud ──WSS :8084──▶ browser (Live display only, nothing stored)
```

## 1. Connection

| Setting | Value |
|---|---|
| Host | `l369c661.ala.asia-southeast1.emqxsl.com` |
| Port | `8883` (MQTT over TLS) |
| Username | `workwell_esp32` |
| Password | stored **only** on the device (git-ignored `secrets.h`). Never in this repo, never in a sketch that is committed. |
| Client ID | `workwell_esp32_001` (must be unique: a second client with the same ID kicks the first off) |
| MQTT version | 3.1.1 |
| Keep-alive | 30 s is a good default |
| Clean session | true |

**Wi-Fi:** 2.4 GHz network only. Connect Wi-Fi first, then sync time with NTP (`configTime`), then open the MQTT connection.
The timestamp in the payload needs a valid clock. See §4.

**TLS:** use `WiFiClientSecure` with the broker's CA certificate (`setCACert()`), downloaded from the EMQX Console → your deployment → Overview (TLS/SSL certificate section).
Do not use `setInsecure()`.

## 2. Topics

| Topic | Who publishes | QoS | Retain |
|---|---|---|---|
| `workwell/device01/environment` | ESP32, every **10 s** | 0 | **off** |
| `workwell/device01/status` | ESP32 (online) and the broker (Last Will) | 1 recommended | **on** recommended |
| `workwell/device01/alerts` | not used. The ESP32 publisher is disabled and the web app ignores this topic. | | |

Retained status means a browser tab opened later learns online/offline immediately.
Without retain it still works: the first environment reading marks the device online.

## 3. Environment payload

```json
{"message_id":"device01-1781583000-1","device_id":"device01","timestamp":"2026-12-16T11:30:00+07:00","temperature":27.4,"humidity":55.3,"light":320,"noise":45}
```

| Field | Meaning | Unit | Accepted range | Notes |
|---|---|---|---|---|
| `temperature` | DHT22 | °C | −40 … 85 | number, decimals fine. Also accepted as `temperature_c` or `temp`. |
| `humidity` | DHT22 | % RH | 0 … 100 | also `humidity_pct`, `hum` |
| `light` | BH1750 | lux | 0 … 120000 | integer or decimal. Also `light_lux`, `lux`. |
| `noise` | MAX4466 | approx. dB | 0 … 140 | approximate and uncalibrated. The sketch clamps to 30–110. Also `noise_dba`, `sound`, `dba`. |
| `device_id` | | | must be `device01` if present | any other value rejects the whole message |
| `timestamp` | | | see below | also accepted as `ts` |
| `message_id` | `device01-<epoch>-<counter>` | | free text | **ignored** by the app: there is no dedupe and no length or charset check. Useful when debugging in MQTTX. |

Rules:
- At least **one** sensor value is required.
- Values must be JSON **numbers**. Strings, `true`, `NaN`, `nan`, `Infinity` are rejected.
- The whole message is rejected if **any** present value is out of range. The app shows "Rejected reading: …" and keeps the last good reading.
- Extra fields are ignored. The payload must be ≤ 4096 bytes, UTF-8 JSON, and an object.
- Reading values are rounded to 2 decimals.

### Timestamp
- Preferred: ISO-8601 **with an offset**, e.g. `2026-12-16T11:30:00+07:00` (WIB) or `…Z`. Epoch seconds or milliseconds are also accepted.
- A timestamp **without** an offset is treated as UTC, so a local WIB time would look 7 hours in the future. The app then ignores it and uses its own receive time.
- The app also replaces timestamps that are more than 5 minutes ahead of the browser clock, more than 7 days old, missing, or unparseable.
- The timestamp is validated, not displayed. "Last reading" in the UI uses the time the browser received the message.

### Sensor failures (DHT22)
- Omit the field or send `null`. Never send the text `nan`: that rejects the entire message, including the good sensors.
- Skipping the whole publish when the DHT22 read fails is also fine. If no reading arrives for **45 s** the UI shows **Offline**.
  If you would rather keep light and noise live while the DHT22 is down, publish without `temperature` and `humidity`.

## 4. Status and Last Will

```json
{"device_id":"device01","status":"online"}
```
- Publish this right after every (re)connect.
- Register the **Last Will** on `workwell/device01/status` with payload `{"device_id":"device01","status":"offline"}`.
  The broker publishes it if the ESP32 drops without a clean disconnect. The UI then shows Offline immediately.
- `status` must be `online` or `offline` (case-insensitive). A bare `online` / `offline` string is also accepted.
- Optional fields: `firmware`, `rssi` (−120…0, otherwise dropped), `uptime_s` (≥ 0), `ip`.

## 5. Reconnect behaviour
- Reconnect Wi-Fi and MQTT in a loop with backoff (for example 1 s doubling up to 30 s). Do not block longer than the keep-alive.
- After MQTT reconnects: publish `status: online` again, then resume the 10 s readings.
- QoS 0 means a reading lost in transit is not resent. That is expected: the app tolerates up to three missed readings before showing Offline.

## 6. What the app does with it

| Condition | Web app |
|---|---|
| Readings every 10 s | Updates Home and Live; alerts are evaluated against the thresholds in Settings |
| No reading for 45 s, or `status: offline` | **Offline** |
| Broker connection lost in the browser | "Reconnecting…", data hidden until it is back |

Default thresholds (the same as the ESP32 LED thresholds): max temperature 26.5 °C, min light 300 lx, max humidity 60 %, max noise 58 dB. Critical margins: +1.5 °C, 100 lx below the minimum, +8 %, +8 dB.
Settings changes in the browser are memory-only and reset on refresh.

## 7. Quick test without hardware (MQTTX)
See "End-to-end test" in [EMQX_SETUP.md](EMQX_SETUP.md).
