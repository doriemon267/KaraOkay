'use strict';

/**
 * Executes all CREATE TABLE / INDEX statements against the given DatabaseSync
 * connection. Safe to call multiple times (IF NOT EXISTS everywhere).
 */
const schema = (db) => {
  const exec = (sql) => db.exec(sql);

  exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
  `);

  // ── Meta ──
  exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // ── Songs ──
  exec(`
    CREATE TABLE IF NOT EXISTS songs (
      id                 TEXT PRIMARY KEY,
      title              TEXT NOT NULL,
      artist             TEXT NOT NULL DEFAULT 'Unknown Artist',
      title_slug         TEXT,
      artist_slug        TEXT,
      song_code          TEXT,
      language           TEXT NOT NULL DEFAULT 'en',
      genre              TEXT NOT NULL DEFAULT 'OPM',
      tags_json          TEXT NOT NULL DEFAULT '[]',
      album              TEXT,
      year               INTEGER,
      cover_url          TEXT,
      source             TEXT NOT NULL DEFAULT 'local',
      engine             TEXT NOT NULL DEFAULT 'midi',
      midi_json          TEXT,
      youtube_json       TEXT,
      track_config_json  TEXT,
      duration_sec       INTEGER NOT NULL DEFAULT 0,
      difficulty         TEXT,
      play_count         INTEGER NOT NULL DEFAULT 0,
      last_played_at     TEXT,
      is_active          INTEGER NOT NULL DEFAULT 1,
      is_featured        INTEGER NOT NULL DEFAULT 0,
      uploaded_by        TEXT NOT NULL DEFAULT 'system',
      notes              TEXT,
      created_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at         TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // ── Rooms ──
  exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id                TEXT PRIMARY KEY,
      join_code         TEXT NOT NULL UNIQUE,
      name              TEXT NOT NULL DEFAULT 'Karaoke Night',
      status            TEXT NOT NULL DEFAULT 'open',
      host_token        TEXT NOT NULL,
      host_name         TEXT NOT NULL DEFAULT 'Host',
      guests_json       TEXT NOT NULL DEFAULT '[]',
      settings_json     TEXT NOT NULL DEFAULT '{}',
      queue_json        TEXT NOT NULL DEFAULT '[]',
      queue_revision    INTEGER NOT NULL DEFAULT 0,
      history_json      TEXT NOT NULL DEFAULT '[]',
      now_playing_json  TEXT NOT NULL DEFAULT '{}',
      connection_count  INTEGER NOT NULL DEFAULT 0,
      last_activity_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      closed_at         TEXT,
      expires_at        TEXT,
      is_public         INTEGER NOT NULL DEFAULT 0,
      pin_hash          TEXT,
      created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // ── Queue items ──
  exec(`
    CREATE TABLE IF NOT EXISTS queue_items (
      id                TEXT PRIMARY KEY,
      room_id           TEXT NOT NULL,
      room_code         TEXT,
      song_id           TEXT NOT NULL,
      song_snapshot_json TEXT,
      singer_name       TEXT NOT NULL,
      added_by_guest_id TEXT,
      added_by_nickname TEXT,
      position          INTEGER NOT NULL DEFAULT 0,
      status            TEXT NOT NULL DEFAULT 'pending',
      approved          INTEGER NOT NULL DEFAULT 1,
      approved_by       TEXT,
      playback_json     TEXT,
      score             INTEGER,
      score_label       TEXT,
      reactions_json    TEXT NOT NULL DEFAULT '[]',
      reaction_count    INTEGER NOT NULL DEFAULT 0,
      removed_reason    TEXT,
      created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // ── SoundFonts ──
  exec(`
    CREATE TABLE IF NOT EXISTS soundfonts (
      id               TEXT PRIMARY KEY,
      name             TEXT NOT NULL,
      slug             TEXT,
      description      TEXT,
      url              TEXT NOT NULL,
      original_name    TEXT,
      file_size        INTEGER,
      format           TEXT NOT NULL DEFAULT 'sf2',
      checksum         TEXT,
      sound_engine     TEXT,
      bank_name        TEXT,
      rom_name         TEXT,
      preset_count     INTEGER,
      instrument_count INTEGER,
      is_default       INTEGER NOT NULL DEFAULT 0,
      is_active        INTEGER NOT NULL DEFAULT 1,
      uploaded_by      TEXT NOT NULL DEFAULT 'system',
      notes            TEXT,
      created_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // ── Indexes ──
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_join_code ON rooms(join_code);`);
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_song_code ON songs(song_code) WHERE song_code IS NOT NULL AND is_active = 1;`);
  exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_youtube_video ON songs(json_extract(youtube_json, '$.videoId')) WHERE json_extract(youtube_json, '$.videoId') IS NOT NULL;`);
  exec(`CREATE INDEX IF NOT EXISTS idx_queue_items_room_status_position ON queue_items(room_id, status, position);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_queue_items_room_created ON queue_items(room_id, created_at);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_rooms_status_activity ON rooms(status, last_activity_at);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_rooms_expires_at ON rooms(expires_at);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_songs_source ON songs(source);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_songs_engine ON songs(engine);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_songs_is_active ON songs(is_active);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_soundfonts_checksum ON soundfonts(checksum);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_soundfonts_is_default ON soundfonts(is_default);`);
  exec(`CREATE INDEX IF NOT EXISTS idx_soundfonts_is_active ON soundfonts(is_active);`);
};

module.exports = schema;
