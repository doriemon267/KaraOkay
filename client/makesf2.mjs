import * as fs from 'fs';
const writeString = (buf, off, str) => { for (let i = 0; i < str.length; i++) buf[off + i] = str.charCodeAt(i); };
const w16 = (buf, off, v) => { buf[off] = v & 0xff; buf[off + 1] = (v >> 8) & 0xff; };
const w32 = (buf, off, v) => { for (let i = 0; i < 4; i++) buf[off + i] = (v >> (i * 8)) & 0xff; };

const sample = new Int16Array(100);
for (let i = 0; i < 100; i++) sample[i] = Math.round(Math.sin(i / 10) * 8000);
const smpl = new Uint8Array(sample.buffer);

const sdtaBody = new Uint8Array(8 + smpl.length);
writeString(sdtaBody, 0, 'smpl'); w32(sdtaBody, 4, smpl.length); sdtaBody.set(smpl, 8);

const shdr = new Uint8Array(46);
writeString(shdr, 0, 'samp01');
w32(shdr, 20, 0); w32(shdr, 24, 100); w32(shdr, 28, 0); w32(shdr, 32, 99);
w32(shdr, 36, 44100);
shdr[40] = 60; shdr[41] = 0; w16(shdr, 42, 0); w16(shdr, 44, 1);

const igen = new Uint8Array(4); w16(igen, 0, 53); w16(igen, 2, 0);
const ibag = new Uint8Array(8);
w16(ibag, 0, 0); w16(ibag, 2, 0);
w16(ibag, 4, 1); w16(ibag, 6, 0);

const instReal = new Uint8Array(22); writeString(instReal, 0, 'Piano'); w16(instReal, 20, 0);
const instEOI = new Uint8Array(22); writeString(instEOI, 0, 'EOI'); w16(instEOI, 20, 2);

const pgen = new Uint8Array(4); w16(pgen, 0, 41); w16(pgen, 2, 0);
const pbag = new Uint8Array(8);
w16(pbag, 0, 0); w16(pbag, 2, 0);
w16(pbag, 4, 1); w16(pbag, 6, 0);

const phdr1 = new Uint8Array(38); writeString(phdr1, 0, 'GM Piano'); w16(phdr1, 20, 0); w16(phdr1, 22, 0); w16(phdr1, 24, 0);
const phdrEOP = new Uint8Array(38); writeString(phdrEOP, 0, 'EOP'); w16(phdrEOP, 24, 2);

const pdtaBody = Buffer.concat([Buffer.from(phdr1), Buffer.from(phdrEOP), Buffer.from(pbag), Buffer.from(pgen), Buffer.from(instReal), Buffer.from(instEOI), Buffer.from(ibag), Buffer.from(igen), Buffer.from(shdr)]);

const bankName = 'TestBankXX'; // even length keeps LIST chunk size even (no pad byte needed)
const iname = new Uint8Array(4 + 4 + bankName.length); writeString(iname, 0, 'INAM'); w32(iname, 4, bankName.length); writeString(iname, 8, bankName);
const infoBody = Buffer.concat([Buffer.alloc(4), Buffer.from(iname)]);
const listChunk = Buffer.concat([Buffer.from('LIST'), Buffer.alloc(4), Buffer.from('INFO'), infoBody]);
w32(listChunk, 4, 4 + infoBody.byteLength);

const sf2 = Buffer.concat([
  Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('sf2\0'),
  listChunk,
  Buffer.from('sdta'), Buffer.alloc(4), Buffer.from(sdtaBody),
  Buffer.from('pdta'), Buffer.alloc(4), pdtaBody,
]);

const sdtaOff = 12 + listChunk.byteLength;
w32(sf2, sdtaOff + 4, sdtaBody.byteLength);
const pdtaOff = sdtaOff + 8 + sdtaBody.byteLength;
w32(sf2, pdtaOff + 4, pdtaBody.byteLength);
w32(sf2, 4, sf2.byteLength - 8);

fs.writeFileSync('makesf2_out.sf2', sf2);
console.log('wrote', sf2.byteLength, 'bytes');
