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
