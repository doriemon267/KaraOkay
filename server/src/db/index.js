'use strict';

/**
 * SQLite DB layer for KaraoQueue (Phase 1: MongoDB replacement).
 *
 * Uses Node's built-in `node:sqlite` (DatabaseSync, synchronous) — zero native
 * dependencies on Node 22+. All public helpers are async-shaped so the model
 * facade can keep its existing `await` call sites unchanged.
 *
 * One database file, WAL mode for concurrent readers + a single writer.
 */

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { buildWhere, columnExpr, bind } = require('./filter');

let db = null;

/**
 * Open (or create) the SQLite database, run the schema, return the connection.
 * Safe to call multiple times — returns the same connection.
 */
const open = (dbPath) => {
  if (db) return db;

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA synchronous = NORMAL');

  const schema = require('./schema');
  schema(db);

  return db;
};

/** Close the connection. */
const close = () => {
  if (db) {
    db.close();
    db = null;
  }
};

/** Is the connection open? */
const isOpen = () => db !== null;

/** The raw connection (used by models). */
const getDb = () => {
  if (!db) throw new Error('Database not opened — call connectDB() first');
  return db;
};

/** Normalise JS values into bindable SQLite parameters. */
const norm = (params = []) =>
  params.map((p) => {
    if (p === undefined) return null;
    if (p instanceof Date) return p.toISOString();
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });

/** Run a statement, return { changes, lastInsertRowid }. */
const run = (sql, params = []) => getDb().prepare(sql).run(...norm(params));

/** Get a single row (plain object or undefined). */
const get = (sql, params = []) => getDb().prepare(sql).get(...norm(params));

/** Get all rows (array of plain objects). */
const all = (sql, params = []) => getDb().prepare(sql).all(...norm(params));

/** Execute fn inside a transaction (BEGIN IMMEDIATE … COMMIT / ROLLBACK). */
const transaction = (fn) => {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    d.exec('COMMIT');
    return result;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
};

/** Convert a SQLite row (already a plain object from node:sqlite) — JSON columns need parsing. */
const parseJson = (row, fields = []) => {
  if (!row) return row;
  const out = { ...row };
  for (const field of fields) {
    if (out[field] !== undefined && out[field] !== null) {
      try { out[field] = JSON.parse(out[field]); } catch { /* keep raw */ }
    }
  }
  return out;
};

/**
 * Chainable, thenable query wrapper — mimics Mongoose's Query enough that
 * `await Model.find(filter).sort(...).skip(...).limit(...).lean()` works.
 */
class Query {
  constructor(model, execute) {
    this.model = model;
    this.execute = execute;
    this._sort = null;
    this._skip = 0;
    this._limit = null;
    this._select = null;
  }
  sort(spec) {
    this._sort = spec;
    return this;
  }
  skip(n) {
    this._skip = n;
    return this;
  }
  limit(n) {
    this._limit = n;
    return this;
  }
  lean() {
    return this;
  }
  select(fields) {
    this._select = fields;
    return this;
  }
  async exec() {
    return this.execute(this._sort, this._skip, this._limit, this._select);
  }
  then(onFulfilled, onRejected) {
    return this.exec().then(onFulfilled, onRejected);
  }
  catch(onRejected) {
    return this.exec().then(undefined, onRejected);
  }
}

/** Stringify JSON columns before writing. */
const stringifyJson = (obj, fields = []) => {
  const out = { ...obj };
  for (const field of fields) {
    if (out[field] !== undefined && out[field] !== null) {
      out[field] = JSON.stringify(out[field]);
    }
  }
  return out;
};

/** snake_case → camelCase property name. */
const camel = (s) => String(s).replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

/** camelCase → snake_case column name. */
const snake = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/**
 * Turns a raw SQLite row into the camelCase document shape the rest of the app
 * expects (Mongoose parity): JSON columns parsed, 0/1 flags back to booleans,
 * and `_id` aliased to `id`.
 */
const hydrate = (row, { jsonCols = [], boolCols = [], aliases = {} } = {}) => {
  if (!row) return null;
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    let val = value;
    if (jsonCols.includes(key) && typeof val === 'string') {
      try { val = JSON.parse(val); } catch { /* keep raw */ }
    }
    if (boolCols.includes(key)) val = Boolean(val);
    const base = key.endsWith('_json') ? key.slice(0, -'_json'.length) : key;
    out[aliases[key] || camel(base)] = val;
  }
  if (out.id !== undefined) out._id = out.id;
  return out;
};

/** Mongo sort spec → SQL ORDER BY, mapping camelCase fields to columns. */
const orderSql = (spec, aliases = {}) => {
  if (!spec || typeof spec !== 'object') return '';
  const parts = [];
  for (const [field, dir] of Object.entries(spec)) {
    const col = aliases[field] || snake(field);
    parts.push(`${col} ${dir === -1 ? 'DESC' : 'ASC'}`);
  }
  return parts.length ? `ORDER BY ${parts.join(', ')}` : '';
};

module.exports = { open, close, isOpen, getDb, run, get, all, transaction, parseJson, stringifyJson, Query, camel, snake, hydrate, orderSql, buildWhere, columnExpr, bind };
