import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import TvIcon from '@mui/icons-material/Tv';

import { roomsApi } from '../api/http';
import { setHostToken } from '../api/http';
import tokens from '../styles/tokens';

/**
 * Hosts a room: POST /api/rooms → we keep the returned hostToken in
 * sessionStorage (host-only actions) and jump straight onto the TV stage.
 */
export default function CreateRoomCard() {
  const navigate = useNavigate();
  const [name, setName] = useState('Karaoke Night');
  const [hostName, setHostName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [requireApproval, setRequireApproval] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = await roomsApi.create({
        name,
        hostName: hostName || 'Host',
        isPublic,
        settings: { requireApproval },
      });
      // The server answers with { success, data: { room, hostToken, urls } }.
      // If `data` is missing the request never reached the API (inside the
      // APK this happens when no server address is set: the WebView answers
      // with its own HTML), so read it defensively instead of crashing on
      // `undefined.hostToken`.
      const data = body?.data;
      const hostToken = data?.hostToken;
      const joinCode = data?.room?.joinCode;
      if (!hostToken || !joinCode) {
        throw new Error(
          'The server did not return a room. Set the Host PC address under "Server address" in the Join card, then try again.'
        );
      }
      setHostToken(hostToken);
      navigate(`/host/${joinCode}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      component="form"
      onSubmit={submit}
      sx={{
        flex: 1,
        border: `1px solid ${tokens.color.border}`,
        background: `linear-gradient(160deg, ${tokens.color.surface}, ${tokens.color.bgElevated})`,
      }}
    >
      <CardContent sx={{ p: 3 }}>
        <Stack spacing={0.5} sx={{ mb: 2.5 }}>
          <Typography variant="h5" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TvIcon sx={{ color: tokens.color.primary }} /> Host a room
          </Typography>
          <Typography variant="body2" color="text.secondary">
            This device becomes the stage screen. Guests join by scanning the QR code.
          </Typography>
        </Stack>

        <Stack spacing={2}>
          <TextField
            label="Room name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            inputProps={{ maxLength: 80 }}
            fullWidth
          />
          <TextField
            label="Your name (optional)"
            value={hostName}
            onChange={(e) => setHostName(e.target.value)}
            inputProps={{ maxLength: 24 }}
            placeholder="Host"
            fullWidth
          />

          <FormControlLabel
            control={
              <Checkbox checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            }
            label={<Typography variant="body2">List this room in the public directory</Typography>}
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
              />
            }
            label={<Typography variant="body2">Approve songs before they play</Typography>}
          />

          {error && <Alert severity="error">{error}</Alert>}

          <Button
            type="submit"
            variant="contained"
            size="large"
            disabled={busy}
            startIcon={<TvIcon />}
          >
            {busy ? 'Starting…' : 'Start karaoke night'}
          </Button>

          <Box sx={{ color: tokens.color.textDim }}>
            <Typography variant="caption">
              The host token is stored on this device only — nobody else can skip or lock the room.
            </Typography>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}
