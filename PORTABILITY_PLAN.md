# KaraoQueue Portability Plan (SQLite + Desktop Host + Remote APK)

# Status: Phase 1 DONE (SQLite, verified) · Phase 2 DONE (Electron host) · Phase 3 DONE (Capacitor project; APK binary needs Android SDK)
Scope: make the app run without MongoDB, package the host as a portable desktop app, and wrap the phone remote as an APK.

---

## 1. Goals and non-goals

**Goals**
- One machine, one install: host PC runs everything (UI + API + sockets) with a local database file.
- No external database service, no Docker required.
- Phones join over the same Wi-Fi as today (QR code).
- Optional APK for the phone remote.

**Non-goals (deliberately)**
- Running the Node server *inside* the APK. Android cannot host this stack reliably; the APK is a client only.
- Offline YouTube. YouTube playback always needs internet; MIDI mode can be fully offline.
- Multi-machine scaling. Single process, single SQLite file.

---

## 2. Current state (verified in code)

- DB access is centralized in 4 Mongoose models (`Song`, `Room`, `QueueItem`, `SoundFont`) plus `config/db.js`.
- No `.populate()` and no `.aggregate()` anywhere. Good news: the ODM surface is shallow.
- Mongo features actually used:
  - Operators: `$in`, `$set`, `$inc`, `$ne`, `$lt`, `$type`, `$or` (regex search in `song.controller.js`).
  - `updateMany`, `findByIdAndUpdate`, `countDocuments`, `distinct`, `.lean()`, `.select('+hostToken')`.
  - Partial unique indexes (`Room.joinCode` open-only, `Song.songCode`, `Song.youtube.videoId`, `SoundFont.checksum`).
  - TTL indexes (`Room.expiresAt`, `QueueItem.createdAt` 7 days).
  - Text index on songs (declared, but search actually uses RegExp).
  - ObjectId references + nested subdocuments (`Room.guests/queue/history/nowPlaying/settings`).
- File storage is already local disk: `server/uploads/{midi,soundfonts,covers}` (`middlewares/upload.js`), served by `express.static` (`app.js`).
- `app.js` already serves the built client in production (`client/dist`) → one origin for UI + API + sockets.
- Node on this machine: **v24.22.1** → built-in `node:sqlite` is available.

---

## 3. Phase 1 — MongoDB → SQLite

### 3.1 Approach

Do **not** rewrite sockets/controllers first. Keep the model API (`Song.find(...)`, `room.save()`, `QueueItem.pendingForRoom()`, `markPlayed()`, ...) as a facade, and replace its internals with SQLite. This limits the blast radius to the model files + a new DB layer.

Recommended driver:
- **`node:sqlite` (DatabaseSync)** for the plain Node server (Node 24 here, zero native deps, truly portable).
- Keep the SQL statements in one module so the driver can be swapped if a packaging target ships an older Node (see the Electron risk in 4.4).

### 3.2 New files

```
server/src/db/
  index.js          # open DB, PRAGMA journal_mode=WAL, foreign_keys=ON, migrations
  schema.sql        # CREATE TABLE / INDEX statements
  helpers.js        # run/get/all wrappers, transaction(), JSON column helpers
```

### 3.3 Schema sketch

```sql
songs        (id TEXT PK, title, artist, title_slug, artist_slug, song_code,
              language, genre, tags_json, album, year, cover_url,
              source, engine, midi_json, youtube_json, track_config_json,
              duration_sec, difficulty, play_count, last_played_at,
              is_active, is_featured, uploaded_by, notes,
              created_at, updated_at)

rooms        (id TEXT PK, join_code, name, status, host_token, host_name,
              guests_json, settings_json, queue_json, queue_revision,
              history_json, now_playing_json, connection_count,
              last_activity_at, closed_at, expires_at, is_public, pin_hash,
              created_at, updated_at)

queue_items  (id TEXT PK, room_id, room_code, song_id, song_snapshot_json,
              singer_name, added_by_guest_id, added_by_nickname,
              position, status, approved, approved_by, playback_json,
              score, score_label, reactions_json, reaction_count,
              removed_reason, created_at, updated_at)

soundfonts   (id TEXT PK, name, slug, description, url, original_name,
              file_size, format, checksum, sound_engine, bank_name, rom_name,
              preset_count, instrument_count, is_default, is_active,
              uploaded_by, notes, created_at, updated_at)

meta         (key TEXT PK, value TEXT)   -- schema version
```

