'use strict';

/**
 * Model barrel — importing this file registers every schema exactly once,
 * which matters for `ref` lookups during populate().
 */
const Song = require('./Song');
const Room = require('./Room');
const QueueItem = require('./QueueItem');
const SoundFont = require('./SoundFont');

module.exports = { Song, Room, QueueItem, SoundFont };
