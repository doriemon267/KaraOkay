'use strict';

const mongoose = require('mongoose');
const { ROOM_STATUS, PLAYBACK_ENGINE, DEFAULT_MELODY_TRACK } = require('../config/constants');

const { Schema } = mongoose;

/**
 * Live, mutable playback state for the host screen. Phase 2's socket layer
 * mutates this document; Phase 1 only defines the shape so the transport can
 * be added without a schema migration.
 */
const playbackStateSchema = new Schema(
  {
    queueItemId: { type: Schema.Types.ObjectId, ref: 'QueueItem', default: null },
    songId: { type: Schema.Types.ObjectId, ref: 'Song', default: null },
    engine: {
      type: String,
      enum: [...Object.values(PLAYBACK_ENGINE), null],
      default: null,
    },
    status: {
      type: String,
      enum: ['idle', 'playing', 'paused', 'ended'],
      default: 'idle',
    },

    positionSec: { type: Number, default: 0, min: 0 },
    /** Server clock for drift correction — the host computes its own offset. */
    startedAt: { type: Date, default: null },
    pausedAt: { type: Date, default: null },

    // Engine B (MIDI/KAR) live controls
    transpose: { type: Number, default: 0, min: -6, max: 6 },
    tempo: { type: Number, default: 1, min: 0.5, max: 1.5 },
    melodyGuideOn: { type: Boolean, default: true },
    melodyTrack: { type: Number, default: DEFAULT_MELODY_TRACK, min: 1, max: 16 },
    mutedTracks: { type: [Number], default: [] },
    masterVolume: { type: Number, default: 1, min: 0, max: 1 },

    // Videoke scoring (Phase 5)
    score: { type: Number, default: null, min: 0, max: 100 },
    scoreLabel: { type: String, default: null },
  },
  { _id: false }
);

/** One connected phone. Kept in Mongo so a refreshed remote rejoins its slot. */
const guestSchema = new Schema(
  {
    guestId: { type: String, required: true },
    nickname: { type: String, required: true, trim: true, maxlength: 24 },
    avatar: { type: String, default: null }, // emoji or colour token
    role: { type: String, enum: ['host', 'guest'], default: 'guest' },
    socketId: { type: String, default: null },
    isOnline: { type: Boolean, default: false },
    joinedAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    songsQueued: { type: Number, default: 0 },
  },
  { _id: false }
);

const roomSettingsSchema = new Schema(
  {
    allowGuestQueue: { type: Boolean, default: true },
    /** Guest adds land in a holding list until the host approves them. */
    requireApproval: { type: Boolean, default: false },
    maxQueuePerGuest: { type: Number, default: 5, min: 1, max: 50 },
    allowYouTubeSearch: { type: Boolean, default: true },
    allowGuestControls: { type: Boolean, default: true },
    autoAdvance: { type: Boolean, default: true },
    /** Seconds of silence between tracks — videoke machines pause before the next number. */
    gapBetweenSongsSec: { type: Number, default: 3, min: 0, max: 30 },
    defaultSoundfontId: { type: Schema.Types.ObjectId, ref: 'SoundFont', default: null },
    theme: { type: String, default: 'midnight' },
    reactionCooldownMs: { type: Number, default: 1500, min: 0, max: 30000 },
  },
  { _id: false }
);

const roomSchema = new Schema(
  {
    /** 4–6 characters, no ambiguous glyphs. Unique while the room is open. */
    joinCode: {
      type: String,
      required: [true, 'Room join code is required'],
      uppercase: true,
      trim: true,
      minlength: 4,
      maxlength: 6,
      index: true,
    },
    name: { type: String, trim: true, maxlength: 80, default: 'Karaoke Night' },

    status: {
      type: String,
      enum: Object.values(ROOM_STATUS),
      default: ROOM_STATUS.OPEN,
      index: true,
    },

    /** Opaque token the host screen quotes; never exposed to guest remotes. */
    hostToken: { type: String, required: true, select: false },
    hostName: { type: String, trim: true, default: 'Host', maxlength: 24 },

    guests: { type: [guestSchema], default: [] },
    settings: { type: roomSettingsSchema, default: () => ({}) },

    /**
     * Denormalised queue mirror. QueueItem remains the source of truth for
     * history/audit; this array is the ordered list the sockets broadcast.
     */
    queue: {
      type: [
        new Schema(
          {
            queueItemId: { type: Schema.Types.ObjectId, ref: 'QueueItem', required: true },
            songId: { type: Schema.Types.ObjectId, ref: 'Song', required: true },
            position: { type: Number, required: true, min: 0 },
            status: {
              type: String,
              enum: ['pending', 'playing', 'played', 'skipped', 'removed'],
              default: 'pending',
            },
            addedByGuestId: String,
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    queueRevision: { type: Number, default: 0 }, // bumped on every mutation for optimistic sync

    history: {
      type: [
        new Schema(
          {
            songId: { type: Schema.Types.ObjectId, ref: 'Song' },
            title: String,
            artist: String,
            singerName: String,
            sungAt: { type: Date, default: Date.now },
            score: { type: Number, default: null },
          },
          { _id: false }
        ),
      ],
      default: [],
    },

    nowPlaying: { type: playbackStateSchema, default: () => ({}) },

    // Presence counters kept on the room so the host header renders from one doc.
    connectionCount: { type: Number, default: 0, min: 0 },

    lastActivityAt: { type: Date, default: Date.now, index: true },
    closedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },

    isPublic: { type: Boolean, default: false, index: true },
    /** Optional PIN for a locked room; hashed, never returned to guests. */
    pinHash: { type: String, default: null, select: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true, versionKey: false },
  }
);

// ── Indexes ────────────────────────────────────────────────────────────────
roomSchema.index(
  { joinCode: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: [ROOM_STATUS.OPEN, ROOM_STATUS.LOCKED] } },
    name: 'unique_open_join_code',
  }
);
roomSchema.index({ status: 1, lastActivityAt: -1 }, { name: 'open_by_activity' });
// TTL: Mongo sweeps closed rooms automatically when expiresAt is set.
roomSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'room_ttl' });

