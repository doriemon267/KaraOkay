import { useEffect, useMemo, useCallback, useState } from 'react';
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
import YoutubeStage from '../components/YoutubeStage';
import MidiStage from '../components/MidiStage';
import QueueList from '../components/QueueList';
import { getHostToken } from '../sockets/guestId';

/**
 * Host / TV stage — Phase 2 through 4.
 *
 * This is the device that owns the room: it keeps the QR code on screen, shows
 * the current number and what is next, and is the only device that actually
 * renders audio and reports `song:ended`.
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

  /** The song on stage, straight off the queue rather than a second source. */
  const currentSong = useMemo(
    () => nowPlaying?.song || queue.find((q) => q.status === 'playing') || null,
    [nowPlaying, queue]
  );

  const isPlaying = nowPlaying?.status === 'playing';

  /**
   * Auto-advance. The player reaching the end is the only thing allowed to
   * report this, and it reports against the queue item that just played — a
   * late `ended` from a song already superseded is ignored by the server.
   */
  const handleSongEnded = useCallback(() => {
    const finishedId = currentSong?.id || nowPlaying?.queueItemId;
    if (!finishedId) return;
    room.actions.songEnded(finishedId).catch(() => {
      /* the hook surfaces the reason; a failed end must not break the stage */
    });
  }, [currentSong?.id, nowPlaying?.queueItemId, room.actions]);

  /**
   * A video that refuses to embed is a dead end on the TV, so the stage asks
   * the server to move on instead of leaving the room staring at an error.
   */
  const handleVideoError = useCallback(() => {
    handleSongEnded();
  }, [handleSongEnded]);

  /**
   * Same contract for Engine B. A `.mid` that fails to parse or a missing file
   * is a dead end on a TV, so the stage moves the party on rather than leaving
   * an error on screen the host has to walk over and clear.
   */
  const handleAudioError = useCallback(() => {
    handleSongEnded();
  }, [handleSongEnded]);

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
            {/* Engine A — the YouTube player, and one of only two components in
                the app that make sound. `currentSong.engine` decides which
                engine renders here. */}
            {currentSong?.engine === 'youtube' && currentSong?.youtubeVideoId ? (
              <YoutubeStage
                key={currentSong.id}
                videoId={currentSong.youtubeVideoId}
                shouldPlay={isPlaying}
                volume={nowPlaying?.masterVolume ?? 1}
                title={currentSong.title}
                singerName={currentSong.singerName}
                durationSec={currentSong.durationSec}
                onEnded={handleSongEnded}
                onError={handleVideoError}
              />
            ) : currentSong?.engine === 'midi' && currentSong?.midiUrl ? (
              /* Engine B — the MIDI/KAR synthesizer and the syllable wipe.
                 `key` forces a fresh engine per song: reusing the hook across
                 tracks would leave the previous note scheduler running. */
              <MidiStage
                key={currentSong.id}
                midiUrl={currentSong.midiUrl}
                shouldPlay={isPlaying}
                volume={nowPlaying?.masterVolume ?? 1}
                transpose={nowPlaying?.transpose ?? 0}
                tempo={nowPlaying?.tempo ?? 1}
                melodyGuideOn={nowPlaying?.melodyGuideOn ?? true}
                melodyTrack={nowPlaying?.melodyTrack ?? 4}
                mutedTracks={nowPlaying?.mutedTracks ?? []}
                title={currentSong.title}
                singerName={currentSong.singerName}
                onEnded={handleSongEnded}
                onError={handleAudioError}
              />
            ) : (
              <Box
                sx={{
                  mb: 3,
                  px: 2,
                  py: 1.5,
                  borderRadius: tokens.radius.md,
                  border: `1px dashed ${tokens.color.border}`,
                  color: tokens.color.textDim,
                }}
              >
                <Typography variant="caption">
                  {currentSong
                    ? 'This song has no playable source — it may be missing its file on the server.'
                    : 'The stage appears here when a song starts.'}
                </Typography>
              </Box>
            )}

            <Box sx={{ mt: 3 }}>
              <NowPlayingPanel nowPlaying={nowPlaying} queue={queue} maxUpNext={5} />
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
