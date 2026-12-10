'use strict';

const env = require('../config/env');
const ApiError = require('../utils/ApiError');

/**
 * One JSON error envelope for the whole API. Multer, Mongoose and Mongo each
 * raise their own error shapes — they are normalised here so the client never
 * has to branch on `err.name`.
 */
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let error = err;

  if (!(error instanceof ApiError)) {
    error = normalise(err);
  }

  const body = {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
  };

  if (!env.isProd && err.stack) body.error.stack = err.stack.split('\n').slice(0, 5);

  if (error.statusCode >= 500) {
    console.error(`[error] ${req.method} ${req.originalUrl} →`, err);
  } else if (!env.isProd) {
    console.warn(`[warn] ${req.method} ${req.originalUrl} → ${error.statusCode} ${error.message}`);
  }

  return res.status(error.statusCode).json(body);
};

function normalise(err) {
  // Mongoose validation
  if (err.name === 'ValidationError' && err.errors) {
    return new ApiError(422, 'Validation failed', {
      code: 'VALIDATION_ERROR',
      details: Object.values(err.errors).map((e) => ({
        field: e.path,
        message: e.message,
      })),
    });
  }

  // Bad ObjectId
  if (err.name === 'CastError') {
    return new ApiError(400, `Invalid value for ${err.path}`, { code: 'CAST_ERROR' });
  }

  // Duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || { field: 1 }).join(', ');
    return new ApiError(409, `A record with that ${field} already exists`, {
      code: 'DUPLICATE_KEY',
      details: [{ field, message: 'Must be unique' }],
    });
  }

  // Multer leftovers (the upload middleware normally catches these first)
  if (err.name === 'MulterError') {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return new ApiError(status, `Upload failed: ${err.message}`, { code: err.code });
  }

  // Mongoose connection trouble
  if (err.name === 'MongooseServerSelectionError') {
    return new ApiError(503, 'Database unavailable', { code: 'DB_UNAVAILABLE' });
  }

  // JSON body parse failure
  if (err.type === 'entity.parse.failed') {
    return new ApiError(400, 'Request body is not valid JSON', { code: 'BAD_JSON' });
  }

  return new ApiError(err.statusCode && err.statusCode >= 400 ? err.statusCode : 500,
    err.message || 'Internal server error');
}

module.exports = errorHandler;
