import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Wraps the YouTube IFrame player's imperative API into the state the stage
 * needs. The IFrame API is a global with a callback-based ready handshake, so
 * this hook owns both the script tag and the player instance.
 *
 * The one rule that matters: **only the host renders audio.** A phone never
 * mounts this hook, so a guest who opens /host on their own device cannot
 * produce a second stream fighting the TV.
 */

let apiPromise = null;

/** Loads the IFrame API once per page, however many players ask for it. */
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === 'function') previous();
      resolve(window.YT);
    };

    const existing = document.querySelector('script[data-yt-iframe-api]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.dataset.ytIframeApi = 'true';
      tag.onerror = () => reject(new Error('Could not load the YouTube player'));
      document.head.appendChild(tag);
    }

    // A blocked script (adblocker, offline) never fires the callback.
    setTimeout(() => reject(new Error('YouTube player timed out loading')), 15000);
  });

  return apiPromise;
}

/** Player states, spelled out because the global YT may not exist yet. */
const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

export default function useYoutubePlayer({
  hostRef,
  videoId = null,
  volume = 1,
  onEnded,
  onError,
  enabled = true,
} = {}) {
  const playerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [error, setError] = useState(null);

  // Callbacks live in refs so the player is never rebuilt when a parent
  // re-renders with a new function identity — rebuilding it would restart audio.
  const endedRef = useRef(onEnded);
  const errorRef = useRef(onError);
  useEffect(() => {
    endedRef.current = onEnded;
    errorRef.current = onError;
  }, [onEnded, onError]);

  const volumeRef = useRef(volume);
  useEffect(() => {
    volumeRef.current = volume;
    playerRef.current?.setVolume?.(Math.round(volume * 100));
  }, [volume]);

  // ── Create / destroy the player ──────────────────────────────────────────
  // The IFrame API *replaces* its target element with an <iframe>. If that
  // target is a node React owns, React's later unmount calls removeChild on an
  // element YT already deleted → "Failed to execute 'removeChild' on 'Node'".
  // So React owns only the stable host wrapper (hostRef); we append a throwaway
  // child, hand it to YT, and clean up both the player and the child ourselves.
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let mount = null;

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled || !hostRef?.current) return;

        mount = document.createElement('div');
        mount.style.width = '100%';
        mount.style.height = '100%';
        hostRef.current.appendChild(mount);

        playerRef.current = new YT.Player(mount, {
          height: '100%',
          width: '100%',
          playerVars: {
            autoplay: 0, // browsers block sound-on autoplay; the room starts it
            controls: 0, // the remote is the control surface
            disablekb: 1,
            modestbranding: 1,
            rel: 0,
            playsinline: 1,
            fs: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              setReady(true);
              setError(null);
              playerRef.current?.setVolume?.(Math.round(volumeRef.current * 100));
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              setPlaying(state === YT_STATE.PLAYING);
              if (state === YT_STATE.ENDED) {
                setPositionSec(0);
                endedRef.current?.();
              }
              if (state === YT_STATE.PLAYING) {
                const d = playerRef.current?.getDuration?.() || 0;
                if (d) setDurationSec(d);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              const message = describeYoutubeError(event.data);
              setError(message);
              errorRef.current?.(message, event.data);
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });

    return () => {
      cancelled = true;
      try {
        playerRef.current?.destroy?.();
      } catch {
        /* already gone */
      }
      playerRef.current = null;
      // destroy() removes the iframe YT swapped in; the mount placeholder is
      // detached by then, so only remove it if it is still attached.
      if (mount && mount.parentNode) mount.parentNode.removeChild(mount);
      setReady(false);
      setPlaying(false);
    };
  }, [hostRef, enabled]);

  // ── Load a new video when the queue moves on ─────────────────────────────
  const loadedRef = useRef(null);
  useEffect(() => {
    if (!ready || !videoId) return;
    if (loadedRef.current === videoId) return;
    loadedRef.current = videoId;

    setPositionSec(0);
    setDurationSec(0);
    // loadVideoById rather than cueVideoById: the room has already committed to
    // this song, so it should start rather than wait for another tap.
    playerRef.current?.loadVideoById?.({ videoId });
  }, [ready, videoId]);

  // ── Position poll ────────────────────────────────────────────────────────
  // The IFrame API has no timeupdate event, so position is sampled. Once a
  // second is enough for the lyric clock in Phase 4 and cheap on a TV.
  useEffect(() => {
    if (!ready) return undefined;
    const timer = setInterval(() => {
      const t = playerRef.current?.getCurrentTime?.();
      if (typeof t === 'number') setPositionSec(t);
      if (!durationSec) {
        const d = playerRef.current?.getDuration?.();
        if (d) setDurationSec(d);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [ready, durationSec]);

  // ── Controls ─────────────────────────────────────────────────────────────
  const play = useCallback(() => {
    playerRef.current?.playVideo?.();
    return true;
  }, []);

  const pause = useCallback(() => {
    playerRef.current?.pauseVideo?.();
    return true;
  }, []);

  const stop = useCallback(() => {
    playerRef.current?.stopVideo?.();
    setPositionSec(0);
  }, []);

  const seekTo = useCallback((seconds) => {
    const n = Number(seconds);
    if (!Number.isFinite(n) || n < 0) return false;
    playerRef.current?.seekTo?.(n, true);
    setPositionSec(n);
    return true;
  }, []);

  const setVolume = useCallback((level) => {
    const clamped = Math.min(Math.max(Number(level) || 0, 0), 1);
    playerRef.current?.setVolume?.(Math.round(clamped * 100));
    return clamped;
  }, []);

  /** Force a reload of the same video — the stage's Replay button. */
  const replay = useCallback(() => {
    if (!videoId) return false;
    loadedRef.current = null;
    playerRef.current?.seekTo?.(0, true);
    playerRef.current?.playVideo?.();
    setPositionSec(0);
    return true;
  }, [videoId]);

  return {
    playerRef,
    ready,
    playing,
    positionSec,
    durationSec,
    error,
    play,
    pause,
    stop,
    seekTo,
    setVolume,
    replay,
  };
}

/** YouTube's error codes mean specific things; a dead video is the common one. */
function describeYoutubeError(code) {
  switch (code) {
    case 2:
      return 'That video id is not valid';
    case 5:
      return 'The YouTube player cannot play this video';
    case 100:
      return 'That video was removed or made private';
    case 101:
    case 150:
      return 'The uploader does not allow this video to be embedded — pick another';
    default:
      return 'The YouTube player reported an error';
  }
}
