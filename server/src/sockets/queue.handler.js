'use strict';

/**
 * Queue mutations: add, remove, reorder, clear, approve, plus the auto-next
 * advance that fires when a song ends.
 *
 * Every mutation follows the same three steps, in this order:
 *   1. write to Mongo (QueueItem is the source of truth)
 *   2. mirror the ordered list onto Room.queue and bump `queueRevision`
 *   3. broadcast the new snapshot
 *
 * Step 2 bumps a revision counter so a client that reconnects can tell whether
 * the queue it holds is stale without diffing every item.
 */

const QueueItem = require('../models/QueueItem');
const Song = require('../models/Song');
const { ROOM_STATUS, SONG_SOURCE, DEFAULT_MELODY_TRACK } = require('../config/constants');
const env = require('../config/env');
const { CLIENT_EVENTS, SERVER_EVENTS, channels } = require('./events');
const roomStore = require('./roomStore');
const roomCache = require('./roomCache');
const {
  buildSnapshot,
  broadcastQueue,
  broadcastToRoom,
  ioOf,
} = require('./rooms.handler');
const { serializeQueueItem, serializeNowPlaying } = require('./serializers');
const { ERR, ok, socketError, guard } = require('./ack');

// ── Shared lookups ─────────────────────────────────────────────────────────

/** The room + session for a socket, or a coded error. Used by every handler. */
const contextFor = async (socket, { requireHost = false } = {}) => {
  const session = roomStore.get(socket.id);
  if (!session) throw socketError(ERR.NOT_IN_ROOM, 'Join a room first');

  const room = await roomCache.load(session.joinCode, { requireHostToken: requireHost });
  if (!room) throw socketError(ERR.ROOM_NOT_FOUND, 'Room no longer exists');
  if (room.status === ROOM_STATUS.CLOSED) {
    throw socketError(ERR.ROOM_CLOSED, 'This room has been closed');
  }

  if (requireHost && !session.isHost) {
    throw socketError(ERR.HOST_ONLY, 'Only the host can do that');
  }
  return { room, session };
};

/** Guests may only act when the host left guest queueing on. */
const assertCanQueue = (room, session) => {
  if (session.isHost) return;
  if (!room.settings?.allowGuestQueue) {
    throw socketError(ERR.QUEUE_DISABLED, 'The host turned off guest queueing');
  }
  if (room.status === ROOM_STATUS.LOCKED) {
    throw socketError(ERR.ROOM_LOCKED, 'The host locked this room');
  }
};

/** Guests may only drive the transport when `allowGuestControls` is on. */
const assertCanControl = (room, session) => {
  if (session.isHost) return;
  if (!room.settings?.allowGuestControls) {
    throw socketError(ERR.CONTROLS_DISABLED, 'Only the host can control playback');
  }
};

// ── Mirror helpers ─────────────────────────────────────────────────────────

/**
 * Rebuilds Room.queue from the QueueItem collection. The denormalised array is
 * what sockets broadcast, and deriving it from the source of truth on every
 * mutation is what keeps the two from drifting.
 */
const syncRoomQueue = async (room) => {
  const items = await QueueItem.pendingForRoom(room._id);
  room.queue = items.map((item, index) => ({
    queueItemId: item._id,
    songId: item.song?._id || item.song,
    position: index,
    status: item.status,
    addedByGuestId: item.addedByGuestId || null,
  }));
  room.queueRevision += 1;
  room.touch();
  await room.save();
  roomCache.invalidate(room.joinCode);
  return room;
};

/** Renumbers the persisted items densely after a removal or a reorder. */
const renumberItems = async (roomId) => {
  const items = await QueueItem.pendingForRoom(roomId);
  await Promise.all(
    items.map((item, index) => {
      if (item.position === index) return null;
      item.position = index;
      return item.save();
    })
  );
  return items;
};

// ── Handlers ───────────────────────────────────────────────────────────────

/**
 * `queue:add` — the event behind every phone's "+ Queue" button.
 * Accepts either a songbook `songId` or a raw YouTube `videoId`; the singer
 * name is required so the TV can announce them.
 */
