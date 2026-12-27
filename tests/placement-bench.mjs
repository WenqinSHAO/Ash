// Local, read-only fixtures. Run from the repository root with Node 24.
// Time geometry after loading the snapshot, excluding HTTP and canvas work.
import { ProjectStore } from "../src/store/project.ts";
import { previewPlacement } from "../src/app/placements.ts";

for (const [project,revision,ids] of [
  ["appartment",57,["chair-wood#1","drying-rack#1","office-chair-black#1"]],
  ["saint-louis",10,["street-lamp#1"]],
]) {
  const world = ProjectStore.readOnly("projects/"+project).loadWorldAtRevision(revision);
  for (const instanceId of ids) {
    const times = [];
    const request = {action:"move",instanceId,deltaMetres:[.02,0,.01],snapMetres:.03,slide:true};
    let p;
    for (let i=0;i<55;i++) {
      const start = performance.now();
      p = previewPlacement(world,request);
      if (i>=5) times.push(performance.now()-start);
    }
    times.sort((a,b)=>a-b);
    console.log(project,revision,instanceId,{
      medianMs:+times[24].toFixed(2),p95Ms:+times[47].toFixed(2),
      complete:p.complete,snapped:p.snapped,patches:p.patches.length,
      supports:p.supports,issues:p.issues.map(i=>i.kind),bytes:Buffer.byteLength(JSON.stringify(p)),
    });
  }
}
