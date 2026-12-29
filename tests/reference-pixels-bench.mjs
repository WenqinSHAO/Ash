// Optional local replay of the failed colour fits. No archived scripts or models run.
import fs from "node:fs";
import {referencePixels} from "../src/agent/reference-pixels.ts";
import {fitColour} from "../src/core/reference-geometry.ts";
import {ProjectStore} from "../src/store/project.ts";

const root="projects/saint-louis";
if (!fs.existsSync(root+"/runs")) {
  console.log("Skipping unavailable Saint-Louis history");
} else {
  const store=ProjectStore.readOnly(root);
  let attempts=0, decoded=0, fits=0;
  for (const file of fs.readdirSync(root+"/runs").sort()) {
    if(!/^run-my8[r-u].*\.json$/.test(file))continue;
    const run=JSON.parse(fs.readFileSync(root+"/runs/"+file));
    for (const call of run.toolCalls??[]) {
      if (call.name!=="reference_geometry" || !call.error?.includes("RGB(A) PNG")) continue;
      const {ref,seeds,tolerance}=call.arguments;
      if (!seeds)continue;
      attempts++;
      try {
        const meta=store.getReference(ref);
        const raster=await referencePixels(store.readReferenceBytes(meta),meta.mime);
        decoded++;
        const fit=fitColour(raster,seeds,tolerance);
        fits++;
        console.log(ref,tolerance,fit.fillFraction,"fill fraction");
      } catch(e) {console.log(ref,tolerance,e.message)}
    }
  }
  console.log({attempts,decoded,fits});
}
