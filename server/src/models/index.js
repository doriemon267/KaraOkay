'use strict';

/**
 * Model barrel — importing this file loads every model exactly once.
 */
const Song = require('./Song');
const Room = require('./Room');
const QueueItem = require('./QueueItem');
const SoundFont = require('./SoundFont');

module.exports = { Song, Room, QueueItem, SoundFont };
