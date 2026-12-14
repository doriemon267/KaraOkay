'use strict';

/**
 * QueueItem model — SQLite facade (Phase 1: MongoDB replacement).
 * Same API as the Mongoose version, backed by SQLite.
 * Nested documents (songSnapshot, playback, reactions) are JSON columns.
 */

const { run, get, all, Query, hydrate, orderSql: orderSqlFrom, buildWhere } = require('../db');
const { QUEUE_STATUS } = require('../config/constants');

const JSON_COLS = ['song_snapshot_json', 'playback_json', 'reactions_json'];
const BOOL_COLS = ['approved'];
/** Document field → column, for refs and JSON roots used in filters. */
const FILTER_ALIASES = {
  room: 'room_id', song: 'song_id',
  songSnapshot: 'song_snapshot_json', playback: 'playback_json', reactions: 'reactions_json',
  reactionCount: 'reaction_count', scoreLabel: 'score_label', removedReason: 'removed_reason',
  approvedBy: 'approved_by', addedByGuestId: 'added_by_guest_id', addedByNickname: 'added_by_nickname',
};

const rowToDoc = (row) =>
  hydrate(row, { jsonCols: JSON_COLS, boolCols: BOOL_COLS, aliases: { room_id: 'room', song_id: 'song' } });

class QueueItem {
  constructor(data) { Object.assign(this, data); this.id = this.id || this._id; }

  toJSON() {
    return { ...this, displayLabel: this.displayLabel, isActive: this.isActive };
  }

  get displayLabel() { return `${this.singerName} — ${this.songSnapshot?.title}`; }
  get isActive() { return this.status === QUEUE_STATUS.PENDING || this.status === QUEUE_STATUS.PLAYING; }

  static pendingForRoom(roomId) {
    return new Query(QueueItem, async () => {
      const rows = await all(
        `SELECT * FROM queue_items WHERE room_id = ? AND status IN ('pending', 'playing') ORDER BY position ASC`,
        [roomId]
      );
      return rows.map((r) => new QueueItem(rowToDoc(r)));
    });
  }

  static async countDocuments(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    const row = await get(`SELECT COUNT(*) AS cnt FROM queue_items WHERE ${whereSql}`, params);
    return row ? Number(row.cnt) : 0;
  }

  static findById(id) {
    return new Query(QueueItem, async () => {
      const row = await get(`SELECT * FROM queue_items WHERE id = ?`, [id]);
      return row ? new QueueItem(rowToDoc(row)) : null;
    });
  }

  static findOne(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    return new Query(QueueItem, async (sort) => {
      const order = orderSqlFrom(sort, FILTER_ALIASES);
      const row = await get(`SELECT * FROM queue_items WHERE ${whereSql} ${order} LIMIT 1`, params);
      return row ? new QueueItem(rowToDoc(row)) : null;
    });
  }

