/**
 * Runtime server base URL.
 *
 * Resolution order:
 *   1. localStorage `karaoke:serverUrl` (set by the phone in the APK, or in
 *      the browser via the Landing page "Server address" field)
 *   2. VITE_API_URL / VITE_SOCKET_URL build-time values
 *   3. '' = same origin (browser dev proxy, Electron, production Express)
 *
 * The APK runs from capacitor://localhost, so same-origin can never work
 * there — the user points it at the host PC once and it sticks per device.
 */
const KEY = 'karaoke:serverUrl';

const trimSlash = (s) => String(s || '').replace(/\/+$/, '');

export const getStoredServerUrl = () => {
  try {
    return trimSlash(localStorage.getItem(KEY) || '');
  } catch {
    return '';
  }
};

export const setStoredServerUrl = (url) => {
  const clean = trimSlash(String(url || '').trim());
  try {
    if (clean) localStorage.setItem(KEY, clean);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable (private mode) — URL still applies this session */
  }
  return clean;
};

/** Normalise user input like "192.168.1.5:5000" → "http://192.168.1.5:5000". */
export const normalizeServerUrl = (input) => {
  let v = trimSlash(String(input || '').trim());
  if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
  return trimSlash(v);
};

export const getApiBaseUrl = () =>
  getStoredServerUrl() || trimSlash(import.meta.env.VITE_API_URL || '');

export const getSocketBaseUrl = () =>
  getStoredServerUrl() || trimSlash(import.meta.env.VITE_SOCKET_URL || '');

/** Resolve a possibly-relative asset URL (e.g. /uploads/midi/x.mid) to absolute. */
export const resolveAssetUrl = (url) => {
  if (!url) return url;
  if (/^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) return url;
  const base = getApiBaseUrl();
  return base ? `${base}${url.startsWith('/') ? '' : '/'}${url}` : url;
};

/** True when running inside the Capacitor APK (origin is capacitor://localhost). */
export const isNativeApp = () =>
  typeof window !== 'undefined' &&
  (window.location.protocol === 'capacitor:' ||
    window.Capacitor?.isNativePlatform?.() === true);
