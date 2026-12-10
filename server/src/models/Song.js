'use strict';

const mongoose = require('mongoose');
const { SONG_SOURCE, PLAYBACK_ENGINE, DEFAULT_MELODY_TRACK } = require('../config/constants');
const { slugify } = require('../utils/slug');

const { Schema } = mongoose;

/**
 * MIDI/KAR sub-document — everything the browser engine (Phase 4) needs to
 * synthesize the track without re-parsing it, plus bookkeeping for uploads.
 */
const midiSchema = new Schema(
  {
    url: { type: String, required: true }, // e.g. /uploads/midi/myway-123.mid
    originalName: String,
    fileSize: Number, // bytes
    checksum: { type: String, index: true }, // sha1 — duplicate detection
    format: { type: String, enum: ['mid', 'kar', 'midi', 'rmi'], default: 'mid' },

    // Header chunk (MThd)
    formatType: { type: Number, min: 0, max: 2 }, // 0 single-track, 1 multi, 2 pattern
    trackCount: Number,
    ticksPerBeat: Number,
    durationSec: Number,

    tempoBpm: Number, // first tempo event; the engine reads the full tempo map itself
    timeSignature: { type: String, default: '4/4' },
    keySignature: String, // e.g. "C", "Am", "F#"

    // Lyrics (KAR 0x05 text / 0x01 text meta-events)
    hasLyrics: { type: Boolean, default: false },
    lyricTrack: Number,
    lyricLineCount: { type: Number, default: 0 },
    language: { type: String, default: 'en' },
    encoding: { type: String, default: 'latin1' }, // KAR files are rarely UTF-8
  },
  { _id: false }
);

/**
 * YouTube sub-document. `videoId` is the only field the player truly needs;
 * the rest is cached search metadata so the queue renders without a re-query.
 */
const youtubeSchema = new Schema(
  {
    videoId: { type: String, required: true, index: true },
    url: String,
    thumbnail: String,
    durationSec: Number,
    channelTitle: String,
    viewCount: Number,
    publishedAt: Date,
    isLive: { type: Boolean, default: false },
    searchQuery: String, // the raw query that surfaced it, for analytics
  },
  { _id: false }
);

/**
 * Per-song playback hints. Videoke conventions differ between discs, so the
 * values are data, not constants: the admin can pin the melody channel.
 */
