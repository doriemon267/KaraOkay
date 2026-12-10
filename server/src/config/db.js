'use strict';

const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);

let listenersBound = false;

const bindListeners = () => {
  if (listenersBound) return;
  listenersBound = true;

  const conn = mongoose.connection;
  conn.on('connected', () => console.log(`[db] connected → ${conn.name}`));
  conn.on('disconnected', () => console.warn('[db] disconnected'));
  conn.on('reconnected', () => console.log('[db] reconnected'));
  conn.on('error', (err) => console.error('[db] error:', err.message));
};

/**
 * Connect with exponential backoff. A karaoke box at a party is often started
 * before Mongo finishes booting, so a few retries save a manual restart.
 */
const connectDB = async ({ retries = 5, delayMs = 1500 } = {}) => {
  bindListeners();

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await mongoose.connect(env.mongoUri, {
        maxPoolSize: env.mongoMaxPool,
        serverSelectionTimeoutMS: 8000,
        autoIndex: !env.isProd, // build indexes in dev; use migrations in prod
      });
      return mongoose.connection;
    } catch (err) {
      const last = attempt === retries;
      console.error(
        `[db] connection attempt ${attempt}/${retries} failed: ${err.message}`
      );
      if (last) throw err;
      await new Promise((r) => setTimeout(r, delayMs * attempt));
    }
  }
  return mongoose.connection;
};

const disconnectDB = async () => {
  await mongoose.connection.close(false);
  console.log('[db] connection closed');
};

const isDbReady = () => mongoose.connection.readyState === 1;

module.exports = { connectDB, disconnectDB, isDbReady, mongoose };
