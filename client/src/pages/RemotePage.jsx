import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  Slider,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import Grid3x3Icon from '@mui/icons-material/Grid3x3';
import AddIcon from '@mui/icons-material/Add';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import PauseIcon from '@mui/icons-material/Pause';
import SkipNextIcon from '@mui/icons-material/SkipNext';
import ReplayIcon from '@mui/icons-material/Replay';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import YouTubeIcon from '@mui/icons-material/YouTube';

import { songsApi } from '../api/http';
import { publicAppUrl } from '../utils/urls';
import tokens from '../styles/tokens';
import useSocketRoom from '../hooks/useSocketRoom';
import useYoutubeSearch from '../hooks/useYoutubeSearch';
import { RoomProvider } from '../context/RoomContext';
import { Status } from '../context/connectionStatus';
import { ConnectionStrip } from '../components/ConnectionBadge';
import FullscreenButton from '../components/FullscreenButton';
import QueueList from '../components/QueueList';
import NowPlayingPanel from '../components/NowPlayingPanel';
import YoutubeSearchPanel from '../components/YoutubeSearchPanel';
import { REACTIONS, TRANSPOSE_RANGE, TEMPO_RANGE } from '../sockets/events';
import { getStoredNickname, setStoredNickname, getHostToken } from '../sockets/guestId';

/**
 * Mobile remote — Phase 2 + 3.
 *
 * Four jobs, in priority order:
 *   1. Get a song into the queue with as few taps as possible.
 *   2. Show the guest what is happening, without making them refresh.
 *   3. Give the host the controls they need from their pocket.
 *   4. Let a guest search YouTube when the songbook does not have the song.
 *
 * The socket owns the queue; nothing here caches it locally beyond what the
 * hook already provides, so a phone can sleep and wake up correct.
 */
