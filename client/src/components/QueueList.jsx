import { Box, Chip, Stack, Typography } from '@mui/material';
import QueueMusicIcon from '@mui/icons-material/QueueMusic';

import QueueItemCard from './QueueItemCard';
import tokens from '../styles/tokens';

/**
 * The full queue as the phones manage it.
 *
 * Ordering is explicit rather than drag-only: a "move up" button works with a
 * thumb, survives a re-render, and cannot be broken by an accidental drag while
 * scrolling — which on a phone held in one hand is the common case.
 */
export default function QueueList({
  queue = [],
  myGuestId,
  isHost = false,
  allowGuestControls = true,
  onRemove,
  onMoveUp,
  busy = false,
  emptyHint = 'The queue is empty — be the first to sing.',
  // The one item the server says is on stage (Room.nowPlaying.queueItemId).
  // Per-row status can go stale or, after a race, hold two `playing` rows at
  // once; nowPlaying is the single authority, so the "On stage" badge follows
  // it rather than trusting each item's own status.
  currentItemId = null,
}) {
  const active = queue.filter((q) => q.status === 'pending' || q.status === 'playing');

  if (!active.length) {
    return (
      <Stack
        spacing={1}
        alignItems="center"
        sx={{
          py: 4,
          px: 2,
          textAlign: 'center',
          border: `1px dashed ${tokens.color.border}`,
          borderRadius: tokens.radius.md,
        }}
      >
        <QueueMusicIcon sx={{ fontSize: 32, color: tokens.color.textDim }} />
        <Typography variant="body2" color="text.secondary">
          {emptyHint}
        </Typography>
      </Stack>
    );
  }

  return (
    <Stack spacing={1}>
      {active.map((item, index) => {
        const isMine = Boolean(myGuestId) && item.addedByGuestId === myGuestId;
        // Prefer the authoritative current item; fall back to the row's own
        // status when the parent has no nowPlaying (e.g. an idle room).
        const isPlaying = currentItemId ? item.id === currentItemId : item.status === 'playing';

        // Mirrors the server's rules so the UI never offers an action that
        // would be refused: a guest may pull their own waiting song, the host
        // may pull anything.
        const canRemove =
          !busy &&
          (isHost || (isMine && !isPlaying) || (allowGuestControls && !isPlaying && isMine));
        const canReorder = !busy && (isHost || allowGuestControls) && !isPlaying;

        return (
          <Box key={item.id} sx={{ opacity: busy ? 0.6 : 1, transition: 'opacity 150ms ease' }}>
            <QueueItemCard
              item={item}
              index={index}
              isHost={isHost}
              isPlaying={isPlaying}
              canRemove={canRemove}
              canReorder={canReorder}
              onRemove={() => onRemove?.(item.id)}
              onMoveUp={() => onMoveUp?.(item.id, index - 1)}
              draggableId={item.id}
            />
            {isMine && (
              <Typography
                variant="caption"
                sx={{ display: 'block', mt: 0.25, ml: 1.25, color: tokens.color.secondary }}
              >
                your song
              </Typography>
            )}
          </Box>
        );
      })}

      <Stack direction="row" spacing={1} sx={{ pt: 0.5, flexWrap: 'wrap' }}>
        <Chip size="small" variant="outlined" label={`${active.length} in queue`} />
        {active.filter((q) => q.approved === false).length > 0 && (
          <Chip
            size="small"
            variant="outlined"
            color="warning"
            label={`${active.filter((q) => q.approved === false).length} awaiting approval`}
          />
        )}
      </Stack>
    </Stack>
  );
}
