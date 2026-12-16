'use strict';

/**
 * Transport + engine controls.
 *
 * The design rule that keeps the TV and the phones in agreement: the **host**
 * is the only device that actually renders audio. Guests send intent, the
 * server records the resulting state on Room.nowPlaying, and every device
 * receives the same `playback:state`. Nothing is inferred locally, so a phone
 * that reconnects mid-song gets the truth instead of guessing.
 */

const Song = require('../models/Song');
const QueueItem = require('../models/QueueItem');
const { TRANSPOSE_MIN, TRANSPOSE_MAX, TEMPO_MIN, TEMPO_MAX } = require('../config/constants');
const { CLIENT_EVENTS, SERVER_EVENTS, channels } = require('./events');
const roomCache = require('./roomCache');
const {
  buildSnapshot,
  broadcastQueue,
  broadcastToRoom,
  ioOf,
} = require('./rooms.handler');
const {
  contextFor,
  assertCanControl,
  startNextIfIdle,
  beginPlayback,
  renumberItems,
  syncRoomQueue,
} = require('./queueHelpers.lazy');
const { serializeQueueItem, serializeNowPlaying } = require('./serializers');
const { ERR, ok, socketError, guard } = require('./ack');

/** Pushes the transport state to the room (and optionally one socket alone). */
const emitPlayback = async (socket, room, { toSocket = null } = {}) => {
  const payload = serializeNowPlaying(room);
  if (toSocket) {
    // Unicast to a specific socket, wherever it lives: rooms are
    // namespace-scoped, so look the socket up on both surfaces rather than
    // addressing its personal room on the default namespace `/`.
    const target = io.of('/host').sockets.get(toSocket) ?? io.of('/remote').sockets.get(toSocket);
    target?.emit(SERVER_EVENTS.PLAYBACK_STATE, payload);
    return payload;
  }
  // Rooms are namespace-scoped: `io.to(channel)` only reaches the default
  // namespace `/`, where no screen ever joins. Broadcast on both surfaces.
  broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.PLAYBACK_STATE, payload);
  return payload;
};

/** Shared guard: room + session + permission to drive playback. */
const controlContext = async (socket, { hostOnly = false } = {}) => {
  const { room, session } = await contextFor(socket, { requireHost: hostOnly });
  if (!hostOnly) assertCanControl(room, session);
  return { room, session };
};

/** `playback:play` — start the current item, or pull the next one up. */
const handlePlay = guard(
  async (socket, { ack }) => {
    const { room } = await controlContext(socket);

    if (room.nowPlaying?.status === 'playing') {
      return ok(ack, { nowPlaying: serializeNowPlaying(room), changed: false });
    }

    if (room.nowPlaying?.queueItemId && room.nowPlaying.status === 'paused') {
      room.nowPlaying.status = 'playing';
      room.nowPlaying.pausedAt = null;
      // Shift startedAt so elapsed time ignores the pause.
      room.nowPlaying.startedAt = new Date(Date.now() - (room.nowPlaying.positionSec || 0) * 1000);
      await room.save();
      roomCache.invalidate(room.joinCode);

      const nowPlaying = await emitPlayback(socket, room);
      await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'resume' });
      return ok(ack, { nowPlaying, changed: true });
    }

    const started = await startNextIfIdle(socket, room.joinCode);
    if (!started) throw socketError(ERR.NOTHING_QUEUED, 'The queue is empty');
    return ok(ack, { nowPlaying: started.nowPlaying, item: started.item });
  },
  { label: 'playback:play' }
);

/** `playback:pause` — freezes the position; the host stops its own audio. */
const handlePause = guard(
  async (socket, { ack }) => {
    const { room } = await controlContext(socket);
    if (room.nowPlaying?.status !== 'playing') {
      throw socketError(ERR.NOTHING_PLAYING, 'Nothing is playing');
    }

    room.nowPlaying.status = 'paused';
    room.nowPlaying.pausedAt = new Date();
    room.nowPlaying.positionSec = Math.max(
      0,
      Math.round((Date.now() - new Date(room.nowPlaying.startedAt).getTime()) / 1000)
    );
    await room.save();
    roomCache.invalidate(room.joinCode);

    const nowPlaying = await emitPlayback(socket, room);
    ok(ack, { nowPlaying });
  },
  { label: 'playback:pause' }
);

