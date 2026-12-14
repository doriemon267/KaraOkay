'use strict';

const http = require('http');
const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createSocketServer, closeSocketServer } = require('./sockets/server');
require('./models'); // register every schema/ref before the first query

const httpServer = http.createServer(app);

let started = false;

/**
 * Start the API + sockets. Exported so Electron can run the server
 * in-process (see desktop/main.js); the CLI path below calls it directly.
 * Safe to call once — subsequent calls resolve immediately.
 */
const startServer = async () => {
  if (started) return httpServer;
  started = true;
  await connectDB();
  createSocketServer(httpServer);

  await new Promise((resolve) => httpServer.listen(env.port, env.host, resolve));

  console.log('');
  console.log('  🎤  KaraoQueue server ready');
  console.log(`      env      : ${env.nodeEnv}`);
  console.log(`      api      : http://localhost:${env.port}/api/health`);
  console.log(`      sockets  : ws://localhost:${env.port}/socket.io`);
  console.log(`      uploads  : http://localhost:${env.port}/uploads`);
  console.log(`      origins  : ${env.clientOrigins.join(', ')}`);
  console.log(`      QR base  : ${env.publicClientUrl}`);
  console.log('');
  return httpServer;
};

const start = startServer;

// ── Graceful shutdown ──────────────────────────────────────────────────────
// A karaoke box gets powered off mid-song; close sockets before the process
// dies so phones show "host went offline" instead of hanging silently.
const shutdown = async (signal) => {
  console.log(`\n[server] ${signal} received — shutting down`);
  httpServer.close();
  await closeSocketServer();
  await disconnectDB();
  process.exit(0);
};

['SIGINT', 'SIGTERM'].forEach((sig) => process.on(sig, () => shutdown(sig)));

process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] uncaught exception:', err);
  if (env.isProd) process.exit(1);
});

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[server] failed to start:', err.message);
    process.exit(1);
  });
}

module.exports = httpServer;
module.exports.startServer = startServer;
module.exports.shutdown = shutdown;
