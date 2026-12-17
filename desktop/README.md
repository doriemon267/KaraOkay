# KaraoQueue Desktop Host (Electron)

Packages the existing Express + Socket.IO server **in-process** and opens
the host screen against it. No Node, Mongo, or Docker needed on the host PC.

## Behaviour

- Server starts first, then the window (`http://localhost:5000/`). Phones
  reach it at `http://<LAN-IP>:5000` — the main process detects the LAN IP
  and sets `PUBLIC_CLIENT_URL`/`CLIENT_ORIGIN` automatically.
- All state lives in Electron `userData`
  (`%APPDATA%\KaraoQueue\` on Windows): `data\karaoke.db`, `uploads\`.
  Copy that folder to another PC to move a whole karaoke box.
- Closing the window hides to the tray (server keeps running for phones);
  **Quit** in the tray really exits. Single-instance lock prevents two
  copies fighting over the DB file.
- Port defaults to 5000; override with `KARAO_PORT` / `PORT`.

## Run (dev)

```bash
npm --prefix ../client run build   # built client served by Express
npm install
npm start                          # electron .
```

## Build portable exe

```bash
npm run dist:portable   # desktop/dist/KaraoQueue-Portable.exe
npm run dist            # portable + NSIS installer
```

> Requires Electron 39+ (Node 24) so `node:sqlite` works without flags.

## Layout

- `main.js` — lifecycle, env wiring, server bootstrap, window, tray
- `preload.js` — minimal `window.karaokeDesktop` bridge
- `electron-builder.yml` — server + `node_modules` + built client ship as
  `extraResources` (plain files, not asar) because the server resolves
  sibling paths at runtime
- `build/icon.png` — app/tray icon (drop a 512×512 PNG here)
