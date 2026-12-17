'use strict';

/**
 * SoundFont model — SQLite facade (Phase 1: MongoDB replacement).
 * Same API as the Mongoose version, backed by SQLite.
 */

const { run, get, all, Query, hydrate, orderSql: orderSqlFrom, buildWhere, snake } = require('../db');

const BOOL_COLS = ['is_default', 'is_active'];

const rowToDoc = (row) => hydrate(row, { boolCols: BOOL_COLS });

class SoundFont {
  constructor(data) { Object.assign(this, data); this.id = this.id || this._id; }

  toJSON() { return { ...this }; }
  toObject() { return this.toJSON(); }

  static find(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter);
    return new Query(SoundFont, async (sort, skip, limit) => {
      const order = orderSqlFrom(sort) || 'ORDER BY is_default DESC, created_at DESC';
      const limitSql = limit != null ? `LIMIT ${Number(limit)}` : '';
      const offsetSql = skip ? `OFFSET ${Number(skip)}` : '';
      const rows = await all(`SELECT * FROM soundfonts WHERE ${whereSql} ${order} ${limitSql} ${offsetSql}`, params);
      return rows.map((r) => new SoundFont(rowToDoc(r)));
    });
  }

  static findById(id) {
    return new Query(SoundFont, async () => {
      const row = await get(`SELECT * FROM soundfonts WHERE id = ?`, [id]);
      return row ? new SoundFont(rowToDoc(row)) : null;
    });
  }

  static findOne(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter);
    return new Query(SoundFont, async () => {
      const row = await get(`SELECT * FROM soundfonts WHERE ${whereSql} LIMIT 1`, params);
      return row ? new SoundFont(rowToDoc(row)) : null;
    });
  }

  static async create(payload) {
    const id = payload._id || require('node:crypto').randomUUID();
    const now = new Date().toISOString();
    const f = {
      id, name: payload.name, slug: payload.slug, description: payload.description,
      url: payload.url, original_name: payload.originalName, file_size: payload.fileSize,
      format: payload.format || 'sf2', checksum: payload.checksum,
      sound_engine: payload.soundEngine, bank_name: payload.bankName, rom_name: payload.romName,
      preset_count: payload.presetCount, instrument_count: payload.instrumentCount,
      is_default: payload.isDefault ? 1 : 0, is_active: payload.isActive !== undefined ? (payload.isActive ? 1 : 0) : 1,
      uploaded_by: payload.uploadedBy || 'system', notes: payload.notes,
      created_at: now, updated_at: now,
    };
    const cols = Object.keys(f).join(', ');
    const ph = Object.values(f).map(() => '?').join(', ');
    await run(`INSERT INTO soundfonts (${cols}) VALUES (${ph})`, Object.values(f));
    const row = await get(`SELECT * FROM soundfonts WHERE id = ?`, [id]);
    return new SoundFont(rowToDoc(row));
  }

  static async findByIdAndUpdate(id, updates, opts = {}) {
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(updates)) {
      if (k === '_id' || k === 'id') continue;
      const col = snake(k);
      let val = v;
      if (col === 'is_default' || col === 'is_active') val = v ? 1 : 0;
      if (val instanceof Date) val = val.toISOString();
      parts.push(`${col} = ?`); vals.push(val);
    }
    parts.push('updated_at = ?'); vals.push(new Date().toISOString(), id);
    await run(`UPDATE soundfonts SET ${parts.join(', ')} WHERE id = ?`, vals);
    if (opts.new !== false) {
      const row = await get(`SELECT * FROM soundfonts WHERE id = ?`, [id]);
      return row ? new SoundFont(rowToDoc(row)) : null;
    }
    return null;
  }

  static async setDefault(id) {
    const target = await get(`SELECT * FROM soundfonts WHERE id = ?`, [id]);
    if (!target) return null;
    await run(`UPDATE soundfonts SET is_default = 0, updated_at = ? WHERE is_default = 1`, [new Date().toISOString()]);
    await run(`UPDATE soundfonts SET is_default = 1, updated_at = ? WHERE id = ?`, [new Date().toISOString(), id]);
    const row = await get(`SELECT * FROM soundfonts WHERE id = ?`, [id]);
    return new SoundFont(rowToDoc(row));
  }

  static async getDefault() {
    const row = await get(`SELECT * FROM soundfonts WHERE is_default = 1 AND is_active = 1 ORDER BY created_at DESC LIMIT 1`);
    return row ? new SoundFont(rowToDoc(row)) : null;
  }

  static async countDocuments(filter = {}) {
    const { sql: whereSql, params } = buildWhere(filter);
    const row = await get(`SELECT COUNT(*) AS cnt FROM soundfonts WHERE ${whereSql}`, params);
    return row ? Number(row.cnt) : 0;
  }

  async save() {
    const now = new Date().toISOString();
    const f = {
      name: this.name, slug: this.slug, description: this.description, url: this.url,
      original_name: this.originalName, file_size: this.fileSize, format: this.format,
      checksum: this.checksum, sound_engine: this.soundEngine, bank_name: this.bankName,
      rom_name: this.romName, preset_count: this.presetCount, instrument_count: this.instrumentCount,
      is_default: this.isDefault ? 1 : 0, is_active: this.isActive ? 1 : 0,
      uploaded_by: this.uploadedBy, notes: this.notes, updated_at: now,
    };
    const parts = [], vals = [];
    for (const [k, v] of Object.entries(f)) { parts.push(`${k} = ?`); vals.push(v); }
    vals.push(this.id || this._id);
    await run(`UPDATE soundfonts SET ${parts.join(', ')} WHERE id = ?`, vals);
    return this;
  }
}

module.exports = SoundFont;
