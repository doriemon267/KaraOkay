import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { parseMidi } from '../audio/midiParser';
import { parseSoundFont } from '../audio/soundfont';
import { ytFetchBinary } from '../audio/midiLoader';
import { soundfontsApi } from '../api/http';

/**
 * The MIDI/KAR engine — MIDI clock, note scheduler, and the lyric timebase.
 *
 * Why it is hand-rolled on Web Audio rather than delegated to a full
 * SoundFont/Sequencer library: the app needs three things at once that a
 * synth library does not expose together — a **sample-accurate clock** the
 * lyric renderer can read every frame, **live transpose** that re-pitches
 * scheduled notes without touching tempo, and **per-channel mute** so the
 * melody-guide track can be silenced mid-song. Owning the scheduler makes all
 * three trivial; wrapping someone else's sequencer makes them all hard.
 *
 * Sound design: without a loaded `.sf2` the engine falls back to a shaped
 * oscillator bank. That is not a videoke piano, but it is honest — the song is
 * recognisable and the UI never claims otherwise.
 */

const LOOKAHEAD_MS = 25; // how often the scheduler wakes
const SCHEDULE_AHEAD_S = 0.15; // how far ahead notes are queued

/** Channels a General MIDI file reserves for percussion. */
const DRUM_CHANNEL = 10;

/** Frequency of a MIDI pitch, used for the oscillator fallback. */
const pitchToFreq = (pitch) => 440 * 2 ** ((pitch - 69) / 12);

/** Rough waveform choice by channel role, so the fallback is not all sine. */
function fallbackWave(channel) {
  if (channel === DRUM_CHANNEL) return 'square';
  if (channel === 1 || channel === 2) return 'sawtooth';
  if (channel === 3) return 'triangle';
  return 'triangle';
}

/**
 * parseMidi deliberately skips program-change events ("the synth reads
 * instruments itself"), so no program travels with a noteOn. Every melodic
 * channel therefore defaults to General MIDI program 0 (acoustic grand); the
 * drum channel (10) is percussion and always uses the oscillator fallback.
 */
const programForChannel = (channel) => {
  if (channel === DRUM_CHANNEL) return null;
  return 0;
};

/**
 * Decode one SF2 sample (16-bit PCM, mono or linked stereo) from the raw
 * sdta bytes into a Web Audio AudioBuffer. Cached per sample index.
 */
const decodeSample = (ctx, sfx, sampleIndex) => {
  const cached = sfx.samples.get(sampleIndex);
  if (cached) return cached;

  const ab = decodeSampleFromBytes(ctx, sfx.bankBytes, sfx.bank, sampleIndex);
  sfx.samples.set(sampleIndex, ab);
  return ab;
};

const decodeSampleFromBytes = (ctx, bankBytes, bank, sampleIndex) => {
  // Find the shdr descriptor for this sample index by scanning zones.
  const presets = bank.presets || {};
  let descriptor = null;
  for (const prog of Object.keys(presets)) {
    for (const zone of presets[prog].zones) {
      if (zone.sampleIndex === sampleIndex) { descriptor = zone.sample; break; }
    }
    if (descriptor) break;
  }
  if (!descriptor) throw new Error(`no sample descriptor for index ${sampleIndex}`);

  // shdr start/end are offsets within the sdta chunk; sdtaOffset locates sdta
  // within the whole file buffer.
  const absoluteStart = bank.sdtaOffset + descriptor.start;
  const length = descriptor.end - descriptor.start;
  const bytes = new Uint8Array(bankBytes, absoluteStart, length);
  const channels = (descriptor.sampleType & 8) ? 2 : 1; // LINKED bit -> stereo
  const bytesPerSample = 2;
  const samplesPerChannel = Math.floor(bytes.length / (bytesPerSample * channels));
  const rate = descriptor.sampleRate || 44100;
  const ab = ctx.createBuffer(channels, samplesPerChannel, rate);
  for (let c = 0; c < channels; c++) {
    const ch = ab.getChannelData(c);
    for (let i = 0; i < samplesPerChannel; i++) {
      const idx = (i * channels + c) * bytesPerSample;
      const view = new DataView(bytes.buffer, bytes.byteOffset + idx, bytesPerSample);
      const v = view.getInt16(0, true);
      ch[i] = v / 32768;
    }
  }
  return ab;
};


