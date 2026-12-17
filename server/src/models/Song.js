'use strict';

/**
 * Song model — SQLite facade (Phase 1: MongoDB replacement).
 * Same static/instance API as the Mongoose version, backed by SQLite.
 * Nested documents (midi, youtube, trackConfig) are JSON columns.
 */

const { run, get, all, Query, hydrate, orderSql: orderSqlFrom, buildWhere } = require('../db');
const { slugify } = require('../utils/slug');
const { SONG_SOURCE, PLAYBACK_ENGINE } = require('../config/constants');

const JSON_COLS = ['midi_json', 'youtube_json', 'track_config_json', 'tags_json'];
const BOOL_COLS = ['is_active', 'is_featured'];
/** Filter keys that address a JSON column as a whole (regex search etc.). */
const FILTER_ALIASES = {
  tags: 'tags_json', midi: 'midi_json', youtube: 'youtube_json', trackConfig: 'track_config_json',
};

const syncDerived = (doc) => {
  if (doc.title) doc.title_slug = slugify(doc.title);
  if (doc.artist) doc.artist_slug = slugify(doc.artist);
  if (doc.source === SONG_SOURCE.YOUTUBE) {
    doc.engine = PLAYBACK_ENGINE.YOUTUBE;
    if (!doc.youtube?.videoId) { const e = new Error('A YouTube song requires youtube.videoId'); e.code = 'BAD_ARGUMENT'; throw e; }
  } else if (doc.source === SONG_SOURCE.LOCAL) {
    doc.engine = PLAYBACK_ENGINE.MIDI;
    if (!doc.midi?.url) { const e = new Error('A local song requires midi.url'); e.code = 'BAD_ARGUMENT'; throw e; }
  }
  return doc;
};

const rowToDoc = (row) => hydrate(row, { jsonCols: JSON_COLS, boolCols: BOOL_COLS });

class Song {
  constructor(data) { Object.assign(this, data); this.id = this.id || this._id; }

  toJSON() {
    return { ...this, displayName: this.displayName, streamUrl: this.streamUrl, supportsLyricWipe: this.supportsLyricWipe };
  }
  toObject() { return this.toJSON(); }

  get displayName() { return `${this.artist} — ${this.title}`; }
  get streamUrl() { return this.midi?.url || this.youtube?.url || null; }
  get supportsLyricWipe() { return this.engine === PLAYBACK_ENGINE.MIDI && Boolean(this.midi?.hasLyrics); }

  static find(filter = {}) {
    const { sql: whereSql, params: whereParams } = buildWhere(filter, { aliases: FILTER_ALIASES });
    return new Query(Song, async (sort, skip, limit) => {
      const order = orderSqlFrom(sort) || 'ORDER BY title_slug ASC, artist_slug ASC';
      const limitSql = limit != null ? `LIMIT ${Number(limit)}` : '';
      const offsetSql = skip ? `OFFSET ${Number(skip)}` : '';
      const rows = await all(`SELECT * FROM songs WHERE ${whereSql} ${order} ${limitSql} ${offsetSql}`, whereParams);
      return rows.map((r) => new Song(rowToDoc(r)));
    });
  }

  static async countDocuments(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    const row = await get(`SELECT COUNT(*) AS cnt FROM songs WHERE ${whereSql}`, params);
    return row ? Number(row.cnt) : 0;
  }

  static findById(id) {
    return new Query(Song, async () => {
      const row = await get(`SELECT * FROM songs WHERE id = ?`, [id]);
      return row ? new Song(rowToDoc(row)) : null;
    });
  }

  static findOne(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    return new Query(Song, async () => {
      const row = await get(`SELECT * FROM songs WHERE ${whereSql} LIMIT 1`, params);
      return row ? new Song(rowToDoc(row)) : null;
    });
  }

  static async create(payload) {
    const doc = syncDerived({ ...payload });
    const id = doc._id || doc.id || require('node:crypto').randomUUID();
    const now = new Date().toISOString();
    const f = {
      id,
      title: doc.title,
      artist: doc.artist || 'Unknown Artist',
      title_slug: doc.titleSlug ?? doc.title_slug,
      artist_slug: doc.artistSlug ?? doc.artist_slug,
      song_code: doc.songCode ?? doc.song_code,
      language: doc.language || 'en',
      genre: doc.genre || 'OPM',
      tags_json: JSON.stringify(doc.tags || []),
      album: doc.album,
      year: doc.year,
      cover_url: doc.coverUrl ?? doc.cover_url,
      source: doc.source || SONG_SOURCE.LOCAL,
      engine: doc.engine || PLAYBACK_ENGINE.MIDI,
      midi_json: JSON.stringify(doc.midi || null),
      youtube_json: JSON.stringify(doc.youtube || null),
      track_config_json: JSON.stringify((doc.trackConfig ?? doc.track_config) || {}),
      duration_sec: doc.durationSec ?? doc.duration_sec ?? 0,
      difficulty: doc.difficulty,
      play_count: doc.playCount ?? doc.play_count ?? 0,
      last_played_at: doc.lastPlayedAt ?? doc.last_played_at,
      is_active: (doc.isActive ?? doc.is_active) !== undefined ? ((doc.isActive ?? doc.is_active) ? 1 : 0) : 1,
      is_featured: (doc.isFeatured ?? doc.is_featured) ? 1 : 0,
      uploaded_by: doc.uploadedBy ?? doc.uploaded_by ?? 'system',
      notes: doc.notes,
      created_at: now,
      updated_at: now,
    };
    const cols = Object.keys(f).join(', ');
    const ph = Object.values(f).map(() => '?').join(', ');
    await run(`INSERT INTO songs (${cols}) VALUES (${ph})`, Object.values(f));
    const row = await get(`SELECT * FROM songs WHERE id = ?`, [id]);
    return new Song(rowToDoc(row));
  }

