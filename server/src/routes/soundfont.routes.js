'use strict';

const express = require('express');
const controller = require('../controllers/soundfont.controller');

const router = express.Router();

router.get('/', controller.listSoundfonts);
router.get('/default', controller.getDefaultSoundfont);
router.post('/:id/default', controller.setDefaultSoundfont);
router.patch('/:id', controller.updateSoundfont);
router.delete('/:id', controller.deactivateSoundfont);

module.exports = router;
