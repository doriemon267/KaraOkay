'use strict';

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const Room = require('../models/Room');
const QueueItem = require('../models/QueueItem');
const SoundFont = require('../models/SoundFont');
const { ROOM_STATUS } = require('../config/constants');
const { generateUniqueRoomCode, generateGuestId } = require('../utils/roomCode');
const env = require('../config/env');

/**
 * POST /api/rooms
 * Creates a party room and returns the join links the host screen renders as
 * a QR code. `hostToken` is returned once, here, and never again.
 */
const createRoom = asyncHandler(async (req, res_) => {
  const {
    name = 'Karaoke Night',
    hostName = 'Host',
    isPublic = false,
    settings = {},
    pin = null,
  } = req.body || {};

  // `Room.codeExists` is a static; passing it bare would detach `this` from the
  // model, so it is bound here before it crosses into the util.
  const existsFn = Room.codeExists.bind(Room);
  const joinCode = await generateUniqueRoomCode(existsFn, {
    length: env.roomCodeLength,
  });
  if (!joinCode) {
    throw ApiError.internal('Could not allocate a free room code — try again shortly', {
      code: 'ROOM_CODE_EXHAUSTED',
    });
  }

  const hostToken = generateGuestId() + generateGuestId();
  const expiresAt = new Date(Date.now() + env.roomIdleTtlMinutes * 60 * 1000);

  const room = await Room.create({
    joinCode,
    name,
    hostToken,
    hostName,
    isPublic,
    status: ROOM_STATUS.OPEN,
    expiresAt,
    settings: {
      allowGuestQueue: settings.allowGuestQueue ?? true,
      requireApproval: settings.requireApproval ?? false,
      maxQueuePerGuest: settings.maxQueuePerGuest ?? 5,
      allowYouTubeSearch: settings.allowYouTubeSearch ?? true,
      allowGuestControls: settings.allowGuestControls ?? true,
      autoAdvance: settings.autoAdvance ?? true,
      gapBetweenSongsSec: settings.gapBetweenSongsSec ?? 3,
      theme: settings.theme || 'midnight',
    },
  });

  const urls = buildRoomUrls(room.joinCode);

  return res.created(res_, {
    room: room.toPublicJSON(),
    hostToken,
    urls,
  });
});

/**
 * GET /api/rooms/:code
 * Room state for a guest remote (or the host on refresh). Includes the ordered
 * queue so a reconnecting phone paints instantly without waiting for a socket.
 */
const getRoomByCode = asyncHandler(async (req, res_) => {
  const room = await Room.findOpenByCode(req.params.code);
  if (!room) {
    throw ApiError.notFound('That room code is not active', { code: 'ROOM_NOT_FOUND' });
  }

  const queue = await QueueItem.pendingForRoom(room._id).lean({ virtuals: true });

  return res.ok(res_, {
    room: room.toPublicJSON(),
    queue: queue.map(serializeQueueItem),
    urls: buildRoomUrls(room.joinCode),
  });
});

/** GET /api/rooms — public directory (only rooms flagged isPublic). */
const listPublicRooms = asyncHandler(async (req, res_) => {
  const rooms = await Room.find({ status: ROOM_STATUS.OPEN, isPublic: true })
    .sort({ lastActivityAt: -1 })
    .limit(50);

  return res.ok(
    res_,
    rooms.map((r) => ({
      joinCode: r.joinCode,
      name: r.name,
      hostName: r.hostName,
      guestCount: r.guestCount,
      queueLength: r.queueLength,
      lastActivityAt: r.lastActivityAt,
    }))
  );
});

/**
 * GET /api/rooms/:code/history
 * The night's setlist — useful for the host's end-of-party recap (Phase 5).
 */
const getRoomHistory = asyncHandler(async (req, res_) => {
  const room = await Room.findOpenByCode(req.params.code);
  if (!room) throw ApiError.notFound('That room code is not active', { code: 'ROOM_NOT_FOUND' });
  return res.ok(res_, room.history || []);
});

/**
 * PATCH /api/rooms/:code/settings   (host only — hostToken required)
 * Host-controlled toggles: approval mode, per-guest limit, YouTube search.
 */
const updateRoomSettings = asyncHandler(async (req, res_) => {
  const room = await requireHostRoom(req);

  const allowed = [
    'allowGuestQueue',
    'requireApproval',
    'maxQueuePerGuest',
    'allowYouTubeSearch',
    'allowGuestControls',
    'autoAdvance',
    'gapBetweenSongsSec',
    'theme',
    'reactionCooldownMs',
  ];
  allowed.forEach((key) => {
    if (req.body?.[key] !== undefined) room.settings[key] = req.body[key];
  });

  if (req.body?.name) room.name = req.body.name;
  room.touch();
  await room.save();

  return res.ok(res_, room.toPublicJSON());
});