/** `playback:resume` — an explicit alias so a UI can bind two buttons cleanly. */
const handleResume = handlePlay;

/**
 * `playback:next` — ends the current item as skipped and starts the next.
 * Skipping from the middle of the queue is the single most-used control at a
 * party, so it is also what "the song finished" calls.
 */
const handleNext = guard(
  async (socket, { ack }) => {
    const { room, session } = await controlContext(socket);
    const skipping = room.nowPlaying?.queueItemId;

    if (skipping) {
      const current = await QueueItem.findById(skipping);
      if (current && current.status === 'playing') {
        await current.markSkipped(session.isHost ? 'host' : 'guest');
        await renumberItems(room._id);
      }
    }

    // Force the advance: the "already playing" guard in startNextIfIdle would
    // otherwise refuse, because we are mid-transition.
    room.nowPlaying.status = 'idle';
    room.nowPlaying.queueItemId = null;
    room.nowPlaying.startedAt = null;
    await room.save();
    roomCache.invalidate(room.joinCode);

    const started = await startNextIfIdle(socket, room.joinCode);

    if (!started) {
      const snapshot = await buildSnapshot(room.joinCode);
      broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.ROOM_STATE, {
        ...snapshot,
        reason: 'queue-empty',
      });
      return ok(ack, { exhausted: true, nowPlaying: null });
    }

    ok(ack, { nowPlaying: started.nowPlaying, item: started.item });
    return started;
  },
  { label: 'playback:next' }
);

/**
 * `playback:replay` — restarts the current song from zero. Videoke machines
 * get this button abused constantly, so it is cheap: no queue writes at all.
 */
const handleReplay = guard(
  async (socket, { ack }) => {
    const { room } = await controlContext(socket);

    let queueItemId = room.nowPlaying?.queueItemId;

    // Kung wala pang queueItemId (nabuo na ang kanta), kunin ang huling played item mula sa history.
    if (!queueItemId) {
      const lastHistory = room.history?.[room.history.length - 1];
      if (!lastHistory) {
        throw socketError(ERR.NOTHING_PLAYING, 'Nothing to replay');
      }
      queueItemId = lastHistory.songId;
    }

    room.nowPlaying.queueItemId = queueItemId;
    room.nowPlaying.positionSec = 0;
    room.nowPlaying.status = 'playing';
    room.nowPlaying.startedAt = new Date();
    room.nowPlaying.pausedAt = null;
    await room.save();
    roomCache.invalidate(room.joinCode);

    const nowPlaying = await emitPlayback(socket, room);
    ok(ack, { nowPlaying, replay: true });
  },
  { label: 'playback:replay' }
);

/** `playback:seek` — jumps within the current song; position is clamped. */
const handleSeek = guard(
  async (socket, { ack, args }) => {
    const { seconds } = args[0] || {};
    const { room } = await controlContext(socket);
    if (!room.nowPlaying?.queueItemId) {
      throw socketError(ERR.NOTHING_PLAYING, 'Nothing is playing');
    }

    const target = Number(seconds);
    if (!Number.isFinite(target) || target < 0) {
      throw socketError(ERR.BAD_ARGUMENT, 'seconds must be a positive number');
    }

    const duration = await currentDuration(room);
    const clamped = duration ? Math.min(target, duration) : target;

    room.nowPlaying.positionSec = Math.round(clamped);
    if (room.nowPlaying.status === 'playing') room.nowPlaying.startedAt = new Date();
    await room.save();
    roomCache.invalidate(room.joinCode);

    const nowPlaying = await emitPlayback(socket, room);
    ok(ack, { nowPlaying });
  },
  { label: 'playback:seek' }
);

