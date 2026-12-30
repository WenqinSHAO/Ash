// An Ash-only provider. Keep the user's Codex home, login, plugins and model
// defaults separate. The key stays in the app-server environment.
import {writeFileSync} from "node:fs";
import {join} from "node:path";
import {deepSeekAuthError} from "./deepseek.ts";

export const CODEX_DEEPSEEK_MODEL="deepseek-flash";

export function deepSeekHome(dir:string) {
  const catalog=join(dir,"models.json");
  // Flash accepts images. Use normal function calls for Ash's isolated tools.
  const model={
    slug:CODEX_DEEPSEEK_MODEL,display_name:"DeepSeek Flash",description:"Ash scene assistant",
    default_reasoning_level:"high",supported_reasoning_levels:[{effort:"high",description:"High"}],
    shell_type:"shell_command",visibility:"list",supported_in_api:true,priority:1,
    base_instructions:"You are Ash, a voxel studio assistant.",
    supports_reasoning_summaries:true,default_reasoning_summary:"none",support_verbosity:false,
    prefer_websockets:false,truncation_policy:{mode:"tokens",limit:10000},
    supports_parallel_tool_calls:false,context_window:1048576,input_modalities:["text","image"],
    experimental_supported_tools:[],supports_image_detail_original:true,
  };
  writeFileSync(catalog,JSON.stringify({models:[model]}),{mode:0o600});
  writeFileSync(join(dir,"config.toml"),[
    'model_provider = "deepseek"',
    'model = "'+CODEX_DEEPSEEK_MODEL+'"',
    'model_catalog_json = '+JSON.stringify(catalog),
    'web_search = "disabled"',
    '[model_providers.deepseek]',
    'name = "DeepSeek"',
    'base_url = "https://api.deepseek.com/"',
    'wire_api = "responses"',
    'env_key = "DEEPSEEK_API_KEY"',
    'requires_openai_auth = false',
  ].join("\n"),{mode:0o600});
  return {PATH:process.env.PATH,HOME:dir,CODEX_HOME:dir,CODEX_SQLITE_HOME:dir,
    DEEPSEEK_API_KEY:process.env.DEEPSEEK_API_KEY!.trim()};
}

export function deepSeekProviderError(error:unknown,code="unknown") {
  const raw=JSON.stringify(error)??"";
  if(/\b401\b|unauthori[sz]ed|authentication fail|invalid api key/i.test(raw))return Error(deepSeekAuthError);
  if(/\b402\b|insufficient balance/i.test(raw))return Error("DeepSeek reported insufficient API balance.");
  return Error("DeepSeek via Codex failed ("+code+"). Check the installed Codex CLI and DeepSeek API access.");
}
