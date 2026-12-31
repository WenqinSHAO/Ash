// Reconstruct observable actions only. No shell command in a record is executed.
import {readFileSync,statSync} from "node:fs";
import {join} from "node:path";
import {ProjectStore,type RunRecord} from "../store/project.ts";
import {workspacePreview} from "../agent/coding-workspace.ts";
import {encodePng,readPlanPixels,makeImage} from "../core/png.ts";
import {usageSummary} from "../agent/resources.ts";

type Call = RunRecord["toolCalls"][number];
const edits=new Set(["edit_scene","organize_scene","run_script","patch_script","build_object","apply_batch","annotate_parts"]);
function describe(t:Call) {
  const args=(t.arguments??{}) as Record<string,unknown>;
  const category=t.name==="bash" || t.name==="calculate" ? "Code" :
    edits.has(t.name) ? "Build" : /^(view_image|render_view|read_reference)$/.test(t.name) ? "Image" :
    /^(validate_scene|measure|inspect_|query_|compare_|reference_geometry)/.test(t.name) ? "Inspect" : "Other";
  const detail=args.file ?? args.view ?? args.objectId ?? args.id ?? args.camera ?? args.of ?? "";
  return {index:t.index,name:t.name,category,detail:String(detail).slice(0,120),ms:t.ms,
    error:t.error,modelCall:t.modelCall,
    input:String(args.command ?? args.code ?? JSON.stringify(t.arguments,null,2) ?? "").slice(0,12000),
    output:t.resultText?.slice(0,3000)};
}

// Only workspace images are thumbnailed. Keep scene renders at recorded size.
function thumbnail(png:Buffer) {
  const {width,height,data}=readPlanPixels(png);
  const ratio=Math.max(width,height)/448;
  if(ratio<=1)return png;
  const out=makeImage(Math.max(1,Math.round(width/ratio)),Math.max(1,Math.round(height/ratio)));
  const pixels=new Uint32Array(data.buffer,data.byteOffset,width*height);
  for(let y=0;y<out.height;y++)for(let x=0;x<out.width;x++) {
    const sx=Math.floor((x+.5)*width/out.width),sy=Math.floor((y+.5)*height/out.height);
    out.pixels[y*out.width+x]=pixels[sy*width+sx];
  }
  return encodePng(out);
}

export async function collectReplay(root:string,ids:string[],recover=false) {
  const store=ProjectStore.readOnly(root);
  const pictures:string[]=[];
  const files=new Map<string,number>();
  let total=0;
  async function picture(path:string,workspace=false,preview=false) {
    const key=(workspace?"work/":"saved/")+path;
    if(files.has(key))return files.get(key);
    if(total>=48*1024*1024)return;
    try {
      const file=join(root,path);
      if(!workspace && statSync(file).size>4*1024*1024)return;
      const bytes=workspace ? thumbnail(await workspacePreview(root,path)) : preview ? thumbnail(readFileSync(file)) : readFileSync(file);
      if(bytes.toString("hex",0,8)!=="89504e470d0a1a0a" || total+bytes.length>48*1024*1024)return;
      const id=pictures.push("data:image/png;base64,"+bytes.toString("base64"))-1;
      total+=bytes.length;
      files.set(key,id);
      return id;
    } catch { return undefined; } // A moved file must not erase the tool trace.
  }
  const runs=[];
  for(const id of ids) {
    const run=store.getRun(id);
    if(!/^run-[\w-]+$/.test(id) || run?.id!==id)throw Error("Unknown run "+id);
    const calls=run.modelCalls??[];
    const usage=usageSummary(calls);
    const tools=[];
    for(const t of run.toolCalls) {
      const path=t.previewPath ?? t.renders?.[0];
      const file=(t.arguments as {file?:unknown}|null)?.file;
      let image:number|undefined,source="";
      if(path && path.startsWith("renders/"+id+"/") && /^renders\/run-[\w-]+\/(render|preview)-\d+\.png$/.test(path)) {
        image=await picture(path, false, !!t.previewPath);
        source=t.previewPath?"Archived preview":"Saved render";
      } else if(t.name==="view_image" && !t.error && typeof file==="string" && !file.startsWith("/scene/")) {
        if(recover)image=await picture(file,true);
        source="Current workspace file · may have changed";
      }
      tools.push({...describe(t),image,source});
    }
    const elapsed=run.resources?.elapsedMs ?? (Date.parse(run.finishedAt??"")-Date.parse(run.createdAt));
    runs.push({id,created:run.createdAt,model:run.model,backend:run.backend,step:run.request.subtaskId,
      request:run.request.text.slice(0,2000),outcome:run.error ?? run.answer?.slice(0,1600) ?? run.status,
      status:run.status,proposal:run.proposalId,tools,elapsed:elapsed>=0?elapsed:null,
      modelMs:calls.length ? usage.modelMs : null,toolMs:tools.reduce((n,t)=>n+t.ms,0),
      peak:usage.peakPromptTokens,modelCalls:calls.map(c=>({ms:c.ms,images:c.images,tokens:c.usage?.prompt_tokens}))});
  }
  return {pictures,runs};
}

export function replayHtml(data:Awaited<ReturnType<typeof collectReplay>>) {
  const template=readFileSync(join(import.meta.dirname,"replay.html"),"utf8");
  // Even an agent-written filename or tool result may contain closing tags.
  return template.replace("/*DATA*/",()=>JSON.stringify(data).replaceAll("<","\\u003c"));
}
