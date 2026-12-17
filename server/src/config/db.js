'use strict';

/**
 * SQLite connection for KaraoQueue (Phase 1: MongoDB replacement).
 *
 * Keeps the same exported function names (`connectDB`, `disconnectDB`,
 * `isDbReady`) so the rest of the app doesn't know the difference.
 * Uses Node's built-in `node:sqlite` — zero native dependencies.
 */

const path = require('node:path');
const { open, close, isOpen } = require('../db');

const env = require('./env');

let connected = false;

/**
 * Open the SQLite database. `DB_FILE` may be absolute (Electron sets it
 * inside userData); relative paths resolve against cwd as before.
 */
const connectDB = async ({ retries = 5, delayMs = 1500 } = {}) => {
  if (isOpen()) return;

  const dbPath = path.isAbsolute(env.dbFile || '')
    ? env.dbFile
    : path.resolve(process.cwd(), env.dbFile || 'data/karaoke.db');

  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      open(dbPath);
      connected = true;
      console.log(`[db] sqlite connected → ${dbPath}`);
      return;
    } catch (err) {
      lastErr = err;
      console.error(`[db] connection attempt ${attempt}/${retries} failed: ${err.message}`);
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, delayMs * attempt));
      }
    }
  }
  throw lastErr;
};

const disconnectDB = async () => {
  close();
  connected = false;
  console.log('[db] sqlite connection closed');
};

const isDbReady = () => connected && isOpen();

module.exports = { connectDB, disconnectDB, isDbReady };
