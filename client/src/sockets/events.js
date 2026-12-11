/**
 * Client mirror of the server event registry (server/src/sockets/events.js).
 * One vocabulary for both sides — drift here is the classic source of a silent
 * "I added a song and nothing happened" bug.
 */
export const CLIENT_EVENTS = {
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_HEARTBEAT: 'room:heartbeat',

  QUEUE_ADD: 'queue:add',
  QUEUE_REMOVE: 'queue:remove',
  QUEUE_REORDER: 'queue:reorder',
  QUEUE_CLEAR: 'queue:clear',
  QUEUE_APPROVE: 'queue:approve',

  PLAYBACK_PLAY: 'playback:play',
  PLAYBACK_PAUSE: 'playback:pause',
  PLAYBACK_RESUME: 'playback:resume',
  PLAYBACK_NEXT: 'playback:next',
  PLAYBACK_PREV: 'playback:prev',
  PLAYBACK_SEEK: 'playback:seek',
  PLAYBACK_REPLAY: 'playback:replay',
  PLAYBACK_VOLUME: 'playback:volume',

  MIDI_TRANSPOSE: 'midi:transpose',
  MIDI_TEMPO: 'midi:tempo',
  MIDI_GUIDE_TOGGLE: 'midi:guideToggle',
  MIDI_TRACK_MUTE: 'midi:trackMute',

  YOUTUBE_LOAD: 'youtube:load',

  /** The stage screen reports the end of a track — only the host may send this. */
  SONG_ENDED: 'song:ended',

  REACTION_SEND: 'reaction:send',

  ROOM_LOCK: 'room:lock',
  ROOM_SETTINGS: 'room:settings',
};

export const SERVER_EVENTS = {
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
};

export const REACTIONS = ['👏', '🔥', '❤️', '😂', '🎉', '😮', '💯', '🎤'];

export const PLAYBACK_ENGINE = { YOUTUBE: 'youtube', MIDI: 'midi' };

export const TRANSPOSE_RANGE = { min: -6, max: 6 };

export const TEMPO_RANGE = { min: 0.5, max: 1.5, step: 0.05 };

/** Human-readable text for every error code the server's ack contract sends. */
export const SOCKET_ERROR_TEXT = {
  NOT_IN_ROOM: 'You are not in this room yet',
  ROOM_NOT_FOUND: 'That room is no longer active',
  ROOM_LOCKED: 'The host locked this room',
  ROOM_CLOSED: 'This room has been closed',
  HOST_ONLY: 'Only the host can do that',
  GUEST_ONLY: 'Guests only',
  QUEUE_DISABLED: 'The host turned off guest queueing',
  QUEUE_FULL: 'The queue is full',
  GUEST_LIMIT: 'You have reached your song limit for this room',
  SONG_NOT_FOUND: 'That song is not in the songbook',
  SONG_NOT_PLAYABLE: 'That song cannot be played yet',
  NOTHING_PLAYING: 'Nothing is playing right now',
  NOTHING_QUEUED: 'The queue is empty',
  ITEM_NOT_FOUND: 'That song is no longer in the queue',
  ALREADY_QUEUED: 'That song is already in the queue',
  CONTROLS_DISABLED: 'Only the host can control playback',
  THROTTLED: 'Slow down a little',
  BAD_ARGUMENT: 'Something was not right with that request',
  INTERNAL: 'Something went wrong — try again',
};

export const errorText = (code, fallback) => SOCKET_ERROR_TEXT[code] || fallback || 'Something went wrong';
