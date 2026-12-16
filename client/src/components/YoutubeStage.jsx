import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack, Typography, Button } from '@mui/material';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';

import useYoutubePlayer from '../hooks/useYoutubePlayer';
import { formatTime } from '../utils/urls';
import tokens from '../styles/tokens';

/**
 * The YouTube stage.
 *
 * One rule governs everything here: **only this component produces sound.**
 * It is mounted by the host screen alone, so a guest who opens /host on their
 * own phone cannot start a second stream fighting the TV.
 *
 * The component is deliberately dumb about *what* plays: it is told a videoId
 * and a playing flag by the room state, and it reports back only two facts —
 * "it ended" and "it failed". Everything else (auto-advance, skip, replay) is
 * the server's decision, which is why a reconnect mid-song lands on the truth.
 */
export default function YoutubeStage({
  videoId,
  shouldPlay = false,
  volume = 1,
  onEnded,
  onError,
  title,
  singerName,
  durationSec = 0,
  // When the stage owns the whole TV, drop the 62vh cap so the 16:9 frame fills.
  fullBleed = false,
}) {
  const [fatal, setFatal] = useState(null);
  const [awaitingUserPlay, setAwaitingUserPlay] = useState(false);
  // React owns this wrapper only; the YT iframe is mounted into a child we
  // create imperatively, so React never tries to remove a node YT replaced.
  const hostRef = useRef(null);

  // The parent's callbacks are wrapped in refs inside the hook, so a re-render
  // here never rebuilds the player and never restarts the audio.
  const handleEnded = useCallback(() => {
    onEnded?.();
  }, [onEnded]);

  const handleError = useCallback(
    (message, code) => {
      setFatal({ message, code });
      onError?.(message, code);
    },
    [onError]
  );

  const player = useYoutubePlayer({
    hostRef,
    videoId,
    volume,
    onEnded: handleEnded,
    onError: handleError,
    enabled: Boolean(videoId),
  });

  // The room state is the source of truth for play/pause; the player follows it.
  // This must be an effect on `ready` too: on a new song the player is not ready
  // yet when `shouldPlay` flips true, so deciding during render would record the
  // intent but never call play() once the player becomes ready — the next song
  // would sit idle until someone nudged it from the remote.
  useEffect(() => {
    if (!player.ready) return;
    if (shouldPlay) player.play();
    else player.pause();
    // videoId is in the deps so a reused player re-starts the newly loaded
    // video: shouldPlay can stay `true` across two songs, and without this the
    // effect would not run again after loadVideoById.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.ready, shouldPlay, videoId, player.play, player.pause]);

  // ── Autoplay block detection ───────────────────────────────────────
  // Browsers block playVideo() until the user gestures on the page. If the
  // player is ready, shouldPlay is true, but the player is still not playing,
  // we show a "Click to Play" overlay instead of leaving the screen black.
  useEffect(() => {
    if (!player.ready || !shouldPlay || player.playing) {
      setAwaitingUserPlay(false);
      return undefined;
    }
    setAwaitingUserPlay(true);
    return undefined;
  }, [player.ready, shouldPlay, player.playing]);

  // A failed video must not poison the next one when the player is reused.
  useEffect(() => {
    setFatal(null);
  }, [videoId]);

  const progress = useMemo(() => {
    const total = player.durationSec || durationSec || 0;
    if (!total) return 0;
    return Math.min(100, Math.max(0, (player.positionSec / total) * 100));
  }, [player.durationSec, player.positionSec, durationSec]);

  if (!videoId) {
    return null;
  }

  if (fatal) {
    return (
      <Frame>
        <Stack
          spacing={1}
          alignItems="center"
          justifyContent="center"
          sx={{ height: '100%', textAlign: 'center', px: 3 }}
        >
          <Typography variant="h6" sx={{ color: tokens.color.warning }}>
            This video will not play on the stage
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 460 }}>
            {fatal.message}
          </Typography>
          <Typography variant="caption" color="text.disabled">
            Skip to the next song from the remote — the queue is unaffected.
          </Typography>
        </Stack>
      </Frame>
    );
  }

  // ── Play overlay (browser autoplay block) ──────────────────────────
  if (awaitingUserPlay) {
    return (
      <Frame fill={fullBleed}>
        <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
        <Overlay>
          <Stack
            spacing={1}
            alignItems="center"
            justifyContent="center"
            sx={{ height: '100%', textAlign: 'center', px: 3 }}
          >
            <PlayCircleOutlineIcon
              sx={{ fontSize: 64, color: '#fff', mb: 1 }}
            />
            <Typography variant="h6" sx={{ color: '#fff', mb: 1 }}>
              Click to Play
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ maxWidth: 460 }}
            >
              Browsers block autoplay. Tap below to start the song.
            </Typography>
            <Button
              variant="contained"
              size="large"
              onClick={() => {
                player.play?.();
                setAwaitingUserPlay(false);
              }}
              sx={{ px: 4, py: 1.5, fontSize: 18, fontWeight: 700 }}
            >
              ▶ Play Song
            </Button>
          </Stack>
        </Overlay>
      </Frame>
    );
  }

  return (
    <Frame fill={fullBleed}>
      {/* Stable host wrapper. The IFrame API replaces a *child* of this node
          with its iframe, never this node itself, so React can always unmount
          it safely. */}
      <div ref={hostRef} style={{ width: '100%', height: '100%' }} />

      {!player.ready && (
        <Overlay>
          <Typography variant="body2" color="text.secondary">
            Loading the video…
          </Typography>
        </Overlay>
      )}

      {/* A slim progress bar: a TV should not show YouTube's chrome, but the
          room still needs to know how far along the song is. */}
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 4,
          backgroundColor: 'rgba(255,255,255,0.12)',
        }}
      >
        <Box
          sx={{
            width: `${progress}%`,
            height: '100%',
            backgroundColor: tokens.color.primary,
            transition: 'width 900ms linear',
          }}
        />
      </Box>

      {(title || singerName) && (
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            px: 2.5,
            py: 1.5,
            background: 'linear-gradient(180deg, rgba(0,0,0,0.75), transparent)',
            pointerEvents: 'none',
          }}
        >
          <Typography variant="body1" sx={{ fontWeight: 700 }} noWrap>
            {title}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {singerName}
            {player.durationSec ? ` · ${formatTime(player.durationSec)}` : ''}
          </Typography>
        </Box>
      )}
    </Frame>
  );
}

function Frame({ children, fill = false }) {
  return (
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        // `fill` mimics a real fullscreen video: take the whole box, let the
        // player letterbox itself inside, instead of constraining to 16:9.
        ...(fill ? { height: '100%' } : { aspectRatio: '16 / 9', maxHeight: '62vh' }),
        borderRadius: fill ? 0 : tokens.radius.lg,
        overflow: 'hidden',
        backgroundColor: '#000',
        border: fill ? 'none' : `1px solid ${tokens.color.border}`,
      }}
    >
      {children}
    </Box>
  );
}

function Overlay({ children }) {
  return (
    <Box
      sx={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.6)',
      }}
    >
      {children}
    </Box>
  );
}
