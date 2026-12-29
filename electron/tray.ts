import zlib from 'node:zlib';
import { nativeImage } from 'electron';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function createStatusTrayIcon(hexColor: string): Electron.NativeImage {
  const size = 16;
  const [r, g, b] = hexToRgb(hexColor);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dist = Math.hypot(x - cx, y - cy);

      if (dist <= 5.2) {
        const shine = dist < 2.2 ? 32 : 0;
        raw[idx] = Math.min(255, r + shine);
        raw[idx + 1] = Math.min(255, g + shine);
        raw[idx + 2] = Math.min(255, b + shine);
        raw[idx + 3] = 255;
      } else if (dist <= 6.8) {
        const alpha = dist <= 6.1 ? 255 : Math.max(0, Math.round(((6.8 - dist) / 0.7) * 255));
        raw[idx] = 15;
        raw[idx + 1] = 19;
        raw[idx + 2] = 21;
        raw[idx + 3] = alpha;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw);
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(png);
}

export function statusColor(status: 'focus' | 'break' | 'meeting' | 'distracted' | 'idle' | 'neutral'): string {
  switch (status) {
    case 'focus':
      return '#10B981';
    case 'break':
      return '#86EFAC';
    case 'meeting':
      return '#FBBF24';
    case 'distracted':
      return '#F87171';
    case 'idle':
      return '#64748B';
    default:
      return '#8A99A0';
  }
}
