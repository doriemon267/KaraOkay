'use strict';

/**
 * Room lifecycle: join, leave, presence, and the broadcast helpers every other
 * handler uses.
 */

const Room = require('../models/Room');
const { ROOM_STATUS } = require('../config/constants');
const env = require('../config/env');
const { CLIENT_EVENTS, SERVER_EVENTS, channels } = require('./events');
const roomStore = require('./roomStore');
const roomCache = require('./roomCache');
const { serializeRoomState, serializeGuest } = require('./serializers');
const { ERR, ok, fail, socketError, guard } = require('./ack');

/** The session a socket holds once it has joined a room. */
const sessionFor = (socket) => roomStore.get(socket.id);

/**
 * Loads the room + queue and returns the full snapshot. Every broadcast path
 * funnels through here so what the TV and the phones see is byte-identical.
 */
const buildSnapshot = async (joinCode, { includeHistory = false } = {}) => {
  const room = await roomCache.load(joinCode);
  if (!room) return null;

  const QueueItem = require('../models/QueueItem');
  const items = await QueueItem.pendingForRoom(room._id);
  return serializeRoomState(room, { queue: items, includeHistory });
};

/**
 * Broadcast to every surface in the room: the TV on `/host` and the phones on
 * `/remote`.
 *
 * Socket.IO rooms are namespace-scoped: every namespace owns its own adapter
 * and its own set of rooms (each Namespace runs `_initAdapter` on creation).
 * `io.to(channel)` — and `ioOf(socket)` is the `Server` instance, whose
 * `to()` delegates to `this.sockets`, i.e. the default namespace `/` — only
 * reaches sockets that joined that channel on `/`. No screen ever does:
 * every screen joins `room:<code>` on `/host` or `/remote`. So every broadcast
 * through `io.to(channel)` was a silent no-op: the write reached Mongo, the
 * ack answered `ok: true`, and every screen stayed stale until it re-joined
 * and got the snapshot from the join ack — the "refresh to see the queue"
 * bug. `BroadcastOperator.emit()` never throws, so nothing surfaced in logs.
 *
 * Emitting on both namespaces with the same channel string reaches every
 * socket that joined `room:<code>`, on either screen. `io.of(nsp)` is safe to
 * call here: `registerRoomSocket` creates both namespaces at startup, and an
 * absent namespace simply has no listeners.
 *
 * The member-count line is the verification tripwire for this exact class of
 * bug: if the host socket is in the channel, the host count is >= 1 at emit
 * time.
 */
const broadcastToRoom = (io, channel, event, payload) => {
  const hosts = io.of('/host').adapter.rooms.get(channel)?.size ?? 0;
  const remotes = io.of('/remote').adapter.rooms.get(channel)?.size ?? 0;
  console.log(
    '[socket] broadcast %s -> %s: %d host socket(s), %d remote socket(s)',
    event,
    channel,
    hosts,
    remotes,
  );
  io.of('/host').to(channel).emit(event, payload);
  io.of('/remote').to(channel).emit(event, payload);
};

/** Emits the snapshot to the whole room (TV + every phone). */
const broadcastState = async (io, joinCode, extra = {}) => {
  const snapshot = await buildSnapshot(joinCode);
  if (!snapshot) return null;
  broadcastToRoom(io, channels(joinCode).room, SERVER_EVENTS.ROOM_STATE, {
    ...snapshot,
    ...extra,
  });
  return snapshot;
};

/** Emits just the queue — what a reorder or a removal actually changes. */
const broadcastQueue = async (io, joinCode, { reason = 'updated' } = {}) => {
  const snapshot = await buildSnapshot(joinCode);
  if (!snapshot) return null;
  broadcastToRoom(io, channels(joinCode).room, SERVER_EVENTS.QUEUE_UPDATED, {
    queue: snapshot.queue,
    queueRevision: snapshot.room.queueRevision,
    queueLength: snapshot.room.queueLength,
    reason,
  });
  return snapshot;
};

/** Pushes the online guest list to both the TV and the phones. */
const broadcastGuests = async (io, joinCode) => {
  const room = await roomCache.load(joinCode);
  if (!room) return;
  const guests = room.guests.filter((g) => g.isOnline).map(serializeGuest);
  broadcastToRoom(io, channels(joinCode).room, SERVER_EVENTS.ROOM_GUESTS, {
    guests,
    guestCount: guests.length,
  });
};

