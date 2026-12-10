'use strict';

const express = require('express');
const controller = require('../controllers/youtube.controller');

const router = express.Router();

/**
 * Phase 3 fills in the two 501 stubs. `parse` is already live because pasting a
 * YouTube link is a pure string operation and has no external dependency.
 */
router.get('/search', controller.searchYouTube);
router.get('/parse', controller.parseYouTubeUrl);
router.get('/video/:videoId', controller.getVideoMeta);

module.exports = router;