  static async findByIdAndUpdate(id, updates, opts = {}) {
    const doc = syncDerived({ ...updates });
    const { snake } = require('../db');
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(doc)) {
      if (k === '_id' || k === 'id') continue;
      let col, val;
      if (['midi', 'youtube', 'trackConfig', 'tags'].includes(k)) { col = `${snake(k)}_json`; val = JSON.stringify(v); }
      else if (k === 'isActive' || k === 'isFeatured') { col = snake(k); val = v ? 1 : 0; }
      else { col = snake(k); val = v; }
      parts.push(`${col} = ?`); vals.push(val);
    }
    parts.push('updated_at = ?'); vals.push(new Date().toISOString(), id);
    await run(`UPDATE songs SET ${parts.join(', ')} WHERE id = ?`, vals);
    if (opts.new !== false) {
      const row = await get(`SELECT * FROM songs WHERE id = ?`, [id]);
      return row ? new Song(rowToDoc(row)) : null;
    }
    return null;
  }

  static async distinct(field, filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    const colMap = { genre: 'genre', language: 'language', artist: 'artist' };
    const col = colMap[field] || field;
    const rows = await all(`SELECT DISTINCT ${col} AS val FROM songs WHERE ${whereSql} AND ${col} IS NOT NULL`, params);
    return rows.map((r) => r.val);
  }

  static async insertMany(docs) { return Promise.all(docs.map((d) => Song.create(d))); }

  static findByCode(code) { return Song.findOne({ songCode: String(code).trim().padStart(5, '0'), isActive: true }); }

  static findByVideoId(videoId) { return Song.findOne({ 'youtube.videoId': videoId, isActive: true }); }

  static async bumpPlayCount(songId) {
    const now = new Date().toISOString();
    await run(`UPDATE songs SET play_count = play_count + 1, last_played_at = ?, updated_at = ? WHERE id = ?`, [now, now, songId]);
  }

  async save() {
    const now = new Date().toISOString();
    const f = {
      title: this.title,
      artist: this.artist,
      title_slug: this.titleSlug ?? this.title_slug,
      artist_slug: this.artistSlug ?? this.artist_slug,
      song_code: this.songCode ?? this.song_code,
      language: this.language,
      genre: this.genre,
      tags_json: JSON.stringify(this.tags || []),
      album: this.album,
      year: this.year,
      cover_url: this.coverUrl ?? this.cover_url,
      source: this.source,
      engine: this.engine,
      midi_json: JSON.stringify(this.midi || null),
      youtube_json: JSON.stringify(this.youtube || null),
      track_config_json: JSON.stringify((this.trackConfig ?? this.track_config) || {}),
      duration_sec: this.durationSec ?? this.duration_sec,
      difficulty: this.difficulty,
      play_count: this.playCount ?? this.play_count,
      last_played_at: this.lastPlayedAt ?? this.last_played_at,
      is_active: (this.isActive ?? this.is_active) ? 1 : 0,
      is_featured: (this.isFeatured ?? this.is_featured) ? 1 : 0,
      uploaded_by: this.uploadedBy ?? this.uploaded_by,
      notes: this.notes,
      updated_at: now,
    };
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(f)) { parts.push(`${k} = ?`); vals.push(v); }
    vals.push(this.id || this._id);
    await run(`UPDATE songs SET ${parts.join(', ')} WHERE id = ?`, vals);
    return this;
  }

  softDelete() { this.isActive = false; this.is_active = false; return this.save(); }

  toQueueSnapshot() {
    return {
      songId: this.id || this._id,
      title: this.title,
      artist: this.artist,
      songCode: this.songCode ?? this.song_code,
      engine: this.engine,
      durationSec: this.durationSec ?? this.duration_sec,
      youtubeVideoId: this.youtube?.videoId || null,
      midiUrl: this.midi?.url || null,
      hasLyrics: Boolean(this.midi?.hasLyrics),
      coverUrl: this.coverUrl ?? this.cover_url ?? this.youtube?.thumbnail ?? null,
    };
  }
}

module.exports = Song;