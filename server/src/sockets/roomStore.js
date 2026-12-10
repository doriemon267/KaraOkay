'use strict';

/**
 * In-memory presence store. A karaoke box is a single process, so a Map is
 * faster and simpler than a shared cache; the interface is intentionally
 * async-shaped so a Redis implementation can drop in when the app scales out.
 */

/** socketId → { joinCode, guestId, nickname, side, connectedAt } */
const sessions = new Map();
/** joinCode → Set<socketId> */
const roomIndex = new Map();
/** `${socketId}:${action}` → lastAt — cheap rate limiting for reactions/controls */
const throttleMap = new Map();

const track = (socketId, meta) => {
  const session = { ...meta, connectedAt: Date.now() };
  sessions.set(socketId, session);

  if (!roomIndex.has(meta.joinCode)) roomIndex.set(meta.joinCode, new Set());
  roomIndex.get(meta.joinCode).add(socketId);

  return session;
};

const get = (socketId) => sessions.get(socketId) || null;

const drop = (socketId) => {
  const session = sessions.get(socketId);
  if (!session) return null;

  sessions.delete(socketId);
  const set = roomIndex.get(session.joinCode);
  if (set) {
    set.delete(socketId);
    if (set.size === 0) roomIndex.delete(session.joinCode);
  }
  return session;
};

/** Every socket currently attached to a room code. */
const socketsInRoom = (joinCode) => Array.from(roomIndex.get(joinCode) || []);

/** Just the TV screens — used when a guest action must update one display. */
const hostsInRoom = (joinCode) =>
  socketsInRoom(joinCode).filter((id) => sessions.get(id)?.side === 'host');

const guestsInRoom = (joinCode) =>
  socketsInRoom(joinCode).filter((id) => sessions.get(id)?.side === 'remote');

const roomSize = (joinCode) => (roomIndex.get(joinCode) || new Set()).size;

/**
 * Returns true when the action is allowed, false when it is inside the cooldown
 * window. Guests spamming applause should not fan out 200 broadcasts.
 */
const allowAction = (key, cooldownMs) => {
  const now = Date.now();
  const last = throttleMap.get(key) || 0;
  if (now - last < cooldownMs) return false;
  throttleMap.set(key, now);
  return true;
};

/** Periodic hygiene so a long party does not leak throttle entries. */
const pruneThrottle = (maxAgeMs = 60 * 1000) => {
  const cutoff = Date.now() - maxAgeMs;
  for (const [key, at] of throttleMap) {
    if (at < cutoff) throttleMap.delete(key);
  }
};

const stats = () => ({
  sessions: sessions.size,
  rooms: roomIndex.size,
  throttled: throttleMap.size,
});

module.exports = {
  track,
  get,
  drop,
  socketsInRoom,
  hostsInRoom,
  guestsInRoom,
  roomSize,
  allowAction,
  pruneThrottle,
  stats,
};