// ── Virtuals ───────────────────────────────────────────────────────────────
roomSchema.virtual('guestCount').get(function guestCount() {
  return this.guests.filter((g) => g.isOnline).length;
});

roomSchema.virtual('queueLength').get(function queueLength() {
  return this.queue.filter((q) => q.status === 'pending' || q.status === 'playing').length;
});

roomSchema.virtual('isJoinable').get(function isJoinable() {
  return this.status === ROOM_STATUS.OPEN;
});

// ── Methods ────────────────────────────────────────────────────────────────
/** Ordered pending queue, with the currently playing item first if any. */
roomSchema.methods.orderedQueue = function orderedQueue() {
  return [...this.queue]
    .filter((q) => q.status === 'pending' || q.status === 'playing')
    .sort((a, b) => a.position - b.position);
};

roomSchema.methods.findGuest = function findGuest(guestId) {
  return this.guests.find((g) => g.guestId === guestId) || null;
};

roomSchema.methods.findGuestBySocket = function findGuestBySocket(socketId) {
  return this.guests.find((g) => g.socketId === socketId) || null;
};

/** Moves a queue item to a new index and renumbers the rest. */
roomSchema.methods.reorderQueue = function reorderQueue(queueItemId, newPosition) {
  const ordered = this.orderedQueue().filter(
    (q) => String(q.queueItemId) !== String(queueItemId)
  );
  const target = this.queue.find((q) => String(q.queueItemId) === String(queueItemId));
  if (!target) return false;

  const clamped = Math.max(0, Math.min(newPosition, ordered.length));
  ordered.splice(clamped, 0, target);
  ordered.forEach((q, i) => {
    q.position = i;
  });
  this.queueRevision += 1;
  return true;
};

roomSchema.methods.touch = function touch() {
  this.lastActivityAt = new Date();
  return this;
};

/**
 * Shape sent to guests — never leaks hostToken, pinHash or other guests'
 * socket ids.
 */
roomSchema.methods.toPublicJSON = function toPublicJSON() {
  const nowPlaying = this.nowPlaying || {};
  return {
    id: this._id,
    joinCode: this.joinCode,
    name: this.name,
    status: this.status,
    hostName: this.hostName,
    guestCount: this.guestCount,
    queueLength: this.queueLength,
    queueRevision: this.queueRevision,
    settings: {
      allowGuestQueue: this.settings?.allowGuestQueue,
      requireApproval: this.settings?.requireApproval,
      maxQueuePerGuest: this.settings?.maxQueuePerGuest,
      allowYouTubeSearch: this.settings?.allowYouTubeSearch,
      allowGuestControls: this.settings?.allowGuestControls,
      autoAdvance: this.settings?.autoAdvance,
      theme: this.settings?.theme,
    },
    nowPlaying: {
      songId: nowPlaying.songId || null,
      queueItemId: nowPlaying.queueItemId || null,
      engine: nowPlaying.engine || null,
      status: nowPlaying.status || 'idle',
      positionSec: nowPlaying.positionSec || 0,
      transpose: nowPlaying.transpose ?? 0,
      tempo: nowPlaying.tempo ?? 1,
      melodyGuideOn: nowPlaying.melodyGuideOn ?? true,
      masterVolume: nowPlaying.masterVolume ?? 1,
    },
    guests: this.guests
      .filter((g) => g.isOnline)
      .map((g) => ({
        guestId: g.guestId,
        nickname: g.nickname,
        avatar: g.avatar,
        role: g.role,
      })),
    createdAt: this.createdAt,
    lastActivityAt: this.lastActivityAt,
  };
};

// ── Statics ────────────────────────────────────────────────────────────────
roomSchema.statics.findOpenByCode = function findOpenByCode(code) {
  return this.findOne({
    joinCode: String(code || '').trim().toUpperCase(),
    status: { $in: [ROOM_STATUS.OPEN, ROOM_STATUS.LOCKED] },
  });
};

roomSchema.statics.codeExists = async function codeExists(code) {
  const found = await this.exists({
    joinCode: String(code).toUpperCase(),
    status: { $in: [ROOM_STATUS.OPEN, ROOM_STATUS.LOCKED] },
  });
  return Boolean(found);
};

module.exports = mongoose.models.Room || mongoose.model('Room', roomSchema);
