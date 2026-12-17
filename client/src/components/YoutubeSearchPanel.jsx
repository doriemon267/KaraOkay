import { Box, Chip, Stack, Typography } from '@mui/material';
import YouTubeIcon from '@mui/icons-material/YouTube';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import SearchOffIcon from '@mui/icons-material/SearchOff';

import YoutubeResultCard from './YoutubeResultCard';
import tokens from '../styles/tokens';

/**
 * The four states a search panel has, made explicit.
 *
 * A search box that shows nothing while it works is the single most common way
 * a queue screen feels broken, so "searching", "nothing found" and "YouTube is
 * unreachable" each get their own honest treatment.
 */
export default function YoutubeSearchPanel({
  searching,
  error,
  results = [],
  queryLabel,
  verbatim,
  onQueue,
  busyId,
  queuedIds = {},
  query = '',
  enabled = true,
  onRetry,
}) {
  if (!enabled) {
    return (
      <Notice
        icon={<CloudOffIcon />}
        title="YouTube search is off"
        body="The host turned off YouTube search for this room. You can still queue songs from the songbook."
      />
    );
  }

  if (error) {
    return (
      <Notice
        icon={<CloudOffIcon />}
        title="YouTube is not reachable"
        body={error}
        action={onRetry ? { label: 'Try again', onClick: onRetry } : null}
      />
    );
  }

  if (searching && results.length === 0) {
    return (
      <Stack spacing={1}>
        {[0, 1, 2].map((i) => (
          <Box
            key={i}
            sx={{
              height: 72,
              borderRadius: tokens.radius.md,
              border: `1px solid ${tokens.color.border}`,
              backgroundColor: tokens.color.surface,
              opacity: 0.5 - i * 0.12,
            }}
          />
        ))}
        <Typography variant="caption" color="text.disabled">
          Searching YouTube…
        </Typography>
      </Stack>
    );
  }

  if (!searching && results.length === 0) {
    return (
      <Notice
        icon={<SearchOffIcon />}
        title="No videos matched"
        body="Try fewer words, add the artist, or paste a YouTube link straight into the search box."
      />
    );
  }

  return (
    <Stack spacing={1.25}>
      {queryLabel && (
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
          <Typography variant="caption" color="text.disabled" noWrap sx={{ maxWidth: '70%' }}>
            {queryLabel}
          </Typography>
          {verbatim ? (
            <Chip size="small" variant="outlined" label="searched as typed" />
          ) : (
            <Chip size="small" variant="outlined" color="secondary" label="karaoke results" />
          )}
        </Stack>
      )}

      {results.map((video) => (
        <YoutubeResultCard
          key={video.videoId}
          video={video}
          onQueue={onQueue}
          busy={busyId === video.videoId}
          queued={Boolean(queuedIds[video.videoId])}
          query={query}
        />
      ))}

      {searching && results.length > 0 && (
        <Typography variant="caption" color="text.disabled">
          Refreshing…
        </Typography>
      )}

      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ pt: 0.5 }}>
        <YouTubeIcon sx={{ fontSize: 14, color: tokens.color.textDim }} />
        <Typography variant="caption" color="text.disabled">
          Playback starts on the TV screen. The host can skip if a video will not embed.
        </Typography>
      </Stack>
    </Stack>
  );
}

function Notice({ icon, title, body, action }) {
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
      <Box sx={{ display: 'flex', '& svg': { fontSize: 32, color: tokens.color.textDim } }}>{icon}</Box>
      <Typography variant="body2" color="text.secondary">
        {title}
      </Typography>
      <Typography variant="caption" color="text.disabled" sx={{ maxWidth: 320 }}>
        {body}
      </Typography>
      {action && (
        <Box
          component="button"
          type="button"
          onClick={action.onClick}
          sx={{
            mt: 0.5,
            px: 2,
            py: 0.75,
            borderRadius: tokens.radius.pill,
            border: `1px solid ${tokens.color.border}`,
            backgroundColor: 'transparent',
            color: tokens.color.text,
            fontWeight: 700,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          {action.label}
        </Box>
      )}
    </Stack>
  );
}
