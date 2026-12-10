'use strict';

const ApiError = require('../utils/ApiError');

/**
 * Deliberately small validator — a karaoke box should install in seconds, so
 * Phase 1 avoids pulling a full validation framework. Each rule is a function
 * returning either `undefined` (ok) or `{ field, message }`.
 */

const isString = (v) => typeof v === 'string';
const isNonEmptyString = (v) => isString(v) && v.trim().length > 0;

const required = (field) => (body) =>
  body[field] === undefined || body[field] === null || body[field] === ''
    ? { field, message: `${field} is required` }
    : undefined;

const stringLen = (field, { min = 0, max = Infinity } = {}) => (body) => {
  if (body[field] === undefined) return undefined;
  if (!isString(body[field])) return { field, message: `${field} must be a string` };
  const len = body[field].trim().length;
  if (len < min) return { field, message: `${field} must be at least ${min} characters` };
  if (len > max) return { field, message: `${field} must be at most ${max} characters` };
  return undefined;
};

const oneOf = (field, allowed) => (body) => {
  if (body[field] === undefined) return undefined;
  return allowed.includes(body[field])
    ? undefined
    : { field, message: `${field} must be one of: ${allowed.join(', ')}` };
};

const range = (field, { min = -Infinity, max = Infinity } = {}) => (body) => {
  if (body[field] === undefined) return undefined;
  const n = Number(body[field]);
  if (!Number.isFinite(n)) return { field, message: `${field} must be a number` };
  if (n < min || n > max) return { field, message: `${field} must be between ${min} and ${max}` };
  return undefined;
};

const pattern = (field, re, message) => (body) => {
  if (body[field] === undefined) return undefined;
  return re.test(String(body[field])) ? undefined : { field, message: message || `${field} is invalid` };
};

const custom = (field, fn) => (body) => {
  const result = fn(body[field], body);
  if (!result) return undefined;
  return { field, message: typeof result === 'string' ? result : `${field} is invalid` };
};

/** Runs rules and throws a 422 carrying every failed field at once. */
const validateBody = (rules = []) => (req, res, next) => {
  const errors = rules.map((rule) => rule(req.body || {})).filter(Boolean);
  if (errors.length) {
    return next(
      new ApiError(422, 'Validation failed', { code: 'VALIDATION_ERROR', details: errors })
    );
  }
  return next();
};

/** Same, but for query strings (search filters). */
const validateQuery = (rules = []) => (req, res, next) => {
  const errors = rules.map((rule) => rule(req.query || {})).filter(Boolean);
  if (errors.length) {
    return next(
      new ApiError(422, 'Invalid query parameters', {
        code: 'VALIDATION_ERROR',
        details: errors,
      })
    );
  }
  return next();
};

module.exports = {
  validateBody,
  validateQuery,
  rules: {
    required,
    stringLen,
    oneOf,
    range,
    pattern,
    custom,
    isNonEmptyString,
  },
};
