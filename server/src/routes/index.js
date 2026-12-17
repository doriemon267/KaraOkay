'use strict';

const express = require('express');
const songRoutes = require('./song.routes');
const uploadRoutes = require('./upload.routes');
const roomRoutes = require('./room.routes');
const youtubeRoutes = require('./youtube.routes');
const soundfontRoutes = require('./soundfont.routes');
const authRoutes = require('./auth.routes');
const { isDbReady } = require('../config/db');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      db: isDbReady() ? 'connected' : 'disconnected',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  });
});

router.use('/songs', songRoutes);
router.use('/uploads', uploadRoutes);
router.use('/rooms', roomRoutes);
router.use('/youtube', youtubeRoutes);
router.use('/soundfonts', soundfontRoutes);
/** Thin admin gate — songbook and SoundFont management. */
router.use('/admin', authRoutes);

module.exports = router;
