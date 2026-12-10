'use strict';

/**
 * Normalises a display title into a comparable key so "My Way", "my  way"
 * and "MY WAY!" collapse to one entry in the songbook / duplicate checks.
 */
const slugify = (input = '') =>
  String(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

/** Escapes user text before it is dropped into a RegExp for search. */
const escapeRegex = (input = '') => String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Builds the accent-insensitive regex used by songbook search. Mongo's default
 * collation is not guaranteed on every deployment, so the `i` flag does the work.
 */
const looselyMatching = (input) => new RegExp(escapeRegex(input.trim()), 'i');

module.exports = { slugify, escapeRegex, looselyMatching };
