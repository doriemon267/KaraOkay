import { Box, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DragHandleIcon from '@mui/icons-material/DragHandle';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import MicIcon from '@mui/icons-material/Mic';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';

import { formatTime } from '../utils/urls';
import tokens from '../styles/tokens';

const STATUS_STYLE = {
  playing: { label: 'On stage', color: 'success' },
  pending: { label: 'Waiting', color: 'default' },
  played: { label: 'Sung', color: 'default' },
  skipped: { label: 'Skipped', color: 'default' },
  removed: { label: 'Removed', color: 'default' },
};

/**
 * One row of the queue.
 *
 * The same component renders on the TV and on a phone: on the TV the row is
 * read-only (big text, no controls), on the phone the controls appear. That
 * keeps one definition of what a queue row *is*, which is what stops the two
 * surfaces from drifting.
 */
export default function QueueItemCard({
  item,
  index,
  isHost = false,
  isPlaying: isPlayingProp,
  canRemove = false,
  canReorder = false,
  onRemove,
  onMoveUp,
  draggableId,
  onDragStart,
  onDragOver,
  onDrop,
  compact = false,
}) {
  // The parent may pass the authoritative "on stage" flag (from
  // nowPlaying.queueItemId); otherwise fall back to this row's own status.
  const isPlaying = isPlayingProp !== undefined ? isPlayingProp : item.status === 'playing';
  const style = isPlaying ? STATUS_STYLE.playing : STATUS_STYLE[item.status] || STATUS_STYLE.pending;
  const awaitingApproval = item.approved === false;

  return (
    <Box
      draggable={canReorder}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      data-queue-id={draggableId}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: compact ? 1.25 : 1.75,
        py: compact ? 1 : 1.25,
        borderRadius: tokens.radius.md,
        border: `1px solid ${isPlaying ? tokens.color.playing : tokens.color.border}`,
        backgroundColor: isPlaying
          ? 'rgba(74,222,128,0.08)'
          : awaitingApproval
            ? 'rgba(251,191,36,0.06)'
            : tokens.color.surface,
        transition: 'background-color 160ms ease, border-color 160ms ease',
      }}
    >
      {canReorder && (
        <Tooltip title="Drag to reorder">
          <DragHandleIcon
            sx={{ fontSize: 18, color: tokens.color.textDim, cursor: 'grab', flexShrink: 0 }}
          />
        </Tooltip>
      )}

      <Box
        sx={{
          width: 26,
          textAlign: 'center',
          flexShrink: 0,
          fontWeight: 800,
          fontSize: 13,
          color: isPlaying ? tokens.color.playing : tokens.color.textDim,
        }}
      >
        {isPlaying ? '▶' : index + 1}
      </Box>

      <Stack sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant={compact ? 'body2' : 'subtitle1'}
          sx={{ fontWeight: 600, lineHeight: 1.25 }}
          noWrap
        >
          {item.title || 'Untitled'}
        </Typography>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
          <MicIcon sx={{ fontSize: 13, color: tokens.color.textDim }} />
          <Typography variant="caption" color="text.secondary" noWrap>
            {item.singerName}
            {item.artist ? ` · ${item.artist}` : ''}
          </Typography>
        </Stack>
      </Stack>

      <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
        {awaitingApproval && (
          <Tooltip title="Waiting for the host to approve">
            <HourglassEmptyIcon sx={{ fontSize: 16, color: tokens.color.warning }} />
          </Tooltip>
        )}
        {!compact && (
          <>
            {item.songCode && <Chip size="small" label={item.songCode} variant="outlined" />}
            <Chip
              size="small"
              label={item.engine === 'youtube' ? 'YT' : 'MIDI'}
              variant="outlined"
              color={item.engine === 'youtube' ? 'secondary' : 'primary'}
            />
            <Typography variant="caption" color="text.disabled">
              {formatTime(item.durationSec)}
            </Typography>
          </>
        )}
        {isPlaying && <Chip size="small" color="success" label={style.label} />}

        {canReorder && onMoveUp && !isPlaying && (
          <Tooltip title="Move up">
            <IconButton size="small" onClick={onMoveUp}>
              <ArrowUpwardIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}

        {canRemove && (
          <Tooltip title={isHost ? 'Remove from queue' : 'Remove my song'}>
            <IconButton size="small" color="error" onClick={onRemove}>
              <DeleteOutlineIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
      </Stack>
    </Box>
  );
}
