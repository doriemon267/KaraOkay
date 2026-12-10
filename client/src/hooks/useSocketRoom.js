import { useEffect } from 'react';
import { io as _desc } from 'socket.io-client'; // eslint-disable-line no-unused-vars

/**
 * Phase 2 hook: subscribes the current socket to room events and hands back
 * state. Phase 1 ships the connection lifecycle + connection status only, so
 * the pages can already render "connecting…" honestly instead of faking it.
 */
export default function useSocketRoom({ side = 'remote', joinCode, guestId, nickname } = {}) {
  const state = {
    connected: false,
    connecting: false,
    error: 'Socket room handlers arrive in Phase 2',
    joinCode: joinCode || null,
  };

  useEffect(() => {
    // Phase 2 connects here:
    //   const socket = side === 'host' ? connectHostSocket() : connectRemoteSocket();
    //   socket.emit(CLIENT_EVENTS.ROOM_JOIN, { joinCode, guestId, nickname }, ack);
    //   socket.on(SERVER_EVENTS.QUEUE_UPDATED, setQueue);
    return undefined;
  }, [side, joinCode, guestId, nickname]);

  return state;
}
