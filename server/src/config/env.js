'use strict';

const path = require('node:path');
require('dotenv').config();

/**
 * Reads + validates environment once, then exports a frozen config object.
 * Fail fast on missing secrets instead of discovering them mid-request.
 */

const bool = (v, fallback = false) =>
  v === undefined ? fallback : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());

const int = (v, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
};

const list = (v, fallback = []) =>
  v ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : fallback;

const isProd = (process.env.NODE_ENV || 'development') === 'production';

if (isProd && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is required in production.');
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: int(process.env.PORT, 5000),

  // SQLite database file (relative to cwd, or absolute).
  dbFile: process.env.DB_FILE || 'data/karaoke.db',

  // Bind address. 0.0.0.0 so phones on the same Wi-Fi can join.
  host: process.env.HOST || '0.0.0.0',

  // Built client directory. Electron sets this to the packaged dist;
  // defaults preserve the dev/prod repo layout.
  clientDist: process.env.CLIENT_DIST || path.resolve(process.cwd(), '../client/dist'),

  clientOrigins: list(process.env.CLIENT_ORIGIN, ['http://localhost:5173']),

  // Base URL phones use to join (QR payload). Falls back to first origin.
  publicClientUrl: process.env.PUBLIC_CLIENT_URL || list(process.env.CLIENT_ORIGIN, ['http://localhost:5173'])[0],

  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@karaoke.local',
  adminPassword: process.env.ADMIN_PASSWORD || 'change-me',

  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  maxMidiSizeMb: int(process.env.MAX_MIDI_SIZE_MB, 2),
  maxSoundfontSizeMb: int(process.env.MAX_SOUNDFONT_SIZE_MB, 60),

  roomCodeLength: int(process.env.ROOM_CODE_LENGTH, 6),
  roomIdleTtlMinutes: int(process.env.ROOM_IDLE_TTL_MINUTES, 360),
  maxQueuePerRoom: int(process.env.MAX_QUEUE_PER_ROOM, 100),
  maxGuestsPerRoom: int(process.env.MAX_GUESTS_PER_ROOM, 50),

  youtubeApiKey: process.env.YOUTUBE_API_KEY || '',
  youtubeSearchSuffix: process.env.YOUTUBE_SEARCH_SUFFIX || 'karaoke instrumental lyrics',
  youtubeRegionCode: process.env.YOUTUBE_REGION_CODE || 'PH',
};

// Nothing in this stack runs over TLS locally, so the cookie flag follows the env.
env.cookieSecure = isProd && bool(process.env.COOKIE_SECURE, true);

module.exports = Object.freeze(env);
