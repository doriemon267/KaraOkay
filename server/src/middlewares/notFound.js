'use strict';

const ApiError = require('../utils/ApiError');

/** Any unmatched /api path falls through to a shaped 404, never HTML. */
const notFound = (req, res, next) => {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} does not exist`, { code: 'ROUTE_NOT_FOUND' }));
};

module.exports = notFound;