const trackConfigSchema = new Schema(
  {
    melodyTrack: { type: Number, default: DEFAULT_MELODY_TRACK, min: 1, max: 16 },
    muteTrackOnGuide: { type: Boolean, default: true },
    drumTrack: { type: Number, default: 10, min: 1, max: 16 },
    initialTranspose: { type: Number, default: 0, min: -12, max: 12 },
    initialTempo: { type: Number, default: 1, min: 0.5, max: 1.5 },
    soundfontId: { type: Schema.Types.ObjectId, ref: 'SoundFont', default: null },
    trackOverrides: {
      type: [
        new Schema(
          {
            track: { type: Number, required: true, min: 1, max: 16 },
            instrument: Number, // General MIDI program 0-127
            volume: { type: Number, min: 0, max: 127 },
            pan: { type: Number, min: 0, max: 127 },
            muted: { type: Boolean, default: false },
            isMelody: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
  },
  { _id: false }
);

const songSchema = new Schema(
  {
    // ── Identity ─────────────────────────────────────────────────────────
    title: { type: String, required: [true, 'Title is required'], trim: true, maxlength: 200 },
    titleSlug: { type: String, index: true },
    artist: { type: String, trim: true, default: 'Unknown Artist', maxlength: 200, index: true },
    artistSlug: { type: String, index: true },

    /** Classic 5-digit videoke songbook number, e.g. "00101". */
    songCode: {
      type: String,
      trim: true,
      uppercase: true,
      match: [/^\d{5}$/, 'Song code must be exactly 5 digits'],
    },

    // ── Discovery ────────────────────────────────────────────────────────
    language: { type: String, default: 'en', index: true },
    genre: { type: String, trim: true, default: 'OPM' },
    tags: { type: [String], default: [], index: true },
    album: String,
    year: Number,
    coverUrl: String,

    // ── Engine routing ───────────────────────────────────────────────────
    source: {
      type: String,
      enum: Object.values(SONG_SOURCE),
      default: SONG_SOURCE.LOCAL,
      index: true,
    },
    engine: {
      type: String,
      enum: Object.values(PLAYBACK_ENGINE),
      default: PLAYBACK_ENGINE.MIDI,
      index: true,
    },

    midi: { type: midiSchema, default: null },
    youtube: { type: youtubeSchema, default: null },
    trackConfig: { type: trackConfigSchema, default: () => ({}) },

    // ── Playback + ranking ───────────────────────────────────────────────
    durationSec: { type: Number, default: 0, min: 0 },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard', null], default: null },
    playCount: { type: Number, default: 0, min: 0 },
    lastPlayedAt: Date,

    // ── Lifecycle ────────────────────────────────────────────────────────
    isActive: { type: Boolean, default: true, index: true },
    isFeatured: { type: Boolean, default: false, index: true },
    uploadedBy: { type: String, default: 'system' },
    notes: String,
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true, versionKey: false },
  }
);

// ── Indexes ────────────────────────────────────────────────────────────────
// Uniqueness is scoped to active songs so a re-upload can revive a deleted row.
songSchema.index(
  { songCode: 1 },
  {
    unique: true,
    partialFilterExpression: { songCode: { $type: 'string' }, isActive: true },
    name: 'unique_active_song_code',
  }
);
songSchema.index(
  { 'youtube.videoId': 1 },
  {
    unique: true,
    partialFilterExpression: { 'youtube.videoId': { $type: 'string' } },
    name: 'unique_youtube_video',
  }
);
songSchema.index({ 'midi.checksum': 1 }, { name: 'midi_checksum' });

// Search: title first because it is the most selective, then artist.
songSchema.index({ titleSlug: 1, artistSlug: 1 }, { name: 'title_artist' });
songSchema.index(
  { title: 'text', artist: 'text', tags: 'text', album: 'text' },
  { name: 'song_text_search', weights: { title: 10, artist: 5, tags: 2, album: 1 } }
);
songSchema.index({ playCount: -1 }, { name: 'popular' });
songSchema.index({ createdAt: -1 }, { name: 'recent' });

// ── Virtuals ───────────────────────────────────────────────────────────────
songSchema.virtual('displayName').get(function displayName() {
  return `${this.artist} — ${this.title}`;
});

songSchema.virtual('streamUrl').get(function streamUrl() {
  return this.midi?.url || this.youtube?.url || null;
});

/** True when the host screen can render a syllable wipe for this song. */
songSchema.virtual('supportsLyricWipe').get(function supportsLyricWipe() {
  return this.engine === PLAYBACK_ENGINE.MIDI && Boolean(this.midi?.hasLyrics);
});

// ── Hooks ──────────────────────────────────────────────────────────────────
songSchema.pre('validate', function syncDerivedFields(next) {
  if (this.title) this.titleSlug = slugify(this.title);
  if (this.artist) this.artistSlug = slugify(this.artist);

  // Keep `engine` consistent with `source` so the queue never routes wrongly.
  if (this.source === SONG_SOURCE.YOUTUBE) {
    this.engine = PLAYBACK_ENGINE.YOUTUBE;
    if (!this.youtube?.videoId) {
      return next(new Error('A YouTube song requires youtube.videoId'));
    }
  } else if (this.source === SONG_SOURCE.LOCAL) {
    this.engine = PLAYBACK_ENGINE.MIDI;
    if (!this.midi?.url) {
      return next(new Error('A local song requires midi.url'));
    }
  }
  return next();
});

// ── Statics ────────────────────────────────────────────────────────────────
songSchema.statics.findByCode = function findByCode(code) {
  return this.findOne({ songCode: String(code).trim().toUpperCase(), isActive: true });
};

songSchema.statics.findByVideoId = function findByVideoId(videoId) {
  return this.findOne({ 'youtube.videoId': videoId, isActive: true });
};

songSchema.statics.bumpPlayCount = function bumpPlayCount(songId) {
  return this.findByIdAndUpdate(
    songId,
    { $inc: { playCount: 1 }, $set: { lastPlayedAt: new Date() } },
    { new: true }
  );
};

// ── Methods ────────────────────────────────────────────────────────────────
songSchema.methods.toQueueSnapshot = function toQueueSnapshot() {
  return {
    songId: this._id,
    title: this.title,
    artist: this.artist,
    songCode: this.songCode,
    engine: this.engine,
    durationSec: this.durationSec,
    youtubeVideoId: this.youtube?.videoId || null,
    midiUrl: this.midi?.url || null,
    hasLyrics: Boolean(this.midi?.hasLyrics),
    coverUrl: this.coverUrl || this.youtube?.thumbnail || null,
  };
};

songSchema.methods.softDelete = function softDelete() {
  this.isActive = false;
  return this.save();
};

module.exports = mongoose.models.Song || mongoose.model('Song', songSchema);
