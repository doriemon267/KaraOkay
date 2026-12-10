'use strict';

/**
 * YouTube search controller.
 *
 * Phase 1 ships the route contract plus a graceful stub: the queue already
 * carries `youtubeVideoId`, so Phase 3 only has to replace `searchYouTube`
 * with the real `yt-search` call — no client change required.
 */

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const env = require('../config/env');

/** Turns "My Way" into "My Way karaoke instrumental lyrics". */
const buildKaraokeQuery = (q) => {
  const suffix = env.youtubeSearchSuffix;
  const base = String(q || '').trim();
  if (!base) return '';
  // Don't double-append if the guest already typed it.
  return /karaoke|instrumental|lyrics|minus\s*one/i.test(base) ? base : `${base} ${suffix}`;
};

/** GET /api/youtube/search?q=&limit= */
const searchYouTube = asyncHandler(async (req, res_) => {
  const raw = String(req.query.q || '').trim();
  if (!raw) throw ApiError.badRequest('q is required', { code: 'QUERY_REQUIRED' });

  const query = buildKaraokeQuery(raw);
  const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 25);

  // ── Phase 3 replaces this block ────────────────────────────────────────
  // const yts = require('yt-search');
  // const { videos } = await yts({ query, hl: 'en', gl: env.youtubeRegionCode });
  // const results = videos.slice(0, limit).map(v => ({ ... }));
  throw new ApiError(501, 'YouTube search arrives in Phase 3', {
    code: 'NOT_IMPLEMENTED',
    details: [{ field: 'phase', message: `Planned query: "${query}" (limit ${limit})` }],
  });
});

/** GET /api/youtube/video/:videoId — metadata for one video (Phase 3). */
const getVideoMeta = asyncHandler(async (req, res_) => {
  const { videoId } = req.params;
  if (!/^[\w-]{11}$/.test(videoId)) {
    throw ApiError.badRequest('Not a valid YouTube video id', { code: 'BAD_VIDEO_ID' });
  }
  throw new ApiError(501, 'YouTube metadata arrives in Phase 3', {
    code: 'NOT_IMPLEMENTED',
    details: [{ field: 'videoId', message: videoId }],
  });
});

/** GET /api/youtube/parse — extracts a videoId from any pasted YouTube URL. */
const parseYouTubeUrl = asyncHandler(async (req, res_) => {
  const url = String(req.query.url || '').trim();
  const videoId = extractVideoId(url);
  if (!videoId) throw ApiError.badRequest('Could not find a video id in that URL', { code: 'BAD_URL' });
  return res.ok(res_, { videoId, thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` });
});

/** Accepts watch?v=, youtu.be/, /embed/, /shorts/ and bare 11-char ids. */
const extractVideoId = (url) => {
  if (!url) return null;
  if (/^[\w-]{11}$/.test(url)) return url;
  const patterns = [
    /[?&]v=([\w-]{11})/,
    /youtu\.be\/([\w-]{11})/,
    /\/embed\/([\w-]{11})/,
    /\/shorts\/([\w-]{11})/,
    /\/live\/([\w-]{11})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
};

module.exports = {
  searchYouTube,
  getVideoMeta,
  parseYouTubeUrl,
  buildKaraokeQuery,
  extractVideoId,
};
