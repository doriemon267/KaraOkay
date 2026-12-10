'use strict';

const express = require('express');
const controller = require('../controllers/upload.controller');
const {
  uploadMidiMiddleware,
  uploadSoundfontMiddleware,
  uploadCoverMiddleware,
} = require('../middlewares/upload');

const router = express.Router();

/**
 * Uploads are the only write path that creates a Song from a binary, so each
 * route pairs multer with the controller that validates and persists it.
 */
router.post('/midi', uploadMidiMiddleware, controller.uploadMidiFile);
router.post('/soundfont', uploadSoundfontMiddleware, controller.uploadSoundfontFile);
router.post('/cover', uploadCoverMiddleware, controller.uploadCoverFile);

module.exports = router;