/** `playback:volume` — the stage volume lives on the TV, but guests may set it. */
const handleVolume = guard(
  async (socket, { ack, args }) => {
    const { volume } = args[0] || {};
    const { room } = await controlContext(socket);

    const level = Number(volume);
    if (!Number.isFinite(level) || level < 0 || level > 1) {
      throw socketError(ERR.BAD_ARGUMENT, 'volume must be between 0 and 1');
    }

    room.nowPlaying.masterVolume = level;
    await room.save();
    roomCache.invalidate(room.joinCode);

    const nowPlaying = await emitPlayback(socket, room);
    ok(ack, { nowPlaying });
  },
  { label: 'playback:volume' }
);

// ── Engine B: MIDI/KAR live controls ───────────────────────────────────────

/**
 * `midi:transpose` — shifts the key without touching tempo. This is the control
 * that makes a videoke machine feel real, and it is why the synth holds the
 * whole song in memory rather than streaming it.
 */
const handleTranspose = guard(
  async (socket, { ack, args }) => {
    const { semitones, delta } = args[0] || {};
    const { room } = await midiContext(socket);

    const base = Number.isFinite(Number(semitones))
      ? Number(semitones)
      : (room.nowPlaying.transpose || 0) + (Number(delta) || 0);

    room.nowPlaying.transpose = clamp(base, TRANSPOSE_MIN, TRANSPOSE_MAX);
    await persistPlayback(room);

    const nowPlaying = await emitPlayback(socket, room);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.MIDI_STATE, {
      transpose: room.nowPlaying.transpose,
      tempo: room.nowPlaying.tempo,
      melodyGuideOn: room.nowPlaying.melodyGuideOn,
      melodyTrack: room.nowPlaying.melodyTrack,
      mutedTracks: room.nowPlaying.mutedTracks,
    });
    ok(ack, { nowPlaying });
  },
  { label: 'midi:transpose' }
);

/** `midi:tempo` — 0.5× to 1.5×, clamped because outside that it stops being karaoke. */
const handleTempo = guard(
  async (socket, { ack, args }) => {
    const { tempo, delta } = args[0] || {};
    const { room } = await midiContext(socket);

    const base = Number.isFinite(Number(tempo))
      ? Number(tempo)
      : (room.nowPlaying.tempo || 1) + (Number(delta) || 0);

    room.nowPlaying.tempo = clamp(base, TEMPO_MIN, TEMPO_MAX);
    // Tempo changes the wall-clock rate, so the elapsed-position anchor moves with it.
    if (room.nowPlaying.status === 'playing') room.nowPlaying.startedAt = new Date();
    await persistPlayback(room);

    const nowPlaying = await emitPlayback(socket, room);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.MIDI_STATE, {
      transpose: room.nowPlaying.transpose,
      tempo: room.nowPlaying.tempo,
      melodyGuideOn: room.nowPlaying.melodyGuideOn,
      melodyTrack: room.nowPlaying.melodyTrack,
      mutedTracks: room.nowPlaying.mutedTracks,
    });
    ok(ack, { nowPlaying });
  },
  { label: 'midi:tempo' }
);

/**
 * `midi:guideToggle` — mutes/unmutes the lead melody channel. Track 4 by
 * convention; the singer turns it off when they know the song.
 */
const handleGuideToggle = guard(
  async (socket, { ack, args }) => {
    const payload = args[0] || {};
    const { room } = await midiContext(socket);

    const on = payload.on === undefined ? !room.nowPlaying.melodyGuideOn : Boolean(payload.on);
    room.nowPlaying.melodyGuideOn = on;

    const track = room.nowPlaying.melodyTrack || 4;
    const muted = new Set(room.nowPlaying.mutedTracks || []);
    if (on) muted.delete(track);
    else muted.add(track);
    room.nowPlaying.mutedTracks = [...muted].sort((a, b) => a - b);

    await persistPlayback(room);
    const nowPlaying = await emitPlayback(socket, room);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.MIDI_STATE, {
      transpose: room.nowPlaying.transpose,
      tempo: room.nowPlaying.tempo,
      melodyGuideOn: on,
      melodyTrack: track,
      mutedTracks: room.nowPlaying.mutedTracks,
    });
    ok(ack, { nowPlaying });
  },
  { label: 'midi:guideToggle' }
);

