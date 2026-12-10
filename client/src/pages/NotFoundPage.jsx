import { Box, Button, Stack, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';

import tokens from '../styles/tokens';

export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: tokens.color.bg,
        px: 3,
      }}
    >
      <Stack spacing={2} alignItems="center" textAlign="center">
        <Typography variant="h3">🎤 Off-key</Typography>
        <Typography variant="body1" color="text.secondary">
          That page is not part of the songbook.
        </Typography>
        <Button variant="contained" onClick={() => navigate('/')}>
          Back to the lobby
        </Button>
      </Stack>
    </Box>
  );
}
