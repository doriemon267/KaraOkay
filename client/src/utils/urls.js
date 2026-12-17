import { getApiBaseUrl } from '../config/serverUrl';

/**
 * Builds the QR payload from config, with a localhost fallback that keeps the
 * host screen usable before the LAN IP is configured (the code still displays;
 * it just will not scan from a phone until VITE_PUBLIC_APP_URL is set).
 *
 * Inside the Capacitor APK there is no meaningful window.location.origin
 * (capacitor://localhost), so a stored server address wins when present.
 */
const trimSlash = (s) => String(s || '').replace(/\/+$/, '');

export const publicAppUrl = () =>
  trimSlash(getApiBaseUrl()) ||
  trimSlash(import.meta.env.VITE_PUBLIC_APP_URL) ||
  (typeof window !== 'undefined' ? window.location.origin : '');

/** The URL a phone camera opens when it scans the host screen's QR code. */
export const remoteJoinUrl = (joinCode) => `${publicAppUrl()}/remote/${joinCode}`;
export const hostStageUrl = (joinCode) => `${publicAppUrl()}/host/${joinCode}`;

/**
 * True when the QR payload points at localhost — the host screen warns instead
 * of showing a code no phone can reach.
 */
export const isQrReachable = () => {
  const url = publicAppUrl();
  return Boolean(url) && !/localhost|127\.0\.0\.1/.test(url);
};

export const formatTime = (seconds) => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const songLabel = (song) =>
  song ? `${song.title}${song.artist ? ` — ${song.artist}` : ''}` : '';

export default { publicAppUrl, remoteJoinUrl, hostStageUrl, isQrReachable, formatTime };
