# WorkWell â€” EMQX setup

```
ESP32 â”€â”€MQTT/TLS :8883â”€â”€â–¶ EMQX Cloud â”€â”€MQTT over WSS :8084 /mqttâ”€â”€â–¶ React app (in memory)
```

EMQX Cloud is the only backend. There is no database, no stored history, and no server-side subscriber.
Readings live in React state; refreshing the page clears them. Alerts are evaluated in the browser against the thresholds in Settings.

## 1. Deployment (managed outside this repo)

| Item | Value |
|---|---|
| Host | `l369c661.ala.asia-southeast1.emqxsl.com` |
| MQTT / TLS | `8883` (ESP32) |
| MQTT over WebSocket / TLS | `8084`, path `/mqtt` (browser) |
| Auth users | `workwell_esp32` (device), `workwell_web` (frontend) |
| Frontend Client ID | `workwell_frontend_001-<random hex>`, one per browser tab (see Â§2) |
| Other clients | ESP32 `workwell_esp32_001`; MQTTX test clients `mqttx_esp32_001` (as the ESP32) and `mqttx_web_001` (as the web user) |

Expected ACL (configured in EMQX, not by this repo):
- `workwell_esp32` publishes to `workwell/device01/#`.
- `workwell_web` subscribes to `workwell/device01/environment` and `workwell/device01/status` (the whole `workwell/device01/#` subtree is fine too). It needs no publish rights.
- The ACL / authentication must allow client IDs that start with `workwell_frontend_001`. A rule that pins the exact ID `workwell_frontend_001` would refuse the per-tab suffix. See Â§2 to verify.

## 2. Connecting the web app

The browser never has a built-in credential. Open **Settings â†’ EMQX Connection**, enter the `workwell_web` username and password, and press **Connect**.

- The password is held in memory only: never in `localStorage`, `.env`, source, or the build. Reloading the page disconnects.
- Connect also switches the data source to REAL. **Disconnect** closes the socket and clears all received data.
- A wrong password stops with an "Authentication failed" message instead of retrying. Network drops reconnect automatically every 3 s.
- Each tab uses its own client ID, so several tabs can be connected at once. The browser speaks MQTT 3.1.1.

### Why a per-tab suffix, and how to verify the ACL allows it
Two clients with the same Client ID take each other over, and with auto-reconnect they do it in a loop (MQTT 5 clients such as MQTTX show `Session taken over (Code 142)`). A fixed `workwell_frontend_001` would collide as soon as a second tab, a stale tab, or MQTTX used it. The suffix prevents that.

To check your broker accepts the suffixed IDs (nothing in the broker is changed by this):
1. EMQX Console â†’ **Access Control â†’ Authorization**: open the rules that apply to `workwell_web`. Look for a condition on Client ID (`clientid`, `%c`, or `${clientid}`) that pins an exact ID. Also check **Authentication** is keyed by *username*, not Client ID.
2. In MQTTX, connect as `workwell_web` (MQTT 3.1.1) with Client ID `workwell_frontend_001-test01`, then subscribe to `workwell/device01/environment` and `workwell/device01/status`. Both should be granted.
3. In the Console â†’ **Monitoring â†’ Clients**, connect from the app and confirm a client named `workwell_frontend_001-xxxxxx` appears.

If the broker does *not* allow the suffix, you will see the "Not authorized" error or the "Subscription denied" note described in the troubleshooting table below. Either relax the rule to the prefix, or ask for a fixed-ID variant.
- Non-secret overrides (host, port, path, client-ID prefix, device ID) are optional `VITE_MQTT_*` variables: see `frontend/.env.example`.

## 3. Topics and payload contract

Full field-by-field contract: [ESP32_INTEGRATION.md](ESP32_INTEGRATION.md).

| Topic | Direction | Frontend |
|---|---|---|
| `workwell/device01/environment` | ESP32 â†’ app, QoS 0, not retained, every 10 s | subscribed |
| `workwell/device01/status` | ESP32 â†’ app (and Last Will), retained recommended | subscribed |
| `workwell/device01/alerts` | not published by the ESP32 (disabled) | **not subscribed; anything received is ignored** (reserved for future use) |

**environment**
```json
{"message_id":"device01-1781583000-1","device_id":"device01","timestamp":"2026-12-16T11:30:00+07:00","temperature":27.4,"humidity":55.3,"light":320,"noise":45}
```
- `timestamp`: ISO-8601 with offset, or epoch seconds/ms; replaced by receive time when missing, offset-less, or implausible. `message_id` is ignored.
- A sensor that failed to read can be omitted or `null`, never the text "nan". Short keys `temp`/`hum`/`lux`/`sound` and the older `temperature_c` style names are also accepted.
- Rejected: non-JSON, oversize (> 4096 B), non-numeric values, out-of-range values (temp âˆ’40â€¦85 Â°C, humidity 0â€¦100 %, light 0â€¦120000 lx, noise 0â€¦140 dB), a `device_id` that differs from the topic, no sensor values.

**status**
```json
{"device_id":"device01","status":"online"}
```
Set the MQTT **Last Will** to topic `workwell/device01/status`, payload `{"device_id":"device01","status":"offline"}`. A bare `online`/`offline` string is accepted; `firmware`, `rssi`, `uptime_s`, `ip` are optional.

**alerts** (not consumed today)
```json
{"sensor":"temp","level":"warning","value":27.1,"threshold":26.5,"message":"Too warm"}
```
`parseAlert()` in `frontend/src/lib/payloads.js` already validates this shape, for when the topic is enabled.

Validation lives in `frontend/src/lib/payloads.js` (a port of the former Python rules) and is covered by `npm test`.

## 4. What the UI shows

