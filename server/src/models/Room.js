'use strict';

/**
 * Room model — SQLite facade (Phase 1: MongoDB replacement).
 * Same API as the Mongoose version, backed by SQLite.
 * Nested documents (guests, queue, history, settings, nowPlaying) are JSON columns.
 */

const { run, get, all, Query, hydrate, orderSql: orderSqlFrom, buildWhere } = require('../db');
const { ROOM_STATUS } = require('../config/constants');

const JSON_COLS = ['guests_json', 'settings_json', 'queue_json', 'history_json', 'now_playing_json'];
const BOOL_COLS = ['is_public'];

const rowToDoc = (row) => hydrate(row, { jsonCols: JSON_COLS, boolCols: BOOL_COLS });

class Room {
  constructor(data) { Object.assign(this, data); this.id = this.id || this._id; }

  toJSON() {
    const { hostToken, pinHash, ...rest } = this;
    return { ...rest, guestCount: this.guestCount, queueLength: this.queueLength, isJoinable: this.isJoinable };
  }
  toObject() { return this.toJSON(); }

  get guestCount() { return (this.guests || []).filter((g) => g.isOnline).length; }
  get queueLength() { return (this.queue || []).filter((q) => q.status === 'pending' || q.status === 'playing').length; }
  get isJoinable() { return this.status === ROOM_STATUS.OPEN; }

  static codeExists(joinCode) {
    const row = get(`SELECT 1 AS c FROM rooms WHERE join_code = ? LIMIT 1`, [String(joinCode).toUpperCase()]);
    return Boolean(row);
  }

  static findOpenByCode(code) {
    return new Query(Room, async () => {
      const row = await get(
        `SELECT * FROM rooms WHERE join_code = ? AND status IN ('open', 'locked') LIMIT 1`,
        [String(code).trim().toUpperCase()]
      );
      return row ? new Room(rowToDoc(row)) : null;
    });
  }