/** `midi:trackMute` — any single channel, for stripping a drum or bass line. */
const handleTrackMute = guard(
  async (socket, { ack, args }) => {
    const { track, muted } = args[0] || {};
    const { room } = await midiContext(socket);

    const n = Number(track);
    if (!Number.isInteger(n) || n < 1 || n > 16) {
      throw socketError(ERR.BAD_ARGUMENT, 'track must be a channel from 1 to 16');
    }

    const set = new Set(room.nowPlaying.mutedTracks || []);
    if (muted === true) set.add(n);
    else if (muted === false) set.delete(n);
    else set.has(n) ? set.delete(n) : set.add(n);

    room.nowPlaying.mutedTracks = [...set].sort((a, b) => a - b);
    // Muting the guide channel by hand is the same intent as the toggle.
    if (n === (room.nowPlaying.melodyTrack || 4)) {
      room.nowPlaying.melodyGuideOn = !set.has(n);
    }

    await persistPlayback(room);
    const nowPlaying = await emitPlayback(socket, room);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.MIDI_STATE, {
      transpose: room.nowPlaying.transpose,
      tempo: room.nowPlaying.tempo,
      melodyGuideOn: room.nowPlaying.melodyGuideOn,
      melodyTrack: room.nowPlaying.melodyTrack,
      mutedTracks: room.nowPlaying.mutedTracks,
    });
    ok(ack, { nowPlaying });
  },
  { label: 'midi:trackMute' }
);

// ── Song end ───────────────────────────────────────────────────────────────

/**
 * Generates the end-of-song score server-side so every screen agrees on the
 * same number. There is no microphone pitch-matching in this app (and none is
 * attempted here) — the score is a deterministic, lighthearted 0-100 number
 * keyed off the song, so the same song always earns the same result.
 */
const scoreLabels = [
  'Needs more practice', 'Getting there', 'Not bad', 'Solid',
  'Great job', 'Wonderful', 'SALAMAT!', 'Star quality', 'Legendary',
];

const hashCode = (s) => {
  let h = 0;
  for (let i = 0; i < String(s).length; i++) h = ((h << 5) - h + String(s).charCodeAt(i)) | 0;
  return h;
};

const generateScore = ({ songId, title, songCode }) => {
  const seed = hashCode(`${songId}|${title}|${songCode || ''}`);
  // Deterministic but spread across the fun range; 70+ is "good".
  const score = 55 + (Math.abs(seed) % 45);
  const band = Math.min(Math.floor(score / 10), scoreLabels.length - 1);
  return { score, scoreLabel: scoreLabels[band] };
};

/**
 * `song:ended` — sent by the host TV when the player reaches the end.
 * Ownership is asserted against the reported queueItemId, so a stale `ended`
 * from a previous song cannot skip the one now playing.
 */
