import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import Grid3x3Icon from '@mui/icons-material/Grid3x3';

import { songsApi } from '../api/http';
import { songLabel, formatTime } from '../utils/urls';
import tokens from '../styles/tokens';

/**
 * Mobile remote.
 *
 * Phase 1 proves the songbook is searchable from a phone (by free text and by
 * 5-digit videoke code) against the real API. Phase 2 wires the green
 * "+ Queue" button to the socket, Phase 3 adds the YouTube tab, Phase 4 the
 * pitch/tempo/provider controls.
 */
export default function RemotePage() {
  const { roomCode } = useParams();
  const [params] = useSearchParams();
  const [nickname, setNickname] = useState(params.get('nickname') || '');
  const [room, setRoom] = useState(null);
  const [roomError, setRoomError] = useState(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  // Resolve the room on load so the remote can tell the guest the room is dead
  // before they bother picking a song.
  useEffect(() => {
    roomsApi
      .byCode(roomCode)
      .then(({ data }) => setRoom(data.room))
      .catch((err) => setRoomError(err.message));
  }, [roomCode]);

  // Debounced songbook search — the songbook is small but phones on party Wi-Fi
  // deserve not to fire a request per keystroke.
  useEffect(() => {
    const term = query.trim();
    if (!term) {
      setResults([]);
      return undefined;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      const byCode = /^\d{1,5}$/.test(term);
      const request = byCode ? songsApi.byCode(term.padStart(5, '0')) : songsApi.list({ q: term, limit: 25 });
      request
        .then((res) => {
          const items = res.data ? (Array.isArray(res.data) ? res.data : [res.data]) : [];
          setResults(items);
        })
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  const header = useMemo(
    () => (
      <Stack spacing={0.5} sx={{ mb: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap' }}>
          <Typography variant="h6">Room {roomCode}</Typography>
          {room && <Chip size="small" label={`${room.guestCount} online`} variant="outlined" />}
          {room && <Chip size="small" label={`${room.queueLength} queued`} variant="outlined" />}
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {room?.name || 'Karaoke night'}
          {nickname ? ` · singing as ${nickname}` : ''}
        </Typography>
      </Stack>
    ),
    [roomCode, room, nickname]
  );

  return (
    <Box sx={{ minHeight: '100dvh', backgroundColor: tokens.color.bg, px: 2, py: 2.5 }}>
      {header}

      {roomError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {roomError}
        </Alert>
      )}

      <TextField
        placeholder="Song title, artist, or 5-digit code"
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
        size="small"
        fullWidth
        sx={{ mb: 1.5 }}
        InputProps={{
          startAdornment: <InputAdornment position="start">🎤</InputAdornment>,
        }}
        inputProps={{ maxLength: 24 }}
      />

      <TextField
        placeholder="Search the songbook…"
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

      <Stack spacing={1.5} sx={{ mt: 2 }}>
        {searching && (
          <Typography variant="caption" color="text.disabled">
            Searching…
          </Typography>
        )}

        {!searching && query.trim() && results.length === 0 && (
          <Alert severity="info">No songs matched “{query.trim()}”.</Alert>
        )}

        {results.map((song) => (
          <Card
            key={song._id}
            sx={{
              border: `1px solid ${tokens.color.border}`,
              backgroundColor: tokens.color.surface,
            }}
          >
            <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Stack sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle1" noWrap>
                    {song.title}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {song.artist} · {song.genre || '—'} · {formatTime(song.durationSec)}
                  </Typography>
                  <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                    {song.songCode && <Chip size="small" label={song.songCode} variant="outlined" />}
                    <Chip
                      size="small"
                      label={song.engine === 'youtube' ? 'YouTube' : 'MIDI/KAR'}
                      color={song.engine === 'youtube' ? 'secondary' : 'primary'}
                      variant="outlined"
                    />
                    {song.midi?.hasLyrics && <Chip size="small" label="Lyrics" variant="outlined" />}
                  </Stack>
                </Stack>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<PlaylistAddIcon />}
                  disabled
                  title="Queue writes arrive in Phase 2"
                >
                  Queue
                </Button>
              </Stack>
            </CardContent>
          </Card>
        ))}
      </Stack>

      <Divider sx={{ my: 3 }} />

      <Card sx={{ border: `1px solid ${tokens.color.border}`, backgroundColor: tokens.color.surface }}>
        <CardContent>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Coming in the next phases
          </Typography>
          <Stack spacing={0.5}>
            <Typography variant="caption" color="text.secondary">
              • Phase 2 — live queue, skip/replay, guest list, floating reactions
            </Typography>
            <Typography variant="caption" color="text.secondary">
              • Phase 3 — YouTube karaoke search tab
            </Typography>
            <Typography variant="caption" color="text.secondary">
              • Phase 4 — key ±6, tempo, melody guide toggle
            </Typography>
          </Stack>
          {results.length > 0 && (
            <Typography variant="caption" color="text.disabled" sx={{ display: 'block', mt: 1.5 }}>
              Search is live against the API — {songLabel(results[0])} loaded from the songbook.
            </Typography>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