export default function useMidiSynth({
  midiUrl = null,
  soundfontUrl = null,
  melodyTrack = 4,
  volume = 1,
  transpose = 0,
  tempo = 1,
  melodyGuideOn = true,
  mutedTracks = [],
  onEnded,
  onError,
  enabled = true,
} = {}) {
  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [playing, setPlaying] = useState(false);
  const [positionSec, setPositionSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [error, setError] = useState(null);
  const [parsed, setParsed] = useState(null);

  const ctxRef = useRef(null);
  const masterRef = useRef(null);
  const soundfontRef = useRef(null); // { bank, bankBytes, samples: Map<idx, AudioBuffer> } when a bank loads
  const notesRef = useRef([]); // sorted note list
  const cursorRef = useRef(0); // next note index to schedule
  const startCtxTimeRef = useRef(0); // AudioContext time when playback began
  const offsetRef = useRef(0); // position within the song at that moment
  const timerRef = useRef(null);
  const rafRef = useRef(null);
  const durationSecRef = useRef(0);

  // Live-mutable mirrors so the scheduler reads current values without being
  // torn down and rebuilt (which would stop the music on every slider tick).
  const liveRef = useRef({ transpose, tempo, volume, melodyTrack, melodyGuideOn, mutedTracks });
  useEffect(() => {
    liveRef.current = { transpose, tempo, volume, melodyTrack, melodyGuideOn, mutedTracks };
    if (masterRef.current) masterRef.current.gain.value = volume;
  }, [transpose, tempo, volume, melodyTrack, melodyGuideOn, mutedTracks]);

  const endedRef = useRef(onEnded);
  const errorRef = useRef(onError);
  useEffect(() => {
    endedRef.current = onEnded;
    errorRef.current = onError;
  }, [onEnded, onError]);

  // ── AudioContext, created on first load ──────────────────────────────────
  const ensureContext = useCallback(() => {
    if (ctxRef.current) return ctxRef.current;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx({ latencyHint: 'interactive' });
    const master = ctx.createGain();
    master.gain.value = liveRef.current.volume;
    master.connect(ctx.destination);
    ctxRef.current = ctx;
    masterRef.current = master;
    return ctx;
  }, []);

  // ── Load + parse the file when the song changes ──────────────────────────
  useEffect(() => {
    if (!enabled || !midiUrl) {
      setStatus('idle');
      setParsed(null);
      notesRef.current = [];
      return undefined;
    }

    let cancelled = false;
    setStatus('loading');
    setError(null);

    (async () => {
      try {
        const buffer = await ytFetchBinary(midiUrl);
        if (cancelled) return;

        const result = parseMidi(buffer);
        if (cancelled) return;

        // Sort once here rather than on every scheduler tick.
        const notes = result.tracks
          .flatMap((t) =>
            t.events
              .filter((e) => e.type === 'noteOn')
              .map((e) => ({
                ms: e.ms,
                channel: e.channel,
                pitch: e.pitch,
                velocity: e.velocity,
              }))
          )
          .sort((a, b) => a.ms - b.ms);

        notesRef.current = notes;
        cursorRef.current = 0;
        offsetRef.current = 0;
        setParsed(result);
        setDurationSec(result.durationSec);
        setPositionSec(0);
        setStatus('ready');

        ensureContext();
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        setError(err.message);
        errorRef.current?.(err.message);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [midiUrl, enabled, ensureContext]);

  // ── SoundFont bank, when the server has one ─────────────────────────────
  // parseSoundFont walks the RIFF pdta/sdta tables (see client/src/audio/soundfont.js).
  // spessasynth_lib re-exports no SF2 parser, and spessasynth_core's Synthetizer is
  // an AudioWorklet-based player — a second audio path this app deliberately avoids.
  // So the bank is hand-rolled here; on any parse failure the oscillator fallback
  // is used and the path is logged, never silently hidden.
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    const url =
      soundfontUrl ||
      soundfontsApi
        .default()
        .then((res) => res.data?.url)
        .catch(() => null);

    Promise.resolve(url)
      .then((resolved) => {
        if (!resolved || cancelled) return null;
        return ytFetchBinary(resolved);
      })
      .then((buffer) => {
        if (!buffer || cancelled) return;
        try {
          const bank = parseSoundFont(buffer);
          soundfontRef.current = {
            bank,
            bankBytes: buffer,
            samples: new Map(), // decoded AudioBuffers, filled lazily per sample index
          };
          console.info(`[synth] SoundFont loaded: "${bank.name}" (${bank.sampleCount} samples, ${Object.keys(bank.presets).length} presets)`);
        } catch (err) {
          // Parse failure → oscillator fallback, logged plainly.
          console.warn('[synth] SoundFont parse failed — oscillator fallback:', err.message);
          soundfontRef.current = null;
        }
      })
      .catch((err) => {
        /* No bank available — the oscillator fallback covers it. */
        console.info('[synth] No SoundFont bank available — oscillator fallback');
      });

    return () => {
      cancelled = true;
    };
  }, [soundfontUrl, enabled]);

  // ── Voice scheduling ─────────────────────────────────────────────────────
  const scheduleNote = useCallback((note, when) => {
    const ctx = ctxRef.current;
    const master = masterRef.current;
    if (!ctx || !master) return;

    const live = liveRef.current;
    const { channel, pitch, velocity } = note;

    // The lead melody channel is what the guide toggle controls.
    const isGuide = channel === live.melodyTrack;
    if (isGuide && !live.melodyGuideOn) return;
    if (live.mutedTracks?.includes(channel)) return;

    // Transpose shifts pitch, never timing — that is the whole point of a
    // key control on a videoke machine.
    const transposed = Math.max(0, Math.min(127, pitch + live.transpose));

    const sfx = soundfontRef.current;
    const program = programForChannel(channel);

    // ── Oscillator fallback path ─────────────────────────────────────────
    // Used for: no bank loaded, the drum channel, a program the bank does not
    // cover, or any decode failure. Always logged so silence is never mistaken
    // for a working bank.
    const oscFallback = (reason) => {
      console.log(`[synth] voice path: oscillator (channel ${channel}, reason: ${reason})`);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = fallbackWave(channel);
      osc.frequency.value = pitchToFreq(transposed);

      const peak = Math.max(0.0001, (velocity / 127) * 0.22);
      const attack = channel === DRUM_CHANNEL ? 0.001 : 0.008;
      const release = channel === DRUM_CHANNEL ? 0.08 : 0.35;

      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(peak, when + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + release);

      osc.connect(gain);
      gain.connect(master);
      osc.start(when);
      osc.stop(when + release + 0.02);
    };

    // ── SoundFont sample path ────────────────────────────────────────────
    if (!sfx || !sfx.bank || program === null) {
      return oscFallback(!sfx || !sfx.bank ? 'no bank loaded' : 'percussion channel');
    }

    const preset = sfx.bank.presets[program];
    if (!preset) {
      return oscFallback(`program ${program} not in bank`);
    }

    const zone = preset.zones.find(
      (z) => pitch >= z.keyLo && pitch <= z.keyHi && velocity >= z.velLo && velocity <= z.velHi
    );
    if (!zone) {
      return oscFallback(`no zone for pitch ${pitch}/velocity ${velocity} in program ${program}`);
    }

    let source;
    try {
      const ab = decodeSample(ctx, sfx, zone.sampleIndex);
      source = ctx.createBufferSource();
      source.buffer = ab;
      source.playbackRate.value = 2 ** ((transposed - zone.rootKey) / 12);

      if (zone.loop && zone.loopEnd > zone.loopStart && zone.sample.sampleRate) {
        const rate = zone.sample.sampleRate;
        source.loop = true;
        source.loopStart = zone.loopStart / rate;
        source.loopEnd = zone.loopEnd / rate;
      }

      // ADSR envelope. Notes carry no duration (parseMidi drops note-offs), so
      // a fixed perceived length is used; looped samples keep sounding through
      // the sustain, then release.
      const peak = Math.max(0.0001, (velocity / 127) * 0.45);
      const attack = 0.01;
      const decay = 0.15;
      const sustainLevel = peak * 0.35;
      const noteDur = 1.2;
      const release = 0.3;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.linearRampToValueAtTime(peak, when + attack);
      gain.gain.exponentialRampToValueAtTime(sustainLevel, when + attack + decay);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + noteDur + release);

      source.connect(gain);
      gain.connect(master);
      source.start(when);
      source.stop(when + noteDur + release + 0.05);

      console.log(
        `[synth] voice path: soundfont (program ${program}, sample ${zone.sampleIndex}, root ${zone.rootKey}, pitch ${transposed})`
      );
    } catch (err) {
      // Decode failure → oscillator fallback, logged plainly.
      console.warn('[synth] SoundFont voice decode failed — oscillator fallback:', err.message);
      return oscFallback('decode failure');
    }
  }, []);


  /** Milliseconds of song time that correspond to a wall-clock moment. */
  const songMsAt = useCallback((ctxTime) => {
    const live = liveRef.current;
    const elapsed = (ctxTime - startCtxTimeRef.current) * 1000;
    return offsetRef.current * 1000 + elapsed * live.tempo;
  }, []);

  const tick = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;

    const live = liveRef.current;
    const horizonMs = songMsAt(ctx.currentTime) + SCHEDULE_AHEAD_S * 1000 * live.tempo;

    let cursor = cursorRef.current;
    const notes = notesRef.current;

    while (cursor < notes.length && notes[cursor].ms <= horizonMs) {
      const note = notes[cursor];
      // Convert the note's song position back into a wall-clock time, using the
      // current tempo so a tempo change mid-song stays coherent.
      const deltaMs = (note.ms - songMsAt(ctx.currentTime)) / live.tempo;
      const when = ctx.currentTime + Math.max(0, deltaMs / 1000);
      scheduleNote(note, when);
      cursor += 1;
    }
    cursorRef.current = cursor;

    if (cursor >= notes.length && notes.length) {
      // All notes queued; wait for the tail to ring out before reporting end.
      const tailMs = 800;
      if (songMsAt(ctx.currentTime) >= durationSecRef.current * 1000 + tailMs) {
        stopInternal();
        endedRef.current?.();
      }
    }
  }, [scheduleNote, songMsAt]);

  useEffect(() => {
    durationSecRef.current = durationSec;
  }, [durationSec]);

  // ── Clock: scheduler timer + a render-rate position for the wipe ─────────
  const startClock = useCallback(() => {
    const ctx = ensureContext();
    startCtxTimeRef.current = ctx.currentTime;

    timerRef.current = setInterval(() => {
      if (ctx.state === 'suspended') return;
      tick();
    }, LOOKAHEAD_MS);

    const updatePosition = () => {
      const live = liveRef.current;
      const pos = ((ctx.currentTime - startCtxTimeRef.current) * 1000 + offsetRef.current * 1000) * live.tempo / 1000;
      setPositionSec(Math.min(pos, durationSecRef.current || pos));
      rafRef.current = requestAnimationFrame(updatePosition);
    };
    rafRef.current = requestAnimationFrame(updatePosition);
  }, [ensureContext, tick]);

  const stopInternal = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    timerRef.current = null;
    rafRef.current = null;
    // Cancel every scheduled voice; otherwise stopping leaves notes ringing.
    if (masterRef.current) {
      try {
        masterRef.current.gain.cancelScheduledValues(ctxRef.current.currentTime);
      } catch {
        /* context may already be closed */
      }
    }
    setPlaying(false);
  }, []);

  // ── Public controls ──────────────────────────────────────────────────────
  const play = useCallback(async () => {
    const ctx = ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    if (playing) return true;

    offsetRef.current = positionSec;
    // Rewind the cursor to the first note at or after the resume point.
    cursorRef.current = notesRef.current.findIndex((n) => n.ms >= positionSec * 1000);
    if (cursorRef.current < 0) cursorRef.current = notesRef.current.length;

    setPlaying(true);
    startClock();
    return true;
  }, [ensureContext, playing, positionSec, startClock]);

  const pause = useCallback(() => {
    if (!playing) return false;
    // Freeze the position before tearing the clock down, so resume is exact.
    const live = liveRef.current;
    const ctx = ctxRef.current;
    if (ctx) {
      offsetRef.current =
        offsetRef.current +
        ((ctx.currentTime - startCtxTimeRef.current) * live.tempo);
    }
    stopInternal();
    return true;
  }, [playing, stopInternal]);

  const seek = useCallback(
    (seconds) => {
      const target = Math.max(0, Math.min(Number(seconds) || 0, durationSecRef.current));
      const wasPlaying = playing;
      if (wasPlaying) pause();
      offsetRef.current = target;
      setPositionSec(target);
      if (wasPlaying) play();
      return true;
    },
    [playing, pause, play]
  );

  const replay = useCallback(() => seek(0), [seek]);

  const setVolume = useCallback((level) => {
    const clamped = Math.min(Math.max(Number(level) || 0, 0), 1);
    if (masterRef.current) masterRef.current.gain.value = clamped;
    return clamped;
  }, []);

  // Position the UI reads for the lyric wipe, in milliseconds.
  const positionMs = useMemo(() => Math.round(positionSec * 1000), [positionSec]);

  // Tear everything down when the stage unmounts.
  useEffect(
    () => () => {
      stopInternal();
      if (ctxRef.current && ctxRef.current.state !== 'closed') {
        ctxRef.current.close().catch(() => {});
      }
      ctxRef.current = null;
      masterRef.current = null;
    },
    [stopInternal]
  );

  return {
    status,
    ready: status === 'ready',
    playing,
    positionSec,
    positionMs,
    durationSec,
    lyrics: parsed?.lyrics || [],
    lyricLines: parsed?.lyricLines || [],
    hasLyrics: Boolean(parsed?.hasLyrics),
    detectedMelodyTrack: parsed?.melodyTrack ?? melodyTrack,
    detectedLyricTrack: parsed?.lyricTrack ?? null,
    trackCount: parsed?.tracks?.length ?? 0,
    tempoBpm: parsed?.tempoBpm ?? 120,
    keySignature: parsed?.keySignature ?? null,
    timeSignature: parsed?.timeSignature ?? '4/4',
    usingSoundfont: Boolean(soundfontRef.current),
    error,
    play,
    pause,
    seek,
    replay,
    setVolume,
  };
}
