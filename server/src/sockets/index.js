'use strict';

/**
 * Socket.IO room wiring — Phase 2.
 *
 * Two namespaces exist because the two surfaces are genuinely different apps:
 *
 *   /host   — the TV. Receives full state, is the only device that renders
 *             audio, and is the only source of `song:ended`.
 *   /remote — the phone. Writes the queue and sends intent; it never authorises
 *             anything by itself, because a phone can be closed at any moment.
 *
 * Both namespaces expose the same handler table — a TV and a phone are
 * distinguished by whether their `room:join` carried a valid hostToken, not by
 * which socket namespace they opened. That keeps the client free to reconnect
 * on either one.
 */

const { CLIENT_EVENTS, SERVER_EVENTS, channels } = require('./events');
const roomStore = require('./roomStore');
const roomCache = require('./roomCache');
const {
  handleRoomJoin,
  handleRoomLeave,
  handleHeartbeat,
  reconcilePresence,
  broadcastGuests,
  broadcastToRoom,
  sessionFor,
} = require('./rooms.handler');
const {
  handleQueueAdd,
  handleQueueRemove,
  handleQueueReorder,
  handleQueueClear,
  handleQueueApprove,
} = require('./queue.handler');
const {
  handlePlay,
  handlePause,
  handleResume,
  handleNext,
  handleReplay,
  handleSeek,
  handleVolume,
  handleTranspose,
  handleTempo,
  handleGuideToggle,
  handleTrackMute,
  handleSongEnded,
} = require('./playback.handler');
const { handleReactionSend } = require('./reactions.handler');
const { handleSettingsUpdate, handleLockToggle } = require('./settings.handler');

/** The event table both namespaces bind. One definition, two mounts. */
const HANDLERS = {
  [CLIENT_EVENTS.ROOM_JOIN]: handleRoomJoin,
  [CLIENT_EVENTS.ROOM_LEAVE]: handleRoomLeave,
  [CLIENT_EVENTS.ROOM_HEARTBEAT]: handleHeartbeat,

  [CLIENT_EVENTS.QUEUE_ADD]: handleQueueAdd,
  [CLIENT_EVENTS.QUEUE_REMOVE]: handleQueueRemove,
  [CLIENT_EVENTS.QUEUE_REORDER]: handleQueueReorder,
  [CLIENT_EVENTS.QUEUE_CLEAR]: handleQueueClear,
  [CLIENT_EVENTS.QUEUE_APPROVE]: handleQueueApprove,

  [CLIENT_EVENTS.PLAYBACK_PLAY]: handlePlay,
  [CLIENT_EVENTS.PLAYBACK_PAUSE]: handlePause,
  [CLIENT_EVENTS.PLAYBACK_RESUME]: handleResume,
  [CLIENT_EVENTS.PLAYBACK_NEXT]: handleNext,
  [CLIENT_EVENTS.PLAYBACK_REPLAY]: handleReplay,
  [CLIENT_EVENTS.PLAYBACK_SEEK]: handleSeek,
  [CLIENT_EVENTS.PLAYBACK_VOLUME]: handleVolume,

  [CLIENT_EVENTS.MIDI_TRANSPOSE]: handleTranspose,
  [CLIENT_EVENTS.MIDI_TEMPO]: handleTempo,
  [CLIENT_EVENTS.MIDI_GUIDE_TOGGLE]: handleGuideToggle,
  [CLIENT_EVENTS.MIDI_TRACK_MUTE]: handleTrackMute,

  [CLIENT_EVENTS.SONG_ENDED]: handleSongEnded,

  [CLIENT_EVENTS.REACTION_SEND]: handleReactionSend,

  [CLIENT_EVENTS.ROOM_SETTINGS]: handleSettingsUpdate,
  [CLIENT_EVENTS.ROOM_LOCK]: handleLockToggle,
};

const registerRoomSocket = (io) => {
  const shared = io.of('/');

  shared.on('connection', (socket) => {
    socket.on('error', (err) => {
      console.error('[socket] error:', err.message);
      socket.emit(SERVER_EVENTS.ERROR, { code: 'SOCKET_ERROR', message: 'Socket error' });
    });
  });

  ['/host', '/remote'].forEach((path) => {
    const nsp = io.of(path);
    nsp.on('connection', (socket) => {
      bindHandlers(socket, path);
    });
  });

  // Presence hygiene: sweep the cache and re-check who is still connected.
  const timer = setInterval(() => {
    roomCache.sweep();
    roomStore.pruneThrottle();
  }, 30 * 1000);
  timer.unref();
};

/** Attaches the shared table plus the per-namespace connection bookkeeping. */
function bindHandlers(socket, path) {
  socket.emit('server:hello', {
    socketId: socket.id,
    namespace: path,
    serverTime: Date.now(),
    heartbeatMs: 20000,
    phase: 2,
  });

  // Clock sync — the host measures its offset so a later joiner can seek to the
  // right second in a song that is already half over.
  socket.on('client:time', (clientTime, ack) => {
    if (typeof ack === 'function') ack({ clientTime, serverTime: Date.now() });
  });

  Object.entries(HANDLERS).forEach(([event, handler]) => {
    socket.on(event, (...args) => handler(socket, ...args));
  });

  socket.on('disconnect', async (reason) => {
    const session = sessionFor(socket);
    roomStore.drop(socket.id);
    if (!session) return;

    try {
      await reconcilePresence(io_of(socket), session.joinCode);
      await broadcastGuests(io_of(socket), session.joinCode);
      broadcastToRoom(io_of(socket), channels(session.joinCode).room, SERVER_EVENTS.NOTICE, {
        level: 'info',
        message: `${session.nickname || 'Someone'} left`,
        reason,
      });
    } catch (err) {
      console.error('[socket] disconnect cleanup failed:', err.message);
    }
  });
}

/** Small alias so the disconnect path reads cleanly. */
const io_of = (socket) => socket.nsp.server;

module.exports = { registerRoomSocket, HANDLERS };