  static find(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter, { aliases: FILTER_ALIASES });
    return new Query(QueueItem, async (sort, skip, limit) => {
      const order = orderSqlFrom(sort, FILTER_ALIASES) || 'ORDER BY position ASC';
      const limitSql = limit != null ? `LIMIT ${Number(limit)}` : '';
      const offsetSql = skip ? `OFFSET ${Number(skip)}` : '';
      const rows = await all(`SELECT * FROM queue_items WHERE ${whereSql} ${order} ${limitSql} ${offsetSql}`, params);
      return rows.map((r) => new QueueItem(rowToDoc(r)));
    });
  }

  static async nextPosition(roomId) {
    const row = await get(`SELECT position FROM queue_items WHERE room_id = ? ORDER BY position DESC LIMIT 1`, [roomId]);
    return row ? row.position + 1 : 0;
  }

  static async create(payload) {
    const id = payload._id || require('node:crypto').randomUUID();
    const now = new Date().toISOString();
    const f = {
      id, room_id: payload.room, room_code: payload.roomCode, song_id: payload.song,
      song_snapshot_json: JSON.stringify(payload.songSnapshot || {}),
      singer_name: payload.singerName, added_by_guest_id: payload.addedByGuestId,
      added_by_nickname: payload.addedByNickname, position: payload.position || 0,
      status: payload.status || QUEUE_STATUS.PENDING, approved: payload.approved !== undefined ? (payload.approved ? 1 : 0) : 1,
      approved_by: payload.approvedBy, playback_json: JSON.stringify(payload.playback || {}),
      score: payload.score, score_label: payload.scoreLabel,
      reactions_json: JSON.stringify(payload.reactions || []),
      reaction_count: payload.reactionCount || 0, removed_reason: payload.removedReason,
      created_at: now, updated_at: now,
    };
    const cols = Object.keys(f).join(', ');
    const ph = Object.values(f).map(() => '?').join(', ');
    await run(`INSERT INTO queue_items (${cols}) VALUES (${ph})`, Object.values(f));
    const row = await get(`SELECT * FROM queue_items WHERE id = ?`, [id]);
    return new QueueItem(rowToDoc(row));
  }

  /** Build SET fragments; supports $set (incl. dotted JSON paths) and $inc. */
  static buildSet(update) {
    const parts = [], params = [];
    const set = update.$set || {};
    const inc = update.$inc || {};
    for (const [k, v] of Object.entries(set)) {
      if (k.includes('.')) {
        const [root, ...rest] = k.split('.');
        const col = FILTER_ALIASES[root] || `${root}_json`;
        parts.push(`${col} = json_set(COALESCE(${col}, '{}'), '$.${rest.join('.')}', json(?))`);
        params.push(JSON.stringify(v instanceof Date ? v.toISOString() : v));
      } else {
        let col = k;
        if (col === '_id' || col === 'id') col = 'id';
        else if (FILTER_ALIASES[col]) col = FILTER_ALIASES[col];
        parts.push(`${col} = ?`);
        params.push(v instanceof Date ? v.toISOString() : (typeof v === 'boolean' ? (v ? 1 : 0) : v));
      }
    }
    for (const [k, v] of Object.entries(inc)) {
      const col = FILTER_ALIASES[k] || k;
      parts.push(`${col} = COALESCE(${col}, 0) + ?`);
      params.push(v);
    }
    return { parts, params };
  }

  static async updateMany(filter, update) {
    const { sql: whereSql, params: whereParams } = buildWhere(filter, { aliases: FILTER_ALIASES });
    const { parts, params } = QueueItem.buildSet(update);
    if (!parts.length) return { modifiedCount: 0 };
    params.push(...whereParams);
    const result = run(`UPDATE queue_items SET ${parts.join(', ')} WHERE ${whereSql}`, params);
    return { modifiedCount: result.changes || 0 };
  }

  static async updateOne(filter, update) {
    return QueueItem.updateMany(filter, update);
  }

  async save() {
    const now = new Date().toISOString();
    const f = {
      room_id: this.room, room_code: this.roomCode, song_id: this.song,
      song_snapshot_json: JSON.stringify(this.songSnapshot || {}),
      singer_name: this.singerName, added_by_guest_id: this.addedByGuestId,
      added_by_nickname: this.addedByNickname, position: this.position,
      status: this.status, approved: this.approved ? 1 : 0,
      approved_by: this.approvedBy, playback_json: JSON.stringify(this.playback || {}),
      score: this.score, score_label: this.scoreLabel,
      reactions_json: JSON.stringify(this.reactions || []),
      reaction_count: this.reactionCount || 0, removed_reason: this.removedReason,
      updated_at: now,
    };
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(f)) { parts.push(`${k} = ?`); vals.push(v); }
    vals.push(this.id || this._id);
    await run(`UPDATE queue_items SET ${parts.join(', ')} WHERE id = ?`, vals);
    return this;
  }

  markPlaying(overrides = {}) {
    this.status = QUEUE_STATUS.PLAYING;
    this.playback = {
      ...(this.playback?.toObject?.() ?? this.playback ?? {}),
      engine: this.songSnapshot?.engine || null,
      startedAt: new Date(),
      ...overrides,
    };
    return this.save();
  }

  async markPlayed({ score = null, scoreLabel = null } = {}) {
    this.status = QUEUE_STATUS.PLAYED;
    this.playback = { ...(this.playback || {}) };
    this.playback.endedAt = new Date();
    const started = this.playback.startedAt ? new Date(this.playback.startedAt) : null;
    if (started && !Number.isNaN(started.getTime())) {
      this.playback.playedSeconds = Math.round(
        (this.playback.endedAt.getTime() - started.getTime()) / 1000
      );
    }
    this.score = score;
    this.scoreLabel = scoreLabel;
    return this.save();
  }

  markSkipped(reason = 'host') {
    this.status = QUEUE_STATUS.SKIPPED;
    this.removedReason = reason;
    this.playback.endedAt = new Date();
    return this.save();
  }

  removeFromQueue(reason = 'host') {
    this.status = QUEUE_STATUS.REMOVED;
    this.removedReason = reason;
    return this.save();
  }

  toObject() { return this.toJSON(); }
}

module.exports = QueueItem;
