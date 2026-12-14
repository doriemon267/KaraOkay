'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const path = require('path');

const env = require('./config/env');
const routes = require('./routes');
const notFound = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');
const { ROOT } = require('./middlewares/upload');

const app = express();

// Behind a reverse proxy (nginx / Caddy) the client IP lives in X-Forwarded-For.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ── Security ───────────────────────────────────────────────────────────────
app.use(
  helmet({
    // The uploads route serves .mid/.sf2, which the client fetches by XHR;
    // the default same-origin policy would block that under a split origin.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: env.isProd ? undefined : false,
  })
);

app.use(
  cors({
    origin: (origin, cb) => {
      // Capacitor APK (capacitor://localhost) and native WebViews send this.
      if (origin && (origin.startsWith('capacitor://') || origin.startsWith('http://localhost'))) {
        return cb(null, true);
      }
      if (!origin || env.clientOrigins.includes('*') || env.clientOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error(`Origin ${origin} not allowed`));
    },
    credentials: true,
  })
);

// ── Parsing / perf ─────────────────────────────────────────────────────────
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

if (!env.isProd) app.use(morgan('dev'));
else app.use(morgan('combined'));

// ── Rate limits ────────────────────────────────────────────────────────────
// Search and queue writes are the abuse-prone paths; uploads get their own
// slower bucket because a SoundFont is tens of megabytes.
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many uploads' } },
});

// ── Static uploads ─────────────────────────────────────────────────────────
// Read-only. The browser fetches the .mid binary from here and synthesizes it
// locally, so nothing but bytes ever crosses this route.
app.use(
  '/uploads',
  express.static(ROOT, {
    index: false,
    dotfiles: 'deny',
    setHeaders: (res, filePath) => {
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (filePath.endsWith('.mid') || filePath.endsWith('.kar')) {
        res.setHeader('Content-Type', 'audio/midi');
      }
    },
  })
);

// ── API ────────────────────────────────────────────────────────────────────
app.get('/', (req, res, next) => {
  // In the packaged/Electron mode the host window loads `/` expecting the
  // app, not this JSON. The static block below handles it; this route is
  // only reached in dev/API-only mode.
  if (env.isProd) return next();
  return res.json({
    name: 'KaraoQueue API',
    version: '1.0.0',
    phase: 1,
    docs: '/api/health',
  });
});

app.use('/api', apiLimiter, routes);
app.use('/api/uploads', uploadLimiter);

// ── Fallbacks ──────────────────────────────────────────────────────────────
app.use('/api', notFound);

  // Serve the built client in production so one origin hosts both sides of the
  // party (and one QR link works for every phone). Electron points
  // CLIENT_DIST at the packaged dist; dev keeps the repo-relative default
  // but only when the folder actually exists (Vite serves it in dev).
  const clientDist = env.clientDist;
  if (env.isProd && require('fs').existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist));
    app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

app.use(errorHandler);

module.exports = app;
