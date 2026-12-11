'use strict';

const jwt = require('jsonwebtoken');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

/**
 * Thin admin gate.
 *
 * There is no user system in this app — admin songbook / SoundFont management is
 * protected by a single password (ADMIN_PASSWORD) that is exchanged for a short-
 * lived JWT. The token is sent as `Authorization: Bearer <jwt>` (or the
 * `x-admin-token` header).
 *
 * Why a separate gate instead of reusing the host token: host tokens prove
 * authority over a *room*; admin tokens prove authority over the *songbook*.
 * They are intentionally unrelated so a host can never inherit admin rights and
 * vice versa.
 */
const requireAdmin = (req, res, next) => {
  const header = req.headers.authorization || req.headers['x-admin-token'];
  const token = header && header.startsWith('Bearer ') ? header.slice(7) : header;

  if (!token) {
    return next(ApiError.unauthorized('Admin sign-in required', { code: 'ADMIN_REQUIRED' }));
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    req.admin = decoded; // { sub: 'admin', email, exp }
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(
        ApiError.unauthorized('Admin session expired — sign in again', {
          code: 'ADMIN_SESSION_EXPIRED',
        })
      );
    }
    return next(ApiError.unauthorized('Invalid admin token', { code: 'ADMIN_INVALID' }));
  }
};

module.exports = { requireAdmin };
