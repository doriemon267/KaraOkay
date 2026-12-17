import { parseSoundFont } from './src/audio/soundfont.js';
import * as fs from 'fs';

const buf = fs.readFileSync('makesf2_out.sf2');
const bank = parseSoundFont(buf);
console.log('name:', bank.name);
console.log('sampleCount:', bank.sampleCount);
console.log('presets:', Object.keys(bank.presets));
const p0 = bank.presets[0];
console.log('preset 0 name:', p0.name);
console.log('zone count:', p0.zones.length);
if (p0.zones[0]) {
  const z = p0.zones[0];
  console.log('zone:', { keyLo: z.keyLo, keyHi: z.keyHi, velLo: z.velLo, velHi: z.velHi, rootKey: z.rootKey, loop: z.loop, sampleIndex: z.sampleIndex });
}
