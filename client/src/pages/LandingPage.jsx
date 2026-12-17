import { Box, Stack, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import MicIcon from '@mui/icons-material/Mic';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';

import tokens from '../styles/tokens';
import CreateRoomCard from '../components/CreateRoomCard';
import JoinRoomCard from '../components/JoinRoomCard';

/**
 * Landing page — the "front desk" of the karaoke box.
 * Left: start a room as host (TV). Right: join an existing room as a guest.
 */
export default function LandingPage() {
  return (
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        px: { xs: 2, md: 4 },
        py: { xs: 4, md: 8 },
        background: `
          radial-gradient(circle at 15% 0%, rgba(224,57,155,0.18), transparent 45%),
          radial-gradient(circle at 85% 100%, rgba(34,211,238,0.14), transparent 45%),
          ${tokens.color.bg}
        `,
      }}
    >
      <Stack spacing={1.5} alignItems="center" sx={{ mb: 5, textAlign: 'center' }}>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <MicIcon sx={{ fontSize: 44, color: tokens.color.primary }} />
          <Typography variant="h2" component="h1">
            KaraoQueue
          </Typography>
        </Stack>
        <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 620 }}>
          YouTube karaoke and MIDI/KAR in one live queue.
        </Typography>
      </Stack>

      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={{ xs: 3, md: 4 }}
        sx={{ width: '100%', maxWidth: 980, alignItems: 'stretch' }}
      >
        <CreateRoomCard />
        <JoinRoomCard />
      </Stack>

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={{ xs: 2, sm: 4 }}
        sx={{ mt: 6, flexWrap: 'wrap', justifyContent: 'center' }}
      >
        <Feature icon={<QrCode2Icon />} label="Scan-to-join QR remote" />
        <Feature icon={<QueueMusicIcon />} label="Live shared queue" />
        <Feature icon={<GraphicEqIcon />} label="Pitch · tempo · lyric wipe" />
      </Stack>

      <Typography
        component={RouterLink}
        to="/admin"
        variant="caption"
        sx={{ mt: 5, color: tokens.color.textDim, textDecoration: 'none', '&:hover': { color: tokens.color.primary } }}
      >
        Admin · manage songs &amp; SoundFonts
      </Typography>
    </Box>
  );
}

function Feature({ icon, label }) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" sx={{ color: tokens.color.textMuted }}>
      <Box sx={{ display: 'flex', '& svg': { fontSize: 20 } }}>{icon}</Box>
      <Typography variant="body2">{label}</Typography>
    </Stack>
  );
}
