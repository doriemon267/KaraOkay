/**
 * Karoake lyric stage — the syllable-wipe renderer.
 *
 * The wipe is the thing that makes a web karaoke app feel like a videoke
 * machine, so it gets its own component rather than living inside a page.
 *
 * How the timing works: the parser emits every lyric event with a millisecond
 * offset already resolved through the file's tempo map. The renderer holds the
 * current position, finds the active line, and paints each syllable by
 * interpolating between that syllable's timestamp and the next event's — which
 * is why a syllable read from a `.kar` with `/` markers wipes in step rather
 * than jumping.
 *
 * Positions come from the synthesiser's clock, not from a CSS animation, so a
 * paused song freezes mid-wipe and a seek lands on the right word.
 */
import { useMemo } from 'react';

import tokens from '../styles/tokens';

const WIPE = {
  sung: tokens.color.lyricSung,
  active: tokens.color.lyricActive,
  upcoming: tokens.color.lyricIdle,
};

export default function LyricStage({
  lines = [],
  positionMs = 0,
  durationMs = 0,
  offsetMs = 0,
  title = '',
  singerName = '',
  fontSize = null,
  align = 'center',
  showNext = true,
}) {
  const adjusted = positionMs - offsetMs;

  /**
   * Binary search for the active line. A long song has hundreds of lines and
   * this runs on every frame, so a linear scan would be the hot spot.
   */
  const activeIndex = useMemo(() => {
    if (!lines.length) return -1;
    let lo = 0;
    let hi = lines.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].startMs <= adjusted) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }, [lines, adjusted]);

  const active = activeIndex >= 0 ? lines[activeIndex] : null;
  const next = activeIndex + 1 < lines.length ? lines[activeIndex + 1] : null;
  const progress = durationMs ? Math.min(1, Math.max(0, adjusted / durationMs)) : 0;

  if (!lines.length) {
    return (
      <div style={containerStyle}>
        <div style={{ textAlign: 'center', color: tokens.color.textDim }}>
          <p style={{ fontSize: 20, marginBottom: 8 }}>
            {title || 'Instrumental'}
          </p>
          <p style={{ fontSize: 14 }}>
            This file has no lyric track — sing along with the melody guide.
          </p>
        </div>
        <ProgressBar progress={progress} />
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <Header title={title} singerName={singerName} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        {active ? (
          <WipeLine
            line={active}
            positionMs={adjusted}
            fontSize={fontSize}
            align={align}
            isActive
          />
        ) : (
          <p style={{ color: tokens.color.textDim, fontSize: 22, textAlign: align }}>
            {adjusted < (lines[0]?.startMs ?? 0) ? 'Ready…' : '♪'}
          </p>
        )}

        {showNext && next && (
          <p
            style={{
              marginTop: '1.2em',
              fontSize: '0.62em',
              color: tokens.color.upcoming,
              opacity: 0.75,
              textAlign: align,
            }}
          >
            {next.text}
          </p>
        )}
      </div>

      <ProgressBar progress={progress} />
    </div>
  );
}

/**
 * One lyric line with the wipe applied syllable by syllable.
 *
 * Each syllable is painted by interpolating its own span. A syllable with no
 * following event uses a fixed 260 ms so a trailing word still animates
 * instead of sticking fully-coloured the instant it appears.
 */
function WipeLine({ line, positionMs, fontSize, align, isActive }) {
  const syllables = useMemo(() => expandSyllables(line), [line]);

  return (
    <p
      style={{
        fontSize: fontSize || 'clamp(28px, 5.2vw, 84px)',
        lineHeight: tokens.stage.lineHeight,
        fontWeight: 800,
        letterSpacing: '-0.01em',
        textAlign: align,
        margin: 0,
        textShadow: isActive ? `0 0 24px ${tokens.color.primary}55` : 'none',
        transition: 'text-shadow 300ms ease',
      }}
    >
      {syllables.map((syl, i) => {
        const sungFraction = fractionSung(syl, positionMs);
        return (
          <span
            key={`${syl.text}-${i}`}
            style={{
              position: 'relative',
              display: 'inline-block',
              whiteSpace: 'pre',
            }}
          >
            {/* Dim base — the not-yet-sung colour, always visible. */}
            <span style={{ color: WIPE.upcoming }}>{syl.render}</span>

            {/* Bright overlay, clipped horizontally to the sung amount. This is
                what produces the sweep: a colour fill revealed left to right. */}
            {sungFraction > 0 && (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: `${sungFraction * 100}%`,
                  overflow: 'hidden',
                  color: sungFraction >= 1 ? WIPE.sung : WIPE.active,
                  whiteSpace: 'pre',
                }}
              >
                {syl.render}
              </span>
            )}
          </span>
        );
      })}
    </p>
  );
}

