import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Chip, Stack, Typography } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import MusicNoteIcon from '@mui/icons-material/MusicNote';

import { roomsApi } from '../api/http';
import { remoteJoinUrl, isQrReachable } from '../utils/urls';
import tokens from '../styles/tokens';

/**
 * Host / TV stage.
 *
 * Phase 1 renders the room shell that proves the whole chain works:
 * room created → code allocated → QR payload built → guest browseable.
 * Phase 2 mounts the live queue, Phase 3 the YouTube player, Phase 4 the
 * MIDI stage + lyric wipe.
 */
export default function HostPage() {
  const { roomCode } = useParams();
  const [state, setState] = useState({ loading: true, room: null, queue: [], error: null });

  useEffect(() => {
    let cancelled = false;
    roomsApi
      .byCode(roomCode)
      .then(({ data }) => {
        if (!cancelled) setState({ loading: false, room: data.room, queue: data.queue, error: null });
      })
      .catch((err) => {
        if (!cancelled) setState({ loading: false, room: null, queue: [], error: err.message });
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const { loading, room, queue, error } = state;
  const joinUrl = remoteJoinUrl(roomCode);

  return (
    <Box
      sx={{
        position: 'relative',
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        background: `
          radial-gradient(circle at 50% 30%, rgba(224,57,155,0.16), transparent 60%),
          ${tokens.color.bg}
        `,
        color: tokens.color.text,
        overflow: 'hidden',
      }}
    >
      {/* ── Stage ─────────────────────────────────────────────────────── */}
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          px: 4,
          py: 6,
          textAlign: 'center',
        }}
      >
        <MusicNoteIcon sx={{ fontSize: 64, color: tokens.color.primary, mb: 2 }} />
        <Typography variant="h3" sx={{ mb: 1 }}>
          {room?.name || 'Getting the stage ready…'}
        </Typography>
        <Typography variant="h6" color="text.secondary" sx={{ mb: 3 }}>
          The player mounts here — YouTube in Phase 3, MIDI/KAR lyric stage in Phase 4.
        </Typography>

        <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Chip label={`Room ${roomCode}`} color="primary" />
          <Chip
            label={`${room?.guestCount ?? 0} guest${(room?.guestCount ?? 0) === 1 ? '' : 's'} online`}
            variant="outlined"
          />
          <Chip label={`${queue.length} in queue`} variant="outlined" />
          <Chip
            label={room?.settings?.autoAdvance === false ? 'Auto-advance off' : 'Auto-advance on'}
            variant="outlined"
          />
        </Stack>

        {error && (
          <Alert severity="error" sx={{ maxWidth: 460 }}>
            {error}
          </Alert>
        )}
        {loading && (
          <Typography variant="body2" color="text.disabled">
            Loading room…
          </Typography>
        )}
      </Box>

      {/* ── QR corner ─────────────────────────────────────────────────── */}
      <Box
        sx={{
          position: 'fixed',
          right: { xs: 16, md: 28 },
          bottom: { xs: 16, md: 28 },
          p: 2,
          borderRadius: tokens.radius.lg,
          backgroundColor: '#fff',
          boxShadow: tokens.shadow.card,
          textAlign: 'center',
        }}
      >
        <QRCodeSVG value={joinUrl} size={132} level="M" includeMargin={false} />
        <Typography
          variant="caption"
          sx={{ display: 'block', mt: 1, color: '#111', fontWeight: 700, letterSpacing: '0.18em' }}
        >
          {roomCode}
        </Typography>
      </Box>

      {!isQrReachable() && (
        <Alert severity="warning" sx={{ position: 'fixed', left: 20, bottom: 20, maxWidth: 380 }}>
          Set <code>VITE_PUBLIC_APP_URL</code> to this machine&apos;s Wi-Fi address so phones can
          reach the QR link.
        </Alert>
      )}

      <Box sx={{ position: 'fixed', left: 24, top: 20 }}>
        <Typography
          component={RouterLink}
          to="/"
          variant="caption"
          sx={{ color: tokens.color.textDim, textDecoration: 'none' }}
        >
          ← back to lobby
        </Typography>
      </Box>
    </Box>
  );
}
