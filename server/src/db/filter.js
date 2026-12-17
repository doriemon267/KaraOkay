'use strict';

/**
 * Converts Mongo-style query filters (the subset KaraoQueue actually uses)
 * into SQLite WHERE clauses, mapping camelCase document fields to snake_case
 * columns and dotted paths into JSON columns.
 *
 * Supported:
 *   { field: value }                 → column = ?
 *   { field: /re/i }                 → column LIKE '%…%' COLLATE NOCASE
 *   { field: { $in: [...] } }        → column IN (?, …)
 *   { field: { $ne: value } }        → column <> ?
 *   { field: { $lt: value } }        → column < ?
 *   { field: { $type: 'string' } }   → column IS NOT NULL AND column <> ''
 *   { $or: [ … ] }                   → ( … OR … )
 *   { 'json.path': value }           → json_extract(<root>_json, '$.path') = ?
 *
 * Dates are bound as ISO strings (the storage format) and booleans as 0/1.
 */

const snake = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const escapeLike = (s) => String(s).replace(/[%_\\]/g, '\\$&');

const bind = (value) => {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
};

/** Resolve a filter key to a SQL expression. */
const columnExpr = (key, aliases = {}) => {
  if (key === '_id' || key === 'id') return 'id';
  if (aliases[key]) return aliases[key];
  const parts = String(key).split('.');
  if (parts.length > 1) {
    const root = snake(parts[0]);
    return `json_extract(${root}_json, '$.${parts.slice(1).join('.')}')`;
  }
  return snake(key);
};

const buildWhere = (filter, { aliases = {} } = {}) => {
  if (!filter || typeof filter !== 'object') return { sql: '1=1', params: [] };

  const conditions = [];
  const params = [];

  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or' || key === '$and') {
      if (!Array.isArray(value)) continue;
      const parts = value.map((sub) => {
        const { sql, params: p } = buildWhere(sub, { aliases });
        params.push(...p);
        return `(${sql})`;
      });
      conditions.push(parts.join(key === '$or' ? ' OR ' : ' AND '));
      continue;
    }

    const col = columnExpr(key, aliases);

    if (value instanceof RegExp) {
      const src = value.source.replace(/^\^/, '').replace(/\$$/, '');
      conditions.push(`${col} LIKE ? ESCAPE '\\'${value.ignoreCase ? ' COLLATE NOCASE' : ''}`);
      params.push(`%${escapeLike(src)}%`);
      continue;
    }

    if (value && typeof value === 'object' && !(value instanceof RegExp) && !Array.isArray(value)) {
      const ops = Object.keys(value);
      if (ops.length === 1 && ops[0].startsWith('$')) {
        const op = ops[0];
        const val = value[op];
        if (op === '$in') {
          if (!Array.isArray(val) || val.length === 0) conditions.push('1=0');
          else {
            conditions.push(`${col} IN (${val.map(() => '?').join(',')})`);
            params.push(...val.map(bind));
          }
        } else if (op === '$ne') {
          if (val === null) conditions.push(`${col} IS NOT NULL`);
          else { conditions.push(`${col} <> ?`); params.push(bind(val)); }
        } else if (op === '$eq' || op === '$equals') {
          if (val === null) conditions.push(`${col} IS NULL`);
          else { conditions.push(`${col} = ?`); params.push(bind(val)); }
        } else if (op === '$lt') {
          conditions.push(`${col} < ?`);
          params.push(bind(val));
        } else if (op === '$lte') {
          conditions.push(`${col} <= ?`);
          params.push(bind(val));
        } else if (op === '$gt') {
          conditions.push(`${col} > ?`);
          params.push(bind(val));
        } else if (op === '$type' && val === 'string') {
          conditions.push(`${col} IS NOT NULL AND ${col} <> ''`);
        } else {
          conditions.push(`${col} = ?`);
          params.push(bind(val));
        }
        continue;
      }
    }

    conditions.push(`${col} = ?`);
    params.push(bind(value));
  }

  return { sql: conditions.length ? conditions.join(' AND ') : '1=1', params };
};

module.exports = { buildWhere, columnExpr, bind };
