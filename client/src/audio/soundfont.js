/**
 * Minimal SoundFont 2 (SF2) RIFF parser for the local synth.
 *
 * Parses `LIST INFO` (bank name), `pdta` (preset/instrument/sample zone map
 * with key/velocity ranges, loop flag, root key), and locates `sdta` (raw
 * 16-bit PCM sample data offset). Deliberately NOT parsed: modulators, global
 * zones, SF3 Vorbis samples, non-16-bit formats — those banks fall back to the
 * engine's oscillator (useMidiSynth logs the fallback path).
 *
 * Every read bounds-checks against buffer length; a malformed bank throws a
 * descriptive error. Presets are keyed by MIDI program number (0–127).
 */

const SF2_TAG = 'RIFF';
const SF2_TYPE = 'sf2';

const readChunk = (view, offset) => {
  if (offset + 8 > view.byteLength) return null;
  const id = readString(view, offset, 4);
  const size = view.getUint32(offset + 4, true);
  if (offset + 8 + size > view.byteLength) return null;
  return { id, size, dataOffset: offset + 8, nextOffset: offset + 8 + size };
};

const readString = (view, offset, length) => {
  // view may not start at byte 0 of its underlying ArrayBuffer, so read from
  // the absolute position view.byteOffset + offset.
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, length);
  let str = '';
  for (let i = 0; i < length; i++) {
    const b = bytes[i];
    if (b === 0) break;
    str += String.fromCharCode(b);
  }
  return str;
};

const GEN = { instrument: 41, keyRange: 43, velRange: 44, sampleID: 53, sampleModes: 54, overridingRootKey: 58 };

export const parseSoundFont = (buffer) => {
  // Accept an ArrayBuffer, a Buffer, or any TypedArray view and read from the
  // exact byte range it spans.
  const u8 = new Uint8Array(buffer);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const byteLength = view.byteLength;

  if (byteLength < 12) throw new Error('SF2: file too small for a RIFF header');
  if (readString(view, 0, 4) !== SF2_TAG) throw new Error('SF2: missing RIFF tag');
  if (readString(view, 8, 4) !== SF2_TYPE) throw new Error('SF2: not an sf2 bank (missing "sf2" type)');

  let listInfo = null;
  let sdta = null;
  let pdta = null;

  let offset = 12;
  while (offset + 8 <= byteLength) {
    const chunk = readChunk(view, offset);
    if (!chunk) break;
    switch (chunk.id) {
      case 'LIST':
        if (readString(view, chunk.dataOffset, 4) === 'INFO') listInfo = chunk;
        break;
      case 'sdta':
        sdta = chunk;
        break;
      case 'pdta':
        pdta = chunk;
        break;
    }
    offset = chunk.nextOffset;
    if (chunk.size % 2) offset += 1;
  }

  if (!pdta) throw new Error('SF2: no pdta chunk — not a usable SoundFont bank');
  if (!sdta) throw new Error('SF2: no sdta chunk — no sample data');

  const name = listInfo ? readInfoName(view, listInfo) : 'Untitled bank';
  const pdtaStart = pdta.dataOffset;
  const pdtaEnd = pdta.dataOffset + pdta.size;

  // phdr: 38-byte preset headers, terminated by "EOP"
  const phdr = [];
  let o = pdtaStart;
  for (;;) {
    if (o + 38 > pdtaEnd) throw new Error('SF2: truncated phdr table');
    phdr.push(readPhdr(view, o));
    o += 38;
    if (phdr[phdr.length - 1].name === 'EOP') break;
  }
  const totalPbag = phdr[phdr.length - 1].bagNdx;

  // pbag: totalPbag 4-byte records
  const pbag = [];
  for (let i = 0; i < totalPbag; i++) {
    if (o + 4 > pdtaEnd) throw new Error('SF2: truncated pbag table');
    pbag.push({ genNdx: view.getUint16(o, true), modNdx: view.getUint16(o + 2, true) });
    o += 4;
  }

  // pgen: count = last pbag record's genNdx
  const pgenCount = pbag.length ? pbag[pbag.length - 1].genNdx : 0;
  const pgen = [];
  for (let i = 0; i < pgenCount; i++) {
    if (o + 4 > pdtaEnd) throw new Error('SF2: truncated pgen table');
    pgen.push({ genOper: view.getUint16(o, true), genAmount: view.getUint16(o + 2, true) });
    o += 4;
  }

  // inst: 22-byte instrument headers, terminated by "EOI"
  const inst = [];
  for (;;) {
    if (o + 22 > pdtaEnd) throw new Error('SF2: truncated inst table');
    inst.push(readInst(view, o));
    o += 22;
    if (inst[inst.length - 1].name === 'EOI') break;
  }
  const totalIbag = inst[inst.length - 1].bagNdx;

  // ibag: totalIbag 4-byte records
  const ibag = [];
  for (let i = 0; i < totalIbag; i++) {
    if (o + 4 > pdtaEnd) throw new Error('SF2: truncated ibag table');
    ibag.push({ genNdx: view.getUint16(o, true), modNdx: view.getUint16(o + 2, true) });
    o += 4;
  }

  // igen: count = last ibag record's genNdx
  const igenCount = ibag.length ? ibag[ibag.length - 1].genNdx : 0;
  const igen = [];
  for (let i = 0; i < igenCount; i++) {
    if (o + 4 > pdtaEnd) throw new Error('SF2: truncated igen table');
    igen.push({ genOper: view.getUint16(o, true), genAmount: view.getUint16(o + 2, true) });
    o += 4;
  }

  // shdr: 46-byte sample headers to end of pdta
  const shdr = [];
  while (o + 46 <= pdtaEnd) {
    shdr.push(readShdr(view, o));
    o += 46;
  }

  const presets = buildPresets(phdr, pbag, pgen, inst, ibag, igen, shdr);

  return { name, presets, sampleCount: shdr.length, sdtaOffset: sdta.dataOffset };
};

