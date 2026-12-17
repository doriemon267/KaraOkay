'use strict';

const express = require('express');
const controller = require('../controllers/youtube.controller');

const router = express.Router();

/**
 * Search and metadata now hit yt-search. `parse` stays a pure string
 * operation so the client can resolve a pasted link without a network round
 * trip to YouTube first.
 */
router.get('/search', controller.searchYouTube);
router.get('/parse', controller.parseYouTubeUrl);
router.get('/video/:videoId', controller.getVideoMeta);

module.exports = router;