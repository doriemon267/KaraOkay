'use strict';

const crypto = require('crypto');

/**
 * Minimal Standard MIDI File header reader. It intentionally mirrors the
 * validation Phase 4's client parser relies on — the server rejects a file it
 * cannot read rather than letting a broken `.mid` reach the TV mid-party.
 *
 * Returns null when the buffer is not a recognisable MIDI file.
 */
const readMidiHeader = (buffer) => {
  if (!buffer || buffer.length < 14) return null;
  if (buffer.toString('ascii', 0, 4) !== 'MThd') return null;

  const headerLength = buffer.readUInt32BE(4);
  const formatType = buffer.readUInt16BE(8);
  const trackCount = buffer.readUInt16BE(10);
  const division = buffer.readUInt16BE(12);

  // Division is either ticks-per-quarter-note, or SMPTE (negative high byte).
  const isSmpte = (division & 0x8000) !== 0;
  const ticksPerBeat = isSmpte ? null : division;
  const smpte = isSmpte
    ? { fps: 256 - (division >> 8), ticksPerFrame: division & 0xff }
    : null;

  return { headerLength, formatType, trackCount, ticksPerBeat, division, smpte };
};

/** True when the file is a Karaoke (.kar) chart: contains lyric/soft-karaoke meta text. */
const hasLyricMetaEvents = (buffer) => {
  if (!buffer) return false;
  // 0x01 = text event, 0x05 = lyric event, prefixed by delta-time + FF.
  for (let i = 0; i < buffer.length - 3; i += 1) {
    if (buffer[i] === 0xff && buffer[i + 1] === 0x05) return true;
  }
  return false;
};

const sha1 = (buffer) => crypto.createHash('sha1').update(buffer).digest('hex');

module.exports = { readMidiHeader, hasLyricMetaEvents, sha1 };
