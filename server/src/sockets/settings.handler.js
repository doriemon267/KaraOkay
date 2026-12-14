'use strict';

/**
 * Host-only room controls over the socket: settings and the lock toggle.
 *
 * These mirror the REST endpoints deliberately — a host mid-party should not
 * have to leave the stage screen to flip "approve songs" — but the authority
 * check is identical, and it is the stored hostToken that decides, never the
 * namespace the socket happened to open.
 */

const Room = require('../models/Room');
const { ROOM_STATUS } = require('../config/constants');
const { SERVER_EVENTS, channels } = require('./events');
const roomCache = require('./roomCache');
const { sessionFor, buildSnapshot, ioOf, broadcastToRoom, broadcastGuests } = require('./rooms.handler');
const { ERR, ok, socketError, guard } = require('./ack');

const EDITABLE = [
  'allowGuestQueue',
  'requireApproval',
  'maxQueuePerGuest',
  'allowYouTubeSearch',
  'allowGuestControls',
  'autoAdvance',
  'gapBetweenSongsSec',
  'reactionCooldownMs',
  'theme',
];

/** Shared host assertion: session side + a re-verified stored token. */
const assertHost = async (socket, { requireToken = false, token = null } = {}) => {
  const session = sessionFor(socket);
  if (!session) throw socketError(ERR.NOT_IN_ROOM, 'Join a room first');
  if (!session.isHost) throw socketError(ERR.HOST_ONLY, 'Only the host can change this');

  // The token check is repeated here even though room:join already proved it —
  // a socket that joined as a guest cannot promote itself, and a host session
  // is re-verified so it cannot outlive a token rotation.
  if (requireToken) {
    const room = await Room.findOne({ joinCode: session.joinCode }).select('+hostToken');
    if (!room || !token || room.hostToken !== String(token)) {
      throw socketError(ERR.HOST_ONLY, 'Host token is no longer valid');
    }
    return { session, room };
  }

  const room = await roomCache.load(session.joinCode, { requireHostToken: true });
  if (!room) throw socketError(ERR.ROOM_NOT_FOUND, 'Room no longer exists');
  return { session, room };
};

const handleSettingsUpdate = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    // Ensure payload.hostToken exists to prevent "Cannot read properties of undefined (reading 'hostToken')"
    const hostToken = payload?.hostToken;
    const { session, room } = await assertHost(socket, {
      requireToken: Boolean(hostToken),
      token: hostToken,
    });

    const applied = {};
    EDITABLE.forEach((key) => {
      if (payload.settings?.[key] === undefined) return;
      room.settings[key] = payload.settings[key];
      applied[key] = payload.settings[key];
    });

    if (payload.name !== undefined) room.name = String(payload.name).slice(0, 80);
    if (!Object.keys(applied).length && payload.name === undefined) {
      throw socketError(ERR.BAD_ARGUMENT, 'No editable setting was provided');
    }

    room.touch();
    await room.save();
    roomCache.invalidate(room.joinCode);

    const snapshot = await buildSnapshot(room.joinCode);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.ROOM_STATE, {
      ...snapshot,
      reason: 'settings',
      by: session.nickname || null,
    });

    // Locking or unlocking changes who may join, so presence is re-broadcast.
    await broadcastGuests(ioOf(socket), room.joinCode);
    ok(ack, { settings: snapshot.room.settings, name: snapshot.room.name });
  },
  { label: 'room:settings' }
);

const handleLockToggle = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    // Ensure payload.hostToken exists to prevent "Cannot read properties of undefined (reading 'hostToken')"
    const hostToken = payload?.hostToken;
    const { session, room } = await assertHost(socket, {
      requireToken: Boolean(hostToken),
      token: hostToken,
    });

    // `locked: undefined` means "flip it" — the button does not have to know state.
    const locked = payload.locked === undefined ? room.status === ROOM_STATUS.OPEN : Boolean(payload.locked);
    room.status = locked ? ROOM_STATUS.LOCKED : ROOM_STATUS.OPEN;
    room.touch();
    await room.save();
    roomCache.invalidate(room.joinCode);

    const event = locked ? SERVER_EVENTS.ROOM_LOCKED : SERVER_EVENTS.NOTICE;
    const frame =
      locked
        ? { locked: true, by: session.nickname || 'host' }
        : { level: 'info', message: 'The host unlocked the room', locked: false };

    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, event, frame);

    const snapshot = await buildSnapshot(room.joinCode);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.ROOM_STATE, {
      ...snapshot,
      reason: 'lock',
    });

    ok(ack, { status: room.status, locked });
  },
  { label: 'room:lock' }
);

module.exports = { handleSettingsUpdate, handleLockToggle, assertHost, EDITABLE };
