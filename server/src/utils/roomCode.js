'use strict';

const { customAlphabet } = require('nanoid');
const { ROOM_CODE_ALPHABET } = require('../config/constants');

/**
 * Random room code built from an alphabet with no 0/O/1/I/L, so a guest reading
 * it off a TV across the room cannot create an ambiguous code.
 */
const generateRoomCode = (length = 6) => {
  const alphabet = ROOM_CODE_ALPHABET;
  return customAlphabet(alphabet, length)();
};

/** Short, stable id for guest sessions / socket connections. */
const generateGuestId = () => customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 12)();

/**
 * Reserved codes that must never be handed to a room — they collide with
 * route segments or would be confusing on screen.
 */
const RESERVED_CODES = new Set(['HOST', 'REMOTE', 'ADMIN', 'JOIN', 'NULL', 'TEST', 'ROOM']);

const isReservedCode = (code) => RESERVED_CODES.has(String(code || '').toUpperCase());

/**
 * Try up to `attempts` times to find a code that `existsFn` reports as free.
 * Returns null when the space is saturated, so the caller can decide the error.
 */
const generateUniqueRoomCode = async (existsFn, { length = 6, attempts = 12 } = {}) => {
  if (typeof existsFn !== 'function') {
    throw new TypeError('generateUniqueRoomCode requires a checker function');
  }

  for (let i = 0; i < attempts; i += 1) {
    const code = generateRoomCode(length);
    if (isReservedCode(code)) continue;
    // Called as a plain function, never as `obj.method()` — the caller may pass
    // a bound static, and its `this` must survive the hand-off.
    // eslint-disable-next-line no-await-in-loop
    const taken = await existsFn(code);
    if (!taken) return code;
  }
  return null;
};

module.exports = {
  generateRoomCode,
  generateGuestId,
  generateUniqueRoomCode,
  isReservedCode,
  RESERVED_CODES,
};
