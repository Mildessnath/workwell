# WorkWell Frontend (Radial Orbit)

Vite + React + Tailwind implementation of the approved Stitch screens (Home, Live, Playtime, Settings).

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm test         # unit tests (payload validation, alert logic, MQTT client)
npm run build    # production build in dist/
```

| Route | Page |
|---|---|
| `/` | Home Orbit (Bold Universe) |
| `/live` | Live Stream |
| `/playtime` | Peekaboo Playtime |
| `/settings` | Orbit Tuning & Device |

Desktop layout at ≥1280px (`xl`), with sidebar. Below that, the mobile layout with bottom nav.

## Data: DEMO and REAL
One data service (`src/lib/sensorSource.jsx`) feeds every page. Switch modes in the sidebar or in Settings.

- **DEMO** (default): simulated stream, labeled DEMO. The scenario switch drives every state.
- **REAL**: live readings from EMQX Cloud over MQTT/WSS (`src/lib/mqttClient.js`), held in React state only. There is no database and no history.
  Open Settings → EMQX Connection and enter the web username and password; they are kept in memory and never stored.

Thresholds and toggles are memory-only and reset on refresh. Peekaboo progress persists in `localStorage`. Setup: `../docs/EMQX_SETUP.md`.

## Assets
Single source of truth: `src/assets/assetMap.js`. See `../docs/ASSET_MAPPING.md`.
