'use strict';

/**
 * Room state cache.
 *
 * Socket handlers mutate rooms far more often than a party would survive a
 * find-and-save round trip per keystroke, but the queue is also the one thing
 * that must never be wrong. The compromise: a short-lived cache so a burst of
 * reaction/control frames does not hit Mongo, while every *write* still goes
 * through the database first and only then updates the cache.
 *
 * Scale-out note: swap this Map for Redis when more than one server process
 * serves the same room. The interface (`get`/`set`/`bump`/`drop`) is already
 * async-shaped so that swap needs no handler changes.
 */

const TTL_MS = 5000;

/** joinCode → { room, expiresAt } */
const cache = new Map();

const get = (joinCode) => {
  const entry = cache.get(joinCode);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(joinCode);
    return null;
  }
  return entry.room;
};

const set = (joinCode, room) => {
  cache.set(joinCode, { room, expiresAt: Date.now() + TTL_MS });
  return room;
};

const drop = (joinCode) => cache.delete(joinCode);

/**
 * Loads a room through the cache. `requireHostToken` decides whether the
 * hostToken field is selected — it is normally excluded, and only the
 * host-authorised handlers need it.
 */
const load = async (joinCode, { requireHostToken = false } = {}) => {
  const code = String(joinCode || '').trim().toUpperCase();
  const cached = get(code);
  if (cached && !requireHostToken) return cached;

  const Room = require('../models/Room');
  const query = Room.findOne({
    joinCode: code,
    status: { $in: ['open', 'locked'] },
  });
  if (requireHostToken) query.select('+hostToken');

  const room = await query;
  if (room && !requireHostToken) set(code, room);
  return room;
};

/** Invalidate after a write so the next read sees the persisted state. */
const invalidate = (joinCode) => {
  if (joinCode) drop(String(joinCode).trim().toUpperCase());
};

/** Called by the idle sweeper — a closed room must not linger in cache. */
const sweep = () => {
  const now = Date.now();
  for (const [code, entry] of cache) {
    if (now > entry.expiresAt) cache.delete(code);
  }
};

module.exports = { get, set, drop, load, invalidate, sweep, TTL_MS };
