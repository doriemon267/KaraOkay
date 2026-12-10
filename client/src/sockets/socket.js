import { io } from 'socket.io-client';

/**
 * Socket.IO client factory.
 *
 * Three namespaces, mirroring the server: `/host` (TV screens), `/remote`
 * (phones) and the default namespace used only for the shared hello/time-sync
 * handshake. Phase 1 creates the connections; Phase 2's hooks attach handlers.
 */

const URL = import.meta.env.VITE_SOCKET_URL || undefined; // undefined = same origin

const COMMON = {
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity, // a phone that sleeps must be able to come back
  reconnectionDelay: 800,
  reconnectionDelayMax: 6000,
  timeout: 12000,
  autoConnect: false,
};

let sockets = { host: null, remote: null, shared: null };

export const connectHostSocket = () => {
  if (!sockets.host) sockets.host = io(`${URL || ''}/host`, { ...COMMON });
  sockets.host.connect();
  return sockets.host;
};

export const connectRemoteSocket = () => {
  if (!sockets.remote) sockets.remote = io(`${URL || ''}/remote`, { ...COMMON });
  sockets.remote.connect();
  return sockets.remote;
};

export const connectSharedSocket = () => {
  if (!sockets.shared) sockets.shared = io(URL || undefined, { ...COMMON });
  sockets.shared.connect();
  return sockets.shared;
};

export const getSocket = (side = 'shared') => sockets[side] || null;

export const disconnectAll = () => {
  Object.entries(sockets).forEach(([key, s]) => {
    if (s) {
      s.removeAllListeners();
      s.disconnect();
      sockets[key] = null;
    }
  });
};

/**
 * Promisified emit for the request/response pairs the app uses (join, add to
 * queue). Throws on timeout so a dead connection surfaces as a UI error rather
 * than a button that silently does nothing.
 */
export const request = (socket, event, payload, { timeoutMs = 8000 } = {}) =>
  new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(new Error('Not connected to the room server'));
      return;
    }
    const timer = setTimeout(() => reject(new Error(`${event} timed out`)), timeoutMs);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      if (response?.ok === false) {
        const err = new Error(response.error || 'Request rejected');
        err.code = response.code || 'SOCKET_REJECTED';
        reject(err);
      } else {
        resolve(response);
      }
    });
  });

export default { connectHostSocket, connectRemoteSocket, connectSharedSocket, getSocket, request };
