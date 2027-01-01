// Called only in the read-only import sandbox. Stdout is a binary pipe.
import {statSync, readFileSync, realpathSync} from "node:fs";
import {resolve} from "node:path";
import {spawnSync} from "node:child_process";
import {encodePng,fitPreview,readPlanPixels} from "../core/png.ts";
import {runScript} from "../dsl/sandbox.ts";

// Optional decoder for other static formats. Keep it inside this read-only
// sandbox, with isolated Python imports and no project path in the arguments.
function preview(source) {
  let decoded;
  if(source.toString("hex",0,8)==="89504e470d0a1a0a" && source[24]===8 &&
     [2,6].includes(source[25]) && !source[28]){
    decoded=readPlanPixels(source);
  }else{
    const converted=spawnSync("/usr/bin/python3",["-I","-c",`
import io, sys
from PIL import Image, ImageOps
im = Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=["PNG", "JPEG", "WEBP"])
if max(im.size)>8192 or im.width*im.height>8000000 or getattr(im,"is_animated",False):
    sys.exit(2)
ImageOps.exif_transpose(im).convert("RGBA").save(sys.stdout.buffer,format="PNG")
`],{input:source,maxBuffer:34*1024*1024,timeout:10000});
    if(converted.status!==0)throw Error("Use a non-interlaced 8-bit RGB or RGBA PNG up to 8 MP and 8192 per side. Other static PNG, JPEG or WebP previews need Pillow.");
    decoded=readPlanPixels(converted.stdout);
  }
  const {width,height,data}=decoded;
  const original={width,height,pixels:new Uint32Array(data.buffer,data.byteOffset,width*height)};
  let png=encodePng(fitPreview(original,1024));
  // 700² RGBA plus filter bytes and zlib overhead always fits 2 MiB.
  if(png.length>2097152)png=encodePng(fitPreview(original,700));
  const header=Buffer.alloc(8);
  header.writeUInt32BE(width,0);
  header.writeUInt32BE(height,4);
  process.stdout.write(header);
  process.stdout.write(png);
}

try {
  const options=JSON.parse(process.argv[3]);
  const path=realpathSync(resolve("/work",process.argv[2]));
  if(!path.startsWith("/work/"))throw Error("Expected a file in /work.");
  const stat=statSync(path);
  const maxBytes=options==="png"?8*1024*1024:options?65536:262144;
  if(!stat.isFile())throw Error("Choose a regular file in /work.");
  if(stat.size>maxBytes)throw Error(options==="png" ? "Crop or resize the source to 8 MiB or less." : "File exceeds "+maxBytes+" bytes.");
  const source=readFileSync(path);
  if(options==="png") {
    preview(source);
  } else if(options) {
    const obj=runScript(source.toString(),options);
    const header=Buffer.alloc(16);
    [obj.w,obj.d,obj.h,source.length].forEach((value,i)=>header.writeUInt32LE(value,4*i));
    process.stdout.write(header);
    process.stdout.write(source);
    process.stdout.write(Buffer.from(obj.voxels.buffer,obj.voxels.byteOffset,obj.voxels.byteLength));
  } else process.stdout.write(source);
} catch(error) {
  console.error(error.line ? "Line "+error.line+": "+error.message : error.message);
  process.exitCode=1;
}
