'use strict';

/**
 * Socket.IO event registry — Phase 1 declares the full contract so the client
 * and server are written against one vocabulary. Phase 2 replaces the stubs
 * with Redis-free in-memory handlers backed by Room/QueueItem writes.
 */

// ── Client → Server ────────────────────────────────────────────────────────
const CLIENT_EVENTS = Object.freeze({
  // room lifecycle
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_HEARTBEAT: 'room:heartbeat',

  // queue
  QUEUE_ADD: 'queue:add',
  QUEUE_REMOVE: 'queue:remove',
  QUEUE_REORDER: 'queue:reorder',
  QUEUE_CLEAR: 'queue:clear',
  QUEUE_APPROVE: 'queue:approve',

  // playback transport
  PLAYBACK_PLAY: 'playback:play',
  PLAYBACK_PAUSE: 'playback:pause',
  PLAYBACK_RESUME: 'playback:resume',
  PLAYBACK_NEXT: 'playback:next',
  PLAYBACK_PREV: 'playback:prev',
  PLAYBACK_SEEK: 'playback:seek',
  PLAYBACK_REPLAY: 'playback:replay',
  PLAYBACK_VOLUME: 'playback:volume',

  // engine B (MIDI/KAR)
  MIDI_TRANSPOSE: 'midi:transpose',
  MIDI_TEMPO: 'midi:tempo',
  MIDI_GUIDE_TOGGLE: 'midi:guideToggle',
  MIDI_TRACK_MUTE: 'midi:trackMute',

  // engine A (YouTube)
  YOUTUBE_LOAD: 'youtube:load',

  // The stage screen reports the end of a track. Only the host may send this —
  // it is what drives auto-advance through the queue.
  SONG_ENDED: 'song:ended',

  // social
  REACTION_SEND: 'reaction:send',

  // host-only
  ROOM_LOCK: 'room:lock',
  ROOM_SETTINGS: 'room:settings',
});

// ── Server → Client ────────────────────────────────────────────────────────
const SERVER_EVENTS = Object.freeze({
  ROOM_STATE: 'room:state',
  ROOM_GUESTS: 'room:guests',
  ROOM_CLOSED: 'room:closed',
  ROOM_LOCKED: 'room:locked',

  QUEUE_UPDATED: 'queue:updated',
  QUEUE_ITEM_ADDED: 'queue:itemAdded',
  QUEUE_ITEM_REMOVED: 'queue:itemRemoved',

  SONG_STARTED: 'song:started',
  SONG_ENDED: 'song:ended',
  SONG_SCORED: 'song:scored',

  PLAYBACK_STATE: 'playback:state',
  MIDI_STATE: 'midi:state',

  REACTION_BROADCAST: 'reaction:broadcast',

  ERROR: 'server:error',
  NOTICE: 'server:notice',
});

// ── Rooms (socket.io channels) ─────────────────────────────────────────────
const channels = (joinCode) => ({
  room: `room:${joinCode}`,
  hosts: `room:${joinCode}:hosts`,
  guests: `room:${joinCode}:guests`,
});

module.exports = { CLIENT_EVENTS, SERVER_EVENTS, channels };
