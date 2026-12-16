# WorkWell — Radial Universe

An IoT workspace-comfort monitor with a companion character, **Peekaboo**.
An ESP32 measures temperature, humidity, ambient light and noise. The web app shows them as a playful radial "orbit" and Peekaboo reacts to your environment.

> **Architecture:** `ESP32 → EMQX Cloud → browser`. EMQX is the only backend. The browser subscribes over MQTT/WSS and shows readings live, **in memory only**.
> There is no database, no stored history and no History & Analytics page: readings exist only while a tab is open, and a refresh clears them.
> The app starts in **DEMO** mode (simulated, labeled as such). **REAL** mode shows live EMQX data after you connect from Settings.

**Live demo:** https://mildessnath.github.io/workwell/ (deployed automatically from `main` by GitHub Actions)

## Quick start

Requirements: Node.js 18+ (the Pages workflow builds on 22).

```bash
cd frontend
npm install
npm run dev          # open http://127.0.0.1:5173
```

Tests: `npm test`. Production build: `npm run build` (output in `frontend/dist/`), preview with `npm run preview`.

The app uses hash routes (`/#/live`, `/#/settings`, …) so links and refresh work on static hosting. For a build served from a sub-path, set `VITE_BASE`, e.g. `VITE_BASE=/workwell/ npm run build` (the Pages workflow does this).

## Pages
| Route | Page | What you can do |
|---|---|---|
| `/` | Home Orbit | Comfort score, 4 sensor satellites, inspector, Peekaboo's tip; simulate states |
| `/live` | Live Stream | Live waveform vs. your threshold, Sample, Blink LED, state simulation |
| `/playtime` | Peekaboo Playtime | Pet, feed, Starlight Tap mini-game, habitat decorations, progression |
| `/settings` | Settings | Comfort thresholds (this session only), LED preferences, EMQX connection, data source (Demo / Real) |

Desktop layout from 1280px wide; below that, the mobile layout with bottom navigation.

## Project structure
```
frontend/        React 18 + Vite 5 + Tailwind 3 app
backend/         LEGACY, unused: the old Python MQTT→Supabase subscriber, kept only as a reference until removed
docs/            ASSET_MAPPING, UI_UX_AUDIT, EMQX_SETUP, ESP32_INTEGRATION
stitch_workwell_iot_environment_monitor/   original Stitch designs and Peekaboo source art (reference)
```

## Documentation
- [docs/UI_UX_AUDIT.md](docs/UI_UX_AUDIT.md) — final UI/UX review and test results
- [docs/ASSET_MAPPING.md](docs/ASSET_MAPPING.md) — Peekaboo expressions, state mapping, missing assets
- [docs/EMQX_SETUP.md](docs/EMQX_SETUP.md) — EMQX topics, runtime connection, troubleshooting, end-to-end test
- [docs/ESP32_INTEGRATION.md](docs/ESP32_INTEGRATION.md) — what the ESP32 must send: connection, payloads, ranges, Last Will

## Security
Secrets never go in the repo. `.env*` files (except `.env.example` placeholders) and `secrets.h` are git-ignored.
The EMQX username and password are entered in the app at runtime and kept in memory only. They are never stored, bundled, or committed. Protect the broker with ACLs: anything in the page can be read by its visitors.

**Known limits:** nothing is persisted (live display only while a tab is open and connected). The connection settings are `VITE_*` values compiled into the public site, so they must never include secrets. Use a **subscribe-only** account for the web user.