/**
 * A KAR word may carry explicit syllable timings or arrive as whole words. When
 * there are no inner timings, the word is split by character count so the wipe
 * still moves smoothly instead of snapping word-by-word — the compromise every
 * web karaoke player makes with files that lack syllable data.
 */
function expandSyllables(line) {
  const out = [];
  line.words.forEach((word, wordIndex) => {
    const isLast = wordIndex === line.words.length - 1;
    const nextMs = isLast ? null : line.words[wordIndex + 1].ms;
    const endMs = nextMs ?? (word.ms + 600);

    const parts = word.syllables?.length
      ? word.syllables.map((s) => s.text)
      : splitEvenly(word.text);

    const span = Math.max(80, endMs - word.ms);
    const per = span / Math.max(1, parts.length);

    parts.forEach((part, i) => {
      out.push({
        text: part,
        render: i === parts.length - 1 ? part : `${part}`,
        startMs: word.ms + per * i,
        endMs: word.ms + per * (i + 1),
        separator: i === parts.length - 1 && wordIndex < line.words.length - 1 ? ' ' : '',
      });
    });
  });

  // Trailing space between words has to live on the span itself, otherwise the
  // overlay's absolute positioning collapses the gap.
  return out.map((s) => ({ ...s, render: s.render + s.separator }));
}

/** Character-count split, used when the file has no syllable markers. */
function splitEvenly(text) {
  const clean = String(text || '');
  if (clean.length <= 3) return [clean];
  const chunks = [];
  let i = 0;
  while (i < clean.length) {
    const size = clean.length - i > 4 ? 3 : clean.length - i;
    chunks.push(clean.slice(i, i + size));
    i += size;
  }
  return chunks;
}

/** How much of this syllable has been sung, 0…1. */
function fractionSung(syllable, positionMs) {
  if (positionMs <= syllable.startMs) return 0;
  if (positionMs >= syllable.endMs) return 1;
  return (positionMs - syllable.startMs) / (syllable.endMs - syllable.startMs);
}

function Header({ title, singerName }) {
  if (!title && !singerName) return null;
  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        padding: '12px 20px',
        background: 'linear-gradient(180deg, rgba(0,0,0,0.7), transparent)',
        pointerEvents: 'none',
      }}
    >
      {title && <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{title}</p>}
      {singerName && (
        <p style={{ margin: 0, fontSize: 13, color: tokens.color.textMuted }}>{singerName}</p>
      )}
    </div>
  );
}

function ProgressBar({ progress }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 4,
        backgroundColor: 'rgba(255,255,255,0.12)',
      }}
    >
      <div
        style={{
          width: `${progress * 100}%`,
          height: '100%',
          backgroundColor: tokens.color.primary,
          transition: 'width 120ms linear',
        }}
      />
    </div>
  );
}

const containerStyle = {
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  minHeight: 320,
  aspectRatio: '16 / 9',
  padding: '48px 40px 24px',
  borderRadius: tokens.radius.lg,
  overflow: 'hidden',
  background: `
    radial-gradient(circle at 50% 30%, rgba(224,57,155,0.20), transparent 65%),
    linear-gradient(160deg, #12121f, #0b0b14)
  `,
  border: `1px solid ${tokens.color.border}`,
  boxSizing: 'border-box',
};

export { fractionSung, expandSyllables, splitEvenly };
