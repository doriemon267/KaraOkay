'use strict';

const path = require('path');
const fs = require('fs');
const Song = require('../models/Song');
const QueueItem = require('../models/QueueItem');
const { SONG_SOURCE } = require('../config/constants');
const { slugify } = require('./slug');
const { readMidiHeader, hasLyricMetaEvents, sha1 } = require('./midiHeader');
const { publicUrlFor } = require('../middlewares/upload');

/**
 * Turns an uploaded .mid/.kar file into a populated MIDI sub-document.
 * Reads only the header + scans for lyric meta-events; the full tempo map and
 * note data are parsed in the browser by the Phase 4 engine.
 */
const inspectMidiFile = (filePath, originalName = '') => {
  const buffer = fs.readFileSync(filePath);
  const header = readMidiHeader(buffer);
  const ext = path.extname(originalName).toLowerCase().replace('.', '');

  return {
    format: ext === 'midi' ? 'mid' : ext || 'mid',
    header,
    fileSize: buffer.length,
    checksum: sha1(buffer),
    hasLyrics: hasLyricMetaEvents(buffer),
  };
};

/**
 * Enriches a Song payload with everything derived from the uploaded file —
 * URL, size, checksum, MIDI header fields and the .kar detection.
 */
const buildMidiPayload = (file, extra = {}) => {
  const info = inspectMidiFile(file.path, file.originalname);
  return {
    url: publicUrlFor('midi', file.filename),
    originalName: file.originalname,
    fileSize: info.fileSize,
    checksum: info.checksum,
    format: info.format,
    formatType: info.header?.formatType ?? null,
    trackCount: info.header?.trackCount ?? null,
    ticksPerBeat: info.header?.ticksPerBeat ?? null,
    hasLyrics: info.hasLyrics,
    ...extra,
  };
};

/**
 * Songbook numbers are conventionally grouped in blocks of 100 by genre or
 * decade. When the uploader doesn't supply one, allocate the next free slot.
 */
const allocateSongCode = async () => {
  const last = await Song.findOne({ songCode: { $type: 'string' } })
    .sort({ songCode: -1 })
    .select('songCode')
    .lean();
  const next = last ? Number.parseInt(last.songCode, 10) + 1 : 1;
  return String(Math.min(next, 99999)).padStart(5, '0');
};

/** Finds an existing active song with the same title+artist (for a duplicate warning). */
const findDuplicate = async ({ title, artist }) => {
  if (!title) return null;
  return Song.findOne({
    titleSlug: slugify(title),
    artistSlug: slugify(artist || 'Unknown Artist'),
    isActive: true,
  }).select('_id title artist songCode');
};

/**
 * Removes the uploaded file again when the DB write fails, so a rejected
 * upload doesn't leave an orphan on disk.
 */
const cleanupFile = (file) => {
  if (!file?.path) return;
  fs.promises.unlink(file.path).catch(() => {});
};

/** Derives a human title from a filename: "My Way - Frank Sinatra.kar" → both parts. */
const guessMetaFromFilename = (originalName = '') => {
  const base = path.basename(originalName, path.extname(originalName));
  const cleaned = base.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = cleaned.split(/\s*[-–—]\s*/);

  const titleCase = (s) =>
    s
      .split(' ')
      .map((w) => (w.length > 3 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
      .join(' ');

  if (parts.length >= 2) {
    return { title: titleCase(parts[0]), artist: titleCase(parts.slice(1).join(' ')) };
  }
  return { title: titleCase(cleaned) || 'Untitled', artist: 'Unknown Artist' };
};

/** Re-numbers a room's queue items contiguously — used by Phase 2 mutations. */
const normalizeQueuePositions = async (roomId) => {
  const items = await QueueItem.find({
    room: roomId,
    status: { $in: ['pending', 'playing'] },
  }).sort({ position: 1 });

  await Promise.all(
    items.map((item, index) => {
      if (item.position === index) return null;
      item.position = index;
      return item.save();
    })
  );
  return items.length;
};

/** Suggests a 5-digit code from the title when nothing was supplied. */
const suggestSongCode = async () => allocateSongCode();

/** True when the song row can be played by the host right now. */
const isPlayable = (song) => {
  if (!song || !song.isActive) return false;
  if (song.source === SONG_SOURCE.YOUTUBE) return Boolean(song.youtube?.videoId);
  return Boolean(song.midi?.url);
};

module.exports = {
  inspectMidiFile,
  buildMidiPayload,
  allocateSongCode,
  suggestSongCode,
  findDuplicate,
  cleanupFile,
  guessMetaFromFilename,
  normalizeQueuePositions,
  isPlayable,
};
