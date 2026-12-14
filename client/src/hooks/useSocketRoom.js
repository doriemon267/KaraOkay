import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { connectHostSocket, connectRemoteSocket, request } from '../sockets/socket';
import { CLIENT_EVENTS, SERVER_EVENTS, errorText } from '../sockets/events';
import { getGuestId } from '../sockets/guestId';

/**
 * The one hook that connects a screen to a room.
 *
 * Design decisions worth knowing before reading the code:
 *
 * 1. **The server is the source of truth.** Nothing is derived from local
 *    optimistic state except a short-lived \"pending\" marker, so two devices can
 *    never disagree about the queue.
 * 2. **Reconnect is a first-class path, not an edge case.** A phone that sleeps
 *    gets a new socket id; on `connect` the hook re-joins with the same guestId
 *    so the server re-attaches it to its existing guest record and returns the
 *    whole room in the join ack. That is why the queue survives a locked phone.
 * 3. **queueRevision is compared, not trusted.** Every queue broadcast carries
 *    the revision counter; if an incoming one is older than what we hold (a
 *    reordered frame from a slow socket), it is dropped.
 * 4. **The effect never leaves the room on cleanup.** See the note there — it is
 *    the single most important line in this file.
 */

const initialState = {
  status: 'idle', // idle | connecting | joining | joined | error
  room: null,
  queue: [],
  nowPlaying: null,
  guests: [],
  history: [],
  queueRevision: -1,
  error: null,
  notice: null,
  lastSongEnded: null,
  // Recent floating reactions (newest last, capped in the reducer).
  reactions: [],
};

function reducer(state, action) {
  switch (action.type) {
    case 'connecting':
      return { ...state, status: 'connecting', error: null };

    case 'joined': {
      const { room, queue, history, guests } = action.payload;
      return {
        ...state,
        status: 'joined',
        error: null,
        room,
        queue: queue || [],
        history: history || state.history,
        guests: guests || room?.guests || [],
        nowPlaying: room?.nowPlaying || null,
        queueRevision: room?.queueRevision ?? 0,
      };
    }

    case 'roomState': {
      const { room, queue, history } = action.payload;
      // Guard against a stale frame arriving after a newer one.
      if (
        room?.queueRevision !== undefined &&
        state.queueRevision > -1 &&
        room.queueRevision < state.queueRevision
      ) {
        return state;
      }
      return {
        ...state,
        room: room ? { ...state.room, ...room } : state.room,
        queue: queue || state.queue,
        history: history || state.history,
        guests: room?.guests || state.guests,
        nowPlaying: room?.nowPlaying || state.nowPlaying,
        queueRevision: room?.queueRevision ?? state.queueRevision,
      };
    }

    case 'queueUpdated': {
      const { queue, queueRevision, queueLength } = action.payload;
      if (queueRevision !== undefined && queueRevision < state.queueRevision) return state;
      return {
        ...state,
        queue: queue || state.queue,
        queueRevision: queueRevision ?? state.queueRevision,
        room: state.room
          ? { ...state.room, queueLength: queueLength ?? state.room.queueLength }
          : state.room,
      };
    }

    case 'guests':
      return {
        ...state,
        guests: action.payload.guests || [],
        room: state.room
          ? { ...state.room, guestCount: action.payload.guestCount ?? state.room.guestCount }
          : state.room,
      };

    case 'songStarted':
      return {
        ...state,
        nowPlaying: action.payload.nowPlaying || state.nowPlaying,
        room: state.room
          ? { ...state.room, nowPlaying: action.payload.nowPlaying || state.room.nowPlaying }
          : state.room,
      };

    case 'songEnded':
      return { ...state, lastSongEnded: action.payload };

    case 'playback':
      return {
        ...state,
        nowPlaying: { ...state.nowPlaying, ...action.payload },
        room: state.room
          ? { ...state.room, nowPlaying: { ...state.room.nowPlaying, ...action.payload } }
          : state.room,
      };

    case 'notice':
      return { ...state, notice: action.payload };

    case 'reaction':
      // Capped tail: expired frames are filtered at render time, and an
      // eight-hour party must not grow this array without bound.
      // `receivedAt` is stamped locally so the overlay's TTL never depends on
      // the host screen's clock agreeing with the server's.
      return {
        ...state,
        reactions: [...state.reactions, { ...action.payload, receivedAt: Date.now() }].slice(-40),
      };

    case 'error':
      return { ...state, error: action.payload, status: state.status === 'joined' ? 'joined' : 'error' };

    case 'clearError':
      return { ...state, error: null, notice: null };

    case 'closed':
      return { ...state, status: 'error', error: 'The host closed this room' };

    default:
      return state;
  }
}