const handleQueueAdd = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    const { room, session } = await contextFor(socket);
    assertCanQueue(room, session);

    const singerName = String(payload.singerName || session.nickname || '').trim();
    if (!singerName) throw socketError(ERR.BAD_ARGUMENT, 'A singer name is required');

    // Per-guest cap removed - guests can queue unlimited songs
    // if (!session.isHost) {
    //   const limit = room.settings?.maxQueuePerGuest ?? 50;
    //   const mine = await QueueItem.countDocuments({
    //     room: room._id,
    //     addedByGuestId: session.guestId,
    //     status: { $in: ['pending', 'playing'] },
    //   });
    //   if (mine >= limit) {
    //     throw socketError(
    //       ERR.GUEST_LIMIT,
    //       `You already have ${limit} songs queued — wait for one to play`
    //     );
    //   }
    // }

    const totalQueued = await QueueItem.countDocuments({
      room: room._id,
      status: { $in: ['pending', 'playing'] },
    });
    if (totalQueued >= env.maxQueuePerRoom) {
      throw socketError(ERR.QUEUE_FULL, 'The queue is full');
    }

    const song = await resolveSong(payload);
    if (!song) throw socketError(ERR.SONG_NOT_FOUND, 'That song is not in the songbook');

    // Same song already waiting? Tell the guest rather than queueing it twice —
    // two identical rows are the most common way a party queue looks broken.
    // The currently-playing song is excluded: singing it again after it ends is
    // a legitimate request, and that item is no longer `pending`.
    const alreadyQueued = await QueueItem.findOne({
      room: room._id,
      song: song._id,
      status: 'pending',
    })
      .select('_id singerName position')
      .lean();

    if (alreadyQueued && payload.allowDuplicate !== true) {
      throw socketError(
        ERR.ALREADY_QUEUED,
        alreadyQueued.singerName
          ? `"${song.title}" is already queued by ${alreadyQueued.singerName}`
          : `"${song.title}" is already in the queue`
      );
    }

    const position = await QueueItem.nextPosition(room._id);
    const requiresApproval = !session.isHost && Boolean(room.settings?.requireApproval);

    const item = await QueueItem.create({
      room: room._id,
      roomCode: room.joinCode,
      song: song._id,
      songSnapshot: snapshotSong(song),
      singerName,
      addedByGuestId: session.isHost ? null : session.guestId,
      addedByNickname: session.nickname || null,
      position,
      status: 'pending',
      approved: !requiresApproval,
      approvedBy: requiresApproval ? null : session.isHost ? 'host' : null,
      playback: {
        engine: song.engine,
        melodyTrack: song.trackConfig?.melodyTrack || DEFAULT_MELODY_TRACK,
        transpose: song.trackConfig?.initialTranspose || 0,
        tempo: song.trackConfig?.initialTempo || 1,
      },
    });

    if (!session.isHost) {
      const guest = room.findGuest(session.guestId);
      if (guest) guest.songsQueued = (guest.songsQueued || 0) + 1;
    }

    await syncRoomQueue(room);

    const serialized = serializeQueueItem(item);
    ok(ack, { item: serialized, requiresApproval, queueRevision: room.queueRevision });

    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.QUEUE_ITEM_ADDED, {
      item: serialized,
      requiresApproval,
      by: session.nickname || null,
    });

    // First song of the night: nothing is playing, so start it immediately
    // unless it is sitting in the approval hold.
    //
    // Order matters. `startNextIfIdle` promotes this item to `playing` and
    // broadcasts its own queue frame, but that frame is built from the mirror
    // as it stood before the promotion. Re-broadcasting afterwards is what
    // makes the host's "up next" list agree with the database on the very
    // first add — otherwise the TV shows an empty queue until something else
    // happens to trigger a broadcast.
    if (!requiresApproval && room.nowPlaying?.status !== 'playing') {
      await startNextIfIdle(socket, room.joinCode);
      await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'add-start' });
    } else {
      await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'add' });
    }

    return buildSnapshot(room.joinCode);
  },
  { label: 'queue:add' }
);

/** `queue:remove` — a guest may pull their own item; the host may pull any. */
const handleQueueRemove = guard(
  async (socket, { ack, args }) => {
    const { queueItemId } = args[0] || {};
    const { room, session } = await contextFor(socket);
    if (!queueItemId) throw socketError(ERR.BAD_ARGUMENT, 'queueItemId is required');

    const item = await QueueItem.findOne({ _id: queueItemId, room: room._id });
    if (!item) throw socketError(ERR.ITEM_NOT_FOUND, 'That song is no longer in the queue');
    if (item.status === 'removed' || item.status === 'played') {
      throw socketError(ERR.ITEM_NOT_FOUND, 'That song already left the queue');
    }

    const isOwn = item.addedByGuestId && item.addedByGuestId === session.guestId;
    if (!session.isHost && !isOwn) {
      throw socketError(ERR.HOST_ONLY, 'You can only remove your own songs');
    }
    // The song on stage is the host's call even when it is your own item —
    // otherwise a guest can yank the track mid-performance.
    if (item.status === 'playing' && !session.isHost) {
      throw socketError(ERR.HOST_ONLY, 'Ask the host to stop the current song');
    }

    const wasPlaying = item.status === 'playing';
    await item.removeFromQueue(session.isHost ? 'host' : 'guest');
    await renumberItems(room._id);
    await syncRoomQueue(room);

    const serialized = serializeQueueItem(item);
    ok(ack, { item: serialized, queueRevision: room.queueRevision });

    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.QUEUE_ITEM_REMOVED, {
      item: serialized,
      by: session.nickname || null,
    });

    if (wasPlaying) {
      room.nowPlaying.status = 'idle';
      room.nowPlaying.queueItemId = null;
      room.nowPlaying.songId = null;
      room.nowPlaying.engine = null;
      room.nowPlaying.startedAt = null;
      await room.save();
      roomCache.invalidate(room.joinCode);
      await startNextIfIdle(socket, room.joinCode);
      await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'remove-advance' });
    } else {
      await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'remove' });
    }

    return serialized;
  },
  { label: 'queue:remove' }
);