/**
 * Recomputes `connectionCount` from the live presence store and marks guests
 * online/offline accordingly. The socket layer is the only thing that knows
 * who is truly connected, so it owns these two fields.
 */
const reconcilePresence = async (io, joinCode) => {
  const room = await roomCache.load(joinCode);
  if (!room) return;

  const liveSocketIds = new Set(roomStore.socketsInRoom(joinCode));
  let dirty = false;

  room.guests.forEach((guest) => {
    const online = guest.socketId ? liveSocketIds.has(guest.socketId) : false;
    if (guest.isOnline !== online) {
      guest.isOnline = online;
      dirty = true;
    }
    if (!online && guest.socketId) {
      guest.socketId = null;
      dirty = true;
    }
  });

  const count = liveSocketIds.size;
  if (room.connectionCount !== count) {
    room.connectionCount = count;
    dirty = true;
  }

  if (dirty) {
    await room.save();
    roomCache.invalidate(joinCode);
  }
};

// ── Handlers ───────────────────────────────────────────────────────────────

/**
 * `room:join` — the one event both surfaces send. A TV joins as host (with the
 * hostToken it kept after POST /api/rooms), a phone joins as a guest.
 */
const handleRoomJoin = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    const { joinCode } = payload;
    // Ensure payload.hostToken exists to prevent "Cannot read properties of undefined (reading 'hostToken')"
    const hostToken = payload?.hostToken;
    if (!joinCode) throw socketError(ERR.BAD_ARGUMENT, 'joinCode is required');

    const code = String(joinCode).trim().toUpperCase();
    const room = await roomCache.load(code);

    if (!room) throw socketError(ERR.ROOM_NOT_FOUND, 'That room code is not active');
    if (room.status === ROOM_STATUS.CLOSED) {
      throw socketError(ERR.ROOM_CLOSED, 'This room has been closed');
    }

    const isHost = Boolean(hostToken) && (await verifyHostToken(code, hostToken));
    const side = isHost ? 'host' : 'remote';

    // A locked room refuses new guests but never refuses its own TV.
    if (!isHost && room.status === ROOM_STATUS.LOCKED) {
      throw socketError(ERR.ROOM_LOCKED, 'The host locked this room');
    }

    if (!isHost) {
      if (room.guests.filter((g) => g.isOnline).length >= env.maxGuestsPerRoom) {
        throw socketError(ERR.QUEUE_FULL, 'This room is full');
      }
    }

    const ch = channels(code);

    // A reconnect from the same phone must not leave the old socket in the
    // room. The stale socket is found through the presence store rather than by
    // looking it up on the namespace: `nsp.sockets` is a Map in socket.io v4,
    // and calling `.get()` on it unconditionally is what used to throw
    // "ioOf(...).sockets.get is not a function" and take the whole join down
    // with it — so the host never entered its room and heard no broadcasts.
    const stale = roomStore.socketsInRoom(code).filter((id) => {
      const s = roomStore.get(id);
      return payload.guestId && s?.guestId === payload.guestId && id !== socket.id;
    });
    stale.forEach((id) => {
      leaveStaleSocket(socket, id, ch.room);
      roomStore.drop(id);
    });

    socket.join(ch.room);
    socket.join(isHost ? ch.hosts : ch.guests);

    const guestId = isHost ? payload.guestId || `host-${socket.id}` : payload.guestId;
    roomStore.track(socket.id, {
      joinCode: code,
      guestId,
      nickname: payload.nickname || (isHost ? room.hostName : 'Guest'),
      side,
      isHost,
    });

    // Register/refresh the guest record so presence survives a page reload.
    if (!isHost) {
      if (!guestId) throw socketError(ERR.BAD_ARGUMENT, 'guestId is required to join as a guest');
      const existing = room.findGuest(guestId);
      if (existing) {
        existing.nickname = payload.nickname || existing.nickname;
        existing.socketId = socket.id;
        existing.isOnline = true;
        existing.lastSeenAt = new Date();
      } else {
        room.guests.push({
          guestId,
          nickname: payload.nickname || 'Guest',
          avatar: payload.avatar || null,
          role: 'guest',
          socketId: socket.id,
          isOnline: true,
        });
      }
      room.connectionCount = roomStore.socketsInRoom(code).length;
      room.touch();
      await room.save();
      roomCache.invalidate(code);
    }

    const snapshot = await buildSnapshot(code);

    ok(ack, {
      side,
      isHost,
      guestId,
      socketId: socket.id,
      serverTime: Date.now(),
      ...snapshot,
    });

    // Everyone else learns the new guest list. The joining client already has
    // the snapshot in its ack, so the echo is redundant for it but harmless
    // (same revision it already holds). It goes to both namespaces because
    // rooms are namespace-scoped: the joining socket's peers live in its own
    // namespace, and the other surface lives in the other one.
    broadcastToRoom(ioOf(socket), ch.room, SERVER_EVENTS.QUEUE_UPDATED, {
      queue: snapshot.queue,
      queueRevision: snapshot.room.queueRevision,
      reason: 'join',
    });
    await broadcastGuests(ioOf(socket), code);
  },
  { label: 'room:join' }
);

