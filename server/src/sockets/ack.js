'use strict';

/**
 * Ack helper + error codes for the socket layer.
 *
 * Every client→server event is answered through an ack callback, exactly like
 * the REST layer answers with a JSON envelope. One shape on both transports
 * means the client never has to guess how a failure arrives.
 */

const ERR = Object.freeze({
  NOT_IN_ROOM: 'NOT_IN_ROOM',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_LOCKED: 'ROOM_LOCKED',
  ROOM_CLOSED: 'ROOM_CLOSED',
  HOST_ONLY: 'HOST_ONLY',
  GUEST_ONLY: 'GUEST_ONLY',
  QUEUE_DISABLED: 'QUEUE_DISABLED',
  QUEUE_FULL: 'QUEUE_FULL',
  GUEST_LIMIT: 'GUEST_LIMIT',
  SONG_NOT_FOUND: 'SONG_NOT_FOUND',
  SONG_NOT_PLAYABLE: 'SONG_NOT_PLAYABLE',
  ALREADY_PLAYING: 'ALREADY_PLAYING',
  NOTHING_PLAYING: 'NOTHING_PLAYING',
  NOTHING_QUEUED: 'NOTHING_QUEUED',
  ITEM_NOT_FOUND: 'ITEM_NOT_FOUND',
  ALREADY_QUEUED: 'ALREADY_QUEUED',
  BAD_ARGUMENT: 'BAD_ARGUMENT',
  CONTROLS_DISABLED: 'CONTROLS_DISABLED',
  THROTTLED: 'THROTTLED',
  INTERNAL: 'INTERNAL',
});

/** Success ack. */
const ok = (ack, data = {}) => {
  if (typeof ack === 'function') ack({ ok: true, ...data });
};

/**
 * Failure ack. The error object matches the REST envelope's `error` block, so
 * `http.js`'s normaliser and the socket error handler can share one code path.
 */
const fail = (ack, code, message, details) => {
  if (typeof ack !== 'function') return;
  ack({ ok: false, code, error: message, ...(details ? { details } : {}) });
};

/**
 * Wraps a handler so a thrown error becomes a `fail()` ack instead of an
 * unhandled rejection that silently leaves a guest staring at a dead button.
 */
const guard = (handler, { label = 'handler' } = {}) => async (socket, ...args) => {
  // The ack, when the client sent one, is always the last argument.
  const ack = typeof args[args.length - 1] === 'function' ? args.pop() : undefined;

  try {
    await handler(socket, { ack, args });
  } catch (err) {
    console.error(`[socket] ${label} failed:`, err);
    fail(ack, err.code || ERR.INTERNAL, err.message || 'Something went wrong');
  }
};

/** Throws a coded error the guard above turns into a clean ack. */
const socketError = (code, message) => {
  const err = new Error(message);
  err.code = code;
  return err;
};

module.exports = { ERR, ok, fail, guard, socketError };