/** POST /api/rooms/:code/lock — stop new guests and new queue items. */
const lockRoom = asyncHandler(async (req, res_) => {
  const room = await requireHostRoom(req);
  room.status = ROOM_STATUS.LOCKED;
  room.touch();
  await room.save();
  return res.ok(res_, { joinCode: room.joinCode, status: room.status });
});

/** POST /api/rooms/:code/unlock */
const unlockRoom = asyncHandler(async (req, res_) => {
  const room = await requireHostRoom(req);
  room.status = ROOM_STATUS.OPEN;
  room.touch();
  await room.save();
  return res.ok(res_, { joinCode: room.joinCode, status: room.status });
});

/**
 * DELETE /api/rooms/:code   (host only)
 * Closes the room and expires it immediately so the TTL index sweeps it.
 */
const closeRoom = asyncHandler(async (req, res_) => {
  const room = await requireHostRoom(req);
  room.status = ROOM_STATUS.CLOSED;
  room.closedAt = new Date();
  room.expiresAt = new Date();
  await room.save();

  await QueueItem.updateMany(
    { room: room._id, status: { $in: ['pending', 'playing'] } },
    { $set: { status: 'removed', removedReason: 'expired' } }
  );

  return res.ok(res_, { joinCode: room.joinCode, status: room.status });
});

/** POST /api/rooms/:code/guests — REST fallback for joining before sockets go live. */
const joinRoom = asyncHandler(async (req, res_) => {
  const room = await Room.findOpenByCode(req.params.code);
  if (!room) throw ApiError.notFound('That room code is not active', { code: 'ROOM_NOT_FOUND' });

  if (room.status === ROOM_STATUS.LOCKED) {
    throw ApiError.forbidden('This room is locked by the host', { code: 'ROOM_LOCKED' });
  }
  if (room.guestCount >= env.maxGuestsPerRoom) {
    throw ApiError.forbidden('This room is full', { code: 'ROOM_FULL' });
  }

  const nickname = String(req.body?.nickname || '').trim();
  if (!nickname) throw ApiError.badRequest('A nickname is required', { code: 'NICKNAME_REQUIRED' });
  if (nickname.length > 24) throw ApiError.badRequest('Nickname must be 24 characters or fewer');

  const guestId = req.body?.guestId || generateGuestId();
  const existing = room.findGuest(guestId);

  if (existing) {
    existing.nickname = nickname;
    existing.isOnline = true;
    existing.lastSeenAt = new Date();
  } else {
    room.guests.push({ guestId, nickname, isOnline: true, joinedAt: new Date() });
  }

  room.touch();
  await room.save();

  return res.created(res_, {
    guestId,
    room: room.toPublicJSON(),
    urls: buildRoomUrls(room.joinCode),
  });
});

// ── helpers ────────────────────────────────────────────────────────────────

/** Loads the room and asserts the caller holds its hostToken. */
async function requireHostRoom(req) {
  const room = await Room.findOne({
    joinCode: String(req.params.code || '').trim().toUpperCase(),
  }).select('+hostToken');

  if (!room) throw ApiError.notFound('Room not found', { code: 'ROOM_NOT_FOUND' });

  const token = req.get('x-host-token') || req.body?.hostToken;
  if (!token || token !== room.hostToken) {
    throw ApiError.forbidden('Host token required for this action', { code: 'HOST_ONLY' });
  }
  return room;
}

/** The QR payload: a single URL a phone camera can open directly. */
function buildRoomUrls(joinCode) {
  const base = env.publicClientUrl.replace(/\/$/, '');
  const lanBase = env.clientOrigins.find((o) => !o.includes('localhost')) || base;
  return {
    host: `${base}/host/${joinCode}`,
    remote: `${base}/remote/${joinCode}`,
    join: `${lanBase}/remote/${joinCode}`,
    qrPayload: `${lanBase}/remote/${joinCode}`,
  };
}

function serializeQueueItem(item) {
  return {
    id: item._id,
    songId: item.song,
    title: item.songSnapshot?.title,
    artist: item.songSnapshot?.artist,
    songCode: item.songSnapshot?.songCode,
    engine: item.songSnapshot?.engine,
    durationSec: item.songSnapshot?.durationSec,
    hasLyrics: item.songSnapshot?.hasLyrics,
    youtubeVideoId: item.songSnapshot?.youtubeVideoId || null,
    midiUrl: item.songSnapshot?.midiUrl || null,
    coverUrl: item.songSnapshot?.coverUrl || null,
    singerName: item.singerName,
    addedByNickname: item.addedByNickname,
    position: item.position,
    status: item.status,
    approved: item.approved,
    playback: item.playback,
    score: item.score,
    reactionCount: item.reactionCount,
    createdAt: item.createdAt,
  };
}

module.exports = {
  createRoom,
  getRoomByCode,
  listPublicRooms,
  getRoomHistory,
  updateRoomSettings,
  lockRoom,
  unlockRoom,
  closeRoom,
  joinRoom,
  buildRoomUrls,
  serializeQueueItem,
  requireHostRoom,
};
