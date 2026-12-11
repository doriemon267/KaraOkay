'use strict';

const jwt = require('jsonwebtoken');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const env = require('../config/env');

/**
 * POST /api/admin/login
 * Single-password admin gate. No user system: one password (ADMIN_PASSWORD)
 * unlocks the songbook and SoundFont admin pages for a short-lived session.
 *
 * The token lives in sessionStorage on the client and dies when the tab closes.
 */
const login = asyncHandler(async (req, res_) => {
  const { password } = req.body || {};
  if (!password || password !== env.adminPassword) {
    throw ApiError.unauthorized('Incorrect admin password', { code: 'ADMIN_INVALID' });
  }

  // Admin sessions are shorter lived than the default 7d JWT: an admin tab left
  // open overnight should not stay authorised forever.
  const token = jwt.sign({ sub: 'admin', email: env.adminEmail }, env.jwtSecret, {
    expiresIn: '8h',
  });

  return res.ok(res_, { token, expiresIn: 8 * 60 * 60 });
});

/** GET /api/admin/me — lets the client restore an admin session on reload. */
const me = asyncHandler(async (_req, res_) => {
  return res.ok(res_, { admin: true, email: env.adminEmail });
});

module.exports = { login, me };
