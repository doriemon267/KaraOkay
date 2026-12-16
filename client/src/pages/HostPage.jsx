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
import { playScoreSound, unlockScoreAudio } from '../audio/scoreSound';
import { RoomProvider } from '../context/RoomContext';
import { Status } from '../context/connectionStatus';
import ConnectionBadge from '../components/ConnectionBadge';
import FullscreenButton from '../components/FullscreenButton';
import YoutubeStage from '../components/YoutubeStage';
import MidiStage from '../components/MidiStage';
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

  const { ready, queue, nowPlaying, room: roomData, guests, status, error, lastSongEnded } = room;
  const [qrOpen, setQrOpen] = useState(true);

  /**
   * End-of-song score card. The server scores every song — YouTube included —
   * and ships the number with the `song:ended` payload, so this is pure
   * presentation: show it for a few seconds, then clear.
   */
  const [scoreCard, setScoreCard] = useState(null);
  useEffect(() => {
    if (!lastSongEnded || lastSongEnded.score == null) return undefined;
    // Only show score if song was played for at least 10 seconds
    // This prevents the score from appearing when the host quickly ends a song
    // without actually singing/playing it.
    if (lastSongEnded.playedSeconds !== undefined && lastSongEnded.playedSeconds < 10) {
      return undefined;
    }
    setScoreCard(lastSongEnded);
    playScoreSound(lastSongEnded.score);
    const timer = setTimeout(() => setScoreCard(null), 6000);
    return () => clearTimeout(timer);
  }, [lastSongEnded]);

  // Browsers keep audio suspended until the page has seen a gesture; the TV
  // gets its first tap when the host creates/opens the room, but a reload could
  // leave the context locked, so unlock it on the next interaction.
  useEffect(() => unlockScoreAudio(), []);

  const upNextCount = useMemo(
    () => queue.filter((q) => q.status === 'pending').length,
    [queue]
  );

  // The next few requested songs, shown across the top of the TV.
  const upNext = useMemo(
    () => queue.filter((q) => q.status === 'pending').slice(0, 10),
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
    room.actions.songEnded(finishedId).catch((err) => {
      // Do not hide a real failure: if the server refused (e.g. this screen is
      // not the host) the queue will not advance, and the console is where the
      // person debugging needs to see why.
      console.warn('[stage] song:ended was rejected:', err?.code || err?.message || err);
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
          <FullscreenButton />
        </Stack>

        {/* ── Stage (fills the screen; up-next floats on top) ───────────── */}
        <Box sx={{ flex: 1, position: 'relative', minHeight: 0 }}>
          <UpNextBar items={upNext} />
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              minHeight: 0,
            }}
          >
            {/* Engine A — the YouTube player, and one of only two components in
                the app that make sound. `currentSong.engine` decides which
                engine renders here. */}
            {currentSong?.engine === 'youtube' && currentSong?.youtubeVideoId ? (
              <YoutubeStage
                videoId={currentSong.youtubeVideoId}
                shouldPlay={isPlaying}
                volume={nowPlaying?.masterVolume ?? 1}
                title={currentSong.title}
                singerName={currentSong.singerName}
                durationSec={currentSong.durationSec}
                fullBleed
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

          </Box>
        </Box>

        <ReactionsOverlay reactions={room.reactions} />
        <ScoreOverlay score={scoreCard} />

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

/**
 * The strip of upcoming requests across the top of the TV. Horizontal so a
 * long night scrolls sideways instead of pushing the stage down; the stage
 * itself stays full-width below it.
 */
function UpNextBar({ items = [] }) {
  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 3,
        px: 2,
        py: 1,
        alignItems: 'center',
        overflowX: 'auto',
        // Gradient instead of a solid bar so it reads over the video without
        // hiding it.
        background: 'linear-gradient(180deg, rgba(0,0,0,0.72), rgba(0,0,0,0))',
        // Capture clicks here. With `none`, a tap on a card fell through to the
        // YouTube iframe beneath and opened a new tab.
        pointerEvents: 'auto',
      }}
    >
      <Typography
        variant="overline"
        color="text.secondary"
        sx={{ flexShrink: 0, letterSpacing: '0.14em' }}
      >
        Up next
      </Typography>
      {items.length === 0 ? (
        <Typography variant="body2" color="text.disabled" sx={{ flexShrink: 0 }}>
          No songs queued yet
        </Typography>
      ) : (
        items.map((item, i) => (
          <Box
            key={item.id}
            sx={{
              flexShrink: 0,
              minWidth: 160,
              maxWidth: 220,
              px: 1.5,
              py: 0.75,
              borderRadius: tokens.radius.md,
              border: `1px solid ${tokens.color.border}`,
              backgroundColor: tokens.color.surface,
            }}
          >
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography variant="caption" sx={{ color: tokens.color.primary, fontWeight: 800 }}>
                {i + 1}
              </Typography>
              <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                {item.title || 'Untitled'}
              </Typography>
            </Stack>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {/* A YouTube row's singer can end up holding the video URL; show
                  the artist instead rather than a raw link. */}
              {item.singerName && !/^https?:\/\//i.test(item.singerName)
                ? item.singerName
                : item.artist || 'Guest'}
            </Typography>
          </Box>
        ))
      )}
    </Stack>
  );
}

