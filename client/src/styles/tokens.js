/*
 * KaraoQueue design tokens — a dark "videoke stage" palette.
 *
 * The stage is dark so bright lyric text reads from across a room, and the
 * accents come from neon signage: magenta key light, cyan rim light.
 */
const tokens = {
  color: {
    bg: '#0b0b14',
    bgElevated: '#12121f',
    surface: '#181829',
    surfaceHover: '#22223a',
    border: '#2a2a44',

    primary: '#e0399b', // neon magenta
    primaryDark: '#a81f70',
    secondary: '#22d3ee', // neon cyan
    accent: '#f5c518', // videoke gold

    lyricIdle: '#8a8ab0',
    lyricActive: '#ffffff',
    lyricSung: '#e0399b',

    upcoming: '#22d3ee',
    playing: '#4ade80',
    danger: '#f2555a',
    warning: '#fbbf24',

    text: '#f4f4ff',
    textMuted: '#9a9ac0',
    textDim: '#6a6a90',
  },

  // The wipe engine measures syllables against the stage width, not the viewport.
  stage: {
    lyricFontSize: 'clamp(28px, 5.2vw, 84px)',
    lyricLineHeight: 1.25,
    bannerHeight: '88px',
  },

  motion: {
    wipeMs: 220, // per-syllable colour transition
    lyricCutMs: 180,
    reactionFloatMs: 3200,
    queueReorderMs: 260,
  },

  radius: {
    sm: 6,
    md: 12,
    lg: 20,
    pill: 999,
  },

  shadow: {
    glow: '0 0 32px rgba(224, 57, 155, 0.35)',
    glowCyan: '0 0 28px rgba(34, 211, 238, 0.35)',
    card: '0 8px 28px rgba(0, 0, 0, 0.45)',
  },
};

export default tokens;
