import { Box, Chip, Stack, Tooltip, Typography } from '@mui/material';
import WifiTetheringIcon from '@mui/icons-material/WifiTethering';
import WifiOffIcon from '@mui/icons-material/WifiOff';
import SyncIcon from '@mui/icons-material/Sync';

import { Status, statusLabel } from '../context/connectionStatus';
import tokens from '../styles/tokens';

/**
 * A single honest connection indicator. It exists so no page has to pretend
 * the party is live when the socket is still handshaking — on a TV at the far
 * end of a room, "Connecting…" versus "Live" is the difference between waiting
 * and wondering why the code does not work.
 */
// eslint-disable-next-line react-refresh/only-export-components
export default function ConnectionBadge({ status, compact = false }) {
  const config = {
    [Status.JOINED]: { color: 'success', Icon: WifiTetheringIcon },
    [Status.CONNECTING]: { color: 'warning', Icon: SyncIcon },
    [Status.JOINING]: { color: 'warning', Icon: SyncIcon },
    [Status.ERROR]: { color: 'error', Icon: WifiOffIcon },
  }[status] || { color: 'default', Icon: WifiOffIcon };

  const { Icon, color } = config;

  return (
    <Tooltip title={statusLabel(status)}>
      <Chip
        size="small"
        color={color}
        variant={status === Status.JOINED ? 'filled' : 'outlined'}
        icon={
          <Box sx={{ display: 'flex', pl: 0.5 }}>
            <Icon sx={{ fontSize: 16, animation: status === Status.JOINED ? 'none' : 'spin 2s linear infinite' }} />
          </Box>
        }
        label={compact ? undefined : statusLabel(status)}
        sx={{ '& .MuiChip-label': { px: compact ? 0.5 : 1 } }}
      />
    </Tooltip>
  );
}

/** Small inline bar used at the top of the remote, above the search field. */
export function ConnectionStrip({ status, error, notice, onDismiss }) {
  if (status === Status.JOINED && !error && !notice) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
        <ConnectionBadge status={status} compact />
        <Typography variant="caption" color="text.disabled">
          live
        </Typography>
      </Stack>
    );
  }

  const text = error || notice?.message || statusLabel(status);
  const bg =
    status === Status.ERROR ? 'rgba(242,85,90,0.12)' : 'rgba(251,191,36,0.12)';
  const fg = status === Status.ERROR ? tokens.color.danger : tokens.color.warning;

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      onClick={onDismiss}
      sx={{
        mb: 1.5,
        px: 1.5,
        py: 1,
        borderRadius: tokens.radius.md,
        backgroundColor: bg,
        border: `1px solid ${fg}33`,
        cursor: onDismiss ? 'pointer' : 'default',
      }}
    >
      <ConnectionBadge status={status} compact />
      <Typography variant="caption" sx={{ color: fg, flex: 1 }}>
        {text}
      </Typography>
    </Stack>
  );
}
