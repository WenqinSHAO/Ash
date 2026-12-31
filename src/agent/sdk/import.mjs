// Called only in the read-only import sandbox. Stdout is a binary pipe.
import {statSync, readFileSync, realpathSync} from "node:fs";
import {resolve} from "node:path";
import {encodePng,readPlanPixels} from "../core/png.ts";
import {runScript} from "../dsl/sandbox.ts";

try {
  const options=JSON.parse(process.argv[3]);
  const path=realpathSync(resolve("/work",process.argv[2]));
  if(!path.startsWith("/work/"))throw Error("Expected a file in /work.");
  const stat=statSync(path);
  const maxBytes=options==="png"?2097152:options?65536:262144;
  if(!stat.isFile())throw Error("Choose a regular file in /work.");
  if(stat.size>maxBytes)throw Error(options==="png" ? "Crop or resize the preview to a PNG under 2 MiB." : "File exceeds "+maxBytes+" bytes.");
  const source=readFileSync(path);
  if(options==="png") {
    if(source.length<33 || !source.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")) ||
       source[24]!==8 || ![2,6].includes(source[25]) || source[28]!==0)
      throw Error("Convert this preview to a non-interlaced 8-bit RGB or RGBA PNG first, or open the original /scene/refs/ file.");
    const width=source.readUInt32BE(16),height=source.readUInt32BE(20);
    if(width>1024 || height>1024)throw Error(`Preview is ${width} × ${height}. Crop or resize to fit 1024 × 1024.`);
    const {data}=readPlanPixels(source);
    process.stdout.write(encodePng({width,height,pixels:new Uint32Array(data.buffer)}));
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
