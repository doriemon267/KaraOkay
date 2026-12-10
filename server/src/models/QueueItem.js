'use strict';

const mongoose = require('mongoose');
const { QUEUE_STATUS, PLAYBACK_ENGINE, TRANSPOSE_MIN, TRANSPOSE_MAX, TEMPO_MIN, TEMPO_MAX } =
  require('../config/constants');

const { Schema } = mongoose;

/**
 * A single "number" in the videoke queue. Denormalised song fields are stored
 * on purpose: a finished room's history must stay readable even if the song
 * record is later edited or soft-deleted.
 */
const queueItemSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'Room', required: true, index: true },
    roomCode: { type: String, uppercase: true, index: true },

    song: { type: Schema.Types.ObjectId, ref: 'Song', required: true, index: true },
    // Snapshot at add-time (renders the queue without populating Song).
    songSnapshot: {
      title: { type: String, required: true },
      artist: { type: String, default: 'Unknown Artist' },
      songCode: String,
      engine: { type: String, enum: Object.values(PLAYBACK_ENGINE) },
      durationSec: { type: Number, default: 0 },
      youtubeVideoId: String,
      midiUrl: String,
      hasLyrics: { type: Boolean, default: false },
      coverUrl: String,
    },

    // ── Who is singing ───────────────────────────────────────────────────
    singerName: { type: String, required: true, trim: true, maxlength: 40 },
    addedByGuestId: { type: String, default: null },
    addedByNickname: { type: String, default: null },

    // ── Position + lifecycle ─────────────────────────────────────────────
    position: { type: Number, required: true, min: 0, index: true },
    status: {
      type: String,
      enum: Object.values(QUEUE_STATUS),
      default: QUEUE_STATUS.PENDING,
      index: true,
    },
    /** Set when the host approved a held item (requireApproval rooms). */
    approved: { type: Boolean, default: true },
    approvedBy: { type: String, default: null },

    // ── Live playback parameters captured at play-time ───────────────────
    playback: {
      engine: { type: String, enum: [...Object.values(PLAYBACK_ENGINE), null], default: null },
      transpose: { type: Number, default: 0, min: TRANSPOSE_MIN, max: TRANSPOSE_MAX },
      tempo: { type: Number, default: 1, min: TEMPO_MIN, max: TEMPO_MAX },
      melodyGuideOn: { type: Boolean, default: true },
      melodyTrack: { type: Number, default: 4, min: 1, max: 16 },
      mutedTracks: { type: [Number], default: [] },
      volume: { type: Number, default: 1, min: 0, max: 1 },
      startedAt: { type: Date, default: null },
      endedAt: { type: Date, default: null },
      playedSeconds: { type: Number, default: 0, min: 0 },
    },

    score: { type: Number, default: null, min: 0, max: 100 },
    scoreLabel: { type: String, default: null },

    reactions: {
      type: [
        new Schema(
          {
            emoji: { type: String, required: true },
            guestId: String,
            nickname: String,
            at: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    reactionCount: { type: Number, default: 0, min: 0 },

    removedReason: { type: String, enum: ['host', 'guest', 'expired', 'skipped', null], default: null },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true, versionKey: false },
  }
);

// ── Indexes ────────────────────────────────────────────────────────────────
// The hot path: "give me the ordered pending queue for this room".
queueItemSchema.index({ room: 1, status: 1, position: 1 }, { name: 'room_queue_order' });
queueItemSchema.index({ room: 1, createdAt: -1 }, { name: 'room_history' });
queueItemSchema.index({ room: 1, singerName: 1 }, { name: 'room_singer' });
// Auto-expire stale pending items so an abandoned room doesn't grow forever.
queueItemSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 7, name: 'queue_ttl' });

// ── Virtuals ───────────────────────────────────────────────────────────────
queueItemSchema.virtual('displayLabel').get(function displayLabel() {
  return `${this.singerName} — ${this.songSnapshot?.title}`;
});

queueItemSchema.virtual('isActive').get(function isActive() {
  return this.status === QUEUE_STATUS.PENDING || this.status === QUEUE_STATUS.PLAYING;
});

// ── Methods ────────────────────────────────────────────────────────────────
queueItemSchema.methods.markPlaying = function markPlaying(overrides = {}) {
  this.status = QUEUE_STATUS.PLAYING;
  this.playback = {
    ...(this.playback?.toObject?.() ?? this.playback ?? {}),
    engine: this.songSnapshot?.engine || null,
    startedAt: new Date(),
    ...overrides,
  };
  return this.save();
};

queueItemSchema.methods.markPlayed = function markPlayed({ score = null, scoreLabel = null } = {}) {
  this.status = QUEUE_STATUS.PLAYED;
  this.playback.endedAt = new Date();
  if (this.playback.startedAt) {
    this.playback.playedSeconds = Math.round(
      (this.playback.endedAt.getTime() - this.playback.startedAt.getTime()) / 1000
    );
  }
  this.score = score;
  this.scoreLabel = scoreLabel;
  return this.save();
};

queueItemSchema.methods.markSkipped = function markSkipped(reason = 'host') {
  this.status = QUEUE_STATUS.SKIPPED;
  this.removedReason = reason;
  this.playback.endedAt = new Date();
  return this.save();
};

/**
 * Named `removeFromQueue`, not `remove`: Mongoose gives every document its own
 * `remove()`, and shadowing it triggers a startup warning and risks calling the
 * wrong method by accident.
 */
queueItemSchema.methods.removeFromQueue = function removeFromQueue(reason = 'host') {
  this.status = QUEUE_STATUS.REMOVED;
  this.removedReason = reason;
  return this.save();
};

// ── Statics ────────────────────────────────────────────────────────────────
queueItemSchema.statics.nextPosition = async function nextPosition(roomId) {
  const last = await this.findOne({ room: roomId })
    .sort({ position: -1 })
    .select('position')
    .lean();
  return last ? last.position + 1 : 0;
};

queueItemSchema.statics.pendingForRoom = function pendingForRoom(roomId) {
  return this.find({ room: roomId, status: { $in: [QUEUE_STATUS.PENDING, QUEUE_STATUS.PLAYING] } })
    .sort({ position: 1 });
};

module.exports = mongoose.models.QueueItem || mongoose.model('QueueItem', queueItemSchema);