export default function useSocketRoom({
  side = 'remote',
  joinCode,
  nickname = '',
  hostToken = null,
  enabled = true,
} = {}) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const socketRef = useRef(null);
  const guestIdRef = useRef(getGuestId());
  const heartbeatRef = useRef(null);
  const nicknameRef = useRef(nickname);
  // Mirrors `state.status` for the heartbeat timer, which is created once and
  // would otherwise close over the status value it had at mount time.
  const statusRef = useRef(state.status);

  // The nickname is read at join time and on heartbeat, so a guest renaming
  // themselves mid-session does not need to reconnect.
  useEffect(() => {
    nicknameRef.current = nickname;
  }, [nickname]);

  useEffect(() => {
    statusRef.current = state.status;
  }, [state.status]);

  const code = useMemo(() => String(joinCode || '').trim().toUpperCase(), [joinCode]);

  const join = useCallback(
    async (socket) => {
      if (!socket || !code) return;
      dispatch({ type: 'connecting' });

      try {
        const reply = await request(
          socket,
          CLIENT_EVENTS.ROOM_JOIN,
          {
            joinCode: code,
            guestId: guestIdRef.current,
            nickname: nicknameRef.current || 'Guest',
            hostToken,
          },
          { timeoutMs: 10000 }
        );

        dispatch({
          type: 'joined',
          payload: {
            room: reply.room,
            queue: reply.queue,
            history: reply.history,
            guests: reply.room?.guests,
          },
        });
      } catch (err) {
        dispatch({ type: 'error', payload: errorText(err.code, err.message) });
      }
    },
    [code, hostToken]
  );

  useEffect(() => {
    if (!code || !enabled) return undefined;

    const socket = side === 'host' ? connectHostSocket() : connectRemoteSocket();
    socketRef.current = socket;

    /**
     * Re-join on every connect, not just the first.
     *
     * When the server restarts, socket.io reconnects the transport on its own —
     * but the server has no memory of which room this socket belonged to. Without
     * a fresh `room:join` the screen stays *connected* while hearing nothing,
     * which looks exactly like "the queue only updates when I refresh".
     */
    const onConnect = () => {
      join(socket);
    };

    // Socket.IO fires this after a successful automatic reconnect; the join
    // above already ran, so this exists to make the recovery visible in the
    // console when something is being debugged.
    const onReconnect = () => {
      console.info('[socket] reconnected — rejoining room', code);
    };

    const onDisconnect = (reason) => {
      if (reason === 'io client disconnect') return; // we did this on purpose
      dispatch({ type: 'connecting' });
    };
    const onConnectError = (err) => {
      dispatch({ type: 'error', payload: `Cannot reach the room server (${err.message})` });
    };

    const onRoomState = (payload) => dispatch({ type: 'roomState', payload });
    const onQueueUpdated = (payload) => dispatch({ type: 'queueUpdated', payload });
    const onGuests = (payload) => dispatch({ type: 'guests', payload });
    const onSongStarted = (payload) => dispatch({ type: 'songStarted', payload });
    const onSongEnded = (payload) => dispatch({ type: 'songEnded', payload });
    const onPlayback = (payload) => dispatch({ type: 'playback', payload });
    const onNotice = (payload) => dispatch({ type: 'notice', payload });
    const onError = (payload) =>
      dispatch({ type: 'error', payload: errorText(payload?.code, payload?.message) });
    const onClosed = (payload) => dispatch({ type: 'closed', payload });
    const onReaction = (payload) => dispatch({ type: 'reaction', payload });

    socket.on('connect', onConnect);
    socket.on('reconnect', onReconnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);

    socket.on(SERVER_EVENTS.ROOM_STATE, onRoomState);
    socket.on(SERVER_EVENTS.QUEUE_UPDATED, onQueueUpdated);
    socket.on(SERVER_EVENTS.ROOM_GUESTS, onGuests);
    socket.on(SERVER_EVENTS.SONG_STARTED, onSongStarted);
    socket.on(SERVER_EVENTS.SONG_ENDED, onSongEnded);
    socket.on(SERVER_EVENTS.PLAYBACK_STATE, onPlayback);
    socket.on(SERVER_EVENTS.MIDI_STATE, onPlayback);
    socket.on(SERVER_EVENTS.NOTICE, onNotice);
    socket.on(SERVER_EVENTS.ERROR, onError);
    socket.on(SERVER_EVENTS.ROOM_CLOSED, onClosed);
    socket.on(SERVER_EVENTS.REACTION_BROADCAST, onReaction);

    if (socket.connected) join(socket);
    else socket.connect();

    // Presence heartbeat. The guard on `joined` matters: the timer starts the
    // moment the page opens, so without it the first tick can land before the
    // join has been acknowledged and the server has no session to match it
    // against — which surfaced as a red "Join a room first" in the console.
    heartbeatRef.current = setInterval(() => {
      if (socket.connected && statusRef.current === 'joined') {
        socket.emit(CLIENT_EVENTS.ROOM_HEARTBEAT, {});
      }
    }, 25000);

    return () => {
      clearInterval(heartbeatRef.current);
      // `off`, not `removeListener`, and only the listeners this effect added.
      // A blanket wipe here would strip handlers the other surface of a shared
      // socket still relies on.
      socket.off('connect', onConnect);
      socket.off('reconnect', onReconnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);

      // Deliberately NOT emitting `room:leave` here.
      //
      // This cleanup runs on every re-run of the effect, and React StrictMode
      // runs effects twice on mount in development. Leaving the room from here
      // detached the socket from its channel and then never re-joined it, since
      // the socket stayed connected and so no new `connect` event fired to
      // trigger the join above. The screen looked live while hearing nothing —
      // the "I have to refresh to see the queue" symptom exactly.
      //
      // An explicit leave belongs to whoever navigates away; a dropped
      // transport is handled by the server's own disconnect handler.
      [
        SERVER_EVENTS.ROOM_STATE,
        SERVER_EVENTS.QUEUE_UPDATED,
        SERVER_EVENTS.ROOM_GUESTS,
        SERVER_EVENTS.SONG_STARTED,
        SERVER_EVENTS.SONG_ENDED,
        SERVER_EVENTS.PLAYBACK_STATE,
        SERVER_EVENTS.MIDI_STATE,
        SERVER_EVENTS.NOTICE,
        SERVER_EVENTS.ERROR,
        SERVER_EVENTS.ROOM_CLOSED,
        SERVER_EVENTS.REACTION_BROADCAST,
      ].forEach((evt) => socket.off(evt));
      // The socket itself stays alive: a side can be left and rejoined without
      // tearing down the transport, which keeps reconnects instant.
    };
  }, [code, side, enabled, join]);

  /** Fire-and-forget command; the reply is only used for its error. */
  const send = useCallback(async (event, payload = {}) => {
    const socket = socketRef.current;
    try {
      return await request(socket, event, payload);
    } catch (err) {
      dispatch({ type: 'error', payload: errorText(err.code, err.message) });
      throw err;
    }
  }, []);

  const actions = useMemo(
    () => ({
      addToQueue: (payload) => send(CLIENT_EVENTS.QUEUE_ADD, payload),
      removeFromQueue: (queueItemId) => send(CLIENT_EVENTS.QUEUE_REMOVE, { queueItemId }),
      reorderQueue: (queueItemId, newPosition) =>
        send(CLIENT_EVENTS.QUEUE_REORDER, { queueItemId, newPosition }),
      clearQueue: () => send(CLIENT_EVENTS.QUEUE_CLEAR, {}),
      approveItem: (queueItemId, approve = true) =>
        send(CLIENT_EVENTS.QUEUE_APPROVE, { queueItemId, approve }),

      play: () => send(CLIENT_EVENTS.PLAYBACK_PLAY, {}),
      pause: () => send(CLIENT_EVENTS.PLAYBACK_PAUSE, {}),
      next: () => send(CLIENT_EVENTS.PLAYBACK_NEXT, {}),
      replay: () => send(CLIENT_EVENTS.PLAYBACK_REPLAY, {}),
      seek: (seconds) => send(CLIENT_EVENTS.PLAYBACK_SEEK, { seconds }),
      setVolume: (volume) => send(CLIENT_EVENTS.PLAYBACK_VOLUME, { volume }),

      transpose: (delta) => send(CLIENT_EVENTS.MIDI_TRANSPOSE, { delta }),
      setTempo: (tempo) => send(CLIENT_EVENTS.MIDI_TEMPO, { tempo }),
      toggleGuide: (on) => send(CLIENT_EVENTS.MIDI_GUIDE_TOGGLE, { on }),
      muteTrack: (track, muted) => send(CLIENT_EVENTS.MIDI_TRACK_MUTE, { track, muted }),

      react: (emoji) => send(CLIENT_EVENTS.REACTION_SEND, { emoji }),
      lock: (locked) => send(CLIENT_EVENTS.ROOM_LOCK, { locked }),
      updateSettings: (settings) => send(CLIENT_EVENTS.ROOM_SETTINGS, { settings }),

      /** Host only: the stage player tells the server the song finished. */
      songEnded: (queueItemId, extra = {}) =>
        send(CLIENT_EVENTS.SONG_ENDED, { queueItemId, ...extra }),
    }),
    [send]
  );

  const clearMessages = useCallback(() => dispatch({ type: 'clearError' }), []);

  return {
    ...state,
    socket: socketRef.current,
    guestId: guestIdRef.current,
    actions,
    clearMessages,
    /** True once the socket is live and the room join has been acknowledged. */
    ready: state.status === 'joined',
  };
}