| Situation | State |
|---|---|
| REAL selected, broker not connected | No Data, with a "Not connected" chip linking to Settings |
| Connected, nothing received yet | No Data |
| Status `offline` (LWT) or no reading for 45 s | Offline |
| Readings arriving | Normal / Shift / Calm / Warning / Critical from `evaluateSensor` and your thresholds |

DEMO data carries amber DEMO badges and the scenario switch. REAL data shows the "Live Â· EMQX" chip instead. The two never mix.

The 45 s timeout assumes the ESP32 publishes every 10 s at QoS 0 (no redelivery). It tolerates three consecutive lost readings; Offline appears 45â€“50 s after the last one (the check runs every 5 s).

## 5. Troubleshooting: what the UI shows

| What you see | Meaning |
|---|---|
| Badge **Failed**, red text *Authentication failed â€” check username and password* | The broker answered CONNACK 4 (bad credentials). The app stops and does **not** retry. Re-enter the password. |
| Badge **Failed**, *Not authorized â€” this user or client ID is not allowed to connect* | CONNACK 5: the user is disabled, or an authentication/authorization rule rejects the user or Client ID. Check the user and the Â§2 verification. |
| Badge **Connected**, but a note *Subscription denied by the broker for: â€¦ (check ACL)* and no data | The login works but the ACL does not let `workwell_web` subscribe to that topic (SUBACK failure). |
| Badge flips between **Connected** and **Reconnectingâ€¦** every few seconds, no error text | Typically a session takeover: another client uses the *same* Client ID. The browser uses MQTT 3.1.1, so it cannot show Code 142; MQTTX (MQTT 5) shows `Session taken over (Code 142)`. Find the other client in Console â†’ Monitoring â†’ Clients. |
| **Reconnectingâ€¦** with a red message such as *Cannot reach the broker*, *connack timeout* or *socket hang up* | Network, firewall or proxy blocking WSS, wrong host/port/path, or the broker is down. |
| **Connected**, chip says *waiting for first reading* | The ESP32/MQTTX is not publishing, is publishing to another topic, or its publish is denied. |
| Note *Rejected reading: â€¦* | The payload failed validation. The text names the field. See [ESP32_INTEGRATION.md](ESP32_INTEGRATION.md). |
| **Offline** | `status: offline` (Last Will) or no reading for 45 s. |

## 6. End-to-end test

**A. Simulated ESP32 (MQTTX)**
1. `cd frontend`, `npm.cmd install`, `npm.cmd run dev`, then open the printed URL.
2. App â†’ **Settings â†’ EMQX Connection**: username `workwell_web` and its (new) password â†’ **Connect**. The badge must become **Connected**. The password is typed here, never put in a `.env` file.
3. MQTTX â†’ new connection: host `l369c661.ala.asia-southeast1.emqxsl.com`, port `8883` with SSL/TLS on, username `workwell_esp32`, its password, Client ID `mqttx_esp32_001`, MQTT version 3.1.1 â†’ Connect.
4. Publish to `workwell/device01/status` (QoS 1, retain on): `{"device_id":"device01","status":"online"}`.
5. Publish to `workwell/device01/environment` (QoS 0, retain off), with the current time and a fresh message_id:
   `{"message_id":"device01-1781583000-1","device_id":"device01","timestamp":"2026-12-16T11:30:00+07:00","temperature":27.4,"humidity":55.3,"light":320,"noise":45}`
6. Open **Live Stream** or **Home** in REAL mode. Expect the real values, state **Warning** and the alert *Temperature 27.4Â°C exceeded 26.5Â°C* (humidity "Near limit", light "Dim"). The chip shows *Live Â· EMQX Â· last reading hh:mm:ss*.
7. Try `"temperature":28.0` â†’ **Critical**. Publish `{"device_id":"device01","status":"offline"}` â†’ **Offline**. Stop publishing for 50 s â†’ **Offline**.

**B. Real ESP32**
1. In MQTTX disconnect `mqttx_esp32_001`, so two publishers do not mix.
2. Power the ESP32 (Client ID `workwell_esp32_001`). Within about 10 s the app shows real readings, then a new one every 10 s.
3. Unplug it: the Last Will makes the UI go Offline (otherwise after 45â€“50 s).

## 7. ESP32 checklist (details: [ESP32_INTEGRATION.md](ESP32_INTEGRATION.md))

- [ ] Wiring: DHT22 data â†’ **GPIO4** (10 kÎ© pull-up to 3.3 V); BH1750 â†’ I2C SDA/SCL (ADDR to GND = 0x23); MAX4466 OUT â†’ an **ADC1** pin (e.g. GPIO34/36; ADC2 is unusable while Wi-Fi is on); all at 3.3 V with shared GND.
- [ ] Each sensor tested on its own over Serial before adding networking.
- [ ] MAX4466 calibrated against a reference sound meter.
- [ ] Wi-Fi connects and **NTP sync** completes before the first publish.
- [ ] TLS with the EMQX CA certificate via `setCACert()`. Do not use `setInsecure()`.
- [ ] Port **8883**, the `workwell_esp32` credential, and a unique client ID (e.g. `workwell-device01`).
- [ ] Last Will configured; `online` status published **retained** right after connecting.
- [ ] Environment JSON published every 10 s (QoS 0, retain off) (PubSubClient: raise `setBufferSize(512)`).
- [ ] Reconnect loop for Wi-Fi and MQTT, with backoff.
- [ ] Credentials in a git-ignored `secrets.h`, never in the sketch.
- [ ] Web app: Connect from Settings, the chip shows the latest reading time, and unplugging the ESP32 shows **Offline** within about 45â€“50 s (a Last Will shows it at once).