Nested documents (guests, queue mirror, history, settings, nowPlaying, snapshots) become JSON columns: they are always read/written as a whole, and the app filters them in JS anyway.

Indexes:
- `CREATE UNIQUE INDEX ... ON rooms(join_code) WHERE status IN ('open','locked');` (SQLite supports partial indexes)
- `CREATE UNIQUE INDEX ... ON songs(song_code) WHERE song_code IS NOT NULL AND is_active = 1;`
- unique index on `json_extract(youtube_json,'$.videoId')` when present
- `queue_items(room_id, status, position)`, `rooms(status, last_activity_at)`

### 3.4 Mongo → SQL mappings

| Mongo | SQLite |
|---|---|
| `_id: ObjectId` | `id TEXT` (`crypto.randomUUID()`), serializers already expose `id` |
| `doc.save()` | facade `save()` → `UPDATE ... WHERE id = ?` |
| `$inc` (play count, reaction count) | `UPDATE ... SET x = x + ?` |
| `updateMany({...}, {$set})` | `UPDATE ... SET ... WHERE ...` |
| `$in`, `$ne`, `$lt`, `$type` | `IN (...)`, `<>`, `<`, `IS NOT NULL` |
| RegExp `$or` search | `WHERE (title LIKE ? COLLATE NOCASE OR artist LIKE ? ...)` (small songbook; FTS5 optional later) |
| `.distinct()` | `SELECT DISTINCT` |
| TTL index | existing idle-room sweeper + new queue cleanup in the same interval |
| Text index | dropped; LIKE search is enough at this scale |

Transactions: wrap queue mutations (`queue.handler.js`) in `BEGIN IMMEDIATE ... COMMIT` so `queueRevision` and the queue mirror never diverge.

### 3.5 File-by-file work list

- `server/src/config/db.js` → SQLite open/close/ready; keep function names (`connectDB`, `disconnectDB`, `isDbReady`).
- `server/src/models/Song.js`, `Room.js`, `QueueItem.js`, `SoundFont.js` → same exported API, SQLite internals. Keep the methods/statics the rest of the app calls: `findOpenByCode`, `codeExists`, `pendingForRoom`, `nextPosition`, `markPlaying/markPlayed/markSkipped/removeFromQueue`, `setDefault`, `getDefault`, `bumpPlayCount`, `findGuest`, `orderedQueue`, `reorderQueue`, `touch`, `toPublicJSON`.
- `server/src/sockets/roomCache.js` → no change needed if the facade is preserved.
- `server/src/controllers/{song,room,upload,soundfont}.controller.js` → minor: replace `.lean({ virtuals: true })` / `.distinct()` only if the facade doesn't provide them.
- `server/src/utils/songHelpers.js`, `server/src/scripts/seed.js` → same treatment.
- `server/src/config/env.js` → replace `MONGODB_URI` with `DB_FILE` (default `data/karaoke.db`), keep the rest.
- `server/package.json` → remove `mongoose`; no new dependency needed on Node 24.
- `docker-compose.yml` → remove the `mongo` service; mount `./data` for the DB file.
- `README.md` / `.env.example` → update quick start.

### 3.6 Migration of existing data (optional, one-time)

`server/src/scripts/migrate-mongo-to-sqlite.js`: connect to Mongo with the old URI, read all 4 collections, insert into SQLite preserving ids, copy `uploads/` untouched. Run once, then Mongo can be uninstalled.

### 3.7 Acceptance for Phase 1

- `npm start` with no Mongo running anywhere.
- Seed → create room → join from a second browser → queue a song → play → score overlay → reaction → close room.
- All REST endpoints in the README respond.
- Restart the server and the room/queue state is still there (persistence check).
- `data/karaoke.db` is a single portable file; copying it copies the whole state.

---

## 4. Phase 2 — Electron desktop host (the "portable" install)

### 4.1 Shape

```
desktop/
  package.json
  main.js            # app lifecycle, server bootstrap, BrowserWindow, tray, single instance
  preload.js         # (minimal; the app is same-origin so almost nothing needed)
  electron-builder.yml
```

- `main.js` starts the existing Express + Socket.IO server **in-process** (refactor `server/src/server.js` to export `startServer({ port })` instead of listening on import, or spawn it as a child process).
- Server listens on `0.0.0.0` (so phones can join) on a fixed configurable port (default 5000).
- `BrowserWindow` loads `http://localhost:5000` (Express serves `client/dist` in production mode). No Vite in the packaged app.
- QR code keeps working because `PUBLIC_CLIENT_URL` is set to `http://<LAN-IP>:5000`.
- Tray icon + "Open Host Screen" / "Quit" menu; single-instance lock so two copies don't fight over the DB file.

