'use strict';

/**
 * YouTube search controller.
 *
 * Uses `yt-search`, which scrapes YouTube's own results rather than calling the
 * Data API — no quota, no key, and it finds karaoke uploads that the API's
 * relevance ranking often buries. The trade-offs are handled explicitly below:
 * a short cache so a room of guests typing "my way" does not hammer YouTube,
 * and a normalised result shape so the client never sees yt-search's own
 * varied fields.
 */

const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const res = require('../utils/respond');
const env = require('../config/env');

/** Lazily required: loading yt-search pulls in a scraper and is slow to boot. */
let yts = null;
const loadYts = () => {
  if (!yts) yts = require('yt-search');
  return yts;
};

/**
 * In-process result cache. YouTube results for a karaoke query barely move in
 * ten minutes, and the first person to type a title at a party is rarely the
 * last.
 */
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map(); // key → { at, results }

const cacheGet = (key) => {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.results;
};

const cacheSet = (key, results) => {
  if (cache.size >= CACHE_MAX) {
    // Drop the oldest entry; a Map preserves insertion order.
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, { at: Date.now(), results });
};

/**
 * Turns "My Way" into "My Way karaoke instrumental lyrics".
 * Appending the suffix is what separates a karaoke box from a music player —
 * without it the first result is almost always the original recording.
 */
const buildKaraokeQuery = (q) => {
  const suffix = env.youtubeSearchSuffix;
  const base = String(q || '').trim();
  if (!base) return '';
  return /karaoke|instrumental|lyrics|minus\s*one/i.test(base) ? base : `${base} ${suffix}`;
};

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

/** "1:04:32" / "4:32" → seconds. yt-search gives the string, not a number. */
const parseDuration = (text) => {
  if (!text) return 0;
  const parts = String(text).split(':').map((p) => Number.parseInt(p, 10) || 0);
  return parts.reduce((acc, part) => acc * 60 + part, 0);
};

/** Drops a quantity of karaoke uploads that are unusable on a TV: live streams,
 *  and anything too short (a preview) or too long (a full album rip). */
const isUsable = (video) => {
  if (!video?.videoId) return false;
  if (video.live) return false;
  const secs = parseDuration(video.timestamp) || 0;
  if (secs > 0 && secs < 45) return false;
  if (secs > 20 * 60) return false;
  return true;
};

/** One shape for every result, whether it came from search or a direct id. */
const normalise = (video, { query = null } = {}) => ({
  videoId: video.videoId,
  title: video.title,
  artist: video.author?.name || video.author || 'YouTube',
  durationSec: parseDuration(video.timestamp),
  durationText: video.timestamp || null,
  thumbnail: video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`,
  views: typeof video.views === 'number' ? video.views : null,
  ago: video.ago || null,
  isLive: Boolean(video.live),
  url: `https://www.youtube.com/watch?v=${video.videoId}`,
  searchQuery: query,
});

/**
 * GET /api/youtube/search?q=&limit=&raw=false
 *
 * `raw=true` runs the guest's words verbatim instead of appending the karaoke
 * suffix — needed when someone is deliberately hunting for a specific upload.
 */
const searchYouTube = asyncHandler(async (req, res_) => {
  const raw = String(req.query.q || '').trim();
  if (!raw) throw ApiError.badRequest('q is required', { code: 'QUERY_REQUIRED' });

  const verbatim = req.query.raw === 'true';
  const query = verbatim ? raw : buildKaraokeQuery(raw);
  const limit = Math.min(Math.max(Number(req.query.limit) || 12, 1), 25);

  const cacheKey = `${query}|${limit}`;
  const cached = cacheGet(cacheKey);
  if (cached) {
    return res.ok(res_, cached, 200, { cached: true, query, verbatim });
  }

  let videos = [];
  try {
    const result = await loadYts()({ query, hl: 'en', gl: env.youtubeRegionCode });
    videos = Array.isArray(result?.videos) ? result.videos : [];
  } catch (err) {
    // YouTube can rate-limit a scraper; that is a 503, not an empty songbook.
    throw new ApiError(503, 'YouTube search is unavailable right now — try again shortly', {
      code: 'YOUTUBE_UNAVAILABLE',
      details: [{ field: 'q', message: err.message }],
    });
  }

  const usable = videos.filter(isUsable);
  const results = usable.slice(0, limit).map((v) => normalise(v, { query }));

  // A query with nothing usable still deserves an honest empty list, but cache
  // it shorter so a transient scrape failure is not frozen for ten minutes.
  cacheSet(cacheKey, results);
  if (!results.length) cache.get(cacheKey).at = Date.now() - (CACHE_TTL_MS - 60_000);

  return res.ok(res_, results, 200, {
    cached: false,
    query,
    verbatim,
    // Surfaced so the UI can say "showing karaoke results for X" versus "you
    // searched verbatim", which guests notice when the wording changes.
    total: videos.length,
    usable: usable.length,
  });
});

/** GET /api/youtube/video/:videoId — metadata for one video. */
const getVideoMeta = asyncHandler(async (req, res_) => {
  const { videoId } = req.params;
  if (!/^[\w-]{11}$/.test(videoId)) {
    throw ApiError.badRequest('Not a valid YouTube video id', { code: 'BAD_VIDEO_ID' });
  }

  const cacheKey = `id:${videoId}`;
  const cached = cacheGet(cacheKey);
  if (cached) return res.ok(res_, cached);

  let video = null;
  try {
    video = await loadYts()({ videoId });
  } catch (err) {
    throw new ApiError(503, 'YouTube is unavailable right now', {
      code: 'YOUTUBE_UNAVAILABLE',
      details: [{ field: 'videoId', message: err.message }],
    });
  }

  if (!video || !video.videoId) {
    throw ApiError.notFound('That video could not be found', { code: 'VIDEO_NOT_FOUND' });
  }

  const payload = normalise(video);
  cacheSet(cacheKey, payload);
  return res.ok(res_, payload);
});

/** GET /api/youtube/parse — extracts a videoId from any pasted YouTube URL. */
const parseYouTubeUrl = asyncHandler(async (req, res_) => {
  const url = String(req.query.url || '').trim();
  const videoId = extractVideoId(url);
  if (!videoId) {
    throw ApiError.badRequest('Could not find a video id in that URL', { code: 'BAD_URL' });
  }
  return res.ok(res_, {
    videoId,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  });
});

module.exports = {
  searchYouTube,
  getVideoMeta,
  parseYouTubeUrl,
  buildKaraokeQuery,
  extractVideoId,
  parseDuration,
  normalise,
  isUsable,
};