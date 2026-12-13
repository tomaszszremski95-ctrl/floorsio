// Generuje ikony PNG wersji web (192, 512) z tego samego rysunku co ikona Androida (jodełka francuska).
// Bez zewnętrznych bibliotek: wielokąty + supersampling, kodowanie PNG przez zlib.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [0xe0, 0x74, 0x2b], FG = [255, 255, 255];
// wielokąty w układzie 108×108 – trzy rzędy jodełki, każdy z dwóch klepek
const polys = [];
for (const y0 of [30, 42, 54]) {
  polys.push([[33, y0 + 14], [53.2, y0 + 0.53], [53.2, y0 + 8.53], [33, y0 + 22]]);
  polys.push([[54.8, y0 + 0.53], [75, y0 + 14], [75, y0 + 22], [54.8, y0 + 8.53]]);
}
const inside = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const S = 4; // supersampling
  const k = size / 108;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const px = (x + (sx + 0.5) / S) / k, py = (y + (sy + 0.5) / S) / k;
        if (polys.some((p) => inside(px, py, p))) hit++;
      }
      const t = hit / (S * S);
      const o = y * (size * 3 + 1) + 1 + x * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(BG[i] * (1 - t) + FG[i] * t);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const out = process.argv[2] || 'src/web';
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/icon-192.png`, png(192));
writeFileSync(`${out}/icon-512.png`, png(512));
console.log('OK: ikony PNG');
