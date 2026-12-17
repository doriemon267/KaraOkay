'use strict';

const express = require('express');
const controller = require('../controllers/upload.controller');
const {
  uploadMidiMiddleware,
  uploadSoundfontMiddleware,
  uploadCoverMiddleware,
} = require('../middlewares/upload');
const { requireAdmin } = require('../middlewares/auth');

const router = express.Router();

/**
 * Uploads are the only write path that creates a Song from a binary, so each
 * route pairs multer with the controller that validates and persists it.
 *
 * MIDI and SoundFont uploads are admin-only: they create songbook rows / banks
 * that every room depends on, so they sit behind the thin admin gate. Cover
 * uploads stay open — they are optional artwork and create no song record.
 */
router.post('/midi', requireAdmin, uploadMidiMiddleware, controller.uploadMidiFile);
router.post(
  '/soundfont',
  requireAdmin,
  uploadSoundfontMiddleware,
  controller.uploadSoundfontFile
);
router.post('/cover', uploadCoverMiddleware, controller.uploadCoverFile);

module.exports = router;
