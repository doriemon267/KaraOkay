'use strict';

/**
 * Floating guest reactions — applause, fire, hearts.
 *
 * This is the highest-frequency event in the app: a room of ten people tapping
 * the emoji bar can produce hundreds of frames a minute. So it is deliberately
 * cheap: no queue, no snapshot, no database write unless the item counter needs
 * a bump. Just a throttled broadcast of a tiny payload.
 */

const QueueItem = require('../models/QueueItem');
const { SERVER_EVENTS, channels } = require('./events');
const roomStore = require('./roomStore');
const roomCache = require('./roomCache');
const { sessionFor, ioOf, broadcastToRoom } = require('./rooms.handler');
const { ERR, ok, socketError, guard } = require('./ack');

const ALLOWED = ['👏', '🔥', '❤️', '😂', '🎉', '😮', '💯', '🎤', '👑', '🎶'];

/**
 * Counter bumps are batched: a dozen applause emojis arriving together should
 * be one $inc, not twelve writes. Flushed a second later.
 */
const pendingCounts = new Map(); // queueItemId → count
let flushTimer = null;

const queueCount = (queueItemId) => {
  if (!queueItemId) return;
  const key = String(queueItemId);
  pendingCounts.set(key, (pendingCounts.get(key) || 0) + 1);

  if (!flushTimer) {
    flushTimer = setTimeout(flushCounts, 1000);
    flushTimer.unref?.();
  }
};

const flushCounts = async () => {
  flushTimer = null;
  const batch = [...pendingCounts.entries()];
  pendingCounts.clear();

  await Promise.all(
    batch.map(([id, count]) =>
      QueueItem.updateOne({ _id: id }, { $inc: { reactionCount: count } }).catch(() => {})
    )
  );
};

const handleReactionSend = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    const session = sessionFor(socket);
    if (!session) throw socketError(ERR.NOT_IN_ROOM, 'Join a room first');

    const emoji = String(payload.emoji || '').trim();
    if (!ALLOWED.includes(emoji)) {
      throw socketError(ERR.BAD_ARGUMENT, 'That reaction is not available');
    }

    const room = await roomCache.load(session.joinCode);
    if (!room) throw socketError(ERR.ROOM_NOT_FOUND, 'Room no longer exists');

    // Per-socket cooldown, set by the host in room settings.
    const cooldown = room.settings?.reactionCooldownMs ?? 1500;
    if (!roomStore.allowAction(`${socket.id}:reaction`, cooldown)) {
      // Silently accepted — a throttled tap should not raise an error banner
      // on a phone in the middle of a party.
      return ok(ack, { throttled: true });
    }

    const queueItemId = room.nowPlaying?.queueItemId || null;
    if (queueItemId) queueCount(queueItemId);

    const frame = {
      id: `${socket.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      emoji,
      guestId: session.guestId,
      nickname: session.nickname || 'Guest',
      isHost: Boolean(session.isHost),
      at: Date.now(),
    };

    broadcastToRoom(ioOf(socket), channels(session.joinCode).room, SERVER_EVENTS.REACTION_BROADCAST, frame);
    return ok(ack, { id: frame.id });
  },
  { label: 'reaction:send' }
);

module.exports = { handleReactionSend, ALLOWED, flushCounts };
