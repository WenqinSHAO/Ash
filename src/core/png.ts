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

// Preserve pixel colours when fitting a voxel preview. Measurements use the
// source, since a thin feature can disappear at a smaller resolution.
export function fitPreview(image:Image,limit:number):Image {
  const {width,height,pixels}=image;
  const ratio=Math.max(width,height)/limit;
  if(ratio<=1)return image;
  const out=makeImage(Math.max(1,Math.round(width/ratio)),Math.max(1,Math.round(height/ratio)));
  for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++) {
    const sx=Math.floor((x+.5)*width/out.width),sy=Math.floor((y+.5)*height/out.height);
    out.pixels[y*out.width+x]=pixels[sy*width+sx];
  }
  return out;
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

// Bounded decoding for colour measurements on ordinary RGB(A) PNG plans.
// Other formats remain viewable in Studio and never enter this decoder.
export function readPlanPixels(bytes:Buffer) {
  if(bytes.length<33 || bytes.toString("hex",0,8)!=="89504e470d0a1a0a" || bytes.toString("ascii",12,16)!=="IHDR" ||
      bytes[24]!==8 || ![2,6].includes(bytes[25]) || bytes[26] || bytes[27] || bytes[28])
    throw Error("Pixel fitting requires an 8-bit non-interlaced RGB or RGBA PNG.");
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
  if(!width || !height || width>8192 || height>8192 || width*height>8_000_000) throw Error("Image too large for pixel fitting.");
  const chunks:Buffer[]=[];
  for(let offset=8;offset+12<=bytes.length;) {
    const end=offset+8+bytes.readUInt32BE(offset),type=bytes.toString("ascii",offset+4,offset+8);
    if(end+4>bytes.length || crc32(bytes.subarray(offset+4,end))!==bytes.readUInt32BE(end)) throw Error("Corrupt PNG.");
    if(type==="IDAT") chunks.push(bytes.subarray(offset+8,end));
    if(type==="IEND") break;
    if(chunks.length>8192) throw Error("Too many PNG chunks.");
    offset=end+4;
  }
  const channels=bytes[25]===6?4:3,stride=width*channels+1;
  const raw=zlib.inflateSync(Buffer.concat(chunks),{maxOutputLength:height*stride});
  if(raw.length!==height*stride) throw Error("Invalid PNG size.");
  const data=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++) {
    const filter=raw[y*stride];
    if(filter>4) throw Error("Invalid PNG filter.");
    for(let x=0;x<width*channels;x++) {
      const i=y*stride+1+x;
      const a=x>=channels?raw[i-channels]:0,b=y?raw[i-stride]:0,c=y && x>=channels?raw[i-stride-channels]:0;
      const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
      const prediction=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:
        pa<=pb && pa<=pc?a:pb<=pc?b:c;
      const dst=(y*width+Math.floor(x/channels))*4;
      raw[i]+=prediction;
      data[dst+x%channels]=raw[i];
      if(channels===3)data[dst+3]=255;
    }
  }
  return {width,height,data};
}
