'use strict';

/**
 * Shared serialisers for anything that crosses the socket wire.
 *
 * These existed as private helpers inside room.controller.js in Phase 1; Phase 2
 * broadcasts the same shapes from the socket layer, so they moved here — one
 * definition, one wire format, no chance of the REST payload and the socket
 * payload drifting apart.
 */

const { TRANSPOSE_MIN, TRANSPOSE_MAX, TEMPO_MIN, TEMPO_MAX } = require('../config/constants');

/** The queue item as the remote list and the host's "up next" banner need it. */
const serializeQueueItem = (item) => {
  if (!item) return null;
  return {
    id: String(item._id),
    songId: String(item.song?._id || item.song),
    title: item.songSnapshot?.title,
    artist: item.songSnapshot?.artist,
    songCode: item.songSnapshot?.songCode || null,
    engine: item.songSnapshot?.engine,
    durationSec: item.songSnapshot?.durationSec || 0,
    hasLyrics: Boolean(item.songSnapshot?.hasLyrics),
    youtubeVideoId: item.songSnapshot?.youtubeVideoId || null,
    midiUrl: item.songSnapshot?.midiUrl || null,
    coverUrl: item.songSnapshot?.coverUrl || null,
    singerName: item.singerName,
    addedByGuestId: item.addedByGuestId || null,
    addedByNickname: item.addedByNickname || null,
    position: item.position,
    status: item.status,
    approved: item.approved,
    playback: serializePlayback(item.playback),
    score: item.score,
    scoreLabel: item.scoreLabel || null,
    reactionCount: item.reactionCount || 0,
    createdAt: item.createdAt,
  };
};

/** Playback params travel on every song change; the engine reads them on load. */
const serializePlayback = (playback) => {
  if (!playback) return null;
  return {
    engine: playback.engine || null,
    transpose: clamp(playback.transpose ?? 0, TRANSPOSE_MIN, TRANSPOSE_MAX),
    tempo: clamp(playback.tempo ?? 1, TEMPO_MIN, TEMPO_MAX),
    melodyGuideOn: playback.melodyGuideOn ?? true,
    melodyTrack: playback.melodyTrack ?? 4,
    mutedTracks: playback.mutedTracks || [],
    volume: playback.volume ?? 1,
    startedAt: playback.startedAt || null,
    endedAt: playback.endedAt || null,
    playedSeconds: playback.playedSeconds || 0,
  };
};

/** Live transport state read off Room.nowPlaying. */
const serializeNowPlaying = (room, { item = null } = {}) => {
  const np = room?.nowPlaying || {};
  return {
    queueItemId: np.queueItemId ? String(np.queueItemId) : null,
    songId: np.songId ? String(np.songId) : null,
    engine: np.engine || null,
    status: np.status || 'idle',
    positionSec: np.positionSec || 0,
    startedAt: np.startedAt || null,
    pausedAt: np.pausedAt || null,
    transpose: clamp(np.transpose ?? 0, TRANSPOSE_MIN, TRANSPOSE_MAX),
    tempo: clamp(np.tempo ?? 1, TEMPO_MIN, TEMPO_MAX),
    melodyGuideOn: np.melodyGuideOn ?? true,
    melodyTrack: np.melodyTrack ?? 4,
    mutedTracks: np.mutedTracks || [],
    masterVolume: np.masterVolume ?? 1,
    score: np.score ?? null,
    scoreLabel: np.scoreLabel || null,
    // The client renders the current number straight off this, so a guest who
    // joins mid-song sees the title without a second request.
    song: item ? serializeQueueItem(item) : null,
  };
};

/** A room guest, minus socket ids and anything host-only. */
const serializeGuest = (guest) => ({
  guestId: guest.guestId,
  nickname: guest.nickname,
  avatar: guest.avatar || null,
  role: guest.role,
  isOnline: Boolean(guest.isOnline),
  songsQueued: guest.songsQueued || 0,
  joinedAt: guest.joinedAt,
});

/**
 * The full room snapshot. This is what `room:state` carries, and it is
 * deliberately the same field set the REST endpoint returns so the client's
 * normaliser works on either source.
 */
const serializeRoomState = (room, { queue = [], includeHistory = false } = {}) => ({
  room: {
    id: String(room._id),
    joinCode: room.joinCode,
    name: room.name,
    status: room.status,
    hostName: room.hostName,
    guestCount: room.guests.filter((g) => g.isOnline).length,
    connectionCount: room.connectionCount || 0,
    queueLength: queue.filter((q) => q.status === 'pending' || q.status === 'playing').length,
    queueRevision: room.queueRevision,
    settings: {
      allowGuestQueue: room.settings?.allowGuestQueue ?? true,
      requireApproval: room.settings?.requireApproval ?? false,
      maxQueuePerGuest: room.settings?.maxQueuePerGuest ?? 5,
      allowYouTubeSearch: room.settings?.allowYouTubeSearch ?? true,
      allowGuestControls: room.settings?.allowGuestControls ?? true,
      autoAdvance: room.settings?.autoAdvance ?? true,
      gapBetweenSongsSec: room.settings?.gapBetweenSongsSec ?? 3,
      reactionCooldownMs: room.settings?.reactionCooldownMs ?? 1500,
      theme: room.settings?.theme || 'midnight',
    },
    nowPlaying: serializeNowPlaying(room, {
      item: queue.find(
        (q) => String(q.id || q._id) === String(room.nowPlaying?.queueItemId)
      ),
    }),
    guests: room.guests.filter((g) => g.isOnline).map(serializeGuest),
    createdAt: room.createdAt,
    lastActivityAt: room.lastActivityAt,
  },
  queue: queue.map(serializeQueueItem),
  ...(includeHistory ? { history: room.history || [] } : {}),
});

const clamp = (value, min, max) => Math.min(Math.max(Number(value) || 0, min), max);

module.exports = {
  serializeQueueItem,
  serializePlayback,
  serializeNowPlaying,
  serializeGuest,
  serializeRoomState,
  clamp,
};
