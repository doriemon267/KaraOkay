/**
 * The guest identity a phone keeps across reloads.
 *
 * It lives in localStorage rather than sessionStorage on purpose: a guest who
 * closes the tab and comes back mid-party must land on the *same* queue slot,
 * not be treated as a new person. The id is opaque and server-issued-looking,
 * but nothing is trusted from it — the server only uses it to match presence.
 */
const KEY = 'karaoke:guestId';
const NAME_KEY = 'karaoke:nickname';

const randomId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `g_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `g_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
};

export const getGuestId = () => {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // Private mode / storage disabled: a per-page id still lets the guest sing.
    return randomId();
  }
};

export const getStoredNickname = () => {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
};

export const setStoredNickname = (name) => {
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
  } catch {
    /* storage unavailable — the name just will not persist */
  }
};

/** The host token kept after POST /api/rooms, used to prove host authority. */
const HOST_KEY = 'karaoke:hostToken';

export const getHostToken = () => {
  try {
    return sessionStorage.getItem(HOST_KEY) || null;
  } catch {
    return null;
  }
};

export const saveHostToken = (token) => {
  try {
    if (token) sessionStorage.setItem(HOST_KEY, token);
    else sessionStorage.removeItem(HOST_KEY);
  } catch {
    /* ignore */
  }
};
