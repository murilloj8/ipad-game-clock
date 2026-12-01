// Generates icons/icon-{180,192,512}.png and the iOS 1024 px app icon: red seven-segment "12" on black.
// Pure Node (zlib only), no image libraries needed. Run: npm run icons
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const W = 60, H = 104, T = 12, G = 1.8, SP = 16, SKEW = Math.tan((6 * Math.PI) / 180);
const DIGITS = { 1: 'bc', 2: 'abdeg' };

function hSeg(x1, x2, y) { const h = T / 2; return [[x1, y], [x1 + h, y - h], [x2 - h, y - h], [x2, y], [x2 - h, y + h], [x1 + h, y + h]]; }
function vSeg(x, y1, y2) { const h = T / 2; return [[x, y1], [x + h, y1 + h], [x + h, y2 - h], [x, y2], [x - h, y2 - h], [x - h, y1 + h]]; }
function segs(ox) {
  const L = ox + T / 2, R = ox + W - T / 2, top = T / 2, mid = H / 2, bot = H - T / 2;
  return {
    a: hSeg(L + G, R - G, top), g: hSeg(L + G, R - G, mid), d: hSeg(L + G, R - G, bot),
    f: vSeg(L, top + G, mid - G), b: vSeg(R, top + G, mid - G), e: vSeg(L, mid + G, bot - G), c: vSeg(R, mid + G, bot - G),
  };
}

// Build polygons for "12" in design units, with skew.
const polys = [];
['1', '2'].forEach((ch, i) => {
  const all = segs(i * (W + SP));
  for (const [name, pts] of Object.entries(all)) {
    polys.push({ on: DIGITS[ch].includes(name), pts: pts.map(([x, y]) => [x + (H - y) * SKEW, y]) });
  }
});
const designW = 2 * W + SP + H * SKEW, designH = H;

function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function render(size) {
  const scale = (size * 0.72) / designW;
  const ox = (size - designW * scale) / 2;
  const oy = (size - designH * scale) / 2;
  const SS = 4; // supersampling per axis
  const red = [255, 42, 31], ghost = [255, 42, 31].map((v) => v * 0.09);
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 3); // filter byte + RGB
    for (let px = 0; px < size; px++) {
      let on = 0, gh = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = (px + (sx + 0.5) / SS - ox) / scale;
        const y = (py + (sy + 0.5) / SS - oy) / scale;
        if (x < -2 || x > designW + 2 || y < -2 || y > designH + 2) continue;
        for (const p of polys) if (inside(p.pts, x, y)) { p.on ? on++ : gh++; break; }
      }
      const n = SS * SS;
      for (let c = 0; c < 3; c++) row[1 + px * 3 + c] = Math.round((red[c] * on + ghost[c] * gh) / n);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outputs = [
  ['icons/icon-180.png', 180],
  ['icons/icon-192.png', 192],
  ['icons/icon-512.png', 512],
  ['ios/GameClock/Assets.xcassets/AppIcon.appiconset/icon-1024.png', 1024],
];
for (const [file, size] of outputs) {
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  writeFileSync(file, render(size));
  console.log(file);
}
