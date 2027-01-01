import type {ModelMessage} from "./deepseek.ts";

export function savedRenderPath(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null) {
      const saved = (parsed as Record<string, unknown>).saved;
      if (typeof saved === "string") return saved;
    }
  } catch {
    // not JSON
  }
  return null;
}

export type ImagePolicy="rolling"|"batched";

// User attachments are pinned. Keep the tool results and paths even after
// removing an image. Batch eviction trades some extra image tokens for fewer
// edits to an already submitted conversation prefix.
export function compactImages(messages:ModelMessage[],policy:ImagePolicy="rolling",previous?:WeakSet<ModelMessage>){
  const pinned=new Set<string>();
  const frames:{message:ModelMessage;url:string;text:string;path:string|null}[]=[];
  for(const message of messages){
    if(!Array.isArray(message.content))continue;
    if(message.role==="user"){
      for(const part of message.content)if(part.type==="image_url")pinned.add(part.image_url.url);
    }else if(message.role==="tool"){
      const url=message.content.find(p=>p.type==="image_url")?.image_url.url;
      if(!url)continue;
      const text=String(message.content[0].text);
      frames.push({message,url,text,path:savedRenderPath(text)});
    }
  }
  const unique=new Set(frames.map(f=>f.url).filter(url=>!pinned.has(url)));
  const bytes=Array.from(unique).reduce((n,url)=>n+url.length,0);
  const trim=policy==="rolling" || unique.size>8 || bytes>8*1024*1024;
  const delivered:string[]=[];
  const seen=new Set(pinned);
  let renders=0,refs=0,evicted=0,duplicates=0,rewritten=0;
  // With room to spare, keep the first occurrence of identical pixels in
  // place. While trimming, retain the most recent results of each kind.
  for(const {message,url,text,path} of trim?frames.reverse():frames){
    const render=path!==null;
    const duplicate=seen.has(url);
    // A later inspection of an identical render still sees its pixels.
    if(path && duplicate && policy==="batched")delivered.push(path);
    if(duplicate || (trim && (render?renders>=2:refs>=3))){
      message.content=text+(duplicate?"\n[Identical image included elsewhere in this request]":"\n[Earlier image omitted]");
      if(previous?.has(message))rewritten++;
      if(duplicate)duplicates++;
      else evicted++;
    }else{
      seen.add(url);
      if(render){renders++; delivered.push(path)}
      else refs++;
    }
  }
  return {images:seen.size,evicted,duplicates,rewritten,delivered};
}
