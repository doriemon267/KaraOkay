import axios from 'axios';

import { getApiBaseUrl } from '../config/serverUrl';

/**
 * One axios instance for the whole app.
 *
 * The base URL is resolved at request time (not create time) so changing the
 * server address on the Landing page — required inside the Capacitor APK,
 * which has no same-origin server — takes effect without a reload dance.
 * In the browser it stays blank: the Vite proxy forwards /api to the
 * backend, so the phone only ever talks to the origin that served the page.
 */
const http = axios.create({
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

// Host-only endpoints authenticate with this header; set once when a room is
// created and kept for the lifetime of the tab.
let hostToken = sessionStorage.getItem('karaoke:hostToken') || null;

// Thin admin gate: a single password (POST /api/admin/login) issues a short-
// lived JWT stored here. Admin routes (/admin page, song/SoundFont writes) send
// it as `Authorization: Bearer <jwt>`. It is unrelated to the host token — a
// host can never inherit admin rights and vice versa.
let adminToken = sessionStorage.getItem('karaoke:adminToken') || null;

export const setHostToken = (token) => {
  hostToken = token;
  if (token) sessionStorage.setItem('karaoke:hostToken', token);
  else sessionStorage.removeItem('karaoke:hostToken');
};

export const getHostToken = () => hostToken;

export const setAdminToken = (token) => {
  adminToken = token;
  if (token) sessionStorage.setItem('karaoke:adminToken', token);
  else sessionStorage.removeItem('karaoke:adminToken');
};

export const getAdminToken = () => adminToken;

http.interceptors.request.use((config) => {
  const base = getApiBaseUrl();
  if (base && !/^https?:\/\//i.test(config.url || '')) config.baseURL = base;
  if (hostToken) config.headers['x-host-token'] = hostToken;
  if (adminToken) config.headers.Authorization = `Bearer ${adminToken}`;
  return config;
});

/**
 * Normalises every failure into `Error` with `.code` and `.details`, matching
 * the server's `{ success, error: { code, message, details } }` envelope.
 */
http.interceptors.response.use(
  (response) => response.data,
  (error) => {
    const payload = error.response?.data?.error;
    const normalised = new Error(
      payload?.message || error.message || 'Request failed'
    );
    normalised.code = payload?.code || (error.response ? 'HTTP_ERROR' : 'NETWORK_ERROR');
    normalised.status = error.response?.status || 0;
    normalised.details = payload?.details || null;
    return Promise.reject(normalised);
  }
);

// ── Endpoint helpers ───────────────────────────────────────────────────────

export const songsApi = {
  list: (params) => http.get('/api/songs', { params }),
  get: (id) => http.get(`/api/songs/${id}`),
  byCode: (code) => http.get(`/api/songs/by-code/${code}`),
  filters: () => http.get('/api/songs/meta/filters'),
  stats: () => http.get('/api/songs/stats/overview'),
  create: (body) => http.post('/api/songs', body),
  update: (id, body) => http.patch(`/api/songs/${id}`, body),
  remove: (id) => http.delete(`/api/songs/${id}`),
};

export const roomsApi = {
  create: (body) => http.post('/api/rooms', body),
  byCode: (code) => http.get(`/api/rooms/${code}`),
  list: () => http.get('/api/rooms'),
  history: (code) => http.get(`/api/rooms/${code}/history`),
  join: (code, body) => http.post(`/api/rooms/${code}/guests`, body),
  updateSettings: (code, body) => http.patch(`/api/rooms/${code}/settings`, body),
  lock: (code) => http.post(`/api/rooms/${code}/lock`),
  unlock: (code) => http.post(`/api/rooms/${code}/unlock`),
  close: (code) => http.delete(`/api/rooms/${code}`),
};

export const youtubeApi = {
  search: (q, limit = 12, { raw = false } = {}) =>
    http
      .get('/api/youtube/search', { params: { q, limit, raw } })
      .then((body) => ({ data: body.data, meta: body.meta || body.pagination || null })),
  parse: (url) => http.get('/api/youtube/parse', { params: { url } }),
  video: (videoId) => http.get(`/api/youtube/video/${videoId}`),
};

export const soundfontsApi = {
  list: () => http.get('/api/soundfonts'),
  default: () => http.get('/api/soundfonts/default'),
  setDefault: (id) => http.post(`/api/soundfonts/${id}/default`),
};

export const adminApi = {
  login: (password) => http.post('/api/admin/login', { password }),
  me: () => http.get('/api/admin/me'),
};

export const uploadsApi = {
  /** MIDI/KAR upload — multipart, so the JSON content type is cleared. */
  midi: (file, fields = {}, onProgress) => {
    const form = new FormData();
    form.append('midi', file);
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') form.append(k, v);
    });
    return http.post('/api/uploads/midi', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000, // a large bank over phone Wi-Fi is slow, not broken
      onUploadProgress: onProgress,
    });
  },

  soundfont: (file, fields = {}, onProgress) => {
    const form = new FormData();
    form.append('soundfont', file);
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') form.append(k, v);
    });
    return http.post('/api/uploads/soundfont', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 300000,
      onUploadProgress: onProgress,
    });
  },

  cover: (file) => {
    const form = new FormData();
    form.append('cover', file);
    return http.post('/api/uploads/cover', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};

export const healthApi = { check: () => http.get('/api/health') };

export default http;
