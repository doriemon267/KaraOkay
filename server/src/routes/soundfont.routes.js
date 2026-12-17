'use strict';

const express = require('express');
const controller = require('../controllers/soundfont.controller');
const { requireAdmin } = require('../middlewares/auth');

const router = express.Router();

router.get('/', controller.listSoundfonts);
router.get('/default', controller.getDefaultSoundfont);
/** Promoting / editing / retiring a bank is admin-only; reading banks is public
 *  so any host can load the default bank before the first note. */
router.post('/:id/default', requireAdmin, controller.setDefaultSoundfont);
router.patch('/:id', requireAdmin, controller.updateSoundfont);
router.delete('/:id', requireAdmin, controller.deactivateSoundfont);

module.exports = router;
