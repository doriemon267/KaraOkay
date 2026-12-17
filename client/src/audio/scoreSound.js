/**
 * End-of-song score jingle, synthesized with the Web Audio API so there is no
 * audio asset to ship or cache. Higher scores get more (and higher) notes.
 *
 * Browsers block audio until the page has received a user gesture, so the
 * context is created lazily and `unlockScoreAudio()` resumes it on the first
 * tap/keypress. If it is still suspended when a score arrives, the jingle is
 * skipped silently rather than throwing.
 */
let ctx = null;

const getCtx = () => {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  return ctx;
};

/** Resume the audio context on the first gesture so the jingle can play. */
export const unlockScoreAudio = () => {
  if (typeof window === 'undefined') return () => {};
  const unlock = () => {
    getCtx()?.resume?.().catch(() => {});
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
};

export const playScoreSound = async (score = 70) => {
  const audio = getCtx();
  if (!audio) return;

  try {
    if (audio.state === 'suspended') await audio.resume();
  } catch {
    return;
  }
  if (audio.state !== 'running') return;

  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const notes =
    value >= 85
      ? [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6 — celebratory
      : value >= 70
        ? [523.25, 659.25, 783.99] // C5 E5 G5
        : [392, 523.25]; // G4 C5 — friendly, not sad

  const now = audio.currentTime;
  notes.forEach((freq, i) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const start = now + i * 0.12;

    osc.type = 'triangle';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);

    osc.connect(gain).connect(audio.destination);
    osc.start(start);
    osc.stop(start + 0.4);
  });
};