### 4.2 Required code changes for packaging

- **Paths must not depend on `process.cwd()`**:
  - `server/src/app.js`: `clientDist` → `CLIENT_DIST` env (defaults to current behaviour).
  - `server/src/middlewares/upload.js`: `ROOT` → `DATA_DIR`/`UPLOAD_DIR` absolute path.
- **Data directory** = `app.getPath('userData')`:
  - DB: `<userData>/data/karaoke.db`
  - Uploads: `<userData>/uploads/...`
  - Env vars set by `main.js` (no dotenv file needed).
- **LAN IP detection** in the main process (`os.networkInterfaces()`) → set `PUBLIC_CLIENT_URL` and `CLIENT_ORIGIN` automatically so the QR code is always correct even when the router changes the machine's IP.
- Show the IP + port in the UI (already displayed on the remote; add to the host header if useful).

### 4.3 Packaging

- `electron-builder` with target **`portable`** (single .exe) plus optionally `nsis`.
- Output: `KaraoQueue-Portable.exe` — double-click on any Windows PC: no Node, no Mongo, no Docker.

### 4.4 Risk to resolve during implementation

`node:sqlite` availability depends on the Node version bundled inside Electron. If the chosen Electron ships Node < 22.5 (or still requires the flag), switch the DB driver to `better-sqlite3` (needs `electron-rebuild`) or pick an Electron release with a recent Node. The DB layer is isolated precisely so this swap is a one-file change.

### 4.5 Acceptance for Phase 2

- Build the portable exe and run it on a clean machine (or rename `node_modules` away).
- Host screen opens, QR shows the LAN IP.
- Phone joins and queues a song; MIDI plays with a soundfont from userData.
- Data survives app restart and is stored under `%APPDATA%/KaraoQueue`.

---

## 5. Phase 3 — Remote APK (Capacitor)

### 5.1 Shape

Wrap the existing React client in Capacitor (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`). The APK is a second way to open `/remote/:code`; the browser version stays working.

### 5.2 Required code changes

The APK cannot use the Vite dev proxy, so the server address must be a **runtime setting**, not build-time:
- New `client/src/config/serverUrl.js`: reads `localStorage['karaoke:serverUrl']` (default `''` = same origin).
- `client/src/sockets/socket.js` and `client/src/api/http.js` use it instead of only `import.meta.env`.
- Remote join screen gets a small "Server address" field (e.g. `http://172.16.11.93:5000`) saved per device.
- `vite.config.js` proxy stays for browser dev.

Android specifics:
- `android:usesCleartextTraffic="true"` (or a network-security-config limited to the LAN) because the server is plain HTTP on the local network.
- Socket.IO works over the WebView (websocket + polling).
- QR scanning inside the APK needs a camera plugin; to keep scope small, the APK accepts a room code typed/pasted (the QR stays for the browser camera).

### 5.3 Build

```
cd client
npx cap add android
npm run build && npx cap sync android
npx cap open android   # Android Studio → Build APK
```

Requires Android Studio + JDK on the build machine. I can create all project files and config here, but the final APK build needs the Android SDK.

### 5.4 Acceptance

- APK installed on a phone, server address set, joins a room over Wi-Fi, queues a song, reactions reach the TV.
- Same phone can still use the browser URL.

---

## 6. Recommended sequencing and rough effort

| Phase | Work | Risk | Value |
|---|---|---|---|
| 1. SQLite | Largest code change (~20 files), but well understood | Medium | Unlocks everything; no DB install |
| 2. Electron | ~5 new files + 3 small refactors | Medium (native modules) | The actual portable product |
| 3. APK | Config + one runtime-setting feature | Low-Medium (needs Android SDK) | Convenience for phones |

Phase 1 must land first: Phases 2 and 3 both depend on the app running with a local DB and on the runtime server-address setting.

---

## 7. Verification checklist (end-to-end, after all phases)

1. Fresh Windows PC: run `KaraoQueue-Portable.exe`.
2. Host screen opens; QR points at `http://<lan-ip>:5000/remote/<code>`.
3. Phone (browser and APK) joins the same room.
4. Upload a `.mid`/`.kar` from the admin page → stored under userData and appears in the songbook.
5. Queue, play, transpose, score overlay + jingle, reaction overlay.
6. Close the app and reopen → room history and songbook still present.
7. Copy `%APPDATA%/KaraoQueue` to another PC → everything works there (true portability check).




