'use strict';

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const Song = require('../models/Song');
const SoundFont = require('../models/SoundFont');
const { SONG_SOURCE, PLAYBACK_ENGINE } = require('../config/constants');
const {
  buildMidiPayload,
  allocateSongCode,
  findDuplicate,
  cleanupFile,
  guessMetaFromFilename,
} = require('../utils/songHelpers');
const { publicUrlFor } = require('../middlewares/upload');
const { slugify } = require('../utils/slug');

/**
 * POST /api/uploads/midi   (multipart: file field = "midi")
 * Body fields: title, artist, songCode, genre, language, album, year,
 *              melodyTrack, initialTranspose, initialTempo, durationSec
 *
 * Creates the Song row in the same request — an uploaded chart with no song
 * record would be invisible to the songbook, so the two always travel together.
 */
const uploadMidiFile = asyncHandler(async (req, res_) => {
  const file = req.file;
  if (!file) throw ApiError.badRequest('No MIDI file received', { code: 'NO_FILE' });

  try {
    const created = await createSongFromUpload(req);
    return res.created(res_, created);
  } catch (err) {
    cleanupFile(file); // a failed DB write must not leave an orphan on disk
    throw err;
  }
});

/** Shared by the upload route and the seed/dev helper. */
const createSongFromUpload = async (req, overrides = {}) => {
  const file = req.file;
  const body = { ...(req.body || {}), ...overrides };

  const guessed = guessMetaFromFilename(file.originalname);
  const title = (body.title || guessed.title || '').trim();
  const artist = (body.artist || guessed.artist || 'Unknown Artist').trim();

  if (!title) {
    throw ApiError.badRequest('A title is required (send `title` or name the file clearly)', {
      code: 'TITLE_REQUIRED',
    });
  }

  const midiPayload = buildMidiPayload(file, {
    lyricLineCount: 0, // counted by the Phase 4 client parser
    language: body.language || 'en',
  });

  if (!midiPayload.formatType && midiPayload.formatType !== 0) {
    throw ApiError.badRequest(
      `"${file.originalname}" is not a valid Standard MIDI file (no MThd header)`,
      { code: 'INVALID_MIDI' }
    );
  }

  const duplicate = await findDuplicate({ title, artist });
  if (duplicate && body.allowDuplicate !== true && body.allowDuplicate !== 'true') {
    throw ApiError.conflict(
      `"${title}" by ${artist} already exists (code ${duplicate.songCode || 'n/a'})`,
      {
        code: 'DUPLICATE_SONG',
        details: [{ field: 'title', message: 'Pass allowDuplicate=true to store it anyway' }],
      }
    );
  }

  let songCode = body.songCode ? String(body.songCode).trim().padStart(5, '0') : null;
  if (songCode && !/^\d{5}$/.test(songCode)) {
    throw ApiError.badRequest('songCode must be exactly 5 digits', { code: 'BAD_CODE' });
  }
  if (!songCode) songCode = await allocateSongCode();

  const song = await Song.create({
    title,
    artist,
    songCode,
    language: body.language || 'en',
    genre: body.genre || 'OPM',
    album: body.album || null,
    year: body.year ? Number(body.year) : null,
    tags: parseTags(body.tags),
    durationSec: Number(body.durationSec) || 0,
    difficulty: body.difficulty || null,
    source: SONG_SOURCE.LOCAL,
    engine: PLAYBACK_ENGINE.MIDI,
    midi: midiPayload,
    trackConfig: {
      melodyTrack: Number(body.melodyTrack) || 4,
      initialTranspose: Number(body.initialTranspose) || 0,
      initialTempo: Number(body.initialTempo) || 1,
    },
    uploadedBy: body.uploadedBy || 'admin',
    notes: body.notes || null,
  });

  return song;
};

const parseTags = (tags) => {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.map((t) => String(t).trim()).filter(Boolean);
  return String(tags)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
};

/**
 * POST /api/uploads/soundfont   (multipart: file field = "soundfont")
 * Stores a General MIDI bank the host screen loads for MIDI/KAR playback.
 */
const uploadSoundfontFile = asyncHandler(async (req, res_) => {
  const file = req.file;
  if (!file) throw ApiError.badRequest('No SoundFont file received', { code: 'NO_FILE' });

  try {
    const name = (req.body?.name || file.originalname).trim();
    const checksumExists = await SoundFont.findOne({ checksum: undefined });

    const soundfont = await SoundFont.create({
      name,
      slug: slugify(name),
      description: req.body?.description || null,
      url: publicUrlFor('soundfonts', file.filename),
      originalName: file.originalname,
      fileSize: file.size,
      format: file.originalname.toLowerCase().endsWith('.sf3') ? 'sf3' : 'sf2',
      isDefault: req.body?.isDefault === 'true' || req.body?.isDefault === true,
      uploadedBy: req.body?.uploadedBy || 'admin',
      notes: checksumExists ? 'Duplicate check skipped' : null,
    });

    if (soundfont.isDefault) await SoundFont.setDefault(soundfont._id);
    return res.created(res_, soundfont);
  } catch (err) {
    cleanupFile(file);
    throw err;
  }
});

/** POST /api/uploads/cover — optional song/room artwork. */
const uploadCoverFile = asyncHandler(async (req, res_) => {
  if (!req.file) throw ApiError.badRequest('No image received', { code: 'NO_FILE' });
  return res.created(res_, { url: publicUrlFor('covers', req.file.filename) });
});

module.exports = {
  uploadMidiFile,
  uploadSoundfontFile,
  uploadCoverFile,
  createSongFromUpload,
  parseTags,
};
