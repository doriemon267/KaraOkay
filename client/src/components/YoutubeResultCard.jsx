import { Box, Chip, Stack, Typography } from '@mui/material';
import YouTubeIcon from '@mui/icons-material/YouTube';
import LinkIcon from '@mui/icons-material/Link';

import { formatTime } from '../utils/urls';
import tokens from '../styles/tokens';

/**
 * One YouTube search result as a phone row.
 *
 * The thumbnail is deliberately small and the title large: guests pick by
 * reading the title ("… (Karaoke Version)"), not by squinting at a 120px
 * image across a noisy room.
 */
export default function YoutubeResultCard({ video, onQueue, busy = false, queued = false, query = '' }) {
  return (
    <Box
      sx={{
        display: 'flex',
        gap: 1.25,
        p: 1.25,
        borderRadius: tokens.radius.md,
        border: `1px solid ${tokens.color.border}`,
        backgroundColor: tokens.color.surface,
      }}
    >
      <Box
        component="img"
        src={video.thumbnail}
        alt=""
        loading="lazy"
        sx={{
          width: 84,
          height: 48,
          objectFit: 'cover',
          borderRadius: tokens.radius.sm,
          flexShrink: 0,
          backgroundColor: tokens.color.bgElevated,
        }}
      />

      <Stack sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }} noWrap>
          {video.title}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap>
          {video.artist}
          {video.durationText ? ` · ${video.durationText}` : video.durationSec ? ` · ${formatTime(video.durationSec)}` : ''}
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
          {video.fromLink ? (
            <Chip size="small" variant="outlined" icon={<LinkIcon sx={{ fontSize: 13 }} />} label="from link" />
          ) : (
            <Chip
              size="small"
              variant="outlined"
              color="secondary"
              icon={<YouTubeIcon sx={{ fontSize: 13 }} />}
              label="YouTube"
            />
          )}
          {video.ago && <Chip size="small" variant="outlined" label={video.ago} />}
        </Stack>
      </Stack>

      <Stack sx={{ justifyContent: 'center', flexShrink: 0 }}>
        <QueueButton video={video} onQueue={onQueue} busy={busy} queued={queued} query={query} />
      </Stack>
    </Box>
  );
}

/** Split out so the card stays readable; the button owns its own pressed state. */
function QueueButton({ video, onQueue, busy, queued, query }) {
  const handle = () => onQueue?.(video, { query });
  return (
    <Box
      component="button"
      type="button"
      onClick={handle}
      disabled={busy || queued}
      sx={{
        minWidth: 84,
        px: 1.5,
        py: 1,
        borderRadius: tokens.radius.pill,
        border: 'none',
        cursor: busy || queued ? 'default' : 'pointer',
        fontWeight: 700,
        fontSize: 13,
        color: queued ? tokens.color.playing : '#fff',
        backgroundColor: queued
          ? 'rgba(74,222,128,0.14)'
          : busy
            ? tokens.color.surfaceHover
            : tokens.color.primary,
        transition: 'background-color 160ms ease',
      }}
    >
      {queued ? 'Queued' : busy ? 'Adding…' : 'Queue'}
    </Box>
  );
}
