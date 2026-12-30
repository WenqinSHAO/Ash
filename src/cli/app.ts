// Start the Ash M1 local app (browser UI + agent turn loop + project storage).
//
//   npm run app
//   npm run app -- --project projects/myworld --port 4400
//   npm run app -- --mock            # keyless scripted demo (bedroom + bed)
//   DEEPSEEK_API_KEY=... npm run app  # real DeepSeek thin harness (+ web tools)

import path from "node:path";
import { startAppServer, isBackend, type Backend } from "../app/server.ts";
import {CODEX_DEEPSEEK_MODEL} from "../agent/codex-deepseek.ts";
import {configuredCodexModel,CODEX_EFFORT} from "../agent/codex.ts";
import { deepSeekKeyProblem, configuredDeepSeekModel, modelSupportsVision } from "../agent/deepseek.ts";

function parseArgs(argv: string[]): { project: string; port: number; mock: boolean; codingWorkspace:boolean|"hybrid"; backend:Backend; projectsRoot?: string } {
  let project = "projects/default";
  let projectsRoot: string | undefined;
  let port = 4400;
  let backend=process.env.ASH_BACKEND??"deepseek";
  let codingWorkspace:boolean|"hybrid"=false;
  let mock = process.env.ASH_MOCK === "1";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--project" || a === "-p") {
      const v = argv[++i];
      if (!v) throw new Error("--project needs a folder path");
      project = v;
    } else if (a === "--projects-root") {
      const v = argv[++i];
      if (!v) throw new Error("--projects-root needs a folder path");
      projectsRoot = v;
    } else if (a === "--port") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v < 0 || v > 65535) throw new Error("--port must be an integer 0..65535");
      port = v;
    } else if (a==="--backend") {
      backend=argv[++i];
    } else if(a==="--workspace" || a==="--hybrid"){
      if(codingWorkspace) throw Error("Choose either --workspace or --hybrid.");
      codingWorkspace=a==="--hybrid"?"hybrid":true;
    } else if (a === "--mock") {
      mock = true;
    } else if (a === "--help" || a === "-h") {
      console.log(
        [
          "Usage: npm run app -- [--project <folder>] [--projects-root <folder>] [--port N] [--backend deepseek|codex|codex-deepseek] [--workspace | --hybrid] [--mock]",
          "",
          "  --project <folder>      project folder (default projects/default; created if missing)",
          "  --projects-root <folder> folder listed in the UI Projects menu (default: parent of --project)",
          "  --port N             local port (default 4400)",
          "  --backend NAME       deepseek (direct, default), codex (login), codex-deepseek (API key)",
          "                       ASH_BACKEND, ASH_CODEX_BIN, ASH_CODEX_MODEL (gpt-6.3-astra, high)",
          "  --hybrid             Hybrid with Extended SDK, project history and direct-model handoffs",
          "  --workspace          Workspace with Core SDK, Bubblewrap and project Git",
          "  --mock               use the scripted demo agent (no API key needed)",
          "",
          "DeepSeek environment: DEEPSEEK_API_KEY (required), DEEPSEEK_MODEL (default deepseek-flash —",
          "  vision-capable, so the agent can see reference images and its own renders; text-only models such as",
          "  deepseek-v4-pro ignore images), DEEPSEEK_BASE_URL (default https://api.deepseek.com),",
          "  DEEPSEEK_WEB_TOOLS (default on; set 0 to disable).",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      throw new Error(`unknown argument "${a}" (try --help)`);
    }
  }
  if(!isBackend(backend))throw Error("Choose --backend deepseek, codex or codex-deepseek.");
  return { project, port, mock,codingWorkspace,backend, ...(projectsRoot ? { projectsRoot } : {}) };
}

let args: { project: string; port: number; mock: boolean; codingWorkspace:boolean|"hybrid"; backend:Backend; projectsRoot?: string };
try {
  args = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

try {
  const app = await startAppServer({
    projectDir: args.project,
    port: args.port,
    mock: args.mock,
    backend:args.backend,
    codingWorkspace:args.codingWorkspace,
    ...(args.projectsRoot ? { projectsRoot: args.projectsRoot } : {}),
  });
  const model = configuredDeepSeekModel();
  const backend = args.mock
    ? "mock demo (scripted bedroom + bed; no model calls)"
    : args.backend==="codex-deepseek" ? `DeepSeek via Codex · ${CODEX_DEEPSEEK_MODEL} · ${CODEX_EFFORT}`
    : args.backend==="codex" ? `Codex · ${configuredCodexModel()} · ${CODEX_EFFORT}`
    : `DeepSeek thin harness (model ${model})`;
  console.log(`Ash M1 app: ${app.url}`);
  console.log(`project: ${path.resolve(args.project)}`);
  console.log(`projects root: ${path.resolve(args.projectsRoot ?? path.dirname(path.resolve(args.project)))}`);
  if(args.codingWorkspace && !args.mock)console.log(args.codingWorkspace==="hybrid"?"Hybrid enabled (Extended SDK + Bubblewrap + Git)":"Workspace enabled (Core SDK + Bubblewrap + Git)");
  console.log(`backend: ${backend}`);
  const problem=deepSeekKeyProblem();
  if (!args.mock && args.backend!=="codex" && problem) console.warn(problem);
  if (!args.mock && args.backend==="deepseek" && !modelSupportsVision(model)) {
    console.warn(
      `Warning: model "${model}" is text-only. Attached reference images and render_view images will be ignored by the model. ` +
        `DeepSeek vision requires deepseek-flash — set DEEPSEEK_MODEL=deepseek-flash (or unset it to use the default).`,
    );
  }
  const stop = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
} catch (err) {
  const e = err as NodeJS.ErrnoException;
  if (e && e.code === "EADDRINUSE") {
    console.error(`port ${args.port} is already in use — try: npm run app -- --port ${args.port + 1}`);
  } else {
    console.error(err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
}
