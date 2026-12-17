'use strict';

const express = require('express');
const controller = require('../controllers/song.controller');
const { validateBody, validateQuery, rules } = require('../middlewares/validate');
const { PLAYBACK_ENGINE, SONG_SOURCE } = require('../config/constants');
const { requireAdmin } = require('../middlewares/auth');

const router = express.Router();

router.get(
  '/',
  validateQuery([
    rules.range('page', { min: 1 }),
    rules.range('limit', { min: 1, max: 100 }),
    rules.oneOf('engine', Object.values(PLAYBACK_ENGINE)),
    rules.oneOf('source', Object.values(SONG_SOURCE)),
    rules.oneOf('sort', ['title', 'artist', 'code', 'newest', 'popular']),
  ]),
  controller.listSongs
);

// Declared before `/:id` so "by-code" and "meta" are never read as an ObjectId.
router.get('/by-code/:code', controller.getSongByCode);
router.get('/meta/filters', controller.getFilterOptions);
router.get('/stats/overview', controller.getStats);

router.post(
  '/',
  validateBody([
    rules.required('title'),
    rules.stringLen('title', { min: 1, max: 200 }),
    rules.stringLen('artist', { max: 200 }),
    rules.oneOf('source', Object.values(SONG_SOURCE)),
    rules.oneOf('engine', Object.values(PLAYBACK_ENGINE)),
    rules.pattern('songCode', /^\d{5}$/, 'songCode must be exactly 5 digits'),
    rules.range('year', { min: 1900, max: 2100 }),
  ]),
  controller.createSong
);

router.get('/:id', controller.getSong);
router.patch('/:id', controller.updateSong);
router.delete('/:id', requireAdmin, controller.deleteSong);

module.exports = router;
