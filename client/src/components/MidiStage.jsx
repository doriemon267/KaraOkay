import { useCallback, useEffect } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import WarnAmberIcon from '@mui/icons-material/WarningAmber';

import useMidiSynth from '../hooks/useMidiSynth';
import LyricStage from './LyricStage';
import tokens from '../styles/tokens';

/**
 * The MIDI/KAR stage — Engine B.
 *
 * Like `YoutubeStage`, this is a host-only component and the only other thing
 * in the app that produces sound. It owns the `.mid`/`.kar` chart, the
 * synthesizer clock, and the lyric wipe.
 *
 * The division of responsibility is the same as Engine A: the room state says
 * *what* should be happening (playing, key, tempo, guide on/off) and this
 * component makes it true locally, reporting back only "it ended" and
 * "it failed". That is what lets a phone reconnect mid-song and land on the
 * right word.
 */
export default function MidiStage({
  midiUrl,
  shouldPlay = false,
  volume = 1,
  transpose = 0,
  tempo = 1,
  melodyGuideOn = true,
  melodyTrack = 4,
  mutedTracks = [],
  title = '',
  singerName = '',
  onEnded,
  onError,
}) {
  const synth = useMidiSynth({
    midiUrl,
    volume,
    transpose,
    tempo,
    melodyGuideOn,
    melodyTrack,
    mutedTracks,
    onEnded,
    onError,
    enabled: Boolean(midiUrl),
  });

  // The room state is the source of truth for transport; the engine follows it.
  // `pending` guards the async resume, which is not synchronous on some browsers.
  const syncTransport = useCallback(async () => {
    if (!synth.ready) return;
    if (shouldPlay && !synth.playing) await synth.play();
    else if (!shouldPlay && synth.playing) synth.pause();
  }, [shouldPlay, synth.ready, synth.playing, synth.play, synth.pause]);

  useEffect(() => {
    syncTransport();
    // Only the transport intent and readiness matter here; the synth's own
    // controls are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldPlay, synth.ready]);

  // A key or tempo change mid-song must not re-mount the engine — the hook
  // reads those from a live ref, so nothing to do here beyond volume.
  useEffect(() => {
    synth.setVolume(volume);
  }, [volume, synth.setVolume]);

  if (synth.status === 'error') {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          aspectRatio: '16 / 9',
          maxHeight: '62vh',
          borderRadius: tokens.radius.lg,
          border: `1px solid ${tokens.color.danger}55`,
          backgroundColor: tokens.color.bgElevated,
          px: 4,
          textAlign: 'center',
        }}
      >
        <WarnAmberIcon sx={{ fontSize: 40, color: tokens.color.danger, mb: 1.5 }} />
        <Typography variant="h6" sx={{ mb: 1 }}>
          This chart will not play
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 460 }}>
          {synth.error}
        </Typography>
        <Typography variant="caption" color="text.disabled" sx={{ mt: 1.5 }}>
          Skipping to the next song — the queue is unaffected.
        </Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ position: 'relative' }}>
      <LyricStage
        lines={synth.lyricLines}
        positionMs={synth.positionMs}
        durationMs={synth.durationSec * 1000}
        title={title}
        singerName={singerName}
      />

      {/* Engine readout. On a TV at the far end of a room the host wants to
          know at a glance which chart loaded and which channel is the melody,
          because that is what the guide toggle will silence. */}
      <Stack
        direction="row"
        spacing={0.75}
        sx={{ mt: 1, flexWrap: 'wrap', alignItems: 'center' }}
      >
        <Chip
          size="small"
          variant="outlined"
          color="primary"
          icon={<GraphicEqIcon sx={{ fontSize: 14 }} />}
          label={
            synth.status === 'loading'
              ? 'Loading chart…'
              : synth.usingSoundfont
                ? 'SoundFont'
                : 'Synth fallback'
          }
        />
        {synth.ready && (
          <>
            <Chip size="small" variant="outlined" label={`${synth.trackCount} tracks`} />
            <Chip size="small" variant="outlined" label={`${synth.tempoBpm} BPM`} />
            {synth.keySignature && (
              <Chip size="small" variant="outlined" label={synth.keySignature} />
            )}
            {transpose !== 0 && (
              <Chip
                size="small"
                color="secondary"
                label={`key ${transpose > 0 ? '+' : ''}${transpose}`}
              />
            )}
            {Math.abs(tempo - 1) > 0.001 && (
              <Chip size="small" color="secondary" label={`${Math.round(tempo * 100)}%`} />
            )}
            <Chip
              size="small"
              variant="outlined"
              color={melodyGuideOn ? 'success' : 'default'}
              label={`guide ${melodyGuideOn ? 'on' : 'off'} · ch ${synth.detectedMelodyTrack}`}
            />
            {synth.hasLyrics ? (
              <Chip size="small" variant="outlined" label={`${synth.lyricLines.length} lyric lines`} />
            ) : (
              <Chip size="small" variant="outlined" color="warning" label="no lyrics in file" />
            )}
            {mutedTracks.length > 0 && (
              <Chip size="small" variant="outlined" label={`muted: ${mutedTracks.join(', ')}`} />
            )}
          </>
        )}
      </Stack>
    </Box>
  );
}
