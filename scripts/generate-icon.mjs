import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve(import.meta.dirname, '..', 'build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function roundedRectDist(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

function waveDist(u, v) {
  // Normalized Flowline wave: x from 0.25..0.75, y = 0.5 + 0.125 * cos(2*pi*(u-0.5))
  const samples = 48;
  let minD = 99;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const wx = 0.24 + t * 0.52;
    const wy = 0.5 + 0.13 * Math.cos(Math.PI * 2 * t);
    const d = Math.hypot(u - wx, v - wy);
    if (d < minD) minD = d;
  }
  return minD;
}

function renderPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const half = size * 0.46;
  const radius = size * 0.22;
  const strokeRadius = 0.048;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const px = x + 0.5;
      const py = y + 0.5;
      const dBox = roundedRectDist(px, py, cx, cy, half, half, radius);
      const aa = Math.max(0, Math.min(1, 0.7 - dBox));
      if (aa <= 0) continue;

      const u = px / size;
      const v = py / size;
      // Subtle emerald gradient from #34D399 top-left to #059669 bottom-right
      const gT = Math.max(0, Math.min(1, (u + v) * 0.5));
      let r = Math.round(52 * (1 - gT) + 5 * gT);
      let g = Math.round(211 * (1 - gT) + 150 * gT);
      let b = Math.round(153 * (1 - gT) + 105 * gT);

      // Dark stroke wave (#04150E)
      const dWave = waveDist(u, v);
      const waveBlend = Math.max(0, Math.min(1, (strokeRadius - dWave) * size * 0.9 + 0.5));
      if (waveBlend > 0) {
        r = Math.round(r * (1 - waveBlend) + 4 * waveBlend);
        g = Math.round(g * (1 - waveBlend) + 21 * waveBlend);
        b = Math.round(b * (1 - waveBlend) + 14 * waveBlend);
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = Math.round(aa * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

function buildIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;
  for (let i = 0; i < count; i++) {
    const { size, buf } = pngBuffers[i];
    const base = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, base);
    dir.writeUInt8(size >= 256 ? 0 : size, base + 1);
    dir.writeUInt8(0, base + 2);
    dir.writeUInt8(0, base + 3);
    dir.writeUInt16LE(1, base + 4);
    dir.writeUInt16LE(32, base + 6);
    dir.writeUInt32LE(buf.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += buf.length;
  }
  return Buffer.concat([header, dir, ...pngBuffers.map((p) => p.buf)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const rendered = sizes.map((size) => ({ size, buf: renderPng(size) }));
const iconPng = rendered[rendered.length - 1].buf;
const iconIco = buildIco(rendered);

fs.writeFileSync(path.join(BUILD_DIR, 'icon.png'), iconPng);
fs.writeFileSync(path.join(BUILD_DIR, 'icon.ico'), iconIco);
console.log(`Generated build/icon.png (${iconPng.length} bytes) and build/icon.ico (${iconIco.length} bytes)`);
