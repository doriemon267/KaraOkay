import { Box, Chip, Divider, Stack, Typography } from '@mui/material';
import MusicNoteIcon from '@mui/icons-material/MusicNote';
import MicIcon from '@mui/icons-material/Mic';
import SkipNextIcon from '@mui/icons-material/SkipNext';

import QueueItemCard from './QueueItemCard';
import { formatTime } from '../utils/urls';
import tokens from '../styles/tokens';

/**
 * The stage's current number + what is coming.
 *
 * The "up next" list is capped at four rows on purpose: a TV should show what
 * the room needs to know at a glance, not scroll. Everything else is on the
 * phones.
 */
export default function NowPlayingPanel({
  nowPlaying,
  queue = [],
  compact = false,
  maxUpNext = 4,
}) {
  const current = nowPlaying?.song || queue.find((q) => q.status === 'playing') || null;
  const upNext = queue.filter((q) => q.status === 'pending' && q.approved !== false).slice(0, maxUpNext);
  const held = queue.filter((q) => q.status === 'pending' && q.approved === false);

  return (
    <Stack spacing={2} sx={{ width: '100%' }}>
      {/* ── Current song ───────────────────────────────────────────────── */}
      <Box
        sx={{
          px: compact ? 2 : 3,
          py: compact ? 2 : 3,
          borderRadius: tokens.radius.lg,
          border: `1px solid ${current ? tokens.color.primary + '55' : tokens.color.border}`,
          background: current
            ? `linear-gradient(150deg, rgba(224,57,155,0.14), ${tokens.color.bgElevated})`
            : tokens.color.bgElevated,
        }}
      >
        {current ? (
          <Stack spacing={1.25}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Chip size="small" color="success" label="On stage" />
              {current.engine && (
                <Chip
                  size="small"
                  variant="outlined"
                  color={current.engine === 'youtube' ? 'secondary' : 'primary'}
                  label={current.engine === 'youtube' ? 'YouTube' : 'MIDI/KAR'}
                />
              )}
              {current.durationSec > 0 && (
                <Typography variant="caption" color="text.disabled">
                  {formatTime(current.durationSec)}
                </Typography>
              )}
            </Stack>

            <Typography variant={compact ? 'h6' : 'h4'} sx={{ fontWeight: 800, lineHeight: 1.15 }}>
              {current.title}
            </Typography>

            <Stack direction="row" spacing={1} alignItems="center">
              <MicIcon sx={{ fontSize: 18, color: tokens.color.primary }} />
              <Typography variant={compact ? 'body1' : 'h6'} color="text.secondary">
                {current.singerName}
              </Typography>
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={1} alignItems="center" sx={{ py: compact ? 2 : 4, textAlign: 'center' }}>
            <MusicNoteIcon sx={{ fontSize: compact ? 32 : 48, color: tokens.color.textDim }} />
            <Typography variant={compact ? 'body1' : 'h5'} color="text.secondary">
              Nothing on stage
            </Typography>
            <Typography variant="caption" color="text.disabled">
              {upNext.length
                ? 'Starting the next number…'
                : 'Scan the code and pick a song to get the party going'}
            </Typography>
          </Stack>
        )}
      </Box>

      {/* ── Up next ────────────────────────────────────────────────────── */}
      {upNext.length > 0 && (
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1, px: 0.5 }}>
            <SkipNextIcon sx={{ fontSize: 16, color: tokens.color.secondary }} />
            <Typography variant="overline" color="text.secondary">
              Up next
            </Typography>
          </Stack>
          <Stack spacing={0.75}>
            {upNext.map((item, index) => (
              <QueueItemCard
                key={item.id}
                item={item}
                index={index}
                compact={compact}
              />
            ))}
          </Stack>
        </Box>
      )}

      {/* ── Waiting for approval, host eyes only ───────────────────────── */}
      {held.length > 0 && (
        <>
          <Divider sx={{ borderColor: tokens.color.border }} />
          <Box>
            <Typography variant="overline" color="text.secondary" sx={{ px: 0.5 }}>
              Waiting for approval ({held.length})
            </Typography>
            <Stack spacing={0.75} sx={{ mt: 1 }}>
              {held.slice(0, 3).map((item, index) => (
                <QueueItemCard key={item.id} item={item} index={index} compact />
              ))}
            </Stack>
          </Box>
        </>
      )}
    </Stack>
  );
}
