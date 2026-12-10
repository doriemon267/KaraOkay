/**
 * Phase 3 hook: will wrap the YouTube IFrame player's imperative API into the
 * state the remote needs (position, duration, ready, ended-by-queue).
 */
export default function useYoutubePlayer() {
  const playerRef = { current: null };

  const controls = {
    play: () => {},
    pause: () => {},
    stop: () => {},
    seekTo: () => {},
    setVolume: () => {},
    loadVideo: () => {},
  };

  const state = {
    ready: false,
    playing: false,
    positionSec: 0,
    durationSec: 0,
    error: 'YouTube player integration arrives in Phase 3',
  };

  return { playerRef, ...state, ...controls };
}
