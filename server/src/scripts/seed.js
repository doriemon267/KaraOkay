'use strict';

/**
 * Dev seed: a handful of songbook rows so the Phase 2 queue UI has something to
 * list before any real .mid/.kar files are uploaded.
 *
 *   node src/scripts/seed.js
 */
require('dotenv').config();

const { connectDB, disconnectDB } = require('../config/db');
const Song = require('../models/Song');
const SoundFont = require('../models/SoundFont');
const { SONG_SOURCE, PLAYBACK_ENGINE } = require('../config/constants');

const SEED_SONGS = [
  { songCode: '00101', title: 'My Way', artist: 'Frank Sinatra', genre: 'Standards', language: 'en', durationSec: 275 },
  { songCode: '00102', title: 'Sweet Caroline', artist: 'Neil Diamond', genre: 'Pop', language: 'en', durationSec: 203 },
  { songCode: '00103', title: 'Dancing Queen', artist: 'ABBA', genre: 'Pop', language: 'en', durationSec: 231 },
  { songCode: '00104', title: 'Anak', artist: 'Freddie Aguilar', genre: 'OPM', language: 'tl', durationSec: 252 },
  { songCode: '00105', title: 'Bakit Ngayon Ka Lang', artist: 'Ogie Alcasid', genre: 'OPM', language: 'tl', durationSec: 244 },
  { songCode: '00106', title: 'Piano Man', artist: 'Billy Joel', genre: 'Standards', language: 'en', durationSec: 340 },
  { songCode: '00107', title: 'I Will Always Love You', artist: 'Whitney Houston', genre: 'Pop', language: 'en', durationSec: 273 },
  { songCode: '00108', title: 'Bohemian Rhapsody', artist: 'Queen', genre: 'Rock', language: 'en', durationSec: 355 },
];

const SEED_YOUTUBE = [
  { songCode: '00201', title: 'Karaoke Demo — Love Story', artist: 'YouTube Karaoke', videoId: 'dQw4w9WgXcQ', durationSec: 212 },
];

const run = async () => {
  await connectDB();

  const existing = await Song.countDocuments();
  if (existing > 0) {
    console.log(`[seed] ${existing} song(s) already present — skipping song seed.`);
  } else {
    // Local songs are created with a placeholder midi.url so the model's
    // pre-validate hook is satisfied; replace them by uploading real files.
    const localDocs = SEED_SONGS.map((s) => ({
      ...s,
      source: SONG_SOURCE.LOCAL,
      engine: PLAYBACK_ENGINE.MIDI,
      midi: {
        url: `/uploads/midi/${s.songCode}-placeholder.mid`,
        originalName: `${s.title}.mid`,
        format: 'mid',
        formatType: 1,
        trackCount: 16,
        ticksPerBeat: 480,
        hasLyrics: true,
        lyricLineCount: 0,
      },
      trackConfig: { melodyTrack: 4 },
      notes: 'Seeded placeholder — upload the real .mid/.kar to replace it.',
    }));

    const youtubeDocs = SEED_YOUTUBE.map((s) => ({
      ...s,
      source: SONG_SOURCE.YOUTUBE,
      engine: PLAYBACK_ENGINE.YOUTUBE,
      youtube: {
        videoId: s.videoId,
        url: `https://www.youtube.com/watch?v=${s.videoId}`,
        thumbnail: `https://i.ytimg.com/vi/${s.videoId}/mqdefault.jpg`,
        durationSec: s.durationSec,
      },
    }));

    await Song.insertMany([...localDocs, ...youtubeDocs]);
    console.log(`[seed] inserted ${localDocs.length + youtubeDocs.length} songs.`);
  }

  const fontCount = await SoundFont.countDocuments();
  console.log(`[seed] soundfonts: ${fontCount}. Upload a .sf2/.sf3 to enable MIDI sound.`);

  await disconnectDB();
  process.exit(0);
};

run().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