/**
 * Best-effort removal of a superseded socket from a room.
 *
 * Written defensively because the shape of this lookup differs between
 * socket.io versions and because a failure here must never abort a join that
 * has otherwise succeeded — the presence store, not the namespace, is what the
 * app relies on for membership.
 */
function leaveStaleSocket(socket, socketId, roomChannel) {
  try {
    const nsp = ioOf(socket);
    const lookup = nsp?.sockets;

    if (lookup && typeof lookup.get === 'function') {
      lookup.get(socketId)?.leave(roomChannel);
      return;
    }
    if (lookup && typeof lookup === 'object' && lookup[socketId]) {
      lookup[socketId].leave(roomChannel);
    }
  } catch (err) {
    console.warn('[socket] could not detach a replaced socket:', err.message);
  }
}

/** Explicit leave — keeps presence honest when the client navigates away. */
const handleRoomLeave = guard(
  async (socket, { ack }) => {
    const session = sessionFor(socket);
    if (!session) return ok(ack, {});

    const ch = channels(session.joinCode);
    socket.leave(ch.room);
    socket.leave(session.side === 'host' ? ch.hosts : ch.guests);
    roomStore.drop(socket.id);

    await reconcilePresence(ioOf(socket), session.joinCode);
    await broadcastGuests(ioOf(socket), session.joinCode);
    return ok(ack, {});
  },
  { label: 'room:leave' }
);

/**
 * Heartbeat. A phone in a pocket stops sending frames; without this the TV
 * would keep showing a "ghost" guest forever.
 *
 * A heartbeat that arrives before `room:join` has finished is answered as a
 * no-op rather than refused. The client's timer starts as soon as the page
 * opens, so on a slow first join the first tick genuinely can land first —
 * and an error the user can do nothing about is worse than no error.
 */
const handleHeartbeat = guard(
  async (socket, { ack }) => {
    const session = sessionFor(socket);
    if (!session) return ok(ack, { serverTime: Date.now(), pending: true });

    const room = await roomCache.load(session.joinCode);
    if (room && session.guestId) {
      const guest = room.findGuest(session.guestId);
      if (guest) {
        guest.lastSeenAt = new Date();
        guest.isOnline = true;
      }
    }
    return ok(ack, { serverTime: Date.now() });
  },
  { label: 'room:heartbeat' }
);

/** Verified against the stored token; input is never trusted for authority. */
const verifyHostToken = async (joinCode, token) => {
  const room = await Room.findOne({ joinCode, status: { $in: ['open', 'locked'] } }).select(
    '+hostToken'
  );
  if (!room || !room.hostToken) return false;
  // Constant-ish comparison: both sides are fixed-length generated tokens.
  return room.hostToken === String(token);
};

/**
 * The io instance is reachable off any socket; this keeps the helper readable
 * and makes the dependency explicit at each call site.
 */
const ioOf = (socket) => socket.nsp.server;

module.exports = {
  sessionFor,
  buildSnapshot,
  broadcastState,
  broadcastQueue,
  broadcastGuests,
  broadcastToRoom,
  reconcilePresence,
  verifyHostToken,
  ioOf,
  leaveStaleSocket,
  handleRoomJoin,
  handleRoomLeave,
  handleHeartbeat,
  CLIENT_EVENTS,
  SERVER_EVENTS,
  channels,
  roomStore,
  roomCache,
  fail,
};