const handleSongEnded = guard(
  async (socket, { ack, args }) => {
    const { queueItemId } = args[0] || {};
    // The client may echo a score, but it is never trusted: no real pitch
    // matching exists, so the server generates the authoritative number.
    const { room, session } = await contextFor(socket);

    if (!session.isHost) throw socketError(ERR.HOST_ONLY, 'Only the stage screen ends a song');
    if (!queueItemId) throw socketError(ERR.BAD_ARGUMENT, 'queueItemId is required');

    const current = await QueueItem.findById(queueItemId);
    if (!current || String(current.room) !== String(room._id)) {
      throw socketError(ERR.ITEM_NOT_FOUND, 'That song is not in this room');
    }
    // A late `ended` for a song already superseded must not advance the queue.
    if (
      room.nowPlaying.queueItemId &&
      String(room.nowPlaying.queueItemId) !== String(queueItemId)
    ) {
      return ok(ack, { ignored: true, reason: 'stale-end-event' });
    }
    if (current.status !== 'playing') {
      return ok(ack, { ignored: true, reason: 'not-playing' });
    }

    const scoreResult = generateScore({
      songId: current.song,
      title: current.songSnapshot?.title || '',
      songCode: current.songSnapshot?.songCode || null,
    });
    const { score, scoreLabel } = scoreResult;

    await current.markPlayed({ score, scoreLabel });

    const playedSeconds = current.playback?.playedSeconds;

    room.history.push({
      songId: current.song,
      title: current.songSnapshot?.title,
      artist: current.songSnapshot?.artist,
      singerName: current.singerName,
      sungAt: new Date(),
      score,
      playedSeconds,
    });
    // Keep the setlist bounded — an eight-hour party would otherwise grow it forever.
    if (room.history.length > 200) room.history = room.history.slice(-200);

    room.nowPlaying.status = 'idle';
    room.nowPlaying.queueItemId = null;
    room.nowPlaying.startedAt = null;
    room.nowPlaying.positionSec = 0;
    room.nowPlaying.score = score;
    room.nowPlaying.scoreLabel = scoreLabel;
    await room.save();
    roomCache.invalidate(room.joinCode);

    const gap = room.settings?.gapBetweenSongsSec ?? 3;
    const endedPayload = {
      item: serializeQueueItem(current),
      score,
      scoreLabel,
      playedSeconds,
      autoAdvance: room.settings?.autoAdvance ?? true,
      gapBetweenSongsSec: gap,
    };
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.SONG_ENDED, endedPayload);
    broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.SONG_SCORED, {
      item: serializeQueueItem(current),
      score,
      scoreLabel,
      playedSeconds,
    });

    ok(ack, { ended: true, ...endedPayload });

    // Auto-advance is the default videoke behaviour. It is deferred by
    // gapBetweenSongsSec so the score card actually has time to be seen before
    // the next number starts. With autoAdvance off the host is MC and starts
    // each song by hand.
    if (endedPayload.autoAdvance) {
      setTimeout(async () => {
        try {
          const started = await startNextIfIdle(socket, room.joinCode);
          if (!started) {
            const snapshot = await buildSnapshot(room.joinCode);
            broadcastToRoom(ioOf(socket), channels(room.joinCode).room, SERVER_EVENTS.ROOM_STATE, {
              ...snapshot,
              reason: 'queue-empty',
            });
          }
        } catch (err) {
          // A failed auto-advance is not fatal — the host can start the next
          // song manually. Leave the room idle rather than crashing the socket.
          console.warn('[playback] auto-advance after song end failed:', err.message);
        }
      }, gap * 1000);
      return endedPayload;
    }

    await broadcastQueue(ioOf(socket), room.joinCode, { reason: 'ended' });
    return endedPayload;
  },
  { label: 'song:ended' }
);

// ── helpers ────────────────────────────────────────────────────────────────

/** MIDI controls only make sense for the engine that has them. */
const midiContext = async (socket) => {
  const { room } = await controlContext(socket);
  if (!room.nowPlaying?.queueItemId) {
    throw socketError(ERR.NOTHING_PLAYING, 'Nothing is playing');
  }
  if (room.nowPlaying.engine !== 'midi') {
    throw socketError(ERR.BAD_ARGUMENT, 'Key and tempo apply to MIDI/KAR songs only');
  }
  return { room };
};

/** Persists engine settings on both the room and the queue item. */
const persistPlayback = async (room) => {
  await room.save();
  if (room.nowPlaying?.queueItemId) {
    await QueueItem.updateOne(
      { _id: room.nowPlaying.queueItemId },
      {
        $set: {
          'playback.transpose': room.nowPlaying.transpose,
          'playback.tempo': room.nowPlaying.tempo,
          'playback.melodyGuideOn': room.nowPlaying.melodyGuideOn,
          'playback.melodyTrack': room.nowPlaying.melodyTrack,
          'playback.mutedTracks': room.nowPlaying.mutedTracks,
        },
      }
    );
  }
  roomCache.invalidate(room.joinCode);
};

const currentDuration = async (room) => {
  if (!room.nowPlaying?.queueItemId) return 0;
  const item = await QueueItem.findById(room.nowPlaying.queueItemId).lean();
  return item?.songSnapshot?.durationSec || 0;
};

const clamp = (value, min, max) => Math.min(Math.max(Number(value) || 0, min), max);

module.exports = {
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
  emitPlayback,
  persistPlayback,
  clamp,
};