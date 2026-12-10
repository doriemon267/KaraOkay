'use strict';

/**
 * Shared enums + tunables. Imported by models, controllers and (Phase 2) sockets
 * so the rules live in exactly one place.
 */

const SONG_SOURCE = Object.freeze({
  LOCAL: 'local', // uploaded .mid / .kar
  YOUTUBE: 'youtube', // queued by videoId
  EXTERNAL: 'external', // reserved: CDG / MP3+G / other future engines
});

const PLAYBACK_ENGINE = Object.freeze({
  YOUTUBE: 'youtube',
  MIDI: 'midi', // covers both .mid and .kar
});

const ROOM_STATUS = Object.freeze({
  OPEN: 'open',
  LOCKED: 'locked', // no new guests / no new queue items
  CLOSED: 'closed',
});

const QUEUE_STATUS = Object.freeze({
  PENDING: 'pending',
  PLAYING: 'playing',
  PLAYED: 'played',
  SKIPPED: 'skipped',
  REMOVED: 'removed',
});

const GUEST_ROLE = Object.freeze({
  HOST: 'host',
  GUEST: 'guest',
});

const TRANSPOSE_MIN = -6;
const TRANSPOSE_MAX = 6;
const TEMPO_MIN = 0.5; // 50 % speed
const TEMPO_MAX = 1.5; // 150 % speed

/** General-MIDI videoke convention: channel 4 (1-indexed) carries the lead melody. */
const DEFAULT_MELODY_TRACK = 4;

/** Ambiguous glyphs removed so a guest never mistypes a room code. */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const ALLOWED_MIDI_MIME = [
  'audio/midi',
  'audio/x-midi',
  'audio/mid',
  'audio/sp-midi',
  'application/x-midi',
  'application/octet-stream',
];

const ALLOWED_MIDI_EXT = ['.mid', '.midi', '.kar', '.rmi'];

const ALLOWED_SOUNDFONT_EXT = ['.sf2', '.sf3'];

module.exports = {
  SONG_SOURCE,
  PLAYBACK_ENGINE,
  ROOM_STATUS,
  QUEUE_STATUS,
  GUEST_ROLE,
  TRANSPOSE_MIN,
  TRANSPOSE_MAX,
  TEMPO_MIN,
  TEMPO_MAX,
  DEFAULT_MELODY_TRACK,
  ROOM_CODE_ALPHABET,
  ALLOWED_MIDI_MIME,
  ALLOWED_MIDI_EXT,
  ALLOWED_SOUNDFONT_EXT,
};