export default function RemotePage() {
  const { roomCode } = useParams();
  const [nickname, setNickname] = useState(getStoredNickname);
  const [tab, setTab] = useState('songbook');

  // Read once: the token proves host authority on this device only.
  const [hostToken] = useState(getHostToken);

  const room = useSocketRoom({
    side: 'remote',
    joinCode: roomCode,
    nickname,
    hostToken,
  });

  const { actions, ready, queue, room: roomData, nowPlaying, guests, guestId } = room;
  const isHost = Boolean(hostToken);

  /**
   * End-of-song score notice. The server scores every song, YouTube included;
   * this just surfaces the number on the phone for a few seconds.
   */
  const [scoreNotice, setScoreNotice] = useState(null);
  useEffect(() => {
    const ended = room.lastSongEnded;
    if (!ended || ended.score == null) return undefined;
    // Only show score notice if song was played for at least 10 seconds
    // This prevents the score from appearing when the host quickly ends a song
    // without actually singing/playing it.
    if (ended.playedSeconds !== undefined && ended.playedSeconds < 10) {
      return undefined;
    }
    setScoreNotice(ended);
    const timer = setTimeout(() => setScoreNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [room.lastSongEnded]);

  const persistNickname = useCallback((value) => {
    setNickname(value);
    setStoredNickname(value);
  }, []);

  return (
    <RoomProvider value={room}>
      <Box sx={{ minHeight: '100dvh', backgroundColor: tokens.color.bg, pb: 4 }}>
        <Box sx={{ px: 2, pt: 2 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6" sx={{ flex: 1 }}>
              Room {roomCode}
            </Typography>
            {roomData && (
              <Chip
                size="small"
                variant="outlined"
                label={`${roomData.guestCount ?? guests.length} online`}
              />
            )}
            {isHost && (
              <Tooltip title="You are the host on this device">
                <Chip size="small" color="primary" label="host" />
              </Tooltip>
            )}
          </Stack>

          <ConnectionStrip
            status={room.status}
            error={room.error}
            notice={room.notice}
            onDismiss={room.clearMessages}
          />

          {scoreNotice && (
            <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setScoreNotice(null)}>
              🎤 Score: <strong>{scoreNotice.score}</strong>
              {scoreNotice.scoreLabel ? ` — ${scoreNotice.scoreLabel}` : ''}
            </Alert>
          )}
        </Box>

        <Tabs
          value={tab}
          onChange={(e, v) => setTab(v)}
          variant="fullWidth"
          sx={{
            minHeight: 40,
            '& .MuiTab-root': { minHeight: 40, fontSize: 13, fontWeight: 700 },
            borderBottom: `1px solid ${tokens.color.border}`,
          }}
        >
          <Tab value="songbook" label="Songbook" icon={<SearchIcon sx={{ fontSize: 16 }} />} iconPosition="start" />
          <Tab
            value="youtube"
            label="YouTube"
            icon={<YouTubeIcon sx={{ fontSize: 16 }} />}
            iconPosition="start"
          />
          <Tab
            value="queue"
            label={`Queue${queue.filter((q) => q.status !== 'played').length ? ` (${queue.filter((q) => q.status === 'pending' || q.status === 'playing').length})` : ''}`}
            icon={<QueueMusicIcon sx={{ fontSize: 16 }} />}
            iconPosition="start"
          />
          <Tab value="controls" label="Controls" icon={<GraphicEqIcon sx={{ fontSize: 16 }} />} iconPosition="start" />
        </Tabs>

        <Box sx={{ px: 2, pt: 2 }}>
          {tab === 'songbook' && (
            <SongbookTab
              ready={ready}
              nickname={nickname}
              onNicknameChange={persistNickname}
              onQueue={actions.addToQueue}
              onError={room.clearMessages}
            />
          )}

          {tab === 'youtube' && (
            <YoutubeTab
              ready={ready}
              nickname={nickname}
              onNicknameChange={persistNickname}
              onQueue={actions.addToQueue}
              enabled={roomData?.settings?.allowYouTubeSearch !== false}
            />
          )}

          {tab === 'queue' && (
            <Stack spacing={2}>
              {nowPlaying?.song && <NowPlayingPanel nowPlaying={nowPlaying} queue={queue} compact />}
              <QueueList
                queue={queue}
                myGuestId={guestId}
                isHost={isHost}
                currentItemId={nowPlaying?.queueItemId}
                onRemove={actions.removeFromQueue}
                onMoveUp={actions.reorderQueue}
                emptyHint="The queue is empty — pick a song from the Songbook tab."
              />
              {isHost && queue.some((q) => q.approved === false) && (
                <Stack spacing={1}>
                  <Typography variant="overline" color="text.secondary">
                    Waiting for your approval
                  </Typography>
                  {queue
                    .filter((q) => q.approved === false)
                    .map((item) => (
                      <Stack key={item.id} direction="row" spacing={1} alignItems="center">
                        <Typography variant="body2" sx={{ flex: 1 }} noWrap>
                          {item.singerName} — {item.title}
                        </Typography>
                        <Button size="small" onClick={() => actions.approveItem(item.id, true)}>
                          Allow
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          onClick={() => actions.approveItem(item.id, false)}
                        >
                          Deny
                        </Button>
                      </Stack>
                    ))}
                </Stack>
              )}
            </Stack>
          )}

          {tab === 'controls' && <ControlsTab room={room} isHost={isHost} />}
        </Box>
      </Box>
    </RoomProvider>
  );
}

/* ── Songbook ───────────────────────────────────────────────────────────── */

function SongbookTab({ ready, nickname, onNicknameChange, onQueue, onError }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [queued, setQueued] = useState({});
  const [busyId, setBusyId] = useState(null);

  // Debounced search. A guest typing a title should not fire a request per
  // keystroke across party Wi-Fi.
  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setResults([]);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      const byCode = /^\d{1,5}$/.test(term);
      const req = byCode
        ? songsApi.byCode(term.padStart(5, '0'))
        : songsApi.list({ q: term, limit: 25 });

      req
        .then((res) => setResults(Array.isArray(res.data) ? res.data : res.data ? [res.data] : []))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  const add = async (song) => {
    setBusyId(song._id);
    try {
      await onQueue({
        songId: song._id,
        singerName: nickname || 'Guest',
      });
      setQueued((prev) => ({ ...prev, [song._id]: true }));
      setTimeout(() => setQueued((prev) => ({ ...prev, [song._id]: false })), 2500);
    } catch {
      // The hook already surfaced the reason; the button just goes back to normal.
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2}>
      <TextField
        placeholder="Your name (shown on the TV)"
        value={nickname}
        onChange={(e) => onNicknameChange(e.target.value)}
        size="small"
        fullWidth
        InputProps={{ startAdornment: <InputAdornment position="start">🎤</InputAdornment> }}
        inputProps={{ maxLength: 24 }}
      />

      <TextField
        placeholder="Song title, artist, or 5-digit code"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        fullWidth
        autoFocus
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              {/^\d/.test(query) ? <Grid3x3Icon fontSize="small" /> : <SearchIcon fontSize="small" />}
            </InputAdornment>
          ),
        }}
      />

      {!ready && (
        <Typography variant="caption" color="text.disabled">
          Connecting to the room — you can browse, but queueing opens in a moment.
        </Typography>
      )}

      {searching && (
        <Typography variant="caption" color="text.disabled">
          Searching…
        </Typography>
      )}

      {!searching && query.trim() && results.length === 0 && (
        <Alert severity="info">No songs matched “{query.trim()}”.</Alert>
      )}

      {results.map((song) => (
        <Box
          key={song._id}
          sx={{
            p: 1.75,
            borderRadius: tokens.radius.md,
            border: `1px solid ${tokens.color.border}`,
            backgroundColor: tokens.color.surface,
          }}
        >
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Stack sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle1" noWrap sx={{ fontWeight: 600 }}>
                {song.title}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap>
                {song.artist}
              </Typography>
              <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                {song.songCode && <Chip size="small" label={song.songCode} variant="outlined" />}
                <Chip
                  size="small"
                  label={song.engine === 'youtube' ? 'YouTube' : 'MIDI/KAR'}
                  variant="outlined"
                  color={song.engine === 'youtube' ? 'secondary' : 'primary'}
                />
                {song.midi?.hasLyrics && <Chip size="small" label="Lyrics" variant="outlined" />}
              </Stack>
            </Stack>

            <Button
              variant={queued[song._id] ? 'outlined' : 'contained'}
              size="small"
              color={queued[song._id] ? 'success' : 'primary'}
              startIcon={queued[song._id] ? null : <AddIcon />}
              disabled={!ready || busyId === song._id || queued[song._id]}
              onClick={() => add(song)}
              sx={{ flexShrink: 0, minWidth: 96 }}
            >
              {queued[song._id] ? 'Queued' : busyId === song._id ? 'Adding…' : 'Queue'}
            </Button>
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

/* ── YouTube ────────────────────────────────────────────────────────────── */

function YoutubeTab({ ready, nickname, onNicknameChange, onQueue, enabled }) {
  const yt = useYoutubeSearch({ enabled });
  const [queued, setQueued] = useState({});
  const [busyId, setBusyId] = useState(null);

  /**
   * Queueing a YouTube result sends the videoId rather than a songbook id.
   * The server creates the Song row on first queue, so the same video added
   * twice reuses one record instead of duplicating it. */
  const add = async (video, { query } = {}) => {
    setBusyId(video.videoId);
    try {
      await onQueue({
        youtubeVideoId: video.videoId,
        title: video.title,
        artist: video.artist,
        durationSec: video.durationSec,
        singerName: nickname || 'Guest',
        searchQuery: query,
      });
      setQueued((prev) => ({ ...prev, [video.videoId]: true }));
      setTimeout(() => setQueued((prev) => ({ ...prev, [video.videoId]: false })), 2500);
    } catch {
      /* the hook surfaced it */
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2}>
      <TextField
        placeholder="Your name (shown on the TV)"
        value={nickname}
        onChange={(e) => onNicknameChange(e.target.value)}
        size="small"
        fullWidth
        InputProps={{ startAdornment: <InputAdornment position="start">🎤</InputAdornment> }}
        inputProps={{ maxLength: 24 }}
      />

      <TextField
        placeholder="Song title, artist, or paste a YouTube link"
        value={yt.query}
        onChange={(e) => yt.setQuery(e.target.value)}
        fullWidth
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <YouTubeIcon fontSize="small" sx={{ color: tokens.color.danger }} />
            </InputAdornment>
          ),
        }}
      />

      <YoutubeSearchPanel
        searching={yt.searching}
        error={yt.error}
        results={yt.results}
        queryLabel={yt.queryLabel}
        verbatim={yt.verbatim}
        onQueue={add}
        busyId={busyId}
        queuedIds={queued}
        query={yt.query}
        enabled={enabled}
        onRetry={() => yt.run(yt.query)}
      />

      {!ready && (
        <Typography variant="caption" color="text.disabled">
          Connecting to the room — you can browse, but queueing opens in a moment.
        </Typography>
      )}
    </Stack>
  );
}

/* ── Controls ───────────────────────────────────────────────────────────── */

function ControlsTab({ room, isHost }) {
  const { actions, nowPlaying, ready, clearMessages } = room;
  const [volume, setVolume] = useState(1);

  useEffect(() => {
    if (nowPlaying?.masterVolume !== undefined) setVolume(nowPlaying.masterVolume);
  }, [nowPlaying?.masterVolume]);

  // `isMidi` gates the engine controls, not just their label: sending a
  // transpose or tempo change while a YouTube video is on stage is rejected by
  // the server, and a rejection the guest cannot act on is just noise.
  const isMidi = nowPlaying?.engine === 'midi';
  const midiReady = ready && isMidi;
  const playing = nowPlaying?.status === 'playing';

  const run = (fn) => async (...args) => {
    clearMessages();
    try {
      await fn(...args);
    } catch {
      /* surfaced by the hook */
    }
  };

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="overline" color="text.secondary">
          Transport
        </Typography>
        <Stack direction="row" spacing={1.5} sx={{ mt: 1, justifyContent: 'center' }}>
          <Tooltip title={playing ? 'Pause' : 'Play'}>
            <span>
              <IconButton
                size="large"
                disabled={!ready}
                onClick={run(playing ? actions.pause : actions.play)}
                sx={{
                  bgcolor: tokens.color.primary,
                  color: '#fff',
                  width: 64,
                  height: 64,
                  '&:hover': { bgcolor: tokens.color.primaryDark },
                  '&.Mui-disabled': { bgcolor: tokens.color.surface },
                }}
              >
                {playing ? <PauseIcon fontSize="large" /> : <PlayArrowIcon fontSize="large" />}
              </IconButton>
            </span>
          </Tooltip>

          <IconButton size="large" disabled={!ready} onClick={run(actions.replay)}>
            <ReplayIcon />
          </IconButton>

          <IconButton size="large" disabled={!ready} onClick={run(actions.next)}>
            <SkipNextIcon />
          </IconButton>
        </Stack>
      </Box>

      <Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <VolumeUpIcon sx={{ fontSize: 18, color: tokens.color.textMuted }} />
          <Slider
            value={volume}
            min={0}
            max={1}
            step={0.05}
            onChange={(e, v) => setVolume(v)}
            onChangeCommitted={(e, v) => run(actions.setVolume)(v)}
            disabled={!ready}
            sx={{ flex: 1 }}
          />
          <Typography variant="caption" color="text.disabled" sx={{ width: 34, textAlign: 'right' }}>
            {Math.round(volume * 100)}%
          </Typography>
        </Stack>
      </Box>

      <Divider sx={{ borderColor: tokens.color.border }} />

      <Box>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
          <Typography variant="overline" color="text.secondary">
            Key &amp; tempo
          </Typography>
          {!isMidi && <Chip size="small" variant="outlined" label="MIDI/KAR songs only" />}
        </Stack>

        <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mb: 2 }}>
          {isMidi
            ? 'Key shift and tempo apply live to the song on stage.'
            : 'Load a MIDI/KAR song from the Songbook to unlock key and tempo.'}
        </Typography>

        <Stack spacing={2}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" sx={{ width: 56 }}>
              Key
            </Typography>
            <Button size="small" disabled={!midiReady} onClick={() => run(actions.transpose)(-1)} variant="outlined">
              −
            </Button>
            <Typography variant="body2" sx={{ width: 44, textAlign: 'center', fontWeight: 700 }}>
              {nowPlaying?.transpose > 0 ? `+${nowPlaying.transpose}` : (nowPlaying?.transpose ?? 0)}
            </Typography>
            <Button size="small" disabled={!midiReady} onClick={() => run(actions.transpose)(1)} variant="outlined">
              +
            </Button>
            <Typography variant="caption" color="text.disabled">
              semitones ({TRANSPOSE_RANGE.min}…{TRANSPOSE_RANGE.max})
            </Typography>
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" sx={{ width: 56 }}>
              Tempo
            </Typography>
            <Slider
              value={nowPlaying?.tempo ?? 1}
              min={TEMPO_RANGE.min}
              max={TEMPO_RANGE.max}
              step={TEMPO_RANGE.step}
              onChangeCommitted={(e, v) => run(actions.setTempo)(v)}
              disabled={!midiReady}
              sx={{ flex: 1, maxWidth: 200 }}
            />
            <Typography variant="caption" color="text.disabled">
              {Math.round((nowPlaying?.tempo ?? 1) * 100)}%
            </Typography>
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" sx={{ width: 56 }}>
              Guide
            </Typography>
            <Button
              size="small"
              variant={nowPlaying?.melodyGuideOn ? 'contained' : 'outlined'}
              disabled={!midiReady}
              onClick={() => run(actions.toggleGuide)(!nowPlaying?.melodyGuideOn)}
            >
              {nowPlaying?.melodyGuideOn ? 'Melody on' : 'Melody muted'}
            </Button>
            <Typography variant="caption" color="text.disabled">
              track {nowPlaying?.melodyTrack ?? 4}
            </Typography>
          </Stack>
        </Stack>
      </Box>

      <Divider sx={{ borderColor: tokens.color.border }} />

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
        {REACTIONS.map((emoji) => (
          <Button
            key={emoji}
            variant="outlined"
            disabled={!ready}
            onClick={() => run(actions.react)(emoji)}
            sx={{ minWidth: 56, fontSize: 22, px: 1 }}
          >
            {emoji}
          </Button>
        ))}
      </Stack>

      {isHost && (
        <>
          <Divider sx={{ borderColor: tokens.color.border }} />
          <Box>
            <Typography variant="overline" color="text.secondary">
              Host controls
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap' }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<LockIcon />}
                onClick={() => run(actions.lock)(true)}
                disabled={!ready}
              >
                Lock room
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<LockOpenIcon />}
                onClick={() => run(actions.lock)(false)}
                disabled={!ready}
              >
                Unlock
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="error"
                onClick={run(actions.clearQueue)}
                disabled={!ready}
              >
                Clear queue
              </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => run(actions.updateSettings)({ requireApproval: true })}
                disabled={!ready}
              >
                Require approval
              </Button>
              <Button
                size="small"
                variant="outlined"
                onClick={() => run(actions.updateSettings)({ requireApproval: false })}
                disabled={!ready}
              >
                Auto-approve
              </Button>
            </Stack>
          </Box>
        </>
      )}

      <Divider sx={{ borderColor: tokens.color.border }} />

      <Box>
        <Typography variant="overline" color="text.secondary">
          Display
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: 'wrap' }}>
          <FullscreenButton withLabel />
        </Stack>
      </Box>

      <Typography variant="caption" color="text.disabled">
        Sharing from {publicAppUrl() || 'this device'}
      </Typography>
    </Stack>
  );
}
