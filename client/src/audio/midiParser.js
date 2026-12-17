/**
 * Standard MIDI File + Karaoke (.kar) parser.
 *
 * Why hand-rolled instead of a library: the app needs three things that the
 * usual MIDI packages do not give together — exact **tick → millisecond**
 * conversion through the file's whole tempo map, the 0x05 lyric meta-events
 * with their timestamps (which is what makes a .kar a karaoke file), and
 * per-track note data the synthesiser can schedule.
 *
 * The parser reads the entire buffer up front and returns plain objects. It
 * never touches Web Audio, so it can be unit-tested and so a malformed upload
 * fails before any sound is attempted.
 */

/** Variable-length quantity: 7 bits per byte, high bit means "more follows". */
function readVarLen(view, offset) {
  let value = 0;
  let byte = 0;
  let guard = 0;
  do {
    if (offset + guard >= view.byteLength) throw new Error('Truncated variable-length value');
    byte = view.getUint8(offset + guard);
    value = (value << 7) | (byte & 0x7f);
    guard += 1;
    // 4 bytes is the format's maximum; more means a corrupt file.
  } while (byte & 0x80 && guard < 4);
  return { value, length: guard };
}

/**
 * Tempo map → tick timeline.
 *
 * MIDI tempo is microseconds per quarter note, and it can change mid-song
 * (a rallentando, or a KAR file's count-in). Converting tick→ms with the
 * *first* tempo alone drifts badly on any song that changes it, so the map is
 * built once and every event is timed through it.
 */
function buildTempoMap(tempoEvents, ticksPerBeat) {
  const sorted = [...tempoEvents].sort((a, b) => a.tick - b.tick);
  const map = [{ tick: 0, ms: 0, usPerBeat: 500000 }]; // 120 BPM default

  let elapsed = 0;
  let prevTick = 0;
  let usPerBeat = 500000;

  for (const event of sorted) {
    const deltaTicks = event.tick - prevTick;
    elapsed += (deltaTicks / ticksPerBeat) * (usPerBeat / 1000);
    map.push({ tick: event.tick, ms: elapsed, usPerBeat: event.usPerBeat });
    prevTick = event.tick;
    usPerBeat = event.usPerBeat;
  }

  return map;
}

/**
 * Converts an absolute tick to milliseconds by walking the tempo map.
 *
 * Segments carry the tempo that was in force from that tick onward, so the
 * conversion is always (ticks / ticksPerBeat) * (usPerBeat / 1000) added to
 * the segment's own start time. Using the file's first tempo alone would drift
 * audibly on any song that changes tempo, and every lyric timestamp is
 * produced by this function — which is why it is the one place the maths lives.
 */