/** `queue:reorder` — host-only by default; a party queue is a public good. */
const handleQueueReorder = guard(
  async (socket, { ack, args }) => {
    const { queueItemId, newPosition } = args[0] || {};
    const { room, session } = await contextFor(socket);
    if (!session.isHost && !room.settings?.allowGuestControls) {
      throw socketError(ERR.HOST_ONLY, 'Only the host can reorder the queue');
    }
    if (!queueItemId || !Number.isFinite(Number(newPosition))) {
      throw socketError(ERR.BAD_ARGUMENT, 'queueItemId and newPosition are required');
    }

    const items = await QueueItem.pendingForRoom(room._id);
    const target = items.find((i) => String(i._id) === String(queueItemId));
    if (!target) throw socketError(ERR.ITEM_NOT_FOUND, 'That song is not in the queue');
    // The currently-playing item keeps position 0; reordering around it while
    // it plays would put "next" behind a song that already started.
    if (target.status === 'playing') {
      throw socketError(ERR.BAD_ARGUMENT, 'The song on stage cannot be moved');
    }

    const rest = items.filter((i) => String(i._id) !== String(queueItemId));
    const clamped = Math.max(1, Math.min(Number(newPosition), rest.length));
    rest.splice(clamped, 0, target);

    await Promise.all(
      rest.map((item, index) => {
        item.position = index;
        return item.save();
      })
    );

    await syncRoomQueue(room);
    ok(ack, { queueRevision: room.queueRevision });
    await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'reorder' });
    return buildSnapshot(room.joinCode);
  },
  { label: 'queue:reorder' }
);

/** `queue:clear` — host-only, and it spares the song currently on stage. */
const handleQueueClear = guard(
  async (socket, { ack }) => {
    const { room } = await contextFor(socket, { requireHost: true });

    const result = await QueueItem.updateMany(
      { room: room._id, status: 'pending' },
      { $set: { status: 'removed', removedReason: 'host' } }
    );

    await syncRoomQueue(room);
    ok(ack, { removed: result.modifiedCount, queueRevision: room.queueRevision });
    await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'clear' });
  },
  { label: 'queue:clear' }
);

/** `queue:approve` — releases an item held by `requireApproval`. */
const handleQueueApprove = guard(
  async (socket, { ack, args }) => {
    const { queueItemId, approve = true } = args[0] || {};
    const { room } = await contextFor(socket, { requireHost: true });
    if (!queueItemId) throw socketError(ERR.BAD_ARGUMENT, 'queueItemId is required');

    const item = await QueueItem.findOne({ _id: queueItemId, room: room._id, status: 'pending' });
    if (!item) throw socketError(ERR.ITEM_NOT_FOUND, 'That song is no longer waiting');

    if (!approve) {
      await item.removeFromQueue('host');
      await renumberItems(room._id);
    } else {
      item.approved = true;
      item.approvedBy = 'host';
      await item.save();
    }

    await syncRoomQueue(room);
    ok(ack, { item: serializeQueueItem(item), queueRevision: room.queueRevision });

    if (approve) {
      await startNextIfIdle(socket, room.joinCode);
    }
    await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'approve' });
  },
  { label: 'queue:approve' }
);

/**
 * Advances the queue when nothing is on stage: picks the lowest-position
 * approved pending item, marks it playing, and tells the room.
 *
 * Called from queue:add, playback:next, song:ended and queue:approve, so all
 * four paths share one definition of "what plays next".
 */
const startNextIfIdle = async (socket, joinCode) => {
  const room = await roomCache.load(joinCode);
  if (!room) return null;

  // Never stack two songs: if something is already playing, do nothing.
  if (room.nowPlaying?.status === 'playing') return null;

  const next = await QueueItem.findOne({
    room: room._id,
    status: 'pending',
    approved: true,
  }).sort({ position: 1 });

  if (!next) {
    room.nowPlaying.status = 'idle';
    room.nowPlaying.queueItemId = null;
    room.nowPlaying.songId = null;
    room.nowPlaying.engine = null;
    room.nowPlaying.startedAt = null;
    room.nowPlaying.positionSec = 0;
    await room.save();
    roomCache.invalidate(joinCode);

    const snapshot = await buildSnapshot(joinCode);
    broadcastToRoom(ioOf(socket), channels(joinCode).room, SERVER_EVENTS.ROOM_STATE, {
      ...snapshot,
      reason: 'queue-empty',
    });
    return null;
  }

  return beginPlayback(socket, room, next);
};

