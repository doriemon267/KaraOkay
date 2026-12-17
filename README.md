# KaraoQueue — Web-Based Karaoke Application

A production-ready web karaoke platform inspired by **KaraOkay / SongHub**: a TV **Host Screen** renders
the stage player while guests join from their phones via **QR code** and queue songs remotely in real time.

Two playback engines behind one stage:

| Engine | Source | Controls |
| --- | --- | --- |
| **A — YouTube Karaoke** | YouTube search / `videoId` | play, pause, skip, seek, volume, auto-next |
| **B — MIDI / KAR Videoke** | `.mid` / `.kar` uploads, synthesized in-browser with a General MIDI SoundFont | pitch/key (−6…+6), tempo, melody-guide channel mute, syllable lyric wipe |

---

## Repository layout

```
karaoke/
├── docker-compose.yml          # server + client (one-command dev stack, SQLite)
├── README.md
├── server/                     # Node + Express + Socket.IO + SQLite (node:sqlite)
│   ├── package.json
│   ├── .env.example
│   ├── uploads/                # multer destinations (git-ignored)
│   │   ├── midi/               # .mid / .kar files
│   │   ├── soundfonts/         # .sf2 General MIDI banks
│   │   └── covers/
│   └── src/
│       ├── server.js           # entry: express app + http + socket.io
│       ├── app.js              # middleware, routes, error handling
│       ├── config/
│       │   ├── env.js          # validated environment config
│       │   ├── db.js           # SQLite connection (node:sqlite)
│       │   └── constants.js    # enums + defaults shared across modules
│       ├── models/
│       │   ├── Song.js
│       │   ├── Room.js
│       │   ├── QueueItem.js
│       │   ├── SoundFont.js
│       │   └── index.js
│       ├── routes/
│       │   ├── index.js        # /api router
│       │   ├── song.routes.js
│       │   ├── upload.routes.js
│       │   ├── room.routes.js
│       │   ├── youtube.routes.js   # stub (Phase 3)
│       │   └── soundfont.routes.js
│       ├── controllers/
│       │   ├── song.controller.js
│       │   ├── upload.controller.js
│       │   ├── room.controller.js
│       │   └── soundfont.controller.js
│       ├── middlewares/
│       │   ├── errorHandler.js
│       │   ├── notFound.js
│       │   ├── upload.js       # multer disk storage + file filters
│       │   └── validate.js     # tiny schema validator (no extra deps)
│       ├── sockets/
│       │   ├── index.js        # io bootstrap (Phase 2 event map placeholder)
│       │   └── roomStore.js    # in-memory presence (Phase 2)
│       └── utils/
│           ├── ApiError.js
│           ├── asyncHandler.js
│           ├── roomCode.js     # 4–6 char unambiguous code generator
│           └── slug.js
└── client/                     # React (Vite) + MUI dark theme
    ├── package.json
    ├── vite.config.js
    ├── index.html
    ├── .env.example
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── theme.js            # dark videoke stage theme
        ├── api/http.js
        ├── sockets/socket.js
        ├── audio/              # Phase 4 engine folder
        ├── components/
        ├── pages/
        ├── hooks/
        └── context/
```

---

## Quick start

```bash
# 1. backend
cd server
cp .env.example .env
npm install
npm run dev            # http://localhost:5000

# 2. frontend
cd ../client
cp .env.example .env
npm install
npm run dev            # http://localhost:5173
```

Or the whole stack at once:

```bash
docker-compose up
```

---

## APK (Capacitor remote)

The phone remote is also wrapped as an Android app (`client/android/`):

```bash
cd client
npm run cap:sync     # build web + sync into android/
npx cap open android # Android Studio → Build APK (needs Android SDK + JDK 17)
```

In the APK, open **Server address** on the join card and enter the host
PC address shown on the TV (e.g. `http://192.168.1.5:5000`). It is saved
per-device in localStorage; the browser version keeps working unchanged.

---

## Phase status

- [x] **Phase 1 — Scaffolding, dependency manifests, SQLite models, upload pipeline** (MongoDB replaced by local SQLite via Node's built-in `node:sqlite`)
- [x] **Phase 2 — Desktop host** (`desktop/` Electron app: embedded server, tray, portable exe config)
- [x] **Phase 3 — Remote APK project** (`client/android/` Capacitor; needs Android Studio + JDK 17 to compile the APK binary)
- [ ] Phase 4 — YouTube karaoke integration
- [ ] Phase 5 — MIDI/KAR synthesizer + lyric wipe engine
- [ ] Phase 6 — Videoke polish + scoring

### Phase 1 API surface (live now)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | liveness + db state |
| `GET` | `/api/songs` | search: `?q=&code=&artist=&genre=&language=&engine=&page=&limit=` |
| `GET` | `/api/songs/:id` | fetch one song |
| `GET` | `/api/songs/by-code/:code` | 5-digit videoke songbook lookup |
| `POST` | `/api/songs` | create metadata record |
| `PATCH` | `/api/songs/:id` | update metadata |
| `DELETE` | `/api/songs/:id` | soft-delete (`isActive:false`) |
| `POST` | `/api/uploads/midi` | multipart `.mid`/`.kar` (≤ 2 MB) → creates `Song` |
| `POST` | `/api/uploads/soundfont` | multipart `.sf2`/`.sf3` (≤ 60 MB) |
| `GET` | `/api/rooms` | list open rooms |
| `POST` | `/api/rooms` | create room → returns `roomCode` + join URLs |
| `GET` | `/api/rooms/:code` | room state (by code) |
| `DELETE` | `/api/rooms/:code` | close room |
| `GET` | `/api/soundfonts` | list available banks |
| `POST` | `/api/soundfonts/:id/default` | mark the default bank |

> **Phase 1 data note:** `Room.current` and `Room.queue[]` currently persist *no live playback
> state* — Phase 2 adds the Socket.IO transport and the queue mutation endpoints on top of these
> models without schema changes.

---

## Key design decisions baked into Phase 1

1. **`Room.joinCode` (4–6 chars) is the QR payload**, generated from an alphabet with no
   `0/O/1/I/L` so guests never mis-type a code. Uniqueness is enforced by a unique index plus a
   collision-retry loop.
2. **`Song` handles three engines from one collection** — `source: 'local' | 'youtube' | 'external'`
   plus a `midi` sub-document (parsed metadata) and a `youtube` sub-document (`videoId`,
   `duration`, `thumbnail`). Queue items reference it by `_id`.
3. **MIDI files are stored on disk and served read-only**; the browser fetches the binary and
   synthesizes it locally, so pitch/tempo/guide-channel changes cost no server round-trip.
4. **`.kar` is a `.mid` with lyric meta-events** (`0x05` / `0x01`) — one parser path in Phase 4
   handles both; the model keeps `hasLyrics` and `lyricTrackCount` so the UI can flag songs.
5. **`SongItem.trackConfig`** carries the videoke conventions (`melodyTrack`, `lyricTrack`,
   `trackOverrides`) so the Phase 4 engine can mute the lead melody without re-parsing.
6. **Songs are soft-deleted** (`isActive`) so a deleted song in an existing queue doesn't 500 the
   host screen mid-party.
# KaraoQueue
