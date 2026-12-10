'use strict';

/**
 * Late-bound re-export of the queue helpers.
 *
 * `playback.handler.js` needs `startNextIfIdle`, `beginPlayback` and friends
 * from `queue.handler.js`, while `queue.handler.js` needs nothing from
 * playback. Importing across directly is fine, but this module makes the
 * dependency direction explicit and one-directional, and lets either file be
 * read on its own without chasing a cycle.
 *
 * Everything is resolved on first use, not at require time, so module load
 * order can never produce a half-populated export object.
 */
const lazy = (name) => (...args) => require('./queue.handler')[name](...args);

module.exports = {
  contextFor: (...a) => require('./queue.handler').contextFor(...a),
  assertCanQueue: (...a) => require('./queue.handler').assertCanQueue(...a),
  assertCanControl: (...a) => require('./queue.handler').assertCanControl(...a),
  syncRoomQueue: (...a) => require('./queue.handler').syncRoomQueue(...a),
  renumberItems: (...a) => require('./queue.handler').renumberItems(...a),
  startNextIfIdle: (...a) => require('./queue.handler').startNextIfIdle(...a),
  beginPlayback: (...a) => require('./queue.handler').beginPlayback(...a),
  resolveSong: (...a) => require('./queue.handler').resolveSong(...a),
  snapshotSong: (...a) => require('./queue.handler').snapshotSong(...a),
  lazy,
};
