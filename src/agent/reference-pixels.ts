import {execFile} from "node:child_process";
import {readPlanPixels} from "../core/png.ts";
import {photoSize} from "./photo-size.ts";

// Optional local decoder for photographic formats. Only a fixed program runs.
// Transfer pixels through pipes, never filenames, source metadata or model code.
const decode = `
import io, sys
from PIL import Image, ImageOps
image = Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=["WEBP", "JPEG"])
if image.width * image.height > 8000000 or max(image.size) > 8192 or getattr(image, "is_animated", False):
    sys.exit(2)
image = ImageOps.exif_transpose(image)
sys.stdout.buffer.write(image.convert("RGBA").tobytes())
`;
export async function referencePixels(bytes:Buffer, mime:string) {
  if (mime==="image/png") return readPlanPixels(bytes);
  const size=photoSize(bytes);
  const alternative="Use box with angle for an oriented rectangle or trace the outline visually.";
  if (!size || !["image/jpeg","image/webp"].includes(mime) || bytes.length>8*1024*1024)
    throw Error("No colour fitting for this image. "+alternative);
  const [width,height]=size;
  if (width*height>8_000_000 || Math.max(width,height)>8192)
    throw Error("Image too large for colour fitting. "+alternative);
  const maxBuffer=width*height*4;
  const data = await new Promise<Buffer>((resolve,reject)=>{
    const child=execFile("python3",["-I","-c",decode],{encoding:"buffer",maxBuffer,timeout:5000,windowsHide:true},
      (error,out)=>{
        if (error || out.length!==maxBuffer)
          reject(Error("Could not decode this photo for colour fitting. Static JPEG/WebP need Python 3 with Pillow. "+alternative));
        else resolve(out);
      });
    child.stdin!.on("error",()=>{}); // Early decoder exit is reported by the callback.
    child.stdin!.end(bytes);
  });
  return {width,height,data};
}