/** Marks an item playing in Mongo and mirrors it onto Room.nowPlaying. */
const beginPlayback = async (socket, room, item) => {
  const song = await Song.findById(item.song).lean();

  // At most one song may be on stage. Concurrent starts (two queue:add frames,
  // or next racing song:ended) can otherwise leave two items marked `playing`:
  // the idle check reads a cached Room doc that neither caller has saved yet.
  // In the normal path startNextIfIdle already returned early, so this matches
  // nothing; it only repairs the race.
  await QueueItem.updateMany(
    { room: room._id, status: 'playing', _id: { $ne: item._id } },
    { $set: { status: 'played' } }
  );

  await item.markPlaying({});
  // A song's own playback hints win over the room defaults.
  item.playback.transpose = song?.trackConfig?.initialTranspose ?? 0;
  item.playback.tempo = song?.trackConfig?.initialTempo ?? 1;
  item.playback.melodyTrack = song?.trackConfig?.melodyTrack ?? DEFAULT_MELODY_TRACK;
  await item.save();

  room.nowPlaying.queueItemId = item._id;
  room.nowPlaying.songId = item.song?._id || item.song;
  room.nowPlaying.engine = item.songSnapshot?.engine || null;
  room.nowPlaying.status = 'playing';
  room.nowPlaying.positionSec = 0;
  room.nowPlaying.startedAt = new Date();
  room.nowPlaying.pausedAt = null;
  room.nowPlaying.transpose = item.playback.transpose;
  room.nowPlaying.tempo = item.playback.tempo;
  room.nowPlaying.melodyGuideOn = true;
  room.nowPlaying.melodyTrack = item.playback.melodyTrack;
  room.nowPlaying.score = null;
  room.nowPlaying.scoreLabel = null;
  room.touch();
  await room.save();
  roomCache.invalidate(room.joinCode);

  const payload = {
    item: serializeQueueItem(item),
    nowPlaying: serializeNowPlaying(room, { item }),
    queueRevision: room.queueRevision,
    gapBetweenSongsSec: room.settings?.gapBetweenSongsSec ?? 3,
    autoAdvance: room.settings?.autoAdvance ?? true,
  };

  broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.SONG_STARTED, payload);
  await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'start' });

  // Play count feeds the "popular" sort, and it is the host that actually
  // started the song — so it is counted here rather than at queue time.
  if (song) {
    await Song.bumpPlayCount(song._id).catch(() => {});
  }

  return payload;
};

// ── Song resolution ────────────────────────────────────────────────────────

const resolveSong = async (payload) => {
  if (payload.songId) {
    return Song.findOne({ _id: payload.songId, isActive: true });
  }
  if (payload.youtubeVideoId) {
    // A YouTube row may not exist yet; it is created on first queue, so the
    // same video added twice reuses one record instead of duplicating it.
    const existing = await Song.findByVideoId(payload.youtubeVideoId);
    if (existing) return existing;

    return Song.create({
      title: payload.title || 'YouTube Karaoke',
      artist: payload.artist || 'YouTube',
      source: SONG_SOURCE.YOUTUBE,
      engine: 'youtube',
      durationSec: Number(payload.durationSec) || 0,
      youtube: {
        videoId: payload.youtubeVideoId,
        url: `https://www.youtube.com/watch?v=${payload.youtubeVideoId}`,
        thumbnail: `https://i.ytimg.com/vi/${payload.youtubeVideoId}/mqdefault.jpg`,
        durationSec: Number(payload.durationSec) || 0,
      },
    });
  }
  return null;
};

/** The song fields copied onto the queue item so it outlives the song row. */
const snapshotSong = (song) => ({
  title: song.title,
  artist: song.artist,
  songCode: song.songCode || null,
  engine: song.engine,
  durationSec: song.durationSec || 0,
  youtubeVideoId: song.youtube?.videoId || null,
  midiUrl: song.midi?.url || null,
  hasLyrics: Boolean(song.midi?.hasLyrics),
  coverUrl: song.coverUrl || song.youtube?.thumbnail || null,
});

module.exports = {
  contextFor,
  assertCanQueue,
  assertCanControl,
  syncRoomQueue,
  renumberItems,
  startNextIfIdle,
  beginPlayback,
  resolveSong,
  snapshotSong,
  handleQueueAdd,
  handleQueueRemove,
  handleQueueReorder,
  handleQueueClear,
  handleQueueApprove,
};