const readPhdr = (view, o) => ({
  name: readString(view, o, 20),
  bank: view.getUint16(o + 20, true),
  preset: view.getUint16(o + 22, true),
  bagNdx: view.getUint16(o + 24, true),
});

const readInst = (view, o) => ({
  name: readString(view, o, 20),
  bagNdx: view.getUint16(o + 20, true),
});

const readShdr = (view, o) => ({
  name: readString(view, o, 20),
  start: view.getUint32(o + 20, true),
  end: view.getUint32(o + 24, true),
  startLoop: view.getUint32(o + 28, true),
  endLoop: view.getUint32(o + 32, true),
  sampleRate: view.getUint32(o + 36, true),
  originalPitch: view.getUint8(o + 40),
  sampleType: view.getInt16(o + 44, true),
});

const readInfoName = (view, listInfo) => {
  const end = listInfo.dataOffset + listInfo.size - 4;
  let o = listInfo.dataOffset;
  while (o + 8 <= end) {
    const tag = readString(view, o, 4);
    const size = view.getUint32(o + 4, true);
    const dataOffset = o + 8;
    if (tag === 'INAM') return readString(view, dataOffset, size);
    o = dataOffset + size;
    if (size % 2) o += 1;
  }
  return 'Untitled bank';
};


const splitRange = (amount) => ({ lo: amount & 0xff, hi: (amount >> 8) & 0xff });

const zoneGens = (pgen, genNdx, nextGenNdx) => {
  const gens = {};
  for (let i = genNdx; i < nextGenNdx; i++) {
    const g = pgen[i];
    gens[g.genOper] = g.genAmount;
  }
  return gens;
};

const buildPresets = (phdr, pbag, pgen, inst, ibag, igen, shdr) => {
  const presets = {};

  for (let pi = 0; pi < phdr.length - 1; pi++) {
    const preset = phdr[pi];
    const program = preset.preset;
    const zones = [];

    const bagStart = preset.bagNdx;
    const bagEnd = phdr[pi + 1].bagNdx;

    for (let bi = bagStart; bi < bagEnd; bi++) {
      const bag = pbag[bi];
      const nextBag = pbag[bi + 1];
      const genEnd = nextBag ? nextBag.genNdx : pgen.length;
      const gens = zoneGens(pgen, bag.genNdx, genEnd);

      const instIndex = gens[GEN.instrument] !== undefined ? gens[GEN.instrument] : -1;

      if (instIndex >= 0 && instIndex < inst.length - 1) {
        const instrument = inst[instIndex];
        const ibagStart = instrument.bagNdx;
        const ibagEnd = inst[instIndex + 1].bagNdx;

        for (let ii = ibagStart; ii < ibagEnd; ii++) {
          const ib = ibag[ii];
          const nextIb = ibag[ii + 1];
          const igenEnd = nextIb ? nextIb.genNdx : igen.length;
          const igens = zoneGens(igen, ib.genNdx, igenEnd);

          const sampleIndex = igens[GEN.sampleID] !== undefined ? igens[GEN.sampleID] : -1;
          if (sampleIndex < 0 || sampleIndex >= shdr.length) continue;

          // SF2 default when a range generator is absent is the full range.
          const range = igens[GEN.keyRange] !== undefined
            ? splitRange(igens[GEN.keyRange])
            : { lo: 0, hi: 127 };
          const velRange = igens[GEN.velRange] !== undefined
            ? splitRange(igens[GEN.velRange])
            : { lo: 0, hi: 127 };
          const sample = shdr[sampleIndex];

          const loop = (igens[GEN.sampleModes] !== undefined ? igens[GEN.sampleModes] : 0) & 1;
          const rootKey =
            igens[GEN.overridingRootKey] !== undefined
              ? ((igens[GEN.overridingRootKey] + 256) & 0xff)
              : sample.originalPitch;

          zones.push({
            keyLo: range.lo,
            keyHi: range.hi,
            velLo: velRange.lo,
            velHi: velRange.hi,
            sampleIndex,
            rootKey,
            loop: Boolean(loop),
            loopStart: sample.startLoop,
            loopEnd: sample.endLoop,
            sample,
          });
        }
      } else {
        const sampleIndex = gens[GEN.sampleID] !== undefined ? gens[GEN.sampleID] : -1;
        if (sampleIndex >= 0 && sampleIndex < shdr.length) {
          const sample = shdr[sampleIndex];
          zones.push({
            keyLo: 0,
            keyHi: 127,
            velLo: 0,
            velHi: 127,
            sampleIndex,
            rootKey: sample.originalPitch,
            loop: false,
            loopStart: sample.startLoop,
            loopEnd: sample.endLoop,
            sample,
          });
        }
      }
    }

    presets[program] = { name: preset.name, zones };
  }

  return presets;
};
