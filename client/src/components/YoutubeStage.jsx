import { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Stack, Typography } from '@mui/material';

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
}) {
  const [fatal, setFatal] = useState(null);
  const containerId = 'karaoke-youtube-stage';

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
    containerId,
    videoId,
    volume,
    onEnded: handleEnded,
    onError: handleError,
    enabled: Boolean(videoId),
  });

  // The room state is the source of truth for play/pause; the player follows it.
  const desired = useRef(null);
  if (desired.current !== shouldPlay) {
    desired.current = shouldPlay;
    if (player.ready) {
      if (shouldPlay) player.play();
      else player.pause();
    }
  }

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

  return (
    <Frame>
      {/* The IFrame API replaces this div with its own iframe, so the wrapper
          must stay mounted and sized at all times. */}
      <div id={containerId} style={{ width: '100%', height: '100%' }} />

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

function Frame({ children }) {
  return (
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        aspectRatio: '16 / 9',
        maxHeight: '62vh',
        borderRadius: tokens.radius.lg,
        overflow: 'hidden',
        backgroundColor: '#000',
        border: `1px solid ${tokens.color.border}`,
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
