import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICONS_DIR = path.resolve('public/icons');
const SIZES = [16, 32, 48, 96, 128];

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function roundedRectSDF(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - hw + r;
  const dy = Math.abs(py - cy) - hh + r;
  const outer = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inner = Math.min(Math.max(dx, dy), 0);
  return outer + inner - r;
}

function blend(dst, r, g, b, a) {
  const inv = 1 - a;
  dst[0] = Math.round(r * a + dst[0] * inv);
  dst[1] = Math.round(g * a + dst[1] * inv);
  dst[2] = Math.round(b * a + dst[2] * inv);
  dst[3] = Math.round(Math.min(255, a * 255 + dst[3] * inv));
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const aa = 1.25 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const px = [0, 0, 0, 0];

      // Outer rounded squircle badge
      const bgD = roundedRectSDF(u, v, 0.5, 0.5, 0.45, 0.45, 0.21);
      const bgAlpha = 1 - smoothstep(-aa, aa, bgD);
      if (bgAlpha > 0) {
        const diag = clamp((u * 0.65 + v * 0.55) - 0.1);
        const r = Math.round(14 + diag * 12);
        const g = Math.round(25 + diag * 16);
        const b = Math.round(40 + diag * 22);
        blend(px, r, g, b, bgAlpha);

        // Subtle inner rim highlight (Zen teal -> Steam blue)
        const rim = 1 - smoothstep(0.0, 0.045, Math.abs(bgD + 0.025));
        if (rim > 0) {
          const t = clamp(u);
          blend(
            px,
            94 * (1 - t) + 102 * t,
            234 * (1 - t) + 192 * t,
            212 * (1 - t) + 244 * t,
            rim * bgAlpha * 0.72,
          );
        }
      }

      // 2x2 inventory grid motif in center with glowing bottom-right diamond accent
      const cells = [
        { cx: 0.355, cy: 0.355, color: [102, 192, 244], accent: false },
        { cx: 0.645, cy: 0.355, color: [94, 234, 212], accent: false },
        { cx: 0.355, cy: 0.645, color: [148, 212, 255], accent: false },
        { cx: 0.645, cy: 0.645, color: [94, 234, 212], accent: true },
      ];

      for (const cell of cells) {
        const d = roundedRectSDF(u, v, cell.cx, cell.cy, 0.115, 0.115, 0.04);
        const a = 1 - smoothstep(-aa, aa, d);
        if (a > 0) {
          if (cell.accent) {
            // Solid bright Zen accent tile with crisp value highlight
            const grad = clamp((u - cell.cx + 0.115) / 0.23);
            blend(
              px,
              Math.round(56 + grad * 38),
              Math.round(189 + grad * 45),
              Math.round(248 - grad * 36),
              a * 0.96,
            );
            // Tiny white diamond spark inside bottom-right cell
            const dx = Math.abs(u - cell.cx);
            const dy = Math.abs(v - cell.cy);
            const diamond = dx + dy - 0.055;
            const da = 1 - smoothstep(-aa, aa, diamond);
            if (da > 0) {
              blend(px, 12, 24, 38, da * 0.9);
            }
          } else {
            // Translucent dark-glass tile with bright border
            blend(px, cell.color[0], cell.color[1], cell.color[2], a * 0.22);
            const stroke = 1 - smoothstep(0.0, 0.022, Math.abs(d + 0.01));
            blend(px, cell.color[0], cell.color[1], cell.color[2], stroke * 0.95);
          }
        }
      }

      const idx = (y * size + x) * 4;
      rgba[idx] = px[0];
      rgba[idx + 1] = px[1];
      rgba[idx + 2] = px[2];
      rgba[idx + 3] = px[3];
    }
  }

  return encodePNG(size, size, rgba);
}

const SVG_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0e1928"/>
      <stop offset="100%" stop-color="#1a293e"/>
    </linearGradient>
    <linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#5eead4"/>
      <stop offset="100%" stop-color="#66c0f4"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#5eead4"/>
    </linearGradient>
  </defs>
  <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#bg)" stroke="url(#rim)" stroke-width="4"/>
  <rect x="30" y="30" width="30" height="30" rx="7" fill="#66c0f4" fill-opacity="0.22" stroke="#66c0f4" stroke-width="3"/>
  <rect x="68" y="30" width="30" height="30" rx="7" fill="#5eead4" fill-opacity="0.22" stroke="#5eead4" stroke-width="3"/>
  <rect x="30" y="68" width="30" height="30" rx="7" fill="#94d4ff" fill-opacity="0.22" stroke="#94d4ff" stroke-width="3"/>
  <rect x="68" y="68" width="30" height="30" rx="7" fill="url(#accent)"/>
  <polygon points="83,75 91,83 83,91 75,83" fill="#0c1826"/>
</svg>
`;

fs.mkdirSync(ICONS_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = path.join(ICONS_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${png.length} bytes)`);
}
fs.writeFileSync(path.join(ICONS_DIR, 'icon.svg'), SVG_ICON, 'utf8');
console.log(`Generated ${path.join(ICONS_DIR, 'icon.svg')}`);
