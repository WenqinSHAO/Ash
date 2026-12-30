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
  if(!stat.isFile() || stat.size>maxBytes)throw Error("Invalid or oversized file.");
  const source=readFileSync(path);
  if(options==="png") {
    const {width,height,data}=readPlanPixels(source);
    if(width>1024 || height>1024)throw Error("Keep previews within 1024 × 1024.");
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
