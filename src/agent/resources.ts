// One accounting boundary per request (including every handoff). A cached
// prefix still occupies context, but costs less than new input.
import type {RunRecord} from "../store/project.ts";

export function hybridSettings(model:string,env:NodeJS.ProcessEnv=process.env){
  const base=(env.DEEPSEEK_BASE_URL?.trim()||"https://api.deepseek.com").replace(/\/+$/,"").replace(/\/v1$/,"");
  const flash=model==="deepseek-flash" && base==="https://api.deepseek.com";
  const studioWindowTokens=Number(env.ASH_CONTEXT_TOKENS ?? (flash?1_000_000:256_000));
  const minutes=Number(env.ASH_RUN_MINUTES ?? 20);
  if(!Number.isSafeInteger(studioWindowTokens) || studioWindowTokens<32000)
    throw Error("ASH_CONTEXT_TOKENS must be a whole number of at least 32000.");
  if(!Number.isSafeInteger(minutes) || minutes<1 || !Number.isSafeInteger(minutes*60000))
    throw Error("ASH_RUN_MINUTES must be a positive whole number of minutes.");
  return {studioWindowTokens,studioMaxMs:minutes*60000,studioFlashPricing:flash};
}

export function usageSummary(calls:NonNullable<RunRecord["modelCalls"]>,flash=false){
  let cached=0,uncached=0,output=0,peak=0,reported=0,modelMs=0;
  for(const {usage:u,ms} of calls){
    modelMs+=ms;
    if(!u)continue;
    if(Number.isFinite(u.prompt_tokens))peak=Math.max(peak,u.prompt_tokens);
    const hit=u.prompt_cache_hit_tokens,miss=u.prompt_cache_miss_tokens;
    if(![hit,miss,u.completion_tokens].every(n=>Number.isSafeInteger(n)&&n>=0) || hit+miss!==u.prompt_tokens)continue;
    reported++;
    cached+=hit;
    uncached+=miss;
    output+=u.completion_tokens;
  }
  // Published USD per million tokens, 2026-12-31. Store the range at run
  // time so a changed tariff never retroactively reprices earlier records.
  const peakUSD=(cached*.006+uncached*.30+output*1.20)/1_000_000;
  return {modelMs,reported,calls:calls.length,peakPromptTokens:peak||undefined,
    ...(reported?{cached,uncached,output}:{}),
    ...(flash && reported && reported===calls.length?{estimatedUSD:{low:peakUSD/2,high:peakUSD,rateDate:"2026-12-31"}}:{})};
}
