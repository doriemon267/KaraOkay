/**
 * Route table. Phase 1 registers only the routes that exist; Phase 2–5 add
 * their own under the same paths, so no link in the app is ever dead.
 */
export const ROUTES = {
  home: '/',
  host: (roomCode = ':roomCode') => `/host/${roomCode}`,
  remote: (roomCode = ':roomCode') => `/remote/${roomCode}`,
  songbook: '/songbook',
  admin: '/admin',
};

/** Paths that render as a TV screen (full-bleed stage, no app chrome). */
export const STAGE_PATHS = ['/host'];

export default ROUTES;