function timelineMsFor(map, ticksPerBeat, tick) {
  let lo = 0;
  let hi = map.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (map[mid].tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  const segment = map[lo];
  const deltaTicks = tick - segment.tick;
  return segment.ms + (deltaTicks / ticksPerBeat) * (segment.usPerBeat / 1000);
}

/** MIDI note name for logging and for the melody-track heuristic. */
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (pitch) => `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

/**
 * Parses one track chunk into timed events.
 *
 * Running status (a data byte repeating the previous status) is handled here —
 * it is the single most common reason a naive parser produces garbage on real
 * files, because over half the events in a typical track rely on it.
 */
function parseTrack(bytes, { ticksPerBeat, tempoMap, lyricsOnly = false }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const events = [];
  const lyrics = [];
  let offset = 0;
  let tick = 0;
  let runningStatus = 0;

  while (offset < view.byteLength) {
    const delta = readVarLen(view, offset);
    offset += delta.length;
    tick += delta.value;

    if (offset >= view.byteLength) break;

    let status = view.getUint8(offset);

    if (status & 0x80) {
      offset += 1;
      // System / meta events clear running status per the spec.
      if (status >= 0xf0) runningStatus = 0;
      else runningStatus = status;
    } else {
      // Running status: reuse the previous status byte, do not consume one.
      if (!runningStatus) throw new Error('Running status with no previous status byte');
      status = runningStatus;
    }

    const type = status & 0xf0;
    const channel = (status & 0x0f) + 1; // 1-indexed, matching the UI

    if (type === 0x90 || type === 0x80) {
      const pitch = view.getUint8(offset);
      const velocity = view.getUint8(offset + 1);
      offset += 2;
      const isNoteOn = type === 0x90 && velocity > 0;
      if (!lyricsOnly) {
        events.push({
          tick,
          ms: timelineMsFor(tempoMap, ticksPerBeat, tick),
          type: isNoteOn ? 'noteOn' : 'noteOff',
          channel,
          pitch,
          note: noteName(pitch),
          velocity,
        });
      }
      continue;
    }

    if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
      offset += 2; // poly aftertouch, controller, pitch bend
      continue;
    }

    if (type === 0xc0) {
      offset += 1; // program change — the synth reads instruments itself
      continue;
    }

    if (type === 0xd0) {
      offset += 1; // channel aftertouch
      continue;
    }

    if (status === 0xff) {
      const metaType = view.getUint8(offset);
      offset += 1;
      const len = readVarLen(view, offset);
      offset += len.length;
      const data = bytes.subarray(offset, offset + len.value);
      offset += len.value;

      const ms = timelineMsFor(tempoMap, ticksPerBeat, tick);

      if (metaType === 0x51 && data.length >= 3) {
        // Tempo already collected in the first pass; nothing to emit.
        continue;
      }

      if (metaType === 0x05 || metaType === 0x01) {
        // 0x05 = lyric (KAR), 0x01 = text. Both carry syllables in the wild,
        // so both are collected; the renderer decides how to join them.
        const text = decodeText(data);
        if (text !== null) {
          lyrics.push({ tick, ms, text, metaType: metaType === 0x05 ? 'lyric' : 'text' });
        }
        continue;
      }

      if (metaType === 0x58 && data.length >= 2) {
        events.push({ tick, ms, type: 'timeSignature', numerator: data[0], denominator: 2 ** data[1] });
        continue;
      }

      if (metaType === 0x59 && data.length >= 2) {
        events.push({ tick, ms, type: 'keySignature', sharps: data[0], minor: data[1] === 1 });
        continue;
      }

      if (metaType === 0x03) {
        events.push({ tick, ms, type: 'trackName', text: decodeText(data, 'latin1') });
        continue;
      }

      continue;
    }

    if (status === 0xf0 || status === 0xf7) {
      const len = readVarLen(view, offset);
      offset += len.length + len.value; // sysex — skipped
      continue;
    }

    // An unrecognised status means the stream is out of sync; stop rather than
    // emit nonsense events that would produce a wrong-sounding song.
    break;
  }

  return { events, lyrics };
}

/**
 * KAR files are almost always latin1, and occasionally UTF-8 from newer tools.
 * Decoding as UTF-8 first and falling back handles both without mojibake.
 */
function decodeText(bytes, forcedEncoding = null) {
  if (!bytes.length) return '';
  const enc = forcedEncoding || 'utf-8';
  try {
    const text = new TextDecoder(enc, { fatal: enc === 'utf-8' }).decode(bytes);
    // Strip KAR's control characters (\ for line breaks, / and \ for phrasing).
    return text.replace(/\0/g, '');
  } catch {
    return new TextDecoder('latin1').decode(bytes).replace(/\0/g, '');
  }
}

/**
 * Main entry. Throws a readable error for anything that is not a MIDI file, so
 * the upload path and the client both fail with a message instead of silence.
 */
export function parseMidi(arrayBuffer) {
  const buffer = arrayBuffer instanceof ArrayBuffer ? arrayBuffer : arrayBuffer.buffer;
  const bytes = new Uint8Array(buffer);

  if (bytes.length < 14) throw new Error('File is too small to be a MIDI file');
  const headerTag = String.fromCharCode(...bytes.subarray(0, 4));
  if (headerTag !== 'MThd') {
    throw new Error(`Not a Standard MIDI file (expected "MThd", found "${headerTag}")`);
  }

  const headerView = new DataView(buffer, 0, 14);
  const headerLength = headerView.getUint32(4);
  const formatType = headerView.getUint16(8);
  const trackCount = headerView.getUint16(10);
  const division = headerView.getUint16(12);

  // SMPTE division is legal but vanishingly rare in karaoke files; refuse it
  // clearly instead of computing wrong timings from a negative high byte.
  if (division & 0x8000) {
    throw new Error('SMPTE-timed MIDI files are not supported');
  }
  const ticksPerBeat = division;

  let offset = 8 + headerLength;

  // ── Pass 1: collect every track's raw chunks plus all tempo changes ──────
  const trackChunks = [];
  const tempoEvents = [];

  while (offset < bytes.length && trackChunks.length < trackCount) {
    if (offset + 8 > bytes.length) break;
    const tag = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const length = new DataView(buffer, offset + 4, 4).getUint32(0);
    const start = offset + 8;
    const end = start + length;

    if (tag === 'MTrk') {
      const trackBytes = bytes.subarray(start, Math.min(end, bytes.length));
      trackChunks.push(trackBytes);

      // Scan for tempo events (FF 51 03) with a light pass so the map is
      // complete before any event is converted to milliseconds.
      const view = new DataView(trackBytes.buffer, trackBytes.byteOffset, trackBytes.byteLength);
      let p = 0;
      let t = 0;
      let lastStatus = 0;
      while (p < view.byteLength) {
        const d = readVarLen(view, p);
        p += d.length;
        t += d.value;
        if (p >= view.byteLength) break;
        let s = view.getUint8(p);
        if (s & 0x80) {
          p += 1;
          lastStatus = s >= 0xf0 ? 0 : s;
        } else {
          s = lastStatus;
          if (!s) break;
        }
        const ty = s & 0xf0;
        if (ty === 0x90 || ty === 0x80 || ty === 0xa0 || ty === 0xb0 || ty === 0xe0) {
          p += 2;
        } else if (ty === 0xc0 || ty === 0xd0) {
          p += 1;
        } else if (s === 0xff) {
          const mt = view.getUint8(p);
          p += 1;
          const len = readVarLen(view, p);
          p += len.length;
          if (mt === 0x51 && len.value >= 3) {
            const usPerBeat =
              (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2);
            tempoEvents.push({ tick: t, usPerBeat });
          }
          p += len.value;
        } else if (s === 0xf0 || s === 0xf7) {
          const len = readVarLen(view, p);
          p += len.length + len.value;
        } else {
          break;
        }
      }
    }

    offset = end;
  }

  const tempoMap = buildTempoMap(tempoEvents, ticksPerBeat);

  // ── Pass 2: real parse of every track ────────────────────────────────────
  const tracks = [];
  let allLyrics = [];
  let totalTicks = 0;

  trackChunks.forEach((chunk, index) => {
    const { events, lyrics } = parseTrack(chunk, { ticksPerBeat, tempoMap });
    if (events.length) {
      const lastTick = events[events.length - 1].tick;
      totalTicks = Math.max(totalTicks, lastTick);
    }
    // A KAR lyric track is usually a single dedicated track; remember which.
    if (lyrics.length) {
      allLyrics = allLyrics.concat(
        lyrics.map((l) => ({ ...l, track: index + 1 }))
      );
    }
    tracks.push({
      index: index + 1,
      noteCount: events.filter((e) => e.type === 'noteOn').length,
      channels: [...new Set(events.filter((e) => e.channel).map((e) => e.channel))].sort((a, b) => a - b),
      trackName: events.find((e) => e.type === 'trackName')?.text || null,
      events,
    });
  });

  // ── Melody-track heuristic ───────────────────────────────────────────────
  // Videoke convention puts the lead melody on channel 4, but not every file
  // follows it. Pick the channel carrying the most note-on events in the
  // highest register, which is the melody in practice.
  const channelStats = new Map();
  tracks.forEach((track) => {
    track.events.forEach((e) => {
      if (e.type !== 'noteOn') return;
      const s = channelStats.get(e.channel) || { count: 0, sum: 0 };
      s.count += 1;
      s.sum += e.pitch;
      channelStats.set(e.channel, s);
    });
  });

  const melodyTrack =
    [...channelStats.entries()]
      .map(([channel, s]) => ({ channel, avg: s.sum / s.count, count: s.count }))
      .filter((c) => c.count >= 8 && c.channel !== 10) // 10 is percussion
      .sort((a, b) => b.avg - a.avg)[0]?.channel || 4;

  const lyricEvents = allLyrics.sort((a, b) => a.tick - b.tick);
  const lyricTrack = lyricEvents.length
    ? Math.min(...lyricEvents.map((l) => l.track))
    : null;

  const durationSec = totalTicks
    ? timelineMsFor(tempoMap, ticksPerBeat, totalTicks) / 1000
    : 0;

  const firstTempo = tempoEvents.sort((a, b) => a.tick - b.tick)[0];
  const keySig = tracks.flatMap((t) => t.events).find((e) => e.type === 'keySignature');
  const timeSig = tracks.flatMap((t) => t.events).find((e) => e.type === 'timeSignature');

  return {
    header: { formatType, trackCount, ticksPerBeat, headerLength },
    tracks,
    lyrics: lyricEvents,
    lyricLines: groupLyricsIntoLines(lyricEvents),
    melodyTrack,
    lyricTrack,
    durationSec,
    durationTicks: totalTicks,
    tempoBpm: firstTempo ? Math.round(60000000 / firstTempo.usPerBeat) : 120,
    tempoEvents,
    tempoMap,
    ticksPerBeat,
    hasLyrics: lyricEvents.length > 0,
    lyricLineCount: groupLyricsIntoLines(lyricEvents).length,
    timeSignature: timeSig ? `${timeSig.numerator}/${timeSig.denominator}` : '4/4',
    keySignature: keySig ? describeKey(keySig) : null,
    trackNames: tracks.map((t) => t.trackName).filter(Boolean),
  };
}

/**
 * KAR lyric streams carry one syllable per event, with `\r`/`\n` marking a new
 * display line and `/` marking a word break. Splitting on those gives the
 * renderer lines it can lay out, and per-syllable timings for the wipe.
 */
function groupLyricsIntoLines(lyricEvents) {
  const lines = [];
  let current = { words: [], startMs: null, endMs: null };

  const pushLine = () => {
    if (!current.words.length) return;
    lines.push({
      ...current,
      text: current.words.map((w) => w.text).join(' '),
    });
    current = { words: [], startMs: null, endMs: null };
  };

  for (const event of lyricEvents) {
    const raw = event.text;
    if (!raw) continue;

    // A line break ends the current display line.
    if (/[\r\n]/.test(raw)) {
      const before = raw.split(/[\r\n]/)[0];
      if (before) current.words.push({ text: before, ms: event.ms, syllables: splitSyllables(before, event) });
      pushLine();
      continue;
    }

    current.words.push({ text: raw, ms: event.ms, syllables: splitSyllables(raw, event) });
    if (current.startMs === null) current.startMs = event.ms;
    current.endMs = event.ms;
  }

  pushLine();

  // Fill in line start times now that every word is known.
  return lines.map((line) => ({
    ...line,
    startMs: line.words[0]?.ms ?? 0,
    endMs: line.words[line.words.length - 1]?.ms ?? 0,
  }));
}

/**
 * Splits a KAR word into syllables. KAR uses `/` inside a word (e.g. "to/ge/ther"),
 * and multi-character events on the same word arrive as separate events. Where
 * no markers exist the whole token is one syllable, which the renderer handles
 * by wiping the word evenly.
 */
function splitSyllables(text, event) {
  if (text.includes('/')) {
    return text
      .split('/')
      .filter(Boolean)
      .map((part) => ({ text: part, ms: event.ms }));
  }
  return [{ text, ms: event.ms }];
}

function describeKey({ sharps, minor }) {
  const majorKeys = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
  const minorKeys = ['Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m'];
  const index = Math.max(0, Math.min(14, sharps + 7));
  return minor ? minorKeys[index] : majorKeys[index];
}

/** Flattens the parsed note data into the shape the scheduler consumes. */
export function flattenNotes(parsed) {
  return parsed.tracks.flatMap((track) =>
    track.events
      .filter((e) => e.type === 'noteOn')
      .map((e) => ({
        ms: e.ms,
        channel: e.channel,
        pitch: e.pitch,
        velocity: e.velocity,
      }))
  );
}

export { timelineMsFor, buildTempoMap, noteName, decodeText };
export default parseMidi;
