'use strict';

const http = require('http');
const { Server } = require('socket.io');
const env = require('../config/env');
const { registerRoomSocket } = require('./index');
const Room = require('../models/Room');
const { ROOM_STATUS } = require('../config/constants');

let io = null;

/** Origins allowed to open a socket. Wildcards are explicit, never implicit. */
const resolveOrigin = (origin, callback) => {
  if (!origin) return callback(null, true); // native app / curl
  // Capacitor APK serves the remote from capacitor://localhost.
  if (origin.startsWith('capacitor://') || origin === 'http://localhost') {
    return callback(null, true);
  }
  if (env.clientOrigins.includes('*') || env.clientOrigins.includes(origin)) {
    return callback(null, true);
  }
  return callback(new Error(`Origin ${origin} is not allowed by CORS`));
};

const createSocketServer = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: resolveOrigin,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    path: '/socket.io',
    pingInterval: 20000,
    pingTimeout: 25000,
    maxHttpBufferSize: 1e6, // 1 MB — reactions and control frames only
  });

  // ── Namespaces ─────────────────────────────────────────────────────────
  // /host   — TV screens, full state + authority over playback
  // /remote — phone controllers, queue writes + transport controls
  // /       — shared bus both sides join for room broadcasts
  registerRoomSocket(io);

  io.on('connection', (socket) => {
    socket.emit('server:hello', {
      socketId: socket.id,
      serverTime: Date.now(),
      heartbeatMs: 20000,
    });

    // Clock sync: the host screen measures offset so later joins stay in step.
    socket.on('client:time', (clientTime, ack) => {
      if (typeof ack === 'function') ack({ clientTime, serverTime: Date.now() });
    });
  });

  // Periodic sweep: a party that ended hours ago should not linger as "open".
  startIdleRoomSweeper();

  return io;
};

const getId = () => io;

/**
 * Marks rooms closed once nothing has happened for the configured TTL. Runs
 * in-process (fine for a single karaoke box); move to a cron worker when the
 * server is scaled out.
 */
const startIdleRoomSweeper = () => {
  const intervalMs = 5 * 60 * 1000;
  const timer = setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - env.roomIdleTtlMinutes * 60 * 1000);
      const result = await Room.updateMany(
        { status: { $in: [ROOM_STATUS.OPEN, ROOM_STATUS.LOCKED] }, lastActivityAt: { $lt: cutoff } },
        { $set: { status: ROOM_STATUS.CLOSED, closedAt: new Date(), expiresAt: new Date() } }
      );
      if (result.modifiedCount) {
        console.log(`[rooms] swept ${result.modifiedCount} idle room(s)`);
      }
    } catch (err) {
      console.error('[rooms] sweeper failed:', err.message);
    }
  }, intervalMs);

  timer.unref(); // never hold the process open
  return timer;
};

const closeSocketServer = () =>
  new Promise((resolve) => {
    if (!io) return resolve();
    io.close(() => resolve());
  });

module.exports = { createSocketServer, getId, closeSocketServer };
