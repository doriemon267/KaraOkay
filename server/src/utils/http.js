'use strict';

/** One place that decides how a body reaches the wire. */
const send = (res, payload, status = 200) => res.status(status).json(payload);

/** Parses `?page=&limit=` into safe skip/limit with a hard ceiling. */
const parsePagination = (query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const rawLimit = Number.parseInt(query.limit, 10) || defaultLimit;
  const limit = Math.min(Math.max(1, rawLimit), maxLimit);
  return { page, limit, skip: (page - 1) * limit };
};

const buildPagination = (total, { page, limit }) => ({
  total,
  page,
  limit,
  pages: Math.max(1, Math.ceil(total / limit)),
  hasNext: page * limit < total,
  hasPrev: page > 1,
});

module.exports = { send, parsePagination, buildPagination };
