'use strict';

const http = require('http');
const app = require('./app');
const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createSocketServer, closeSocketServer } = require('./sockets/server');
require('./models'); // register every schema/ref before the first query

const httpServer = http.createServer(app);

const start = async () => {
  try {
    await connectDB();
    createSocketServer(httpServer);

    await new Promise((resolve) => httpServer.listen(env.port, '0.0.0.0', resolve));

    console.log('');
    console.log('  🎤  KaraOkay server ready');
    console.log(`      env      : ${env.nodeEnv}`);
    console.log(`      api      : http://localhost:${env.port}/api/health`);
    console.log(`      sockets  : ws://localhost:${env.port}/socket.io`);
    console.log(`      uploads  : http://localhost:${env.port}/uploads`);
    console.log(`      origins  : ${env.clientOrigins.join(', ')}`);
    console.log(`      QR base  : ${env.publicClientUrl}`);
    console.log('');
  } catch (err) {
    console.error('[server] failed to start:', err.message);
    process.exit(1);
  }
};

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

start();

module.exports = httpServer;
