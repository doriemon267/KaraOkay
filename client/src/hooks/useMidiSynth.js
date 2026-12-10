/**
 * Phase 4 hook: will own the Web Audio + SoundFont synthesizer for a .mid/.kar
 * song (load bank → parse → schedule notes → lyric wipe clock).
 *
 * Phase 1 exposes the intended shape so the stage components can be written
 * against it now and the engine dropped in without touching the UI.
 */
export default function useMidiSynth({ midiUrl, soundfontUrl, melodyTrack = 4 } = {}) {
  const unavailable = {
    ready: false,
    playing: false,
    error: 'MIDI synthesizer arrives in Phase 4',
    durationSec: 0,
    positionSec: 0,
  };

  const controls = {
    play: () => {},
    pause: () => {},
    resume: () => {},
    seek: () => {},
    setTranspose: () => {},
    setTempo: () => {},
    setMelodyGuide: () => {},
    setTrackMuted: () => {},
    setVolume: () => {},
  };

  // Phase 4 loads here:
  //   const ctx = new AudioContext();
  //   const synth = new Synthesizer(soundfontBuffer, ctx, { enableSF3Compression: true });
  //   const seq = new Sequencer(synth);
  //   seq.loadNewSongList([{ binary: midiArrayBuffer, fileName }]);
  //   seq.play();
  void midiUrl;
  void soundfontUrl;
  void melodyTrack;

  return { ...unavailable, ...controls };
}