  static find(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter);
    return new Query(Room, async (sort, skip, limit) => {
      const order = orderSqlFrom(sort) || 'ORDER BY last_activity_at DESC';
      const limitSql = limit != null ? `LIMIT ${Number(limit)}` : '';
      const offsetSql = skip ? `OFFSET ${Number(skip)}` : '';
      const rows = await all(`SELECT * FROM rooms WHERE ${whereSql} ${order} ${limitSql} ${offsetSql}`, params);
      return rows.map((r) => new Room(rowToDoc(r)));
    });
  }
  static findOne(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter);
    return new Query(Room, async () => {
      const row = await get(`SELECT * FROM rooms WHERE ${whereSql} LIMIT 1`, params);
      return row ? new Room(rowToDoc(row)) : null;
    });
  }

  static async create(payload) {
    const id = payload._id || require('node:crypto').randomUUID();
    const now = new Date().toISOString();
    const expiresAt = payload.expiresAt || new Date(Date.now() + 360 * 60 * 1000).toISOString();
    const f = {
      id, join_code: payload.joinCode, name: payload.name || 'Karaoke Night',
      status: payload.status || ROOM_STATUS.OPEN, host_token: payload.hostToken,
      host_name: payload.hostName || 'Host', guests_json: JSON.stringify(payload.guests || []),
      settings_json: JSON.stringify(payload.settings || {}), queue_json: JSON.stringify(payload.queue || []),
      queue_revision: payload.queueRevision || 0, history_json: JSON.stringify(payload.history || []),
      now_playing_json: JSON.stringify(payload.nowPlaying || {}),
      connection_count: payload.connectionCount || 0,
      last_activity_at: now, closed_at: payload.closedAt, expires_at: expiresAt,
      is_public: payload.isPublic ? 1 : 0, pin_hash: payload.pinHash,
      created_at: now, updated_at: now,
    };
    const cols = Object.keys(f).join(', ');
    const ph = Object.values(f).map(() => '?').join(', ');
    await run(`INSERT INTO rooms (${cols}) VALUES (${ph})`, Object.values(f));
    const row = await get(`SELECT * FROM rooms WHERE id = ?`, [id]);
    return new Room(rowToDoc(row));
  }

  static async updateMany(filter, update) {
    const { sql: whereSql, params: whereParams } = buildWhere(filter);
    const setParts = [], setParams = [];
    const u = update.$set || update;
    for (const [k, v] of Object.entries(u)) {
      let col = k, val = v;
      if (['guests', 'settings', 'queue', 'history', 'nowPlaying'].includes(k)) { col = `${k}_json`; val = JSON.stringify(v); }
      setParts.push(`${col} = ?`); setParams.push(val);
    }
    setParams.push(...whereParams);
    const result = run(`UPDATE rooms SET ${setParts.join(', ')} WHERE ${whereSql}`, setParams);
    return { modifiedCount: result.changes || 0 };
  }

  async save() {
    const now = new Date().toISOString();
    const f = {
      join_code: this.joinCode, name: this.name, status: this.status,
      host_token: this.hostToken, host_name: this.hostName,
      guests_json: JSON.stringify(this.guests || []),
      settings_json: JSON.stringify(this.settings || {}),
      queue_json: JSON.stringify(this.queue || []),
      queue_revision: this.queueRevision || 0,
      history_json: JSON.stringify(this.history || []),
      now_playing_json: JSON.stringify(this.nowPlaying || {}),
      connection_count: this.connectionCount || 0,
      last_activity_at: now, closed_at: this.closedAt, expires_at: this.expiresAt,
      is_public: this.isPublic ? 1 : 0, pin_hash: this.pinHash,
      updated_at: now,
    };
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(f)) { parts.push(`${k} = ?`); vals.push(v); }
    vals.push(this.id || this._id);
    await run(`UPDATE rooms SET ${parts.join(', ')} WHERE id = ?`, vals);
    return this;
  }

  toPublicJSON() {
    const np = this.nowPlaying || {};
    return {
      id: this.id || this._id, joinCode: this.joinCode, name: this.name, status: this.status,
      hostName: this.hostName,
      guestCount: (this.guests || []).filter((g) => g.isOnline).length,
      queueLength: (this.queue || []).filter((q) => q.status === 'pending' || q.status === 'playing').length,
      queueRevision: this.queueRevision,
      settings: {
        allowGuestQueue: this.settings?.allowGuestQueue, requireApproval: this.settings?.requireApproval,
        maxQueuePerGuest: this.settings?.maxQueuePerGuest, allowYouTubeSearch: this.settings?.allowYouTubeSearch,
        allowGuestControls: this.settings?.allowGuestControls, autoAdvance: this.settings?.autoAdvance,
        theme: this.settings?.theme, reactionCooldownMs: this.settings?.reactionCooldownMs,
      },
      nowPlaying: {
        songId: np.songId || null, queueItemId: np.queueItemId || null, engine: np.engine || null,
        status: np.status || 'idle', positionSec: np.positionSec || 0,
        transpose: np.transpose ?? 0, tempo: np.tempo ?? 1, melodyGuideOn: np.melodyGuideOn ?? true,
        masterVolume: np.masterVolume ?? 1,
      },
      guests: (this.guests || []).filter((g) => g.isOnline).map((g) => ({
        guestId: g.guestId, nickname: g.nickname, avatar: g.avatar, role: g.role,
      })),
      createdAt: this.createdAt, lastActivityAt: this.lastActivityAt,
    };
  }

  findGuest(guestId) { return (this.guests || []).find((g) => g.guestId === guestId) || null; }

  findGuestBySocket(socketId) { return (this.guests || []).find((g) => g.socketId === socketId) || null; }

  touch() { this.lastActivityAt = new Date(); return this; }

  orderedQueue() {
    return [...(this.queue || [])]
      .filter((q) => q.status === 'pending' || q.status === 'playing')
      .sort((a, b) => a.position - b.position);
  }

  reorderQueue(queueItemId, newPosition) {
    const ordered = this.orderedQueue().filter((q) => String(q.queueItemId) !== String(queueItemId));
    const target = this.queue.find((q) => String(q.queueItemId) === String(queueItemId));
    if (!target) return false;
    const clamped = Math.max(0, Math.min(newPosition, ordered.length));
    ordered.splice(clamped, 0, target);
    ordered.forEach((q, i) => { q.position = i; });
    this.queueRevision += 1;
    return true;
  }
}

module.exports = Room;
