import { io } from 'socket.io-client';

import { getSocketBaseUrl } from '../config/serverUrl';

/**
 * Socket.IO client factory.
 *
 * Three namespaces, mirroring the server: `/host` (TV screens), `/remote`
 * (phones) and the default namespace for the shared hello/time-sync handshake.
 *
 * Both surfaces join the same way — by emitting `room:join` with the room code —
 * and the server decides whether the socket is the host by checking the
 * hostToken it carried. The namespace is only a hint about which kind of screen
 * this is, never a claim of authority.
 *
 * The base URL is resolved lazily (on each connect) so the Capacitor APK —
 * which serves the app from capacitor://localhost and must reach the host PC
 * at e.g. http://192.168.1.5:5000 — picks up the user's saved server address.
 */
const COMMON = {
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity, // a phone that sleeps must be able to come back
  reconnectionDelay: 800,
  reconnectionDelayMax: 6000,
  randomizationFactor: 0.4,
  timeout: 12000,
  autoConnect: false,
};

const sockets = { host: null, remote: null, shared: null };

const create = (path) => {
  const base = getSocketBaseUrl();
  return io(base ? `${base}${path}` : path, { ...COMMON });
};

export const connectHostSocket = () => {
  if (!sockets.host) sockets.host = create('/host');
  if (!sockets.host.connected) sockets.host.connect();
  return sockets.host;
};

export const connectRemoteSocket = () => {
  if (!sockets.remote) sockets.remote = create('/remote');
  if (!sockets.remote.connected) sockets.remote.connect();
  return sockets.remote;
};

export const connectSharedSocket = () => {
  if (!sockets.shared) sockets.shared = create('');
  if (!sockets.shared.connected) sockets.shared.connect();
  return sockets.shared;
};

export const getSocket = (side = 'shared') => sockets[side] || null;

export const disconnectSide = (side) => {
  const s = sockets[side];
  if (!s) return;
  s.removeAllListeners();
  s.disconnect();
  sockets[side] = null;
};

export const disconnectAll = () => {
  Object.keys(sockets).forEach(disconnectSide);
};

/**
 * Promisified emit for the request/response pairs the app uses.
 *
 * Every client→server event answers through an ack, so a handler that fails
 * throws instead of leaving a button that silently does nothing. The thrown
 * error carries `.code`, which is what the UI maps to a readable message.
 */
export const request = (socket, event, payload = {}, { timeoutMs = 8000 } = {}) =>
  new Promise((resolve, reject) => {
    if (!socket) {
      reject(Object.assign(new Error('Not connected to the room server'), { code: 'NO_SOCKET' }));
      return;
    }

    const timer = setTimeout(() => {
      reject(Object.assign(new Error(`${event} timed out`), { code: 'TIMEOUT' }));
    }, timeoutMs);

    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      if (!response) {
        reject(Object.assign(new Error(`${event} got no reply`), { code: 'NO_ACK' }));
        return;
      }
      if (response.ok === false) {
        const err = new Error(response.error || 'Request rejected');
        err.code = response.code || 'REJECTED';
        err.details = response.details || null;
        reject(err);
        return;
      }
      resolve(response);
    });
  });

export default {
  connectHostSocket,
  connectRemoteSocket,
  connectSharedSocket,
  getSocket,
  disconnectSide,
  disconnectAll,
  request,
};
