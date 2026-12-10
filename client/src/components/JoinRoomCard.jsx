import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import PhoneIphoneIcon from '@mui/icons-material/PhoneIphone';
import LoginIcon from '@mui/icons-material/Login';

import { roomsApi } from '../api/http';
import tokens from '../styles/tokens';

/**
 * Guest entry. Two ways in, exactly like standing in front of a videoke
 * machine: type the 4–6 character room code, or just open the URL the QR code
 * pointed at (which lands on /remote/:code and skips this form entirely).
 */
export default function JoinRoomCard() {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      setError('Enter the room code shown on the TV.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Verify the code exists before navigating, so a typo fails here with a
      // clear message rather than on an empty remote screen.
      await roomsApi.byCode(code);
      const params = nickname ? `?nickname=${encodeURIComponent(nickname)}` : '';
      navigate(`/remote/${code}${params}`);
    } catch (err) {
      setError(err.code === 'ROOM_NOT_FOUND' ? 'That room code is not active.' : err.message);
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
            <PhoneIphoneIcon sx={{ color: tokens.color.secondary }} /> Join a room
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Scan the QR code on the TV, or type the room code here.
          </Typography>
        </Stack>

        <Stack spacing={2}>
          <TextField
            label="Room code"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder="ABC123"
            inputProps={{
              maxLength: 6,
              style: { letterSpacing: '0.35em', fontWeight: 700, textTransform: 'uppercase' },
            }}
            fullWidth
            autoFocus
          />
          <TextField
            label="Nickname"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            inputProps={{ maxLength: 24 }}
            placeholder="What should the TV call you?"
            fullWidth
          />

          {error && <Alert severity="error">{error}</Alert>}

          <Button
            type="submit"
            variant="outlined"
            size="large"
            color="secondary"
            disabled={busy || !joinCode.trim()}
            startIcon={<LoginIcon />}
          >
            {busy ? 'Checking…' : 'Join the party'}
          </Button>

          <Typography variant="caption" color="text.disabled">
            Room codes use only letters and numbers that are easy to read from a distance.
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}
