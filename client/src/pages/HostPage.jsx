import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import MusicNoteIcon from '@mui/icons-material/MusicNote';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import PeopleAltIcon from '@mui/icons-material/PeopleAlt';

import { remoteJoinUrl, isQrReachable } from '../utils/urls';
import tokens from '../styles/tokens';
import useSocketRoom from '../hooks/useSocketRoom';
import { RoomProvider } from '../context/RoomContext';
import { Status } from '../context/connectionStatus';
import ConnectionBadge from '../components/ConnectionBadge';
import NowPlayingPanel from '../components/NowPlayingPanel';
import QueueList from '../components/QueueList';
import { getHostToken } from '../sockets/guestId';

/**
 * Host / TV stage — Phase 2.
 *
 * This is the device that owns the room: it keeps the QR code on screen, shows
 * the current number and what is next, and — from Phase 3 onwards — is the only
 * device that actually renders audio and reports `song:ended`.
 *
 * The host token kept after POST /api/rooms is what proves authority on the
 * socket, so a guest's phone cannot drive the transport just by opening /host.
 */
export default function HostPage() {
  const { roomCode } = useParams();
  const hostToken = getHostToken();

  const room = useSocketRoom({
    side: 'host',
    joinCode: roomCode,
    nickname: 'Host',
    hostToken,
  });

  const { ready, queue, nowPlaying, room: roomData, guests, status, error } = room;
  const [qrOpen, setQrOpen] = useState(true);

  const upNextCount = useMemo(
    () => queue.filter((q) => q.status === 'pending').length,
    [queue]
  );

  return (
    <RoomProvider value={room}>
      <Box
        sx={{
          position: 'relative',
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          background: `
            radial-gradient(circle at 50% 20%, rgba(224,57,155,0.16), transparent 60%),
            radial-gradient(circle at 85% 90%, rgba(34,211,238,0.10), transparent 55%),
            ${tokens.color.bg}
          `,
          color: tokens.color.text,
          overflow: 'hidden',
        }}
      >
        {/* ── Header strip ─────────────────────────────────────────────── */}
        <Stack
          direction="row"
          spacing={1.5}
          alignItems="center"
          sx={{ px: 3, py: 2, borderBottom: `1px solid ${tokens.color.border}` }}
        >
          <MusicNoteIcon sx={{ color: tokens.color.primary }} />
          <Typography variant="h6" sx={{ flex: 1 }} noWrap>
            {roomData?.name || 'Karaoke Night'}
          </Typography>

          <Chip
            size="small"
            color="primary"
            label={`Room ${roomCode}`}
            sx={{ fontWeight: 800, letterSpacing: '0.12em' }}
          />
          <Tooltip title="Guests online">
            <Chip
              size="small"
              variant="outlined"
              icon={<PeopleAltIcon sx={{ fontSize: 15 }} />}
              label={guests.length || roomData?.guestCount || 0}
            />
          </Tooltip>
          <Chip size="small" variant="outlined" label={`${upNextCount} up next`} />
          {roomData && (
            <Chip
              size="small"
              variant="outlined"
              label={roomData.settings?.autoAdvance ? 'Auto-advance on' : 'Auto-advance off'}
            />
          )}
          <ConnectionBadge status={status} />
        </Stack>

        {/* ── Stage ────────────────────────────────────────────────────── */}
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            gap: 3,
            px: { xs: 3, md: 5 },
            py: 4,
            alignItems: 'flex-start',
            flexWrap: { xs: 'wrap', lg: 'nowrap' },
          }}
        >
          <Box sx={{ flex: { xs: '1 1 100%', lg: '1 1 62%' }, minWidth: 0 }}>
            <NowPlayingPanel nowPlaying={nowPlaying} queue={queue} maxUpNext={5} />

            {/* The player itself mounts here in Phase 3 (YouTube) and Phase 4
                (MIDI/KAR + lyric wipe). Until then the stage is honest about it. */}
            <Box
              sx={{
                mt: 3,
                px: 2,
                py: 1.5,
                borderRadius: tokens.radius.md,
                border: `1px dashed ${tokens.color.border}`,
                color: tokens.color.textDim,
              }}
            >
              <Typography variant="caption">
                Video and audio stage: YouTube player in Phase 3, MIDI/KAR synthesizer and
                lyric wipe in Phase 4. Queueing and playback state are already live.
              </Typography>
            </Box>
          </Box>

          <Box sx={{ flex: { xs: '1 1 100%', lg: '1 1 34%' }, minWidth: 0 }}>
            <Typography variant="overline" color="text.secondary" sx={{ px: 0.5 }}>
              Full queue ({upNextCount})
            </Typography>
            <Box sx={{ mt: 1, maxHeight: '58vh', overflowY: 'auto', pr: 0.5 }}>
              <QueueList
                queue={queue}
                isHost
                onRemove={room.actions.removeFromQueue}
                onMoveUp={room.actions.reorderQueue}
                emptyHint="No songs queued yet."
              />
            </Box>
          </Box>
        </Box>

        {error && status !== Status.JOINED && (
          <Alert severity="error" sx={{ mx: 3, mb: 2 }}>
            {error}
          </Alert>
        )}

        {!ready && status !== Status.ERROR && (
          <Alert severity="info" sx={{ mx: 3, mb: 2 }}>
            Connecting to the room…
          </Alert>
        )}

        {/* ── QR corner ────────────────────────────────────────────────── */}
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
            cursor: 'pointer',
            transition: 'transform 180ms ease',
            '&:hover': { transform: 'scale(1.03)' },
          }}
          onClick={() => setQrOpen((v) => !v)}
        >
          {qrOpen ? (
            <>
              <QRCodeSVG value={remoteJoinUrl(roomCode)} size={132} level="M" includeMargin={false} />
              <Typography
                variant="caption"
                sx={{
                  display: 'block',
                  mt: 1,
                  color: '#111',
                  fontWeight: 800,
                  letterSpacing: '0.18em',
                }}
              >
                {roomCode}
              </Typography>
              <Typography variant="caption" sx={{ display: 'block', color: '#555', fontSize: 10 }}>
                scan to sing
              </Typography>
            </>
          ) : (
            <Stack alignItems="center" spacing={0.5} sx={{ py: 3, px: 2 }}>
              <QrCode2Icon sx={{ color: '#111', fontSize: 32 }} />
              <Typography variant="caption" sx={{ color: '#111', fontWeight: 700 }}>
                {roomCode}
              </Typography>
            </Stack>
          )}
        </Box>

        {!isQrReachable() && (
          <Alert severity="warning" sx={{ position: 'fixed', left: 20, bottom: 20, maxWidth: 400 }}>
            Set <code>VITE_PUBLIC_APP_URL</code> in <code>client/.env</code> to this machine&apos;s
            Wi-Fi address, then restart Vite, so phones can reach the QR link.
          </Alert>
        )}

        <Box sx={{ position: 'fixed', left: 24, top: 76 }}>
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
    </RoomProvider>
  );
}
