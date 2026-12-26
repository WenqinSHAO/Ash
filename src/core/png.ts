// Minimal PNG encoder (RGBA 8-bit) and image helpers. No external dependencies.

import zlib from "node:zlib";
import { alpha, blue, green, parseColor, red, type PackedColor } from "./color.ts";

export interface Image {
  width: number;
  height: number;
  /** Packed colours; 0 is transparent. */
  pixels: Uint32Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// Attach an uncompressed UTF-8 iTXt chunk after IHDR in an Ash-encoded PNG.
// Keep the original frame data, including its alpha channel, byte-for-byte.
export function withCameraMetadata(png: Uint8Array, settings: unknown): Buffer {
  const text = Buffer.from("Ash\0\0\0\0\0" + JSON.stringify(settings), "utf8");
  return Buffer.concat([png.subarray(0, 33), chunk("iTXt", text), png.subarray(33)]);
}

export function makeImage(width: number, height: number, fill: PackedColor = 0): Image {
  const pixels = new Uint32Array(width * height);
  if (fill !== 0) pixels.fill(fill);
  return { width, height, pixels };
}

/** Encode an image as PNG. Transparent pixels take the optional backdrop colour. */
export function encodePng(image: Image, backdrop?: PackedColor): Buffer {
  const { width, height, pixels } = image;
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const c = pixels[y * width + x];
      const o = row + 1 + x * 4;
      if (c === 0) {
        if (backdrop !== undefined) {
          raw[o] = red(backdrop);
          raw[o + 1] = green(backdrop);
          raw[o + 2] = blue(backdrop);
          raw[o + 3] = 255;
        }
      } else {
        raw[o] = red(c);
        raw[o + 1] = green(c);
        raw[o + 2] = blue(c);
        raw[o + 3] = alpha(c);
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export interface SheetOptions {
  columns: number;
  gap?: number;
  padding?: number;
  background?: string | number;
  tileWidth?: number;
  tileHeight?: number;
}

/** Lay images out on a grid with a solid background, centred in equal tiles. */
export function composeSheet(images: Image[], opts: SheetOptions): Image {
  if (images.length === 0) throw new Error("composeSheet: no images");
  const cols = Math.max(1, Math.floor(opts.columns));
  const rows = Math.ceil(images.length / cols);
  const gap = opts.gap ?? 8;
  const padding = opts.padding ?? 8;
  const tileW =
    opts.tileWidth ?? images.reduce((m, img) => Math.max(m, img.width), 0);
  const tileH =
    opts.tileHeight ?? images.reduce((m, img) => Math.max(m, img.height), 0);
  const width = padding * 2 + cols * tileW + (cols - 1) * gap;
  const height = padding * 2 + rows * tileH + (rows - 1) * gap;
  const background = parseColor(opts.background ?? "#23252b");
  const sheet = makeImage(width, height, background === 0 ? 0xffffffff : background);
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = padding + col * (tileW + gap) + Math.floor((tileW - img.width) / 2);
    const oy = padding + row * (tileH + gap) + Math.floor((tileH - img.height) / 2);
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const c = img.pixels[y * img.width + x];
        if (c === 0) continue;
        const sx = ox + x;
        const sy = oy + y;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        sheet.pixels[sy * width + sx] = c;
      }
    }
  }
  return sheet;
}
