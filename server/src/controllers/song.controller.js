'use strict';

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const { parsePagination, buildPagination } = require('../utils/http');
const Song = require('../models/Song');
const { SONG_SOURCE, PLAYBACK_ENGINE } = require('../config/constants');
const { looselyMatching } = require('../utils/slug');

/**
 * GET /api/songs
 * Videoke songbook search. Supports the ways guests actually search:
 *  - ?code=00101        exact 5-digit song number
 *  - ?q=my way          free text across title / artist / tags
 *  - ?artist=sinatra    artist-only browse
 *  - ?engine=midi|youtube  filter by playback engine
 *  - pagination: ?page=&limit=
 */
const listSongs = asyncHandler(async (req, res_) => {
  const { q, code, artist, genre, language, engine, source, featured, sort = 'title' } = req.query;
  const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 24, maxLimit: 100 });

  const filter = { isActive: true };

  if (code) {
    if (!/^\d{1,5}$/.test(String(code).trim())) {
      throw ApiError.badRequest('Song code must be numeric (1–5 digits)', { code: 'BAD_CODE' });
    }
    filter.songCode = String(code).trim().padStart(5, '0');
  }

  if (q) {
    const re = looselyMatching(String(q));
    filter.$or = [{ title: re }, { artist: re }, { tags: re }, { album: re }, { songCode: re }];
  }

  if (artist) filter.artist = looselyMatching(String(artist));
  if (genre) filter.genre = looselyMatching(String(genre));
  if (language) filter.language = String(language).toLowerCase();
  if (engine && Object.values(PLAYBACK_ENGINE).includes(engine)) filter.engine = engine;
  if (source && Object.values(SONG_SOURCE).includes(source)) filter.source = source;
  if (featured === 'true') filter.isFeatured = true;

  const sortMap = {
    title: { titleSlug: 1, artistSlug: 1 },
    artist: { artistSlug: 1, titleSlug: 1 },
    code: { songCode: 1 },
    newest: { createdAt: -1 },
    popular: { playCount: -1, titleSlug: 1 },
  };
  const sortSpec = sortMap[sort] || sortMap.title;

  const [items, total] = await Promise.all([
    Song.find(filter).sort(sortSpec).skip(skip).limit(limit).lean({ virtuals: true }),
    Song.countDocuments(filter),
  ]);

  return res.paginated(res_, items, buildPagination(total, { page, limit }));
});

/** GET /api/songs/:id */
const getSong = asyncHandler(async (req, res_) => {
  const song = await Song.findById(req.params.id).lean({ virtuals: true });
  if (!song) throw ApiError.notFound('Song not found');
  return res.ok(res_, song);
});

/** GET /api/songs/by-code/:code — classic videoke songbook number lookup. */
const getSongByCode = asyncHandler(async (req, res_) => {
  const code = String(req.params.code).trim().padStart(5, '0');
  const song = await Song.findOne({ songCode: code, isActive: true }).lean({ virtuals: true });
  if (!song) {
    throw ApiError.notFound(`No song with code ${code}`, { code: 'SONG_CODE_NOT_FOUND' });
  }
  return res.ok(res_, song);
});

/**
 * POST /api/songs
 * Creates a metadata-only record. Local songs normally arrive via
 * POST /api/uploads/midi instead, which creates the row itself.
 */
const createSong = asyncHandler(async (req, res_) => {
  const payload = { ...req.body };

  if (payload.source === SONG_SOURCE.LOCAL && !payload.midi?.url) {
    throw ApiError.badRequest(
      'Local songs must be uploaded through POST /api/uploads/midi',
      { code: 'USE_UPLOAD_ENDPOINT' }
    );
  }

  const song = await Song.create(payload);
  return res.created(res_, song);
});

/** PATCH /api/songs/:id — metadata edits; playback files are immutable. */
const updateSong = asyncHandler(async (req, res_) => {
  const immutable = ['midi', 'youtube', 'source', 'engine', 'checksum'];
  const updates = { ...req.body };
  immutable.forEach((key) => delete updates[key]);

  const song = await Song.findByIdAndUpdate(req.params.id, updates, {
    new: true,
    runValidators: true,
  });
  if (!song) throw ApiError.notFound('Song not found');
  return res.ok(res_, song);
});

/** DELETE /api/songs/:id — soft delete so live queues never break mid-party. */
const deleteSong = asyncHandler(async (req, res_) => {
  const song = await Song.findById(req.params.id);
  if (!song) throw ApiError.notFound('Song not found');
  await song.softDelete();
  return res.ok(res_, { id: song._id, isActive: false });
});

/** GET /api/songs/meta/filters — populates songbook filter dropdowns. */
const getFilterOptions = asyncHandler(async (req, res_) => {
  const [genres, languages, artists] = await Promise.all([
    Song.distinct('genre', { isActive: true, genre: { $ne: null } }),
    Song.distinct('language', { isActive: true, language: { $ne: null } }),
    Song.distinct('artist', { isActive: true }).then((a) => a.sort().slice(0, 200)),
  ]);
  return res.ok(res_, {
    genres: genres.sort(),
    languages: languages.sort(),
    artists,
    engines: Object.values(PLAYBACK_ENGINE),
  });
});

/** GET /api/songs/stats/overview — admin dashboard counters. */
const getStats = asyncHandler(async (req, res_) => {
  const [total, withLyrics, youtube, featured] = await Promise.all([
    Song.countDocuments({ isActive: true }),
    Song.countDocuments({ isActive: true, 'midi.hasLyrics': true }),
    Song.countDocuments({ isActive: true, source: SONG_SOURCE.YOUTUBE }),
    Song.countDocuments({ isActive: true, isFeatured: true }),
  ]);
  return res.ok(res_, { total, midiWithLyrics: withLyrics, youtube, featured });
});

module.exports = {
  listSongs,
  getSong,
  getSongByCode,
  createSong,
  updateSong,
  deleteSong,
  getFilterOptions,
  getStats,
};
