'use strict';

const express = require('express');
const controller = require('../controllers/room.controller');
const { validateBody, rules } = require('../middlewares/validate');

const router = express.Router();

router.get('/', controller.listPublicRooms);

router.post(
  '/',
  validateBody([
    rules.stringLen('name', { max: 80 }),
    rules.stringLen('hostName', { max: 24 }),
  ]),
  controller.createRoom
);

router.get('/:code', controller.getRoomByCode);
router.get('/:code/history', controller.getRoomHistory);

router.post(
  '/:code/guests',
  validateBody([rules.required('nickname'), rules.stringLen('nickname', { min: 1, max: 24 })]),
  controller.joinRoom
);

// Host-only — each of these asserts the x-host-token header in the controller.
router.patch('/:code/settings', controller.updateRoomSettings);
router.post('/:code/lock', controller.lockRoom);
router.post('/:code/unlock', controller.unlockRoom);
router.delete('/:code', controller.closeRoom);

module.exports = router;