/**
 * Floating guest reactions over the stage. Purely cosmetic and non-interactive:
 * the emojis drift up and fade, matching the reaction bar on the phones.
 */
function ReactionsOverlay({ reactions = [] }) {
  const ttl = tokens.motion.reactionFloatMs;
  const now = Date.now();
  const visible = reactions.filter((r) => now - (r.receivedAt ?? r.at) < ttl);

  return (
    <>
      {/* Global keyframes so each emoji can reference the animation by name. */}
      <style>{`@keyframes reactionFloat {
        0% { opacity: 0; transform: translateY(12px) scale(0.8); }
        15% { opacity: 1; transform: translateY(0) scale(1); }
        100% { opacity: 0; transform: translateY(-220px) scale(1.35); }
      }`}</style>
      <Box
        aria-hidden
        sx={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 5 }}
      >
        {visible.map((r, i) => (
          <Box
            key={r.id}
            sx={{
              position: 'absolute',
              bottom: 90,
              left: `${8 + ((i * 53 + (r.id?.length || 0) * 17) % 84)}%`,
              fontSize: 52,
              lineHeight: 1,
              animation: `reactionFloat ${ttl}ms ease-out forwards`,
            }}
          >
            {r.emoji}
          </Box>
        ))}
      </Box>
    </>
  );
}

/**
 * The end-of-song score card. Big enough to read from the sofa; colour-coded
 * so a great number feels different from a rough one. Non-interactive, and it
 * disappears on its own (the page clears it after a few seconds).
 */
function ScoreOverlay({ score }) {
  if (!score) return null;

  const value = Math.round(Number(score.score) || 0);
  const tone =
    value >= 85 ? tokens.color.accent : value >= 70 ? tokens.color.playing : tokens.color.warning;

  return (
    <Box
      aria-live="polite"
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 6,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <Box
        sx={{
          px: 6,
          py: 4,
          minWidth: 260,
          textAlign: 'center',
          borderRadius: tokens.radius.lg,
          backgroundColor: 'rgba(11, 11, 20, 0.88)',
          border: `2px solid ${tone}`,
          boxShadow: tokens.shadow.glow,
          animation: 'scorePop 320ms ease-out',
          '@keyframes scorePop': {
            '0%': { opacity: 0, transform: 'scale(0.8)' },
            '100%': { opacity: 1, transform: 'scale(1)' },
          },
        }}
      >
        <Typography variant="overline" sx={{ letterSpacing: '0.3em', color: tokens.color.textMuted }}>
          Score
        </Typography>
        <Typography variant="h1" sx={{ fontWeight: 900, lineHeight: 1, color: tone }}>
          {value}
        </Typography>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          {score.scoreLabel || ''}
        </Typography>
        {score.item?.title && (
          <Typography variant="caption" sx={{ display: 'block', mt: 1, color: tokens.color.textDim }}>
            {score.item.title}
            {score.item.singerName ? ` · ${score.item.singerName}` : ''}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
