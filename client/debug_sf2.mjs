import * as fs from 'fs';
const buf = fs.readFileSync('makesf2_out.sf2');
const u8 = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
const readString = (o, l) => { const b = new Uint8Array(view.buffer, view.byteOffset + o, l); let s=''; for(let i=0;i<l;i++){ const c=b[i]; if(c===0) break; s+=String.fromCharCode(c);} return s; };
const readChunk = (o) => { if (o+8 > view.byteLength) return null; const id = readString(o,4); const size = view.getUint32(o+4,true); return {id,size, dataOffset:o+8, next:o+8+size, total: o+8+size + (size%2)}; };
let off = 12;
let listInfo=null, sdta=null, pdta=null;
while (off+8 <= view.byteLength) {
  const c = readChunk(off);
  if (c.id==='LIST' && readString(c.dataOffset,4)==='INFO') listInfo=c;
  if (c.id==='sdta') sdta=c;
  if (c.id==='pdta') pdta=c;
  off = c.total;
}
console.log('listInfo', listInfo?listInfo.dataOffset:null, 'sdta', sdta?sdta.dataOffset:null, 'pdta', pdta?pdta.dataOffset:null);

const pdtaStart = pdta.dataOffset;
const pdtaEnd = pdta.dataOffset + pdta.size;
console.log('pdtaStart', pdtaStart, 'pdtaEnd', pdtaEnd, 'fileLen', view.byteLength);
// phdr
let o = pdtaStart;
console.log('first phdr name:', JSON.stringify(readString(o,20)), 'o+38<=pdtaEnd?', o+38 <= pdtaEnd);